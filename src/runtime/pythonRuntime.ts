// Parallel Pyodide Web Worker pool with:
// - Idle pre-warming via requestIdleCallback (plus Pillow pre-fetch when image -> python edges exist)
// - Worker object-reference affinity (zero-copy in-memory handoff across sequential chains)
// - Concurrent execution across 2–4 workers for branching DAGs
// - Content-addressed memoization cache (0ms cache hits when code & inputs are unchanged)
// - Per-execution timeout, instant Abort / Restart Runtime, and live status callbacks

import { RuntimeStatus } from '../store/types';
import { hashString, isImageValue } from '../store/nodeUtils';
import {
  decodeImageToRawPixels,
  getRefTokenForBlobUrl,
  getWorkerRefMeta,
  invalidateWorkerRefs,
  registerWorkerObjectRef,
  registerWorkerRgbaImage,
} from './assetRegistry';
import type {
  AncestorModuleSpec,
  WorkerExecResponse,
  WorkerRequest,
  WorkerStatusMessage,
  WorkerWireArg,
} from './pythonWorker';

export type PythonInputSpec =
  | { kind: 'ref'; refToken: string; fallbackText: string }
  | { kind: 'value'; value: string };

export type PythonNodeExecRequest = {
  nodeId: string;
  code: string;
  functionName: string;
  ancestors: Array<{ id: string; code: string }>;
  inputs: PythonInputSpec[];
  signature: string;
  timeoutMs?: number;
};

export type PythonRunResult =
  | { ok: true; output: string; outputRef?: string; cached?: boolean }
  | { ok: false; error: string; output: string; aborted?: boolean };

type StatusListener = (status: RuntimeStatus, message: string | null) => void;

type PendingCall = {
  resolve: (res: WorkerExecResponse) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

type PoolWorker = {
  id: number;
  worker: Worker;
  ready: boolean;
  busy: boolean;
  bootPromise: Promise<void> | null;
  pending: Map<number, PendingCall>;
};

const MAX_POOL_SIZE =
  typeof navigator !== 'undefined' && navigator.hardwareConcurrency
    ? Math.min(4, Math.max(2, Math.floor(navigator.hardwareConcurrency / 2)))
    : 2;

const DEFAULT_EXEC_TIMEOUT_MS = 45_000;

let nextRequestId = 1;
let nextRefSeq = 1;
let currentStatus: RuntimeStatus = 'idle';
let currentMessage: string | null = null;
const statusListeners = new Set<StatusListener>();
const pool: Array<PoolWorker | null> = [];

// Content-addressed memoization cache keyed by computePythonNodeSignature
type MemoEntry = {
  output: string;
  outputRef?: string;
};
const memoCache = new Map<string, MemoEntry>();

const emitStatus = (status: RuntimeStatus, message: string | null) => {
  currentStatus = status;
  currentMessage = message;
  statusListeners.forEach(fn => fn(status, message));
};

export const subscribeRuntimeStatus = (listener: StatusListener): (() => void) => {
  statusListeners.add(listener);
  listener(currentStatus, currentMessage);
  return () => {
    statusListeners.delete(listener);
  };
};

export const isPyodideLoaded = (): boolean => currentStatus === 'ready';

const spawnPoolWorker = (slotId: number): PoolWorker => {
  const worker = new Worker(new URL('./pythonWorker.ts', import.meta.url), {
    type: 'module',
  });

  const pw: PoolWorker = {
    id: slotId,
    worker,
    ready: false,
    busy: false,
    bootPromise: null,
    pending: new Map(),
  };

  worker.onmessage = (event: MessageEvent<WorkerExecResponse | WorkerStatusMessage>) => {
    const msg = event.data;
    if (msg.type === 'status') {
      if (currentStatus !== 'ready') {
        emitStatus(
          currentStatus === 'warming' ? 'warming' : 'loading',
          `${msg.detail} (first run only)`
        );
      }
      return;
    }
    if (msg.type === 'ready') {
      pw.ready = true;
      emitStatus('ready', null);
      return;
    }
    if (msg.type === 'initError') {
      pw.ready = false;
      pw.bootPromise = null;
      emitStatus('error', msg.error);
      return;
    }
    if (msg.type === 'execResult') {
      const call = pw.pending.get(msg.requestId);
      if (call) {
        clearTimeout(call.timer);
        pw.pending.delete(msg.requestId);
        call.resolve(msg);
      }
    }
  };

  worker.onerror = event => {
    const err = new Error(event.message || 'Python Web Worker crashed');
    pw.ready = false;
    pw.bootPromise = null;
    pw.pending.forEach(call => {
      clearTimeout(call.timer);
      call.reject(err);
    });
    pw.pending.clear();
    emitStatus('error', err.message);
  };

  pool[slotId] = pw;
  return pw;
};

const ensureWorkerReady = (
  pw: PoolWorker,
  preloadPillow: boolean,
  isBackgroundWarm = false
): Promise<void> => {
  if (pw.ready && !preloadPillow) return Promise.resolve();
  if (!pw.bootPromise) {
    if (currentStatus === 'idle' || currentStatus === 'error') {
      emitStatus(
        isBackgroundWarm ? 'warming' : 'loading',
        isBackgroundWarm
          ? 'Pre-warming Python runtime in background…'
          : 'Loading Python runtime & packages (first run only)…'
      );
    }
    pw.bootPromise = new Promise<void>((resolve, reject) => {
      const onMsg = (event: MessageEvent<WorkerExecResponse | WorkerStatusMessage>) => {
        const msg = event.data;
        if (msg.type === 'ready') {
          pw.worker.removeEventListener('message', onMsg);
          pw.ready = true;
          emitStatus('ready', null);
          resolve();
        } else if (msg.type === 'initError') {
          pw.worker.removeEventListener('message', onMsg);
          pw.bootPromise = null;
          reject(new Error(msg.error));
        }
      };
      pw.worker.addEventListener('message', onMsg);
      const initReq: WorkerRequest = { type: 'init', preloadPillow };
      pw.worker.postMessage(initReq);
    });
  } else if (!isBackgroundWarm && currentStatus === 'warming') {
    emitStatus('loading', 'Loading Python runtime & packages (first run only)…');
  }
  return pw.bootPromise;
};

// Schedule an idle pre-warm of Worker 0 (and Pillow if the graph contains image -> python paths)
let prewarmScheduled = false;
export const prewarmPythonRuntime = (preloadPillow = false): void => {
  if (typeof window === 'undefined') return;
  if (prewarmScheduled && !preloadPillow) return;
  prewarmScheduled = true;

  const start = () => {
    try {
      const pw = pool[0] ?? spawnPoolWorker(0);
      if (pw.ready && preloadPillow) {
        pw.bootPromise = null;
      }
      void ensureWorkerReady(pw, preloadPillow, true).catch(() => {
        // Silent during background pre-warm; explicit run will surface any network error
      });
    } catch {
      // Workers unavailable in non-browser unit test environments
    }
  };

  const ric = (
    window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    }
  ).requestIdleCallback;

  if (typeof ric === 'function') {
    ric(start, { timeout: 1500 });
  } else {
    setTimeout(start, 400);
  }
};

// Wait queue for when all MAX_POOL_SIZE workers are busy simultaneously
const idleWaiters: Array<() => void> = [];

const acquireWorker = async (preferredWorkerId?: number): Promise<PoolWorker> => {
  // 1. Prefer the exact idle worker already holding upstream in-memory Python objects (zero-copy affinity!)
  if (preferredWorkerId !== undefined) {
    const preferred = pool[preferredWorkerId];
    if (preferred && !preferred.busy) {
      preferred.busy = true;
      return preferred;
    }
  }

  // 2. Any already-booted idle worker
  for (let i = 0; i < MAX_POOL_SIZE; i++) {
    const pw = pool[i];
    if (pw && pw.ready && !pw.busy) {
      pw.busy = true;
      return pw;
    }
  }

  // 3. Any idle worker slot (existing or freshly spawned for parallel DAG branches)
  for (let i = 0; i < MAX_POOL_SIZE; i++) {
    const pw = pool[i] ?? spawnPoolWorker(i);
    if (!pw.busy) {
      pw.busy = true;
      return pw;
    }
  }

  // 4. All workers busy — wait for the first one to release
  await new Promise<void>(resolve => idleWaiters.push(resolve));
  return acquireWorker(preferredWorkerId);
};

const releaseWorker = (pw: PoolWorker): void => {
  pw.busy = false;
  const next = idleWaiters.shift();
  if (next) next();
};

const terminateSingleWorker = (slotId: number, reason: string): void => {
  const pw = pool[slotId];
  if (!pw) return;
  pool[slotId] = null;
  invalidateWorkerRefs(slotId);
  const err = new Error(reason);
  err.name = 'AbortError';
  pw.pending.forEach(call => {
    clearTimeout(call.timer);
    call.reject(err);
  });
  pw.pending.clear();
  try {
    pw.worker.terminate();
  } catch {
    // ignore
  }
};

export const abortPythonRuntime = (): void => {
  for (let i = 0; i < pool.length; i++) {
    if (pool[i]) {
      terminateSingleWorker(i, 'Execution aborted by user');
    }
  }
  while (idleWaiters.length > 0) {
    const w = idleWaiters.shift();
    if (w) w();
  }
  emitStatus('idle', null);
  prewarmScheduled = false;
  prewarmPythonRuntime(false);
};

export const clearPythonMemoCache = (): void => {
  memoCache.clear();
};

const prepareWireArgsForWorker = async (
  targetWorkerId: number,
  inputs: PythonInputSpec[]
): Promise<{ wireArgs: WorkerWireArg[]; transferables: Transferable[] }> => {
  const wireArgs: WorkerWireArg[] = [];
  const transferables: Transferable[] = [];

  for (let i = 0; i < inputs.length; i++) {
    const inp = inputs[i];

    if (inp.kind === 'ref') {
      const meta = getWorkerRefMeta(inp.refToken);
      if (meta) {
        if (meta.workerId === targetWorkerId) {
          // Zero-copy hit on the same worker!
          wireArgs.push({ kind: 'ref', refToken: meta.refToken });
          continue;
        }
        // Cross-worker parallel fan-out: transfer raw RGBA pixels for images or pickle bytes for objects
        if (meta.kind === 'image' && meta.blobUrl) {
          const pixels = await decodeImageToRawPixels(meta.blobUrl);
          const copy = new Uint8Array(pixels.data.byteLength);
          copy.set(pixels.data);
          wireArgs.push({
            kind: 'rgba',
            width: pixels.width,
            height: pixels.height,
            mode: pixels.mode,
            buffer: copy.buffer,
          });
          transferables.push(copy.buffer);
          continue;
        }
        if (meta.pickleBytes) {
          const pCopy = new Uint8Array(meta.pickleBytes.byteLength);
          pCopy.set(meta.pickleBytes);
          wireArgs.push({
            kind: 'ref',
            refToken: meta.refToken,
            pickleBuffer: pCopy.buffer,
          });
          transferables.push(pCopy.buffer);
          continue;
        }
      }
      // Fallback if worker was restarted since upstream ran
      wireArgs.push({ kind: 'text', value: inp.fallbackText });
      continue;
    }

    // Value input: check if it's an image URL/Blob/DataURI
    if (isImageValue(inp.value)) {
      const existingRefToken = getRefTokenForBlobUrl(inp.value);
      const existingMeta = getWorkerRefMeta(existingRefToken);
      if (existingMeta && existingMeta.workerId === targetWorkerId) {
        wireArgs.push({ kind: 'ref', refToken: existingMeta.refToken });
        continue;
      }

      const pixels = await decodeImageToRawPixels(inp.value);
      const copy = new Uint8Array(pixels.data.byteLength);
      copy.set(pixels.data);
      wireArgs.push({
        kind: 'rgba',
        width: pixels.width,
        height: pixels.height,
        mode: pixels.mode,
        buffer: copy.buffer,
      });
      transferables.push(copy.buffer);
      continue;
    }

    wireArgs.push({ kind: 'text', value: inp.value });
  }

  return { wireArgs, transferables };
};

export const executePythonNode = async (
  req: PythonNodeExecRequest
): Promise<PythonRunResult> => {
  // 1. Check content-addressed memoization cache first (0ms cache hit!)
  const cached = memoCache.get(req.signature);
  if (cached) {
    const refStillValid = !cached.outputRef || Boolean(getWorkerRefMeta(cached.outputRef));
    if (refStillValid) {
      return {
        ok: true,
        output: cached.output,
        outputRef: cached.outputRef,
        cached: true,
      };
    }
    memoCache.delete(req.signature);
  }

  // Determine preferred worker from upstream object references for zero-copy affinity
  let preferredWorkerId: number | undefined;
  for (let i = 0; i < req.inputs.length; i++) {
    const inp = req.inputs[i];
    if (inp.kind === 'ref') {
      const meta = getWorkerRefMeta(inp.refToken);
      if (meta) {
        preferredWorkerId = meta.workerId;
        break;
      }
    } else if (isImageValue(inp.value)) {
      const tok = getRefTokenForBlobUrl(inp.value);
      const meta = getWorkerRefMeta(tok);
      if (meta) {
        preferredWorkerId = meta.workerId;
        break;
      }
    }
  }

  const pw = await acquireWorker(preferredWorkerId);
  const timeoutMs = req.timeoutMs ?? DEFAULT_EXEC_TIMEOUT_MS;

  try {
    const hasImageArg = req.inputs.some(
      inp =>
        (inp.kind === 'value' && isImageValue(inp.value)) ||
        (inp.kind === 'ref' && getWorkerRefMeta(inp.refToken)?.kind === 'image')
    );
    await ensureWorkerReady(pw, hasImageArg, false);

    const { wireArgs, transferables } = await prepareWireArgsForWorker(pw.id, req.inputs);
    const requestId = nextRequestId++;
    const resultRefToken = `kf://ref/${pw.id}:${nextRefSeq++}`;

    const ancestorSpecs: AncestorModuleSpec[] = req.ancestors.map(a => ({
      id: a.id,
      codeHash: hashString(a.code),
      code: a.code,
    }));
    const ancestorsHash = hashString(ancestorSpecs.map(a => a.codeHash).join('|'));
    const codeHash = hashString(req.code);

    const response = await new Promise<WorkerExecResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        terminateSingleWorker(
          pw.id,
          `Execution timed out after ${Math.round(timeoutMs / 1000)}s`
        );
        reject(new Error(`Execution timed out after ${Math.round(timeoutMs / 1000)}s`));
      }, timeoutMs);

      pw.pending.set(requestId, { resolve, reject, timer });
      const execMsg: WorkerRequest = {
        type: 'exec',
        requestId,
        nodeId: req.nodeId,
        code: req.code,
        codeHash,
        functionName: req.functionName,
        ancestorsHash,
        ancestors: ancestorSpecs,
        args: wireArgs,
        resultRefToken,
      };
      pw.worker.postMessage(execMsg, transferables);
    });

    if (!response.ok) {
      return {
        ok: false,
        error: response.error,
        output: response.printed,
      };
    }

    let output = response.text || response.printed;
    let outputRef: string | undefined;

    if (
      response.resultKind === 'image' &&
      response.rgbaBuffer &&
      response.imageWidth &&
      response.imageHeight &&
      response.refToken
    ) {
      const blobUrl = await registerWorkerRgbaImage(
        response.rgbaBuffer,
        response.imageWidth,
        response.imageHeight,
        pw.id,
        response.refToken
      );
      output = blobUrl;
      outputRef = response.refToken;
    } else if (response.resultKind === 'object' && response.refToken) {
      outputRef = response.refToken;
      registerWorkerObjectRef({
        refToken: response.refToken,
        workerId: pw.id,
        kind: 'object',
        preview: response.text,
        pickleBytes: response.pickleBuffer ? new Uint8Array(response.pickleBuffer) : undefined,
      });
    }

    memoCache.set(req.signature, { output, outputRef });
    return { ok: true, output, outputRef };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message, output: '', aborted: isAbort };
  } finally {
    if (pool[pw.id] === pw) {
      releaseWorker(pw);
    }
  }
};

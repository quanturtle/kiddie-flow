/// <reference lib="webworker" />

// Dedicated Web Worker hosting Pyodide (CPython in WebAssembly).
// Features:
// 1. Live Python object handle table (_KF_OBJECTS) — zero serialization between chained Python nodes
// 2. Raw RGB/RGBA ArrayBuffer Transferables for images — zero base64 or PNG zlib encode/decode
// 3. Bytecode compilation cache (_KF_COMPILED) + cached ancestor type namespaces (_KF_ANCESTOR_ENVS)
// 4. Import scan cache (importedCodeHashes) — skips Pyodide AST import scan when code hasn't changed
// 5. Safe ast.literal_eval decoding for plain text inputs — never calls eval() on arbitrary strings

const PYODIDE_VERSION = '0.27.7';
const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

export type WorkerWireArg =
  | { kind: 'ref'; refToken: string; pickleBuffer?: ArrayBuffer }
  | { kind: 'rgba'; width: number; height: number; mode: 'RGB' | 'RGBA'; buffer: ArrayBuffer }
  | { kind: 'text'; value: string };

export type AncestorModuleSpec = {
  id: string;
  codeHash: string;
  code: string;
};

export type WorkerRequest =
  | { type: 'init'; preloadPillow?: boolean }
  | {
      type: 'exec';
      requestId: number;
      nodeId: string;
      code: string;
      codeHash: string;
      functionName: string;
      ancestorsHash: string;
      ancestors: AncestorModuleSpec[];
      args: WorkerWireArg[];
      resultRefToken: string;
    }
  | { type: 'dropRefs'; refTokens?: string[] };

export type WorkerExecResponse =
  | {
      type: 'execResult';
      requestId: number;
      ok: true;
      resultKind: 'none' | 'str' | 'object' | 'image';
      text: string;
      printed: string;
      refToken?: string;
      pickleBuffer?: ArrayBuffer;
      imageWidth?: number;
      imageHeight?: number;
      rgbaBuffer?: ArrayBuffer;
    }
  | {
      type: 'execResult';
      requestId: number;
      ok: false;
      error: string;
      printed: string;
    };

export type WorkerStatusMessage =
  | { type: 'ready' }
  | { type: 'initError'; error: string }
  | { type: 'status'; phase: 'loading-runtime' | 'loading-packages'; detail: string };

type PyProxy = {
  toJs: (options?: { dict_converter?: typeof Object.fromEntries }) => unknown;
  destroy: () => void;
};

type PyodideInstance = {
  runPython: (code: string) => unknown;
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: { get: (name: string) => unknown };
  toPy: (val: unknown) => PyProxy;
  setStdout: (opts: { batched: (text: string) => void }) => void;
  setStderr: (opts: { batched: (text: string) => void }) => void;
  loadPackage: (names: string | string[]) => Promise<unknown>;
  loadPackagesFromImports: (code: string) => Promise<unknown>;
};

const PYTHON_BOOTSTRAP = `
import ast
import pickle
import types
from dataclasses import dataclass, field

_KF_OBJECTS = {}
_KF_COMPILED = {}
_KF_ANCESTOR_ENVS = {}

def _kf_compile_cached(code_hash: str, source: str, filename: str):
    compiled = _KF_COMPILED.get(code_hash)
    if compiled is None:
        compiled = compile(source, filename, "exec")
        _KF_COMPILED[code_hash] = compiled
    return compiled

def _kf_extract_types_only(source: str, filename: str):
    """Compile only imports, classes/dataclasses, and type aliases from ancestor nodes
    so upstream @dataclass definitions are in scope without re-running imperative code."""
    try:
        tree = ast.parse(source, filename=filename)
        kept = []
        for node in tree.body:
            if isinstance(node, (ast.Import, ast.ImportFrom, ast.ClassDef, ast.Assign, ast.AnnAssign)):
                kept.append(node)
        mod = ast.Module(body=kept, type_ignores=[])
        ast.fix_missing_locations(mod)
        return compile(mod, filename, "exec")
    except Exception:
        return compile(source, filename, "exec")

def _kf_get_ancestor_env(ancestors_hash: str, ancestors_list):
    if not ancestors_list:
        return {}
    cached = _KF_ANCESTOR_ENVS.get(ancestors_hash)
    if cached is not None:
        return cached
    env = {"dataclass": dataclass, "field": field}
    for item in ancestors_list:
        ch = item["codeHash"]
        key = "anc:" + ch
        code_obj = _KF_COMPILED.get(key)
        if code_obj is None:
            code_obj = _kf_extract_types_only(item["code"], f"<ancestor:{item['id']}>")
            _KF_COMPILED[key] = code_obj
        exec(code_obj, env)
    exported = {
        k: v for k, v in env.items()
        if not k.startswith("__") and k not in ("dataclass", "field")
    }
    _KF_ANCESTOR_ENVS[ancestors_hash] = exported
    return exported

def _kf_decode_arg(spec, ns):
    kind = spec["kind"]
    if kind == "ref":
        token = spec["refToken"]
        if token in _KF_OBJECTS:
            return _KF_OBJECTS[token]
        pbuf = spec.get("pickleBytes")
        if pbuf is not None:
            # Resolve classes defined in ancestor namespace during unpickling
            import builtins
            saved = {}
            for k, v in ns.items():
                if isinstance(v, type) and not hasattr(builtins, k):
                    saved[k] = getattr(builtins, k, None)
                    setattr(builtins, k, v)
            try:
                obj = pickle.loads(bytes(pbuf))
            finally:
                for k, prev in saved.items():
                    if prev is None:
                        delattr(builtins, k)
                    else:
                        setattr(builtins, k, prev)
            _KF_OBJECTS[token] = obj
            return obj
        raise KeyError(f"Missing object reference {token}")
    if kind == "rgba":
        from PIL import Image
        raw = bytes(spec["bytes"])
        return Image.frombytes(spec["mode"], (int(spec["width"]), int(spec["height"])), raw)
    # kind == "text": safely parse Python literals (numbers, tuples, lists, dicts, booleans)
    # without ever calling eval() — identifiers like "list" or expressions like "1/0" stay plain strings!
    s = spec["value"]
    if not isinstance(s, str) or not s:
        return s
    try:
        return ast.literal_eval(s)
    except Exception:
        return s

def _kf_is_pil_image(obj) -> bool:
    try:
        from PIL.Image import Image as _PILImage
        return isinstance(obj, _PILImage)
    except Exception:
        return False

def _kf_execute(req):
    req_d = req.to_py() if hasattr(req, "to_py") else req
    anc_env = _kf_get_ancestor_env(req_d["ancestorsHash"], req_d["ancestors"])

    ns = {"dataclass": dataclass, "field": field}
    ns.update(anc_env)

    code_obj = _kf_compile_cached(
        req_d["codeHash"],
        req_d["code"],
        f"<node:{req_d['nodeId']}>"
    )
    exec(code_obj, ns)

    fn_name = req_d["functionName"]
    target = ns.get(fn_name)
    if target is None:
        fns = [
            v for k, v in ns.items()
            if callable(v)
            and not isinstance(v, type)
            and not k.startswith("__")
            and k not in anc_env
        ]
        target = fns[-1] if fns else None
    if target is None:
        raise NameError(f"define a function named '{fn_name}'")

    decoded_args = [_kf_decode_arg(a, ns) for a in req_d["args"]]
    ret = target(*decoded_args)
    ref_token = req_d["resultRefToken"]

    if ret is None:
        return {"kind": "none", "text": ""}
    if isinstance(ret, str):
        return {"kind": "str", "text": ret}
    if _kf_is_pil_image(ret):
        _KF_OBJECTS[ref_token] = ret
        rgba = ret if ret.mode == "RGBA" else ret.convert("RGBA")
        return {
            "kind": "image",
            "refToken": ref_token,
            "width": rgba.width,
            "height": rgba.height,
            "rgba": rgba.tobytes(),
        }

    _KF_OBJECTS[ref_token] = ret
    pbytes = None
    try:
        pbytes = pickle.dumps(ret, protocol=pickle.HIGHEST_PROTOCOL)
    except Exception:
        pbytes = None
    return {
        "kind": "object",
        "refToken": ref_token,
        "text": repr(ret),
        "pickle": pbytes,
    }

def _kf_drop_refs(tokens=None):
    if not tokens:
        _KF_OBJECTS.clear()
    else:
        for t in tokens:
            _KF_OBJECTS.pop(t, None)
`;

let pyodidePromise: Promise<PyodideInstance> | null = null;
const importedCodeHashes = new Set<string>();
let pillowLoaded = false;

const post = (msg: WorkerExecResponse | WorkerStatusMessage, transfer?: Transferable[]) => {
  if (transfer && transfer.length > 0) {
    self.postMessage(msg, transfer);
  } else {
    self.postMessage(msg);
  }
};

const ensurePyodide = async (preloadPillow = false): Promise<PyodideInstance> => {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      post({
        type: 'status',
        phase: 'loading-runtime',
        detail: 'Loading Python WebAssembly runtime…',
      });
      const mod = (await import(/* @vite-ignore */ `${PYODIDE_BASE}pyodide.mjs`)) as {
        loadPyodide: (opts: { indexURL: string }) => Promise<PyodideInstance>;
      };
      const py = await mod.loadPyodide({ indexURL: PYODIDE_BASE });
      py.runPython(PYTHON_BOOTSTRAP);
      return py;
    })().catch(err => {
      // Never cache a rejected boot promise so retries after transient offline errors succeed
      pyodidePromise = null;
      throw err;
    });
  }

  const py = await pyodidePromise;
  if (preloadPillow && !pillowLoaded) {
    post({
      type: 'status',
      phase: 'loading-packages',
      detail: 'Loading Pillow imaging library…',
    });
    await py.loadPackage('pillow');
    pillowLoaded = true;
  }
  return py;
};

const ensureImportsLoaded = async (
  py: PyodideInstance,
  codeHash: string,
  code: string,
  needsPillow: boolean
): Promise<void> => {
  if (needsPillow && !pillowLoaded) {
    post({
      type: 'status',
      phase: 'loading-packages',
      detail: 'Loading Pillow imaging library…',
    });
    await py.loadPackage('pillow');
    pillowLoaded = true;
  }

  if (!importedCodeHashes.has(codeHash)) {
    if (/\bPIL\b/.test(code) && !pillowLoaded) {
      post({
        type: 'status',
        phase: 'loading-packages',
        detail: 'Loading Pillow imaging library…',
      });
      await py.loadPackage('pillow');
      pillowLoaded = true;
    }
    await py.loadPackagesFromImports(code);
    importedCodeHashes.add(codeHash);
  }
};

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  if (msg.type === 'init') {
    try {
      await ensurePyodide(Boolean(msg.preloadPillow));
      post({ type: 'ready' });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      post({ type: 'initError', error });
    }
    return;
  }

  if (msg.type === 'dropRefs') {
    if (pyodidePromise) {
      try {
        const py = await pyodidePromise;
        const dropFn = py.globals.get('_kf_drop_refs') as (tokens?: unknown) => void;
        dropFn(msg.refTokens ?? null);
      } catch {
        // ignore cleanup errors
      }
    }
    return;
  }

  if (msg.type === 'exec') {
    const lines: string[] = [];
    try {
      const needsPillow = msg.args.some(a => a.kind === 'rgba');
      const py = await ensurePyodide(needsPillow);

      py.setStdout({ batched: (text: string) => lines.push(text) });
      py.setStderr({ batched: (text: string) => lines.push(text) });

      for (let i = 0; i < msg.ancestors.length; i++) {
        const anc = msg.ancestors[i];
        await ensureImportsLoaded(py, anc.codeHash, anc.code, false);
      }
      await ensureImportsLoaded(py, msg.codeHash, msg.code, needsPillow);

      const pyArgs = msg.args.map(arg => {
        if (arg.kind === 'ref') {
          return {
            kind: 'ref',
            refToken: arg.refToken,
            pickleBytes: arg.pickleBuffer ? new Uint8Array(arg.pickleBuffer) : null,
          };
        }
        if (arg.kind === 'rgba') {
          return {
            kind: 'rgba',
            width: arg.width,
            height: arg.height,
            mode: arg.mode,
            bytes: new Uint8Array(arg.buffer),
          };
        }
        return { kind: 'text', value: arg.value };
      });

      const payloadProxy = py.toPy({
        nodeId: msg.nodeId,
        code: msg.code,
        codeHash: msg.codeHash,
        functionName: msg.functionName,
        ancestorsHash: msg.ancestorsHash,
        ancestors: msg.ancestors,
        args: pyArgs,
        resultRefToken: msg.resultRefToken,
      });

      const execFn = py.globals.get('_kf_execute') as (req: PyProxy) => PyProxy;
      let resProxy: PyProxy | null = null;
      try {
        resProxy = execFn(payloadProxy);
        const res = resProxy.toJs({ dict_converter: Object.fromEntries }) as Record<
          string,
          unknown
        >;
        const kind = res.kind as 'none' | 'str' | 'object' | 'image';
        const printed = lines.join('\n');

        if (kind === 'image') {
          const rgbaView = res.rgba as Uint8Array;
          const rgbaCopy = new Uint8Array(rgbaView.byteLength);
          rgbaCopy.set(rgbaView);
          post(
            {
              type: 'execResult',
              requestId: msg.requestId,
              ok: true,
              resultKind: 'image',
              text: '',
              printed,
              refToken: String(res.refToken),
              imageWidth: Number(res.width),
              imageHeight: Number(res.height),
              rgbaBuffer: rgbaCopy.buffer,
            },
            [rgbaCopy.buffer]
          );
          return;
        }

        if (kind === 'object') {
          let pickleBuffer: ArrayBuffer | undefined;
          if (res.pickle instanceof Uint8Array) {
            const pCopy = new Uint8Array(res.pickle.byteLength);
            pCopy.set(res.pickle);
            pickleBuffer = pCopy.buffer;
          }
          post(
            {
              type: 'execResult',
              requestId: msg.requestId,
              ok: true,
              resultKind: 'object',
              text: String(res.text ?? ''),
              printed,
              refToken: String(res.refToken),
              pickleBuffer,
            },
            pickleBuffer ? [pickleBuffer] : undefined
          );
          return;
        }

        post({
          type: 'execResult',
          requestId: msg.requestId,
          ok: true,
          resultKind: kind,
          text: String(res.text ?? ''),
          printed,
        });
      } finally {
        payloadProxy.destroy();
        if (resProxy && typeof resProxy.destroy === 'function') {
          resProxy.destroy();
        }
      }
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      post({
        type: 'execResult',
        requestId: msg.requestId,
        ok: false,
        error,
        printed: lines.join('\n'),
      });
    }
  }
};

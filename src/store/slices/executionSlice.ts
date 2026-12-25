import { StateCreator } from 'zustand';
import { RFState } from '../types';
import { nodeBehaviors } from '../nodeBehaviors';
import {
  computePythonNodeSignature,
  getNodeOutput,
  toPythonFunctionName,
} from '../nodeUtils';
import {
  buildGraphIndexes,
  collectDownstream,
  collectPythonAncestorModules,
  collectPythonTopologicalLevels,
  reconcileImageNodes,
  updateDownstreamNodes,
} from '../nodeOperations';
import {
  PythonInputSpec,
  abortPythonRuntime,
  clearPythonMemoCache,
  executePythonNode,
} from '../../runtime/pythonRuntime';
import { getWorkerRefMeta } from '../../runtime/assetRegistry';
import { scheduleFlowAutosave } from '../persistence';

export type ExecutionSlice = Pick<
  RFState,
  | 'runtimeStatus'
  | 'runtimeMessage'
  | 'isFlowRunning'
  | 'runPythonNode'
  | 'runAllPythonNodes'
  | 'abortPythonExecution'
  | 'restartPythonRuntime'
>;

export const createExecutionSlice: StateCreator<RFState, [], [], ExecutionSlice> = (set, get) => {
  // Monotonic run epoch + serialized queue so simultaneous clicks never race or interleave state
  let currentEpoch = 0;
  let runQueue: Promise<void> = Promise.resolve();

  const clearAllRunningFlags = () => {
    const anyRunning = get().nodes.some(n => n.data.isRunning);
    if (!anyRunning && !get().isFlowRunning) return;
    const nodes = get().nodes.map(n =>
      n.data.isRunning ? { ...n, data: { ...n.data, isRunning: false } } : n
    );
    const indexes = buildGraphIndexes(nodes, get().edges);
    set({ nodes, ...indexes, isFlowRunning: false });
  };

  const runTargetNodes = (targetIds: string[]): Promise<void> => {
    const epochAtQueue = currentEpoch;

    const job = async () => {
      if (epochAtQueue !== currentEpoch) return;

      const levels = collectPythonTopologicalLevels(get().nodes, get().edges, targetIds);
      if (levels.length === 0) return;

      set({ isFlowRunning: true });
      const failedAncestorDownstream = new Set<string>();

      try {
        for (let l = 0; l < levels.length; l++) {
          if (epochAtQueue !== currentEpoch) break;

          const levelIds = levels[l].filter(id => !failedAncestorDownstream.has(id));
          if (levelIds.length === 0) continue;

          // Split into cache-fresh nodes (0ms skip without spinner flicker) vs nodes needing execution
          const stateBefore = get();
          const idsToExecute: string[] = [];

          for (let i = 0; i < levelIds.length; i++) {
            const id = levelIds[i];
            const node = stateBefore.nodesById[id];
            if (!node) continue;

            const sig = computePythonNodeSignature(node, stateBefore.nodesById, stateBefore.edges);
            const refValid = !node.data.outputRef || Boolean(getWorkerRefMeta(node.data.outputRef));
            const alreadyFresh =
              node.data.lastRunHash === sig && !node.data.runError && refValid;

            if (!alreadyFresh) {
              idsToExecute.push(id);
            }
          }

          if (idsToExecute.length === 0) continue;

          // Flag all nodes in this parallel topological level as running in a single batched set()
          const runningSet = new Set(idsToExecute);
          const flaggedNodes = get().nodes.map(n =>
            runningSet.has(n.id)
              ? { ...n, data: { ...n.data, isRunning: true, runError: undefined } }
              : n
          );
          set({
            nodes: flaggedNodes,
            ...buildGraphIndexes(flaggedNodes, get().edges),
          });

          // Execute all independent branches in this topological level CONCURRENTLY across the worker pool
          const levelSnapshot = get();
          const results = await Promise.all(
            idsToExecute.map(async id => {
              const node = levelSnapshot.nodesById[id];
              if (!node) {
                return {
                  id,
                  signature: '',
                  result: { ok: false as const, error: 'Node not found', output: '' },
                };
              }

              const signature = computePythonNodeSignature(
                node,
                levelSnapshot.nodesById,
                levelSnapshot.edges
              );
              const functionName = toPythonFunctionName(node.data.title);
              const ancestors = collectPythonAncestorModules(
                levelSnapshot.nodes,
                levelSnapshot.edges,
                id
              );

              const inputs: PythonInputSpec[] = node.data.inputHandles.map(handle => {
                const edge = levelSnapshot.edges.find(
                  e => e.target === id && e.targetHandle === handle.id
                );
                if (edge) {
                  const src = levelSnapshot.nodesById[edge.source];
                  if (src) {
                    if (nodeBehaviors[src.data.type].isRunnable && src.data.outputRef) {
                      return {
                        kind: 'ref',
                        refToken: src.data.outputRef,
                        fallbackText: src.data.computedOutput ?? '',
                      };
                    }
                    return { kind: 'value', value: getNodeOutput(src) };
                  }
                }
                return { kind: 'value', value: node.data.inputValues[handle.id] ?? '' };
              });

              const result = await executePythonNode({
                nodeId: id,
                code: node.data.text,
                functionName,
                ancestors,
                inputs,
                signature,
              });

              return { id, signature, result };
            })
          );

          if (epochAtQueue !== currentEpoch) break;

          // Apply all results for this level and propagate downstream in ONE batched Zustand update
          const resultById = new Map(results.map(r => [r.id, r]));
          const updatedIds: string[] = [];

          let nextNodes = get().nodes.map(n => {
            const entry = resultById.get(n.id);
            if (!entry) return n;
            const { signature, result } = entry;
            updatedIds.push(n.id);

            if (result.ok) {
              return {
                ...n,
                data: {
                  ...n.data,
                  isRunning: false,
                  computedOutput: result.output,
                  outputRef: result.outputRef,
                  lastRunHash: signature,
                  runError: undefined,
                },
              };
            }

            // Short-circuit any downstream nodes that depend on this failed ancestor!
            collectDownstream(get().edges, n.id, failedAncestorDownstream);
            return {
              ...n,
              data: {
                ...n.data,
                isRunning: false,
                outputRef: undefined,
                lastRunHash: undefined,
                runError: result.error,
              },
            };
          });

          nextNodes = reconcileImageNodes(
            updateDownstreamNodes(nextNodes, get().edges, updatedIds),
            get().edges
          );
          const indexes = buildGraphIndexes(nextNodes, get().edges);
          set({ nodes: nextNodes, ...indexes });
          scheduleFlowAutosave(nextNodes, get().edges);
        }
      } finally {
        if (epochAtQueue === currentEpoch) {
          clearAllRunningFlags();
        }
      }
    };

    const nextPromise = runQueue.then(job, job);
    runQueue = nextPromise;
    return nextPromise;
  };

  return {
    runtimeStatus: 'idle',
    runtimeMessage: null,
    isFlowRunning: false,

    runPythonNode: async (nodeId: string) => {
      const target = get().nodesById[nodeId];
      if (!target || !nodeBehaviors[target.data.type].isRunnable) return;
      await runTargetNodes([nodeId]);
    },

    runAllPythonNodes: async () => {
      const runnableIds = get()
        .nodes.filter(n => nodeBehaviors[n.data.type].isRunnable)
        .map(n => n.id);
      if (runnableIds.length === 0) return;
      await runTargetNodes(runnableIds);
    },

    abortPythonExecution: () => {
      currentEpoch++;
      abortPythonRuntime();
      // Invalidate live outputRefs since workers were terminated
      const nodes = get().nodes.map(n =>
        n.data.isRunning || n.data.outputRef
          ? {
              ...n,
              data: {
                ...n.data,
                isRunning: false,
                outputRef: undefined,
              },
            }
          : n
      );
      const indexes = buildGraphIndexes(nodes, get().edges);
      set({ nodes, ...indexes, isFlowRunning: false });
    },

    restartPythonRuntime: async () => {
      currentEpoch++;
      clearPythonMemoCache();
      abortPythonRuntime();
      const nodes = get().nodes.map(n =>
        n.data.isRunning || n.data.outputRef || n.data.lastRunHash
          ? {
              ...n,
              data: {
                ...n.data,
                isRunning: false,
                outputRef: undefined,
                lastRunHash: undefined,
              },
            }
          : n
      );
      const indexes = buildGraphIndexes(nodes, get().edges);
      set({ nodes, ...indexes, isFlowRunning: false });
    },
  };
};

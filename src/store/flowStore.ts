import { create } from 'zustand';
import { RFState } from './types';
import { createInitialEdges, createInitialNodes } from './initialData';
import { loadPersistedFlow } from './persistence';
import { createHistoryController, createHistorySlice } from './slices/historySlice';
import { createUISlice } from './slices/uiSlice';
import { createLayoutSlice } from './slices/layoutSlice';
import { createExecutionSlice } from './slices/executionSlice';
import { createGraphSlice } from './slices/graphSlice';
import { createExplorerSlice } from './slices/explorerSlice';
import { prewarmPythonRuntime, subscribeRuntimeStatus } from '../runtime/pythonRuntime';
import { isImageValue } from './nodeUtils';

export type { NodeType, NodeData, RFState, SerializedFlow } from './types';

const persisted = loadPersistedFlow();
const initialGraph = persisted ?? {
  nodes: createInitialNodes(),
  edges: createInitialEdges(),
};

const historyController = createHistoryController();

export const useStore = create<RFState>()((...a) => ({
  ...createGraphSlice(initialGraph, historyController)(...a),
  ...createUISlice(...a),
  ...createLayoutSlice(historyController)(...a),
  ...createExecutionSlice(...a),
  ...createHistorySlice(historyController)(...a),
  ...createExplorerSlice(...a),
}));

// Sync worker runtime status into the store and schedule idle Pyodide pre-warm in browser sessions
if (typeof window !== 'undefined') {
  subscribeRuntimeStatus((status, message) => {
    const curr = useStore.getState();
    if (curr.runtimeStatus !== status || curr.runtimeMessage !== message) {
      useStore.setState({ runtimeStatus: status, runtimeMessage: message });
    }
  });

  const state = useStore.getState();
  const hasImageToPythonPath = state.edges.some(e => {
    const src = state.nodesById[e.source];
    const tgt = state.nodesById[e.target];
    return (
      src &&
      tgt &&
      tgt.data.type === 'python' &&
      (src.data.type === 'image' || isImageValue(src.data.text))
    );
  });
  const hasAnyPythonNode = state.nodes.some(n => n.data.type === 'python');
  if (hasAnyPythonNode) {
    prewarmPythonRuntime(hasImageToPythonPath);
  }
}

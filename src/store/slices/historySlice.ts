import { Edge, Node } from 'reactflow';
import { StateCreator } from 'zustand';
import { NodeData, RFState } from '../types';
import { buildGraphIndexes } from '../nodeOperations';
import { scheduleFlowAutosave } from '../persistence';

export type GraphSnapshot = {
  nodes: Node<NodeData>[];
  edges: Edge[];
};

const MAX_HISTORY = 50;

const cloneSnapshot = (nodes: Node<NodeData>[], edges: Edge[]): GraphSnapshot => ({
  nodes: nodes.map(n => ({
    ...n,
    position: { x: n.position.x, y: n.position.y },
    data: {
      ...n.data,
      inputValues: { ...n.data.inputValues },
      inputHandles: n.data.inputHandles.map(h => ({ ...h })),
      outputHandles: n.data.outputHandles.map(h => ({ ...h })),
      isRunning: false,
    },
  })),
  edges: edges.map(e => ({ ...e })),
});

export type HistoryController = {
  pushSnapshot: (nodes: Node<NodeData>[], edges: Edge[]) => void;
  beginBatch: (nodes: Node<NodeData>[], edges: Edge[]) => void;
  endBatch: () => void;
  clear: () => void;
  getFlags: () => { canUndo: boolean; canRedo: boolean };
  popUndo: (currentNodes: Node<NodeData>[], currentEdges: Edge[]) => GraphSnapshot | null;
  popRedo: (currentNodes: Node<NodeData>[], currentEdges: Edge[]) => GraphSnapshot | null;
};

export const createHistoryController = (): HistoryController => {
  let past: GraphSnapshot[] = [];
  let future: GraphSnapshot[] = [];
  let batchDepth = 0;
  let batchEntrySnapshot: GraphSnapshot | null = null;

  return {
    pushSnapshot: (nodes, edges) => {
      if (batchDepth > 0) return;
      past.push(cloneSnapshot(nodes, edges));
      if (past.length > MAX_HISTORY) past.shift();
      future = [];
    },
    beginBatch: (nodes, edges) => {
      if (batchDepth === 0) {
        batchEntrySnapshot = cloneSnapshot(nodes, edges);
      }
      batchDepth++;
    },
    endBatch: () => {
      if (batchDepth <= 0) return;
      batchDepth--;
      if (batchDepth === 0 && batchEntrySnapshot) {
        past.push(batchEntrySnapshot);
        if (past.length > MAX_HISTORY) past.shift();
        future = [];
        batchEntrySnapshot = null;
      }
    },
    clear: () => {
      past = [];
      future = [];
      batchDepth = 0;
      batchEntrySnapshot = null;
    },
    getFlags: () => ({
      canUndo: past.length > 0,
      canRedo: future.length > 0,
    }),
    popUndo: (currentNodes, currentEdges) => {
      const prev = past.pop();
      if (!prev) return null;
      future.push(cloneSnapshot(currentNodes, currentEdges));
      return prev;
    },
    popRedo: (currentNodes, currentEdges) => {
      const next = future.pop();
      if (!next) return null;
      past.push(cloneSnapshot(currentNodes, currentEdges));
      return next;
    },
  };
};

export type HistorySlice = Pick<
  RFState,
  'canUndo' | 'canRedo' | 'undo' | 'redo' | 'beginHistoryBatch' | 'endHistoryBatch'
>;

export const createHistorySlice = (
  history: HistoryController
): StateCreator<RFState, [], [], HistorySlice> => (set, get) => ({
  canUndo: false,
  canRedo: false,

  beginHistoryBatch: () => {
    history.beginBatch(get().nodes, get().edges);
  },

  endHistoryBatch: () => {
    history.endBatch();
    set(history.getFlags());
  },

  undo: () => {
    const snap = history.popUndo(get().nodes, get().edges);
    if (!snap) return;
    const indexes = buildGraphIndexes(snap.nodes, snap.edges);
    const selected =
      get().selectedNode && indexes.nodesById[get().selectedNode!] ? get().selectedNode : null;
    set({
      nodes: snap.nodes,
      edges: snap.edges,
      ...indexes,
      selectedNode: selected,
      ...history.getFlags(),
    });
    scheduleFlowAutosave(snap.nodes, snap.edges);
  },

  redo: () => {
    const snap = history.popRedo(get().nodes, get().edges);
    if (!snap) return;
    const indexes = buildGraphIndexes(snap.nodes, snap.edges);
    const selected =
      get().selectedNode && indexes.nodesById[get().selectedNode!] ? get().selectedNode : null;
    set({
      nodes: snap.nodes,
      edges: snap.edges,
      ...indexes,
      selectedNode: selected,
      ...history.getFlags(),
    });
    scheduleFlowAutosave(snap.nodes, snap.edges);
  },
});

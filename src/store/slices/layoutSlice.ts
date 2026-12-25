import { StateCreator } from 'zustand';
import { RFState } from '../types';
import { buildGraphIndexes, collectDownstream } from '../nodeOperations';
import { scheduleFlowAutosave } from '../persistence';
import { HistoryController } from './historySlice';

export type LayoutSlice = Pick<
  RFState,
  'pendingExpand' | 'preExpandLayout' | 'resizeNode' | 'toggleCollapse'
>;

export const createLayoutSlice = (
  history: HistoryController
): StateCreator<RFState, [], [], LayoutSlice> => {
  const expandTimers = new Map<string, ReturnType<typeof setTimeout>>();

  return (set, get) => ({
    pendingExpand: null,
    preExpandLayout: {},

    resizeNode: (nodeId: string, width: number, height: number) => {
      const current = get().nodesById[nodeId];
      if (!current) return;
      if (current.data.width === width && current.data.height === height) return;

      const updatedNode = {
        ...current,
        data: { ...current.data, width, height },
      };
      const nodes = get().nodes.map(n => (n.id === nodeId ? updatedNode : n));
      set({
        nodes,
        nodesById: { ...get().nodesById, [nodeId]: updatedNode },
      });
      scheduleFlowAutosave(nodes, get().edges);
    },

    toggleCollapse: (nodeId: string) => {
      const node = get().nodesById[nodeId];
      if (!node) return;

      history.pushSnapshot(get().nodes, get().edges);
      const existingTimer = expandTimers.get(nodeId);
      if (existingTimer) {
        clearTimeout(existingTimer);
        expandTimers.delete(nodeId);
      }

      const willCollapse = !node.data.isCollapsed;

      let nodes = get().nodes.map(n =>
        n.id === nodeId
          ? {
              ...n,
              data: {
                ...n.data,
                isCollapsed: willCollapse,
                showInputs: false,
                showOutput: false,
              },
            }
          : n
      );

      if (willCollapse) {
        const snapshot = get().preExpandLayout[nodeId];
        if (snapshot) {
          const children = new Set<string>();
          collectDownstream(get().edges, nodeId, children);
          nodes = nodes.map(n =>
            children.has(n.id) && snapshot[n.id]
              ? { ...n, position: { x: snapshot[n.id].x, y: snapshot[n.id].y } }
              : n
          );
          const rest = { ...get().preExpandLayout };
          delete rest[nodeId];
          const indexes = buildGraphIndexes(nodes, get().edges);
          set({
            nodes,
            ...indexes,
            preExpandLayout: rest,
            pendingExpand: null,
            ...history.getFlags(),
          });
          scheduleFlowAutosave(nodes, get().edges);
          return;
        }
        const indexes = buildGraphIndexes(nodes, get().edges);
        set({ nodes, ...indexes, ...history.getFlags() });
        scheduleFlowAutosave(nodes, get().edges);
        return;
      }

      const snapshot: Record<string, { x: number; y: number }> = {};
      get().nodes.forEach(n => {
        snapshot[n.id] = { x: n.position.x, y: n.position.y };
      });
      const indexes = buildGraphIndexes(nodes, get().edges);
      set({
        nodes,
        ...indexes,
        preExpandLayout: { ...get().preExpandLayout, [nodeId]: snapshot },
        pendingExpand: {
          id: nodeId,
          baseWidth: node.width ?? 440,
          baseHeight: node.height ?? 120,
        },
        ...history.getFlags(),
      });
      scheduleFlowAutosave(nodes, get().edges);

      const timer = setTimeout(() => {
        expandTimers.delete(nodeId);
        const pending = get().pendingExpand;
        if (pending && pending.id === nodeId) {
          set({ pendingExpand: null });
        }
      }, 350);
      expandTimers.set(nodeId, timer);
    },
  });
};

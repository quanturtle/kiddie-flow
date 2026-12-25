import { StateCreator } from 'zustand';
import { RFState } from '../types';

export type UISlice = Pick<RFState, 'selectedNode' | 'setSelectedNode'>;

export const createUISlice: StateCreator<RFState, [], [], UISlice> = set => ({
  selectedNode: null,
  setSelectedNode: (nodeId: string | null) => {
    set({ selectedNode: nodeId });
  },
});

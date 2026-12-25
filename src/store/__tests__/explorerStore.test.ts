import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../../store/flowStore';

describe('explorerSlice store integration', () => {
  beforeEach(() => {
    useStore.getState().setAppMode('playground');
  });

  it('loads the 180-node demo graph when switching to explorer mode and supports story/focus/stubs', () => {
    useStore.getState().setAppMode('explorer');
    const state = useStore.getState();
    expect(state.appMode).toBe('explorer');
    expect(state.graphDocument?.nodes.length).toBeGreaterThan(150);
    expect(state.explorerNodes.length).toBeGreaterThan(0);
    expect(state.activeStoryId).toBe('story:order-lineage');

    // Step through walkthrough
    state.goToStoryStep(2);
    expect(useStore.getState().activeStoryStepIndex).toBe(2);
    expect(useStore.getState().inspectedNodeId).toBe('stg:orders_items_clean');

    // Focus lineage & expand a stub if present
    useStore.getState().focusNodeLineage('bronze:orders_raw', { up: 1, down: 1 });
    expect(useStore.getState().lens.focusIds).toEqual(['bronze:orders_raw']);

    const stub = useStore.getState().projectedGraph?.nodes.find(n => n.kind === 'stub');
    if (stub) {
      useStore.getState().expandStub(stub.id);
      expect(useStore.getState().lens.pinnedNodeIds.length).toBeGreaterThan(0);
    }

    // Column lineage selection
    useStore.getState().setTracedColumn({ nodeId: 'stg:orders_items_clean', column: 'amount_usd' });
    expect(useStore.getState().tracedColumn?.column).toBe('amount_usd');

    // Send sample to Python playground
    useStore.getState().openSampleInPlayground('stg:orders_items_clean');
    expect(useStore.getState().appMode).toBe('playground');
  });
});

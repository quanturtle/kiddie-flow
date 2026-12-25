import { StateCreator } from 'zustand';
import { RFState } from '../types';
import {
  GraphDocument,
  GraphLensSpec,
  GraphPatch,
  InspectorTab,
  createDefaultLens,
} from '../../graph/types';
import { applyGraphPatch } from '../../graph/parser';
import {
  GraphIndex,
  buildGraphIndex,
  computeAutoLens,
  projectGraph,
} from '../../graph/graphIndex';
import { layoutProjectedGraph } from '../../graph/layout';
import { createDemoExplorerGraph } from '../../graph/demoPipeline';

export type ExplorerSlice = Pick<
  RFState,
  | 'appMode'
  | 'graphDocument'
  | 'graphIndex'
  | 'lens'
  | 'projectedGraph'
  | 'explorerNodes'
  | 'explorerEdges'
  | 'swimlanes'
  | 'inspectedNodeId'
  | 'inspectedEdgeId'
  | 'inspectedTab'
  | 'activeTraceId'
  | 'activeStoryId'
  | 'activeStoryStepIndex'
  | 'tracedColumn'
  | 'bridgeStatus'
  | 'cameraFocusRequest'
  | 'setAppMode'
  | 'loadGraphDocument'
  | 'applyGraphPatchToStore'
  | 'updateLens'
  | 'resetLens'
  | 'focusNodeLineage'
  | 'setPathBetween'
  | 'toggleGroupExpanded'
  | 'expandStub'
  | 'setInspectedNode'
  | 'setInspectedEdge'
  | 'setInspectedTab'
  | 'setActiveTrace'
  | 'setActiveStory'
  | 'goToStoryStep'
  | 'setTracedColumn'
  | 'setBridgeStatus'
  | 'loadDemoExplorerGraph'
  | 'openSampleInPlayground'
>;

export const createExplorerSlice: StateCreator<RFState, [], [], ExplorerSlice> = (set, get) => {
  let focusSeq = 0;

  const recomputeProjection = (index: GraphIndex | null, lens: GraphLensSpec) => {
    if (!index) {
      return {
        projectedGraph: null,
        explorerNodes: [],
        explorerEdges: [],
        swimlanes: [],
      };
    }
    const projectedGraph = projectGraph(index, lens);
    const layout = layoutProjectedGraph(projectedGraph, index);
    return {
      projectedGraph,
      explorerNodes: layout.nodes,
      explorerEdges: layout.edges,
      swimlanes: layout.swimlanes,
    };
  };

  return {
    appMode: 'playground',
    graphDocument: null,
    graphIndex: null,
    lens: createDefaultLens(),
    projectedGraph: null,
    explorerNodes: [],
    explorerEdges: [],
    swimlanes: [],
    inspectedNodeId: null,
    inspectedEdgeId: null,
    inspectedTab: 'diff',
    activeTraceId: null,
    activeStoryId: null,
    activeStoryStepIndex: 0,
    tracedColumn: null,
    bridgeStatus: 'disconnected',
    cameraFocusRequest: null,

    setAppMode: mode => {
      if (mode === 'explorer' && !get().graphDocument) {
        get().loadDemoExplorerGraph();
        return;
      }
      set({ appMode: mode });
    },

    loadGraphDocument: (doc: GraphDocument, options) => {
      const index = buildGraphIndex(doc);
      const lens = computeAutoLens(index);
      const projection = recomputeProjection(index, lens);
      const defaultTrace = doc.traces[0]?.id ?? null;
      const defaultStory = doc.stories[0]?.id ?? null;

      set({
        ...(options?.switchToExplorer !== false ? { appMode: 'explorer' as const } : {}),
        graphDocument: doc,
        graphIndex: index,
        lens,
        ...projection,
        inspectedNodeId: null,
        inspectedEdgeId: null,
        inspectedTab: 'diff',
        activeTraceId: defaultTrace,
        activeStoryId: defaultStory,
        activeStoryStepIndex: 0,
        tracedColumn: null,
        cameraFocusRequest: { nodeIds: [], seq: ++focusSeq },
      });

      if (defaultStory) {
        get().goToStoryStep(0);
      }
    },

    applyGraphPatchToStore: (patch: GraphPatch) => {
      const currentDoc = get().graphDocument;
      if (!currentDoc) return;
      const nextDoc = applyGraphPatch(currentDoc, patch);
      const index = buildGraphIndex(nextDoc);
      const nextLens = patch.lens ? { ...get().lens, ...patch.lens } : get().lens;
      const projection = recomputeProjection(index, nextLens);

      set({
        graphDocument: nextDoc,
        graphIndex: index,
        lens: nextLens,
        ...projection,
        ...(patch.activeTraceId !== undefined ? { activeTraceId: patch.activeTraceId } : {}),
        ...(patch.activeStoryId !== undefined ? { activeStoryId: patch.activeStoryId } : {}),
        ...(patch.activeStoryStepIndex !== undefined
          ? { activeStoryStepIndex: patch.activeStoryStepIndex }
          : {}),
      });
    },

    updateLens: partial => {
      const nextLens: GraphLensSpec = { ...get().lens, ...partial };
      const projection = recomputeProjection(get().graphIndex, nextLens);
      set({ lens: nextLens, ...projection });
    },

    resetLens: () => {
      const index = get().graphIndex;
      const nextLens = index ? computeAutoLens(index) : createDefaultLens();
      const projection = recomputeProjection(index, nextLens);
      set({
        lens: nextLens,
        ...projection,
        tracedColumn: null,
        cameraFocusRequest: { nodeIds: [], seq: ++focusSeq },
      });
    },

    focusNodeLineage: (nodeId, hops) => {
      const curr = get().lens;
      const nextLens: GraphLensSpec = {
        ...curr,
        aggregateBy: 'none',
        focusIds: [nodeId],
        pathBetween: null,
        upstreamHops: hops?.up ?? Math.max(curr.upstreamHops, 2),
        downstreamHops: hops?.down ?? Math.max(curr.downstreamHops, 2),
      };
      const projection = recomputeProjection(get().graphIndex, nextLens);
      set({
        lens: nextLens,
        ...projection,
        inspectedNodeId: nodeId,
        inspectedEdgeId: null,
        cameraFocusRequest: { nodeIds: [nodeId], seq: ++focusSeq },
      });
    },

    setPathBetween: (fromId, toId) => {
      const curr = get().lens;
      const nextLens: GraphLensSpec = {
        ...curr,
        aggregateBy: 'none',
        pathBetween: { from: fromId, to: toId },
      };
      const projection = recomputeProjection(get().graphIndex, nextLens);
      set({
        lens: nextLens,
        ...projection,
        cameraFocusRequest: { nodeIds: [fromId, toId], seq: ++focusSeq },
      });
    },

    toggleGroupExpanded: groupOrLayerId => {
      const curr = get().lens;
      const exists = curr.expandedGroups.includes(groupOrLayerId);
      const expandedGroups = exists
        ? curr.expandedGroups.filter(id => id !== groupOrLayerId)
        : [...curr.expandedGroups, groupOrLayerId];
      const nextLens: GraphLensSpec = { ...curr, expandedGroups };
      const projection = recomputeProjection(get().graphIndex, nextLens);
      set({ lens: nextLens, ...projection });
    },

    expandStub: stubId => {
      const projected = get().projectedGraph;
      if (!projected) return;
      const stub = projected.nodes.find(n => n.id === stubId);
      if (!stub || stub.kind !== 'stub') return;

      const curr = get().lens;
      const pinned = new Set(curr.pinnedNodeIds);
      for (const hid of stub.hiddenIds) {
        pinned.add(hid);
      }
      const nextLens: GraphLensSpec = {
        ...curr,
        pinnedNodeIds: Array.from(pinned),
      };
      const projection = recomputeProjection(get().graphIndex, nextLens);
      set({
        lens: nextLens,
        ...projection,
        cameraFocusRequest: { nodeIds: [stub.anchorId, ...stub.hiddenIds.slice(0, 6)], seq: ++focusSeq },
      });
    },

    setInspectedNode: nodeId => {
      set({ inspectedNodeId: nodeId, inspectedEdgeId: null });
    },

    setInspectedEdge: edgeId => {
      set({ inspectedEdgeId: edgeId, inspectedNodeId: null });
    },

    setInspectedTab: (tab: InspectorTab) => {
      set({ inspectedTab: tab });
    },

    setActiveTrace: traceId => {
      set({ activeTraceId: traceId });
    },

    setActiveStory: (storyId, stepIndex = 0) => {
      set({ activeStoryId: storyId, activeStoryStepIndex: stepIndex });
      if (storyId) {
        get().goToStoryStep(stepIndex);
      }
    },

    goToStoryStep: stepIndex => {
      const doc = get().graphDocument;
      const storyId = get().activeStoryId;
      if (!doc || !storyId) return;
      const story = doc.stories.find(s => s.id === storyId);
      if (!story || story.steps.length === 0) return;

      const clamped = Math.max(0, Math.min(stepIndex, story.steps.length - 1));
      const step = story.steps[clamped];

      let nextLens = get().lens;
      if (step.lens) {
        nextLens = { ...nextLens, ...step.lens };
      }

      const projection = recomputeProjection(get().graphIndex, nextLens);
      set({
        activeStoryStepIndex: clamped,
        lens: nextLens,
        ...projection,
        ...(step.traceId ? { activeTraceId: step.traceId } : {}),
        ...(step.inspectNodeId !== undefined
          ? { inspectedNodeId: step.inspectNodeId, inspectedEdgeId: null }
          : {}),
        ...(step.inspectTab ? { inspectedTab: step.inspectTab } : {}),
        cameraFocusRequest: { nodeIds: step.focusNodeIds, seq: ++focusSeq },
      });
    },

    setTracedColumn: traced => {
      set({ tracedColumn: traced });
    },

    setBridgeStatus: status => {
      set({ bridgeStatus: status });
    },

    loadDemoExplorerGraph: () => {
      get().loadGraphDocument(createDemoExplorerGraph(), { switchToExplorer: true });
    },

    openSampleInPlayground: nodeId => {
      const index = get().graphIndex;
      const node = index?.nodeById.get(nodeId);
      if (!node) return;

      const sampleText =
        node.sampleIn?.raw ??
        (node.sampleIn?.rows ? JSON.stringify(node.sampleIn.rows, null, 2) : undefined) ??
        node.sampleOut?.raw ??
        (node.sampleOut?.rows ? JSON.stringify(node.sampleOut.rows, null, 2) : '');

      const srcId = get().addNode('source', { x: 80, y: 120 });
      get().updateNodeConfig(srcId, { title: `${node.label} (Sample)` });
      if (sampleText) {
        get().updateNodeData(srcId, sampleText);
      }

      const pyId = get().addNode('python', { x: 520, y: 120 });
      const fnName = node.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'transform';
      const defaultCode =
        node.transform?.language === 'python' && node.transform.code
          ? node.transform.code
          : `import json\n\ndef ${fnName}(raw_input):\n    # Adapted from ${node.label}\n    try:\n        data = json.loads(raw_input)\n        return json.dumps(data, indent=2)\n    except Exception:\n        return raw_input`;

      get().updateNodeConfig(pyId, { title: fnName });
      get().updateNodeData(pyId, defaultCode);
      get().onConnect({
        source: srcId,
        target: pyId,
        sourceHandle: 'output1',
        targetHandle: 'input1',
      });
      set({ appMode: 'playground', selectedNode: pyId });
    },
  };
};

import { useCallback, useEffect } from 'react';
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  EdgeMouseHandler,
  MiniMap,
  Node,
  NodeMouseHandler,
  NodeTypes,
  Panel,
  useReactFlow,
} from 'reactflow';
import { useStore } from '../../store/flowStore';
import { ProjectedNode } from '../../graph/graphIndex';
import { CANVAS_BG, CANVAS_DOT } from '../../theme/nodeTheme';
import { ExplorerNode } from './ExplorerNode';
import { GroupSuperNode } from './GroupSuperNode';
import { StubNode } from './StubNode';
import { ExplorerToolbar } from './ExplorerToolbar';
import { TransformInspector } from './TransformInspector';
import { StoryRail } from './StoryRail';
import { KIND_STYLE } from './explorerStyle';

const explorerNodeTypes: NodeTypes = {
  explorerNode: ExplorerNode,
  groupSuperNode: GroupSuperNode,
  stubNode: StubNode,
};

const minimapColor = (node: Node<ProjectedNode>): string => {
  const data = node.data;
  if (!data) return '#e4e4e7';
  if (data.kind === 'supernode') return data.color ?? '#fde68a';
  if (data.kind === 'stub') return '#ffffff';
  return KIND_STYLE[data.spec.kind]?.minimap ?? '#e4e4e7';
};

export function ExplorerCanvas() {
  const explorerNodes = useStore(s => s.explorerNodes);
  const explorerEdges = useStore(s => s.explorerEdges);
  const cameraFocusRequest = useStore(s => s.cameraFocusRequest);
  const inspectedNodeId = useStore(s => s.inspectedNodeId);
  const inspectedEdgeId = useStore(s => s.inspectedEdgeId);
  const aggregateBy = useStore(s => s.lens.aggregateBy);

  const setInspectedNode = useStore(s => s.setInspectedNode);
  const setInspectedEdge = useStore(s => s.setInspectedEdge);
  const focusNodeLineage = useStore(s => s.focusNodeLineage);
  const toggleGroupExpanded = useStore(s => s.toggleGroupExpanded);
  const updateLens = useStore(s => s.updateLens);

  const { fitView } = useReactFlow();
  const hasInspector = Boolean(inspectedNodeId || inspectedEdgeId);

  useEffect(() => {
    if (!cameraFocusRequest) return;
    const timer = setTimeout(() => {
      if (cameraFocusRequest.nodeIds.length > 0) {
        fitView({
          nodes: cameraFocusRequest.nodeIds.map(id => ({ id })),
          padding: 0.32,
          duration: 350,
          maxZoom: 1.15,
        });
      } else {
        fitView({ padding: 0.2, duration: 350, maxZoom: 1.1 });
      }
    }, 40);
    return () => clearTimeout(timer);
  }, [cameraFocusRequest, fitView]);

  const handleNodeClick: NodeMouseHandler = useCallback(
    (_, node) => {
      const pn = node.data as ProjectedNode | undefined;
      if (!pn) return;
      if (pn.kind === 'node') {
        setInspectedNode(pn.id);
      }
    },
    [setInspectedNode]
  );

  const handleNodeDoubleClick: NodeMouseHandler = useCallback(
    (_, node) => {
      const pn = node.data as ProjectedNode | undefined;
      if (!pn) return;
      if (pn.kind === 'node') {
        focusNodeLineage(pn.id);
      } else if (pn.kind === 'supernode') {
        if (aggregateBy === 'layer') {
          updateLens({ aggregateBy: 'group', layers: [pn.targetId] });
        } else {
          toggleGroupExpanded(pn.targetId);
        }
      }
    },
    [aggregateBy, focusNodeLineage, toggleGroupExpanded, updateLens]
  );

  const handleEdgeClick: EdgeMouseHandler = useCallback(
    (_, edge) => {
      setInspectedEdge(edge.id);
    },
    [setInspectedEdge]
  );

  const handlePaneClick = useCallback(() => {
    setInspectedNode(null);
    setInspectedEdge(null);
  }, [setInspectedEdge, setInspectedNode]);

  return (
    <div className="w-screen h-screen" style={{ backgroundColor: CANVAS_BG }}>
      <ReactFlow
        nodes={explorerNodes}
        edges={explorerEdges}
        nodeTypes={explorerNodeTypes}
        onNodeClick={handleNodeClick}
        onNodeDoubleClick={handleNodeDoubleClick}
        onEdgeClick={handleEdgeClick}
        onPaneClick={handlePaneClick}
        onlyRenderVisibleElements
        nodesDraggable={false}
        nodesConnectable={false}
        fitView
        minZoom={0.12}
        maxZoom={2}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={2} color={CANVAS_DOT} />
        <Controls className="kf-controls" />

        <Panel position="top-left">
          <ExplorerToolbar />
        </Panel>

        <Panel
          position="bottom-right"
          className={`flex flex-col items-end gap-3 transition-all ${
            hasInspector ? 'mr-[470px]' : ''
          }`}
        >
          <MiniMap
            nodeColor={minimapColor}
            nodeStrokeColor="#000000"
            nodeStrokeWidth={2}
            maskColor="rgba(245, 245, 244, 0.72)"
            pannable
            zoomable
            className="kf-minimap !static !m-0"
          />
        </Panel>
      </ReactFlow>

      <TransformInspector />
      <StoryRail />
    </div>
  );
}

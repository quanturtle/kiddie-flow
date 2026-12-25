import { useCallback, useEffect } from 'react';
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Node,
  NodeTypes,
  NodeMouseHandler,
  Panel,
  ReactFlowProvider,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { HelpCircle, Github } from 'lucide-react';
import { Toaster, toast } from 'sonner';

import { FlowNode } from './components/FlowNode';
import { Sidebar } from './components/Sidebar';
import { AddNodeMenu } from './components/AddNodeMenu';
import { TopToolbar } from './components/TopToolbar';
import { ExplorerCanvas } from './components/explorer/ExplorerCanvas';
import { startAgentBridge, pushSelectionToBridge } from './runtime/agentBridgeClient';
import { useStore, NodeData } from './store/flowStore';
import { nodeSpecs } from './registry/nodeSpecs';
import { CANVAS_BG, CANVAS_DOT, SOFT_SHADOW } from './theme/nodeTheme';

const nodeTypes: NodeTypes = {
  flowNode: FlowNode,
};

const defaultViewport = { x: 400, y: 175, zoom: 0.85 };
const defaultEdgeOptions = { style: { stroke: '#000000', strokeWidth: 2.5 } };

const minimapNodeColor = (node: Node<NodeData>): string =>
  nodeSpecs[node.data?.type]?.style.minimapColor ?? '#e4e4e7';

function Flow() {
  // Atomic store selectors so <Flow> never re-renders on unrelated slice updates
  const nodes = useStore(state => state.nodes);
  const edges = useStore(state => state.edges);
  const onNodesChange = useStore(state => state.onNodesChange);
  const onEdgesChange = useStore(state => state.onEdgesChange);
  const onConnect = useStore(state => state.onConnect);
  const isValidConnection = useStore(state => state.isValidConnection);
  const setSelectedNode = useStore(state => state.setSelectedNode);
  const hasSelectedNode = useStore(state => state.selectedNode !== null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);

      // Cmd/Ctrl + Enter runs the active Python node (or all Python nodes)
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        const state = useStore.getState();
        const sel = state.selectedNode ? state.nodesById[state.selectedNode] : undefined;
        if (sel && sel.data.type === 'python') {
          void state.runPythonNode(sel.id);
        } else {
          void state.runAllPythonNodes();
        }
        return;
      }

      if (isEditable) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          useStore.getState().redo();
        } else {
          useStore.getState().undo();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        useStore.getState().redo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleNodeClick: NodeMouseHandler = useCallback(
    (_, node) => {
      if (useStore.getState().selectedNode !== null) {
        setSelectedNode(node.id);
      }
    },
    [setSelectedNode]
  );

  const handleNodeDoubleClick: NodeMouseHandler = useCallback(
    (_, node) => {
      setSelectedNode(node.id);
    },
    [setSelectedNode]
  );

  const handlePaneClick = useCallback(() => {
    setSelectedNode(null);
  }, [setSelectedNode]);

  const handleHelpClick = useCallback(() => {
    toast('Welcome to Kiddie Flow!', {
      description:
        'Click the gear icon (or double-click a node) to configure it. Press ⌘/Ctrl+Enter to run Python pipelines, and ⌘/Ctrl+Z to undo.',
      position: 'bottom-center',
    });
  }, []);

  return (
    <div className="w-screen h-screen" style={{ backgroundColor: CANVAS_BG }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        onNodeClick={handleNodeClick}
        onNodeDoubleClick={handleNodeDoubleClick}
        onPaneClick={handlePaneClick}
        nodeTypes={nodeTypes}
        defaultViewport={defaultViewport}
        defaultEdgeOptions={defaultEdgeOptions}
        onlyRenderVisibleElements
        fitView
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={2} color={CANVAS_DOT} />
        <Controls className="kf-controls" />

        <Panel position="top-left" className="flex flex-wrap items-center gap-2">
          <AddNodeMenu />
          <TopToolbar />
        </Panel>

        <Panel
          position="top-right"
          className={`flex gap-2 transition-all ${hasSelectedNode ? 'mr-80' : ''}`}
        >
          <a
            href="https://github.com/quanturtle/kiddie-flow"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="View on GitHub"
            className={`p-2 bg-white border-2 border-black rounded-lg hover:bg-gray-100 transition-colors ${SOFT_SHADOW} inline-flex items-center justify-center`}
            title="View on GitHub"
          >
            <Github className="w-5 h-5" />
          </a>
        </Panel>

        <Panel
          position="bottom-right"
          className={`flex flex-col items-end gap-3 transition-all ${
            hasSelectedNode ? 'mr-80' : ''
          }`}
        >
          <MiniMap
            nodeColor={minimapNodeColor}
            nodeStrokeColor="#000000"
            nodeStrokeWidth={2}
            maskColor="rgba(245, 245, 244, 0.72)"
            pannable
            zoomable
            className="kf-minimap !static !m-0"
          />
          <button
            type="button"
            onClick={handleHelpClick}
            aria-label="Help"
            className={`p-2 bg-white border-2 border-black rounded-lg hover:bg-gray-100 transition-colors ${SOFT_SHADOW}`}
            title="Help"
          >
            <HelpCircle className="w-5 h-5" />
          </button>
        </Panel>
      </ReactFlow>
      <Sidebar />
      <Toaster />
    </div>
  );
}

function App() {
  const appMode = useStore(state => state.appMode);

  useEffect(() => {
    const stopBridge = startAgentBridge();
    const unsub = useStore.subscribe(state => {
      pushSelectionToBridge({
        appMode: state.appMode,
        graphTitle: state.graphDocument?.meta.title,
        selectedNodeId: state.appMode === 'explorer' ? state.inspectedNodeId : state.selectedNode,
        selectedEdgeId: state.appMode === 'explorer' ? state.inspectedEdgeId : null,
        inspectedTab: state.inspectedTab,
        tracedColumn: state.tracedColumn,
        activeTraceId: state.activeTraceId,
        activeStoryId: state.activeStoryId,
        activeStoryStepIndex: state.activeStoryStepIndex,
        lens: state.lens,
        visibleNodeCount: state.projectedGraph?.visibleNodes ?? state.nodes.length,
        totalNodeCount: state.projectedGraph?.totalNodes ?? state.nodes.length,
      });
    });
    return () => {
      unsub();
      stopBridge();
    };
  }, []);

  return (
    <ReactFlowProvider>
      {appMode === 'explorer' ? <ExplorerCanvas /> : <Flow />}
    </ReactFlowProvider>
  );
}

export default App;

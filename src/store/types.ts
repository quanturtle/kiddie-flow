import {
  Connection,
  Node,
  Edge,
  OnNodesChange,
  OnEdgesChange,
  OnConnect,
} from 'reactflow';
import type {
  GraphDocument,
  GraphLensSpec,
  GraphPatch,
  InspectorTab,
} from '../graph/types';
import type { GraphIndex, ProjectedEdge, ProjectedGraph, ProjectedNode } from '../graph/graphIndex';
import type { SwimlaneInfo } from '../graph/layout';

export type NodeType =
  | 'text'
  | 'image'
  | 'voice'
  | 'javascript'
  | 'python'
  | 'result'
  | 'source'
  | 'preview';

export type HandleConfig = {
  id: string;
  label: string;
};

export type NodeData = {
  title: string;
  description: string;
  text: string;
  createdAt: string;
  type: NodeType;
  inputs: number;
  outputs: number;
  inputValues: Record<string, string>;
  inputHandles: Array<HandleConfig>;
  outputHandles: Array<HandleConfig>;
  showInputs?: boolean;
  showOutput?: boolean;
  isCollapsed?: boolean;
  // explicit box size once the user has dragged the resize corner; unset means size-to-content
  width?: number;
  height?: number;
  // execution & memoization state for runnable nodes (python)
  computedOutput?: string;
  outputRef?: string;
  lastRunHash?: string;
  isRunning?: boolean;
  runError?: string;
};

export type RuntimeStatus = 'idle' | 'warming' | 'loading' | 'ready' | 'error';

export type SerializedFlow = {
  version: 1;
  nodes: Node<NodeData>[];
  edges: Edge[];
};

export type RFState = {
  // Core graph state + O(1) lookup indexes
  nodes: Node<NodeData>[];
  edges: Edge[];
  nodesById: Record<string, Node<NodeData>>;
  incomingCountById: Record<string, number>;
  outgoingCountById: Record<string, number>;

  // UI selection state
  selectedNode: string | null;

  // Layout expansion state
  pendingExpand: { id: string; baseWidth: number; baseHeight: number } | null;
  preExpandLayout: Record<string, Record<string, { x: number; y: number }>>;

  // Python runtime & execution state
  runtimeStatus: RuntimeStatus;
  runtimeMessage: string | null;
  isFlowRunning: boolean;

  // Undo / Redo state
  canUndo: boolean;
  canRedo: boolean;

  // Graph actions
  onNodesChange: OnNodesChange;
  onEdgesChange: OnEdgesChange;
  onConnect: OnConnect;
  isValidConnection: (connection: Connection) => boolean;
  updateNodeData: (nodeId: string, text: string) => void;
  updateNodeConfig: (nodeId: string, config: Partial<NodeData>) => void;
  updateHandleLabel: (nodeId: string, handleId: string, newLabel: string, isInput: boolean) => void;
  removeLastInput: (nodeId: string) => void;
  addNode: (type: NodeType, position?: { x: number; y: number }) => string;
  deleteNode: (nodeId: string) => void;

  // UI actions
  setSelectedNode: (nodeId: string | null) => void;

  // Layout actions
  resizeNode: (nodeId: string, width: number, height: number) => void;
  toggleCollapse: (nodeId: string) => void;

  // Execution actions
  runPythonNode: (nodeId: string) => Promise<void>;
  runAllPythonNodes: () => Promise<void>;
  abortPythonExecution: () => void;
  restartPythonRuntime: () => Promise<void>;

  // Persistence & History actions
  undo: () => void;
  redo: () => void;
  beginHistoryBatch: () => void;
  endHistoryBatch: () => void;
  exportFlow: () => Promise<SerializedFlow>;
  importFlow: (flow: SerializedFlow) => void;
  resetDemo: () => void;

  // Explorer mode state & actions
  appMode: 'playground' | 'explorer';
  graphDocument: GraphDocument | null;
  graphIndex: GraphIndex | null;
  lens: GraphLensSpec;
  projectedGraph: ProjectedGraph | null;
  explorerNodes: Node<ProjectedNode>[];
  explorerEdges: Edge<ProjectedEdge>[];
  swimlanes: SwimlaneInfo[];
  inspectedNodeId: string | null;
  inspectedEdgeId: string | null;
  inspectedTab: InspectorTab;
  activeTraceId: string | null;
  activeStoryId: string | null;
  activeStoryStepIndex: number;
  tracedColumn: { nodeId: string; column: string } | null;
  bridgeStatus: 'disconnected' | 'connected' | 'offline';
  cameraFocusRequest: { nodeIds: string[]; seq: number } | null;

  setAppMode: (mode: 'playground' | 'explorer') => void;
  loadGraphDocument: (doc: GraphDocument, options?: { switchToExplorer?: boolean }) => void;
  applyGraphPatchToStore: (patch: GraphPatch) => void;
  updateLens: (partial: Partial<GraphLensSpec>) => void;
  resetLens: () => void;
  focusNodeLineage: (nodeId: string, hops?: { up?: number; down?: number }) => void;
  setPathBetween: (fromId: string, toId: string) => void;
  toggleGroupExpanded: (groupOrLayerId: string) => void;
  expandStub: (stubId: string) => void;
  setInspectedNode: (nodeId: string | null) => void;
  setInspectedEdge: (edgeId: string | null) => void;
  setInspectedTab: (tab: InspectorTab) => void;
  setActiveTrace: (traceId: string | null) => void;
  setActiveStory: (storyId: string | null, stepIndex?: number) => void;
  goToStoryStep: (stepIndex: number) => void;
  setTracedColumn: (traced: { nodeId: string; column: string } | null) => void;
  setBridgeStatus: (status: 'disconnected' | 'connected' | 'offline') => void;
  loadDemoExplorerGraph: () => void;
  openSampleInPlayground: (nodeId: string) => void;
};

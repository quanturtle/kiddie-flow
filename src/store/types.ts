import {
  Connection,
  Node,
  Edge,
  OnNodesChange,
  OnEdgesChange,
  OnConnect,
} from 'reactflow';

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
};

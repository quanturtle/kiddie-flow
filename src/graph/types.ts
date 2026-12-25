import { SerializedFlow } from '../store/types';

export const KF_GRAPH_FORMAT = 'kf-graph/v1' as const;
export type KfGraphFormat = typeof KF_GRAPH_FORMAT;

export type GraphNodeKind = 'source' | 'dataset' | 'transform' | 'hub' | 'sink' | 'note';
export type GraphEdgeKind = 'data' | 'explode' | 'control' | 'metadata' | 'lookup';
export type InspectorTab = 'diff' | 'code' | 'schema' | 'sample';
export type AggregationMode = 'none' | 'group' | 'layer';

export type GraphMeta = {
  title: string;
  description?: string;
  generatedBy?: string;
  generatedAt?: string;
  defaultLens?: Partial<GraphLensSpec>;
};

export type GraphLayer = {
  id: string;
  label: string;
  order: number;
  color?: string;
  description?: string;
};

export type GraphGroup = {
  id: string;
  label: string;
  parentId?: string;
  layer?: string;
  kind?: string;
  description?: string;
  color?: string;
};

export type ColumnSchema = {
  name: string;
  type: string;
  nullable?: boolean;
  key?: 'pk' | 'fk' | 'partition' | 'cluster';
  description?: string;
  from?: string[];
};

export type SchemaDelta = {
  added?: string[];
  removed?: string[];
  renamed?: Array<{ from: string; to: string }>;
  modified?: Array<{ column: string; change: string }>;
};

export type TransformSpec = {
  language?: 'sql' | 'rust' | 'python' | 'jinja' | 'js' | 'text';
  operations?: string[];
  code?: string;
  schemaDelta?: SchemaDelta;
};

export type DataSample = {
  format: 'table' | 'json' | 'xml' | 'text';
  columns?: string[];
  rows?: Array<Record<string, unknown>>;
  raw?: string;
  totalRows?: number;
  caption?: string;
};

export type NodeSourceRef = {
  repo?: string;
  path: string;
  line?: number;
  symbol?: string;
};

export type GraphNodeSpec = {
  id: string;
  label: string;
  kind: GraphNodeKind;
  layer?: string;
  group?: string;
  subtype?: string;
  description?: string;
  metrics?: Record<string, string | number | boolean>;
  tags?: string[];
  sourceRef?: NodeSourceRef;
  schema?: ColumnSchema[];
  transform?: TransformSpec;
  sampleIn?: DataSample;
  sampleOut?: DataSample;
  position?: { x: number; y: number };
};

export type GraphEdgeColumnMap = {
  from: string;
  to: string;
  expr?: string;
};

export type GraphEdgeSpec = {
  id?: string;
  source: string;
  target: string;
  kind?: GraphEdgeKind;
  label?: string;
  columnMap?: GraphEdgeColumnMap[];
  metrics?: Record<string, string | number>;
};

export type FieldDiff = {
  field: string;
  status: 'added' | 'removed' | 'changed' | 'unchanged';
  before?: unknown;
  after?: unknown;
  reason?: string;
};

export type TraceStepSnapshot = {
  nodeId: string;
  summary?: string;
  before?: DataSample;
  after?: DataSample;
  fieldDiffs?: FieldDiff[];
  rowsIn?: number;
  rowsOut?: number;
  status?: 'ok' | 'filtered' | 'exploded' | 'merged' | 'error';
};

export type SpecimenTrace = {
  id: string;
  label: string;
  description?: string;
  entityKey?: string;
  steps: TraceStepSnapshot[];
};

export type StoryStep = {
  id: string;
  title: string;
  narrative: string;
  focusNodeIds: string[];
  highlightEdgeIds?: string[];
  inspectNodeId?: string;
  inspectTab?: InspectorTab;
  traceId?: string;
  lens?: Partial<GraphLensSpec>;
};

export type WalkthroughStory = {
  id: string;
  title: string;
  description?: string;
  steps: StoryStep[];
};

export type GraphLensSpec = {
  aggregateBy: AggregationMode;
  focusIds: string[];
  upstreamHops: number;
  downstreamHops: number;
  pathBetween?: { from: string; to: string } | null;
  hideHubs: boolean;
  hideEdgeKinds: GraphEdgeKind[];
  search: string;
  layers: string[];
  groups: string[];
  kinds: GraphNodeKind[];
  expandedGroups: string[];
  pinnedNodeIds: string[];
  maxVisibleNodes: number;
};

export type GraphDocument = {
  format: KfGraphFormat;
  meta: GraphMeta;
  layers: GraphLayer[];
  groups: GraphGroup[];
  nodes: GraphNodeSpec[];
  edges: GraphEdgeSpec[];
  traces: SpecimenTrace[];
  stories: WalkthroughStory[];
};

export type GraphPatch = {
  meta?: Partial<GraphMeta>;
  upsertLayers?: GraphLayer[];
  upsertGroups?: GraphGroup[];
  upsertNodes?: GraphNodeSpec[];
  removeNodeIds?: string[];
  upsertEdges?: GraphEdgeSpec[];
  removeEdgeIds?: string[];
  upsertTraces?: SpecimenTrace[];
  upsertStories?: WalkthroughStory[];
  lens?: Partial<GraphLensSpec>;
  activeTraceId?: string | null;
  activeStoryId?: string | null;
  activeStoryStepIndex?: number;
};

export type AgentSelectionState = {
  appMode: 'playground' | 'explorer';
  graphTitle?: string;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  inspectedTab: InspectorTab;
  tracedColumn: { nodeId: string; column: string } | null;
  activeTraceId: string | null;
  activeStoryId: string | null;
  activeStoryStepIndex: number;
  lens: GraphLensSpec;
  visibleNodeCount: number;
  totalNodeCount: number;
};

export type ParseGraphResult =
  | { ok: true; kind: 'kf-graph'; document: GraphDocument; warnings: string[] }
  | { ok: true; kind: 'legacy-flow'; flow: SerializedFlow }
  | { ok: false; errors: string[] };

export const createDefaultLens = (overrides?: Partial<GraphLensSpec>): GraphLensSpec => ({
  aggregateBy: overrides?.aggregateBy ?? 'none',
  focusIds: overrides?.focusIds ? [...overrides.focusIds] : [],
  upstreamHops: overrides?.upstreamHops ?? 2,
  downstreamHops: overrides?.downstreamHops ?? 2,
  pathBetween: overrides?.pathBetween ?? null,
  hideHubs: overrides?.hideHubs ?? true,
  hideEdgeKinds: overrides?.hideEdgeKinds ? [...overrides.hideEdgeKinds] : ['metadata', 'control'],
  search: overrides?.search ?? '',
  layers: overrides?.layers ? [...overrides.layers] : [],
  groups: overrides?.groups ? [...overrides.groups] : [],
  kinds: overrides?.kinds ? [...overrides.kinds] : [],
  expandedGroups: overrides?.expandedGroups ? [...overrides.expandedGroups] : [],
  pinnedNodeIds: overrides?.pinnedNodeIds ? [...overrides.pinnedNodeIds] : [],
  maxVisibleNodes: overrides?.maxVisibleNodes ?? 140,
});

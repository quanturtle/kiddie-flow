import { SerializedFlow } from '../store/types';
import {
  GraphDocument,
  GraphEdgeKind,
  GraphEdgeSpec,
  GraphGroup,
  GraphLayer,
  GraphMeta,
  GraphNodeKind,
  GraphNodeSpec,
  GraphPatch,
  KF_GRAPH_FORMAT,
  ParseGraphResult,
  SpecimenTrace,
  WalkthroughStory,
} from './types';

const VALID_NODE_KINDS = new Set<GraphNodeKind>([
  'source',
  'dataset',
  'transform',
  'hub',
  'sink',
  'note',
]);

const VALID_EDGE_KINDS = new Set<GraphEdgeKind>([
  'data',
  'explode',
  'control',
  'metadata',
  'lookup',
]);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const asString = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : undefined;

const makeDeterministicEdgeId = (edge: GraphEdgeSpec, index: number): string =>
  `${edge.source}->${edge.target}:${edge.kind ?? 'data'}:${index}`;

const normalizeDocument = (
  raw: {
    meta?: Partial<GraphMeta>;
    layers?: GraphLayer[];
    groups?: GraphGroup[];
    nodes?: GraphNodeSpec[];
    edges?: GraphEdgeSpec[];
    traces?: SpecimenTrace[];
    stories?: WalkthroughStory[];
  },
  warnings: string[]
): GraphDocument => {
  const layers = [...(raw.layers ?? [])];
  const groups = [...(raw.groups ?? [])];
  const nodes = [...(raw.nodes ?? [])];
  const rawEdges = [...(raw.edges ?? [])];
  const traces = [...(raw.traces ?? [])];
  const stories = [...(raw.stories ?? [])];

  const layerById = new Map<string, GraphLayer>();
  for (const layer of layers) {
    if (layer?.id && !layerById.has(layer.id)) {
      layerById.set(layer.id, layer);
    }
  }

  const groupById = new Map<string, GraphGroup>();
  for (const group of groups) {
    if (group?.id && !groupById.has(group.id)) {
      groupById.set(group.id, group);
    }
  }

  const nodeById = new Map<string, GraphNodeSpec>();
  for (const node of nodes) {
    if (!node?.id) continue;
    const kind: GraphNodeKind = VALID_NODE_KINDS.has(node.kind) ? node.kind : 'dataset';
    if (kind !== node.kind) {
      warnings.push(`Node "${node.id}" had unknown kind "${String(node.kind)}", defaulted to "dataset".`);
    }
    const normalizedNode: GraphNodeSpec = {
      ...node,
      label: node.label || node.id,
      kind,
    };
    nodeById.set(normalizedNode.id, normalizedNode);

    if (normalizedNode.layer && !layerById.has(normalizedNode.layer)) {
      const synthLayer: GraphLayer = {
        id: normalizedNode.layer,
        label: normalizedNode.layer,
        order: layerById.size,
      };
      layerById.set(synthLayer.id, synthLayer);
      warnings.push(`Synthesized missing layer "${normalizedNode.layer}" referenced by node "${normalizedNode.id}".`);
    }

    if (normalizedNode.group && !groupById.has(normalizedNode.group)) {
      const synthGroup: GraphGroup = {
        id: normalizedNode.group,
        label: normalizedNode.group,
        layer: normalizedNode.layer,
      };
      groupById.set(synthGroup.id, synthGroup);
      warnings.push(`Synthesized missing group "${normalizedNode.group}" referenced by node "${normalizedNode.id}".`);
    }
  }

  // Also ensure any group's layer exists
  for (const group of groupById.values()) {
    if (group.layer && !layerById.has(group.layer)) {
      const synthLayer: GraphLayer = {
        id: group.layer,
        label: group.layer,
        order: layerById.size,
      };
      layerById.set(synthLayer.id, synthLayer);
      warnings.push(`Synthesized missing layer "${group.layer}" referenced by group "${group.id}".`);
    }
  }

  const seenEdgeKeys = new Set<string>();
  const normalizedEdges: GraphEdgeSpec[] = [];
  for (let i = 0; i < rawEdges.length; i++) {
    const edge = rawEdges[i];
    if (!edge?.source || !edge?.target) continue;
    const kind: GraphEdgeKind = edge.kind && VALID_EDGE_KINDS.has(edge.kind) ? edge.kind : 'data';
    const dedupKey = `${edge.source}\0${edge.target}\0${kind}\0${edge.label ?? ''}`;
    if (seenEdgeKeys.has(dedupKey)) continue;
    seenEdgeKeys.add(dedupKey);
    const id = edge.id && edge.id.trim().length > 0 ? edge.id : makeDeterministicEdgeId({ ...edge, kind }, i);
    normalizedEdges.push({
      ...edge,
      id,
      kind,
    });
  }

  return {
    format: KF_GRAPH_FORMAT,
    meta: {
      title: raw.meta?.title || 'Untitled Graph',
      ...(raw.meta?.description !== undefined ? { description: raw.meta.description } : {}),
      ...(raw.meta?.generatedBy !== undefined ? { generatedBy: raw.meta.generatedBy } : {}),
      ...(raw.meta?.generatedAt !== undefined ? { generatedAt: raw.meta.generatedAt } : {}),
      ...(raw.meta?.defaultLens !== undefined ? { defaultLens: raw.meta.defaultLens } : {}),
    },
    layers: Array.from(layerById.values()).sort((a, b) => a.order - b.order),
    groups: Array.from(groupById.values()),
    nodes: Array.from(nodeById.values()),
    edges: normalizedEdges,
    traces,
    stories,
  };
};

const parseNdjson = (text: string): ParseGraphResult => {
  const lines = text.split(/\r?\n/);
  const errors: string[] = [];
  const warnings: string[] = [];

  let meta: Partial<GraphMeta> = {};
  const layers: GraphLayer[] = [];
  const groups: GraphGroup[] = [];
  const nodes: GraphNodeSpec[] = [];
  const edges: GraphEdgeSpec[] = [];
  const traces: SpecimenTrace[] = [];
  const stories: WalkthroughStory[] = [];
  let sawValidRecord = false;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      errors.push(`Line ${i + 1}: Invalid JSON (${err instanceof Error ? err.message : String(err)})`);
      continue;
    }

    if (!isRecord(parsed)) {
      errors.push(`Line ${i + 1}: Expected a JSON object.`);
      continue;
    }

    const recordType = asString(parsed.record);
    if (!recordType) {
      // Allow an optional header line `{"format":"kf-graph/v1", "meta": {...}}` or `{"format":"kf-graph/v1", "title": "..."}`
      if (parsed.format === KF_GRAPH_FORMAT) {
        sawValidRecord = true;
        if (isRecord(parsed.meta)) {
          meta = { ...meta, ...(parsed.meta as Partial<GraphMeta>) };
        } else if (typeof parsed.title === 'string') {
          meta = { ...meta, title: parsed.title };
        }
        continue;
      }
      errors.push(`Line ${i + 1}: Missing "record" discriminator field.`);
      continue;
    }

    sawValidRecord = true;
    switch (recordType) {
      case 'meta': {
        const metaPayload = isRecord(parsed.data) ? parsed.data : parsed;
        meta = { ...meta, ...(metaPayload as Partial<GraphMeta>) };
        break;
      }
      case 'layer': {
        const item = (isRecord(parsed.data) ? parsed.data : parsed) as unknown as GraphLayer;
        if (!item.id) {
          errors.push(`Line ${i + 1}: Layer record missing "id".`);
        } else {
          layers.push({ ...item, order: typeof item.order === 'number' ? item.order : layers.length });
        }
        break;
      }
      case 'group': {
        const item = (isRecord(parsed.data) ? parsed.data : parsed) as unknown as GraphGroup;
        if (!item.id) {
          errors.push(`Line ${i + 1}: Group record missing "id".`);
        } else {
          groups.push(item);
        }
        break;
      }
      case 'node': {
        const item = (isRecord(parsed.data) ? parsed.data : parsed) as unknown as GraphNodeSpec;
        if (!item.id) {
          errors.push(`Line ${i + 1}: Node record missing "id".`);
        } else {
          nodes.push(item);
        }
        break;
      }
      case 'edge': {
        const item = (isRecord(parsed.data) ? parsed.data : parsed) as unknown as GraphEdgeSpec;
        if (!item.source || !item.target) {
          errors.push(`Line ${i + 1}: Edge record missing "source" or "target".`);
        } else {
          edges.push(item);
        }
        break;
      }
      case 'trace': {
        const item = (isRecord(parsed.data) ? parsed.data : parsed) as unknown as SpecimenTrace;
        if (!item.id) {
          errors.push(`Line ${i + 1}: Trace record missing "id".`);
        } else {
          traces.push(item);
        }
        break;
      }
      case 'story': {
        const item = (isRecord(parsed.data) ? parsed.data : parsed) as unknown as WalkthroughStory;
        if (!item.id) {
          errors.push(`Line ${i + 1}: Story record missing "id".`);
        } else {
          stories.push(item);
        }
        break;
      }
      default:
        warnings.push(`Line ${i + 1}: Unknown record type "${recordType}" ignored.`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  if (!sawValidRecord) {
    return { ok: false, errors: ['Empty or unrecognized NDJSON input.'] };
  }

  return {
    ok: true,
    kind: 'kf-graph',
    document: normalizeDocument({ meta, layers, groups, nodes, edges, traces, stories }, warnings),
    warnings,
  };
};

export const parseGraphInput = (input: string | unknown): ParseGraphResult => {
  let obj: unknown = input;

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) {
      return { ok: false, errors: ['Input is empty.'] };
    }
    try {
      obj = JSON.parse(trimmed);
    } catch {
      // Fall back to NDJSON parsing
      return parseNdjson(trimmed);
    }
  }

  if (!isRecord(obj)) {
    return { ok: false, errors: ['Expected a JSON object or NDJSON stream.'] };
  }

  if (obj.format === KF_GRAPH_FORMAT) {
    const warnings: string[] = [];
    if (obj.nodes !== undefined && !Array.isArray(obj.nodes)) {
      return { ok: false, errors: ['"nodes" must be an array when provided.'] };
    }
    if (obj.edges !== undefined && !Array.isArray(obj.edges)) {
      return { ok: false, errors: ['"edges" must be an array when provided.'] };
    }

    const doc = normalizeDocument(
      {
        meta: isRecord(obj.meta) ? (obj.meta as Partial<GraphMeta>) : undefined,
        layers: Array.isArray(obj.layers) ? (obj.layers as GraphLayer[]) : [],
        groups: Array.isArray(obj.groups) ? (obj.groups as GraphGroup[]) : [],
        nodes: Array.isArray(obj.nodes) ? (obj.nodes as GraphNodeSpec[]) : [],
        edges: Array.isArray(obj.edges) ? (obj.edges as GraphEdgeSpec[]) : [],
        traces: Array.isArray(obj.traces) ? (obj.traces as SpecimenTrace[]) : [],
        stories: Array.isArray(obj.stories) ? (obj.stories as WalkthroughStory[]) : [],
      },
      warnings
    );

    return { ok: true, kind: 'kf-graph', document: doc, warnings };
  }

  // Legacy Kiddie Flow SerializedFlow (version: 1, nodes[], edges[])
  if (Array.isArray(obj.nodes) && Array.isArray(obj.edges)) {
    return {
      ok: true,
      kind: 'legacy-flow',
      flow: {
        version: 1,
        nodes: obj.nodes as SerializedFlow['nodes'],
        edges: obj.edges as SerializedFlow['edges'],
      },
    };
  }

  return {
    ok: false,
    errors: [
      `Unrecognized graph format. Expected "format": "${KF_GRAPH_FORMAT}", NDJSON records, or legacy Kiddie Flow JSON.`,
    ],
  };
};

const upsertById = <T extends { id: string }>(existing: T[], incoming?: T[]): T[] => {
  if (!incoming || incoming.length === 0) return existing;
  const map = new Map<string, T>();
  for (const item of existing) map.set(item.id, item);
  for (const item of incoming) {
    if (item?.id) map.set(item.id, item);
  }
  return Array.from(map.values());
};

export const applyGraphPatch = (doc: GraphDocument, patch: GraphPatch): GraphDocument => {
  const warnings: string[] = [];
  const removeNodeSet = new Set(patch.removeNodeIds ?? []);
  const removeEdgeSet = new Set(patch.removeEdgeIds ?? []);

  const mergedNodes = upsertById(doc.nodes, patch.upsertNodes).filter(
    n => !removeNodeSet.has(n.id)
  );

  const existingEdgeMap = new Map<string, GraphEdgeSpec>();
  for (let i = 0; i < doc.edges.length; i++) {
    const e = doc.edges[i];
    const eid = e.id ?? makeDeterministicEdgeId(e, i);
    if (removeEdgeSet.has(eid)) continue;
    if (removeNodeSet.has(e.source) || removeNodeSet.has(e.target)) continue;
    existingEdgeMap.set(eid, { ...e, id: eid });
  }

  if (patch.upsertEdges) {
    for (let i = 0; i < patch.upsertEdges.length; i++) {
      const e = patch.upsertEdges[i];
      if (!e.source || !e.target) continue;
      if (removeNodeSet.has(e.source) || removeNodeSet.has(e.target)) continue;
      const eid = e.id ?? makeDeterministicEdgeId(e, existingEdgeMap.size + i);
      existingEdgeMap.set(eid, { ...e, id: eid });
    }
  }

  return normalizeDocument(
    {
      meta: patch.meta ? { ...doc.meta, ...patch.meta } : doc.meta,
      layers: upsertById(doc.layers, patch.upsertLayers),
      groups: upsertById(doc.groups, patch.upsertGroups),
      nodes: mergedNodes,
      edges: Array.from(existingEdgeMap.values()),
      traces: upsertById(doc.traces, patch.upsertTraces),
      stories: upsertById(doc.stories, patch.upsertStories),
    },
    warnings
  );
};

export const serializeGraphToJson = (doc: GraphDocument): string =>
  JSON.stringify(doc, null, 2);

export const serializeGraphToNdjson = (doc: GraphDocument): string => {
  const lines: string[] = [];
  lines.push(JSON.stringify({ format: doc.format, record: 'meta', ...doc.meta }));
  for (const layer of doc.layers) {
    lines.push(JSON.stringify({ record: 'layer', ...layer }));
  }
  for (const group of doc.groups) {
    lines.push(JSON.stringify({ record: 'group', ...group }));
  }
  for (const node of doc.nodes) {
    lines.push(JSON.stringify({ record: 'node', ...node }));
  }
  for (const edge of doc.edges) {
    lines.push(JSON.stringify({ record: 'edge', ...edge }));
  }
  for (const trace of doc.traces) {
    lines.push(JSON.stringify({ record: 'trace', ...trace }));
  }
  for (const story of doc.stories) {
    lines.push(JSON.stringify({ record: 'story', ...story }));
  }
  return lines.join('\n');
};

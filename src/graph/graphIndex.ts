import {
  GraphDocument,
  GraphEdgeKind,
  GraphEdgeSpec,
  GraphGroup,
  GraphLayer,
  GraphLensSpec,
  GraphNodeSpec,
  createDefaultLens,
} from './types';

export type GraphIndex = {
  doc: GraphDocument;
  nodeById: Map<string, GraphNodeSpec>;
  groupById: Map<string, GraphGroup>;
  layerById: Map<string, GraphLayer>;
  edgeById: Map<string, GraphEdgeSpec>;
  outgoing: Map<string, GraphEdgeSpec[]>;
  incoming: Map<string, GraphEdgeSpec[]>;
  inDegree: Map<string, number>;
  outDegree: Map<string, number>;
  hubIds: Set<string>;
  nodesByGroup: Map<string, string[]>;
  nodesByLayer: Map<string, string[]>;
  searchHaystackById: Map<string, string>;
};

export type ProjectedNode =
  | {
      kind: 'node';
      id: string;
      spec: GraphNodeSpec;
      isFocus: boolean;
      isHub: boolean;
      hiddenUpstreamIds: string[];
      hiddenDownstreamIds: string[];
    }
  | {
      kind: 'supernode';
      id: string;
      groupKind: 'group' | 'layer';
      targetId: string;
      label: string;
      layer?: string;
      color?: string;
      memberIds: string[];
      kindCounts: Record<string, number>;
      description?: string;
    }
  | {
      kind: 'stub';
      id: string;
      direction: 'upstream' | 'downstream';
      anchorId: string;
      hiddenIds: string[];
      label: string;
    };

export type ProjectedEdge = {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  label?: string;
  weight: number;
  kinds: GraphEdgeKind[];
  rawEdgeIds: string[];
  isAggregated: boolean;
};

export type ProjectedGraph = {
  nodes: ProjectedNode[];
  edges: ProjectedEdge[];
  totalNodes: number;
  visibleNodes: number;
  truncated: boolean;
  hiddenHubCount: number;
};

export type ColumnLineageResult = {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  columnsByNode: Map<string, Set<string>>;
};

export const HUB_DEGREE_THRESHOLD = 35;

export const buildGraphIndex = (doc: GraphDocument): GraphIndex => {
  const nodeById = new Map<string, GraphNodeSpec>();
  const groupById = new Map<string, GraphGroup>();
  const layerById = new Map<string, GraphLayer>();
  const edgeById = new Map<string, GraphEdgeSpec>();
  const outgoing = new Map<string, GraphEdgeSpec[]>();
  const incoming = new Map<string, GraphEdgeSpec[]>();
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  const nodesByGroup = new Map<string, string[]>();
  const nodesByLayer = new Map<string, string[]>();
  const searchHaystackById = new Map<string, string>();

  for (const layer of doc.layers) {
    layerById.set(layer.id, layer);
  }
  for (const group of doc.groups) {
    groupById.set(group.id, group);
  }

  for (const node of doc.nodes) {
    nodeById.set(node.id, node);
    outgoing.set(node.id, []);
    incoming.set(node.id, []);
    inDegree.set(node.id, 0);
    outDegree.set(node.id, 0);

    if (node.group) {
      const list = nodesByGroup.get(node.group) ?? [];
      list.push(node.id);
      nodesByGroup.set(node.group, list);
    }
    if (node.layer) {
      const list = nodesByLayer.get(node.layer) ?? [];
      list.push(node.id);
      nodesByLayer.set(node.layer, list);
    }

    const colNames = (node.schema ?? []).map(c => c.name).join(' ');
    const ops = (node.transform?.operations ?? []).join(' ');
    const haystack = [
      node.id,
      node.label,
      node.subtype ?? '',
      node.description ?? '',
      (node.tags ?? []).join(' '),
      colNames,
      ops,
    ]
      .join(' ')
      .toLowerCase();
    searchHaystackById.set(node.id, haystack);
  }

  for (let i = 0; i < doc.edges.length; i++) {
    const edge = doc.edges[i];
    const eid = edge.id ?? `${edge.source}->${edge.target}:${edge.kind ?? 'data'}:${i}`;
    const normalized: GraphEdgeSpec = { ...edge, id: eid, kind: edge.kind ?? 'data' };
    edgeById.set(eid, normalized);

    if (nodeById.has(normalized.source) && nodeById.has(normalized.target)) {
      outgoing.get(normalized.source)!.push(normalized);
      incoming.get(normalized.target)!.push(normalized);
      outDegree.set(normalized.source, (outDegree.get(normalized.source) ?? 0) + 1);
      inDegree.set(normalized.target, (inDegree.get(normalized.target) ?? 0) + 1);
    }
  }

  const hubIds = new Set<string>();
  for (const node of doc.nodes) {
    const totalDeg = (inDegree.get(node.id) ?? 0) + (outDegree.get(node.id) ?? 0);
    if (node.kind === 'hub' || totalDeg >= HUB_DEGREE_THRESHOLD) {
      hubIds.add(node.id);
    }
  }

  return {
    doc,
    nodeById,
    groupById,
    layerById,
    edgeById,
    outgoing,
    incoming,
    inDegree,
    outDegree,
    hubIds,
    nodesByGroup,
    nodesByLayer,
    searchHaystackById,
  };
};

export const computeAutoLens = (index: GraphIndex): GraphLensSpec => {
  const explicitAgg = index.doc.meta.defaultLens?.aggregateBy;
  const base = createDefaultLens(index.doc.meta.defaultLens);

  if (!explicitAgg && index.doc.nodes.length > 80) {
    if (index.doc.groups.length > 0 && index.doc.groups.length <= 80) {
      base.aggregateBy = 'group';
    } else if (index.doc.layers.length > 0) {
      base.aggregateBy = 'layer';
    }
  }

  return base;
};

const findPathsBetween = (
  fromId: string,
  toId: string,
  adj: Map<string, string[]>,
  maxNodes = 200
): Set<string> => {
  if (fromId === toId) return new Set([fromId]);

  // Forward BFS distances from `fromId` and backward reachable from `toId`
  const forwardDist = new Map<string, number>([[fromId, 0]]);
  const q1: string[] = [fromId];
  let h1 = 0;
  while (h1 < q1.length) {
    const curr = q1[h1++];
    const d = forwardDist.get(curr)!;
    for (const nxt of adj.get(curr) ?? []) {
      if (!forwardDist.has(nxt)) {
        forwardDist.set(nxt, d + 1);
        q1.push(nxt);
      }
    }
  }

  if (!forwardDist.has(toId)) {
    return new Set([fromId, toId]);
  }

  // Reverse adjacency
  const rev = new Map<string, string[]>();
  adj.forEach((targets, src) => {
    for (const tgt of targets) {
      const list = rev.get(tgt) ?? [];
      list.push(src);
      rev.set(tgt, list);
    }
  });

  const backwardDist = new Map<string, number>([[toId, 0]]);
  const q2: string[] = [toId];
  let h2 = 0;
  while (h2 < q2.length) {
    const curr = q2[h2++];
    const d = backwardDist.get(curr)!;
    for (const prev of rev.get(curr) ?? []) {
      if (!backwardDist.has(prev)) {
        backwardDist.set(prev, d + 1);
        q2.push(prev);
      }
    }
  }

  const shortestLen = forwardDist.get(toId)!;
  const maxAllowedLen = shortestLen + 2;

  const candidates: Array<{ id: string; score: number }> = [];
  forwardDist.forEach((fd, id) => {
    const bd = backwardDist.get(id);
    if (bd !== undefined && fd + bd <= maxAllowedLen) {
      candidates.push({ id, score: fd + bd });
    }
  });

  candidates.sort((a, b) => a.score - b.score);
  const result = new Set<string>([fromId, toId]);
  for (const c of candidates) {
    if (result.size >= maxNodes) break;
    result.add(c.id);
  }
  return result;
};

export const projectGraph = (index: GraphIndex, lens: GraphLensSpec): ProjectedGraph => {
  const hiddenEdgeKinds = new Set<GraphEdgeKind>(lens.hideEdgeKinds);
  const focusSet = new Set(lens.focusIds);
  const pinnedSet = new Set(lens.pinnedNodeIds);
  const expandedGroupSet = new Set(lens.expandedGroups);
  const layerFilter = new Set(lens.layers);
  const groupFilter = new Set(lens.groups);
  const kindFilter = new Set(lens.kinds);
  const searchTerm = lens.search.trim().toLowerCase();

  // 1. Determine visible edges after kind filter
  const activeEdges = index.doc.edges.filter(e => {
    const kind = e.kind ?? 'data';
    if (hiddenEdgeKinds.has(kind)) return false;
    return index.nodeById.has(e.source) && index.nodeById.has(e.target);
  });

  // Build filtered adjacency for traversal
  const outAdj = new Map<string, string[]>();
  const inAdj = new Map<string, string[]>();
  for (const e of activeEdges) {
    const outList = outAdj.get(e.source) ?? [];
    outList.push(e.target);
    outAdj.set(e.source, outList);

    const inList = inAdj.get(e.target) ?? [];
    inList.push(e.source);
    inAdj.set(e.target, inList);
  }

  // 2. Determine hub exclusion
  let hiddenHubCount = 0;
  const isNodeAllowedByHubPolicy = (id: string): boolean => {
    if (!lens.hideHubs) return true;
    if (!index.hubIds.has(id)) return true;
    if (focusSet.has(id) || pinnedSet.has(id)) return true;
    if (lens.pathBetween && (lens.pathBetween.from === id || lens.pathBetween.to === id)) {
      return true;
    }
    return false;
  };

  for (const hubId of index.hubIds) {
    if (!isNodeAllowedByHubPolicy(hubId)) hiddenHubCount++;
  }

  // 3. Attribute filter predicate
  const matchesAttributes = (node: GraphNodeSpec): boolean => {
    if (!isNodeAllowedByHubPolicy(node.id)) return false;
    if (layerFilter.size > 0 && (!node.layer || !layerFilter.has(node.layer))) return false;
    if (groupFilter.size > 0 && (!node.group || !groupFilter.has(node.group))) return false;
    if (kindFilter.size > 0 && !kindFilter.has(node.kind)) return false;
    if (searchTerm) {
      const hay = index.searchHaystackById.get(node.id) ?? '';
      if (!hay.includes(searchTerm)) return false;
    }
    return true;
  };

  // 4. Determine candidate node IDs (pathBetween / focus cone / all matching)
  let candidateIds = new Set<string>();
  const hasFocusCone = lens.focusIds.length > 0;
  const hasPathMode =
    Boolean(lens.pathBetween?.from && lens.pathBetween?.to) &&
    index.nodeById.has(lens.pathBetween!.from) &&
    index.nodeById.has(lens.pathBetween!.to);

  if (hasPathMode && lens.pathBetween) {
    // Build adjacency respecting hub policy
    const pathAdj = new Map<string, string[]>();
    for (const e of activeEdges) {
      if (!isNodeAllowedByHubPolicy(e.source) || !isNodeAllowedByHubPolicy(e.target)) continue;
      const list = pathAdj.get(e.source) ?? [];
      list.push(e.target);
      pathAdj.set(e.source, list);
    }
    candidateIds = findPathsBetween(lens.pathBetween.from, lens.pathBetween.to, pathAdj, 200);
  } else if (hasFocusCone) {
    // Bounded upstream & downstream BFS
    const visitCone = (adj: Map<string, string[]>, maxHops: number) => {
      const visited = new Map<string, number>();
      const queue: Array<{ id: string; depth: number }> = [];
      for (const fid of lens.focusIds) {
        if (index.nodeById.has(fid)) {
          visited.set(fid, 0);
          queue.push({ id: fid, depth: 0 });
          candidateIds.add(fid);
        }
      }
      let head = 0;
      while (head < queue.length) {
        const { id, depth } = queue[head++];
        if (depth >= maxHops) continue;
        for (const nxt of adj.get(id) ?? []) {
          if (!isNodeAllowedByHubPolicy(nxt)) continue;
          if (!visited.has(nxt)) {
            visited.set(nxt, depth + 1);
            candidateIds.add(nxt);
            queue.push({ id: nxt, depth: depth + 1 });
          }
        }
      }
    };

    visitCone(inAdj, Math.max(0, lens.upstreamHops));
    visitCone(outAdj, Math.max(0, lens.downstreamHops));

    for (const pid of pinnedSet) {
      if (index.nodeById.has(pid)) candidateIds.add(pid);
    }

    // Apply attribute filters if user also typed search/layer/kind filters, except keep explicit focus/pinned
    for (const id of Array.from(candidateIds)) {
      const node = index.nodeById.get(id);
      if (!node) {
        candidateIds.delete(id);
        continue;
      }
      if (!focusSet.has(id) && !pinnedSet.has(id) && !matchesAttributes(node)) {
        candidateIds.delete(id);
      }
    }
  } else {
    for (const node of index.doc.nodes) {
      if (matchesAttributes(node)) {
        candidateIds.add(node.id);
      }
    }
  }

  // 5. Aggregation into SuperNodes when aggregateBy !== 'none' (and not in path/focus-only drilldown unless group isn't expanded)
  const useAggregation = lens.aggregateBy !== 'none';
  const projectedNodeMap = new Map<string, ProjectedNode>();
  const rawNodeToProjectedId = new Map<string, string>();
  const supernodeMembers = new Map<string, GraphNodeSpec[]>();
  const supernodeMeta = new Map<
    string,
    { groupKind: 'group' | 'layer'; targetId: string; label: string; layer?: string; color?: string; description?: string }
  >();

  for (const id of candidateIds) {
    const spec = index.nodeById.get(id);
    if (!spec) continue;

    let collapsedBucketId: string | null = null;

    if (useAggregation && !focusSet.has(id) && !pinnedSet.has(id)) {
      if (lens.aggregateBy === 'group' && spec.group && !expandedGroupSet.has(spec.group)) {
        collapsedBucketId = `group:${spec.group}`;
        if (!supernodeMeta.has(collapsedBucketId)) {
          const grp = index.groupById.get(spec.group);
          const layer = grp?.layer ? index.layerById.get(grp.layer) : undefined;
          supernodeMeta.set(collapsedBucketId, {
            groupKind: 'group',
            targetId: spec.group,
            label: grp?.label ?? spec.group,
            layer: grp?.layer ?? spec.layer,
            color: grp?.color ?? layer?.color,
            description: grp?.description,
          });
        }
      } else if (lens.aggregateBy === 'layer' && spec.layer && !expandedGroupSet.has(spec.layer)) {
        collapsedBucketId = `layer:${spec.layer}`;
        if (!supernodeMeta.has(collapsedBucketId)) {
          const layer = index.layerById.get(spec.layer);
          supernodeMeta.set(collapsedBucketId, {
            groupKind: 'layer',
            targetId: spec.layer,
            label: layer?.label ?? spec.layer,
            layer: spec.layer,
            color: layer?.color,
            description: layer?.description,
          });
        }
      }
    }

    if (collapsedBucketId) {
      const list = supernodeMembers.get(collapsedBucketId) ?? [];
      list.push(spec);
      supernodeMembers.set(collapsedBucketId, list);
      rawNodeToProjectedId.set(id, collapsedBucketId);
    } else {
      rawNodeToProjectedId.set(id, id);
      projectedNodeMap.set(id, {
        kind: 'node',
        id,
        spec,
        isFocus: focusSet.has(id),
        isHub: index.hubIds.has(id),
        hiddenUpstreamIds: [],
        hiddenDownstreamIds: [],
      });
    }
  }

  // Materialize SuperNodes
  supernodeMembers.forEach((members, superId) => {
    const meta = supernodeMeta.get(superId)!;
    const kindCounts: Record<string, number> = {};
    for (const m of members) {
      kindCounts[m.kind] = (kindCounts[m.kind] ?? 0) + 1;
    }
    projectedNodeMap.set(superId, {
      kind: 'supernode',
      id: superId,
      groupKind: meta.groupKind,
      targetId: meta.targetId,
      label: meta.label,
      layer: meta.layer,
      color: meta.color,
      memberIds: members.map(m => m.id),
      kindCounts,
      description: meta.description,
    });
  });

  // 6. Enforce maxVisibleNodes cap gracefully (prioritizing focused, pinned, and supernodes)
  let truncated = false;
  if (projectedNodeMap.size > lens.maxVisibleNodes) {
    truncated = true;
    const entries = Array.from(projectedNodeMap.values());
    entries.sort((a, b) => {
      const score = (n: ProjectedNode): number => {
        if (n.kind === 'node') {
          if (n.isFocus) return 0;
          if (pinnedSet.has(n.id)) return 1;
          return 3;
        }
        if (n.kind === 'supernode') return 2;
        return 4;
      };
      return score(a) - score(b);
    });
    const kept = new Set(entries.slice(0, lens.maxVisibleNodes).map(n => n.id));
    for (const key of Array.from(projectedNodeMap.keys())) {
      if (!kept.has(key)) projectedNodeMap.delete(key);
    }
  }

  // 7. Compute hidden frontier stubs when viewing an individual-node focus/path slice
  const stubNodes: ProjectedNode[] = [];
  const stubEdges: ProjectedEdge[] = [];

  if ((hasFocusCone || hasPathMode) && projectedNodeMap.size < lens.maxVisibleNodes) {
    for (const pNode of projectedNodeMap.values()) {
      if (pNode.kind !== 'node') continue;

      const hiddenUp: string[] = [];
      for (const upId of inAdj.get(pNode.id) ?? []) {
        if (!rawNodeToProjectedId.has(upId) && isNodeAllowedByHubPolicy(upId)) {
          hiddenUp.push(upId);
        }
      }
      const hiddenDown: string[] = [];
      for (const downId of outAdj.get(pNode.id) ?? []) {
        if (!rawNodeToProjectedId.has(downId) && isNodeAllowedByHubPolicy(downId)) {
          hiddenDown.push(downId);
        }
      }

      pNode.hiddenUpstreamIds = hiddenUp;
      pNode.hiddenDownstreamIds = hiddenDown;

      if (hiddenUp.length > 0 && projectedNodeMap.size + stubNodes.length < lens.maxVisibleNodes + 20) {
        const stubId = `stub:up:${pNode.id}`;
        stubNodes.push({
          kind: 'stub',
          id: stubId,
          direction: 'upstream',
          anchorId: pNode.id,
          hiddenIds: hiddenUp,
          label: `+${hiddenUp.length} upstream`,
        });
        stubEdges.push({
          id: `${stubId}->${pNode.id}`,
          source: stubId,
          target: pNode.id,
          kind: 'data',
          weight: hiddenUp.length,
          kinds: ['data'],
          rawEdgeIds: [],
          isAggregated: false,
        });
      }

      if (hiddenDown.length > 0 && projectedNodeMap.size + stubNodes.length < lens.maxVisibleNodes + 20) {
        const stubId = `stub:down:${pNode.id}`;
        stubNodes.push({
          kind: 'stub',
          id: stubId,
          direction: 'downstream',
          anchorId: pNode.id,
          hiddenIds: hiddenDown,
          label: `+${hiddenDown.length} downstream`,
        });
        stubEdges.push({
          id: `${pNode.id}->${stubId}`,
          source: pNode.id,
          target: stubId,
          kind: 'data',
          weight: hiddenDown.length,
          kinds: ['data'],
          rawEdgeIds: [],
          isAggregated: false,
        });
      }
    }
  }

  // 8. Project & aggregate edges between kept ProjectedNodes
  const aggEdgeMap = new Map<
    string,
    {
      source: string;
      target: string;
      kinds: Set<GraphEdgeKind>;
      rawEdgeIds: string[];
      labels: Set<string>;
      isAggregated: boolean;
    }
  >();

  for (const e of activeEdges) {
    const srcProj = rawNodeToProjectedId.get(e.source);
    const tgtProj = rawNodeToProjectedId.get(e.target);
    if (!srcProj || !tgtProj) continue;
    if (srcProj === tgtProj) continue; // Internal edge inside same collapsed supernode
    if (!projectedNodeMap.has(srcProj) || !projectedNodeMap.has(tgtProj)) continue;

    const isAgg = srcProj !== e.source || tgtProj !== e.target;
    const key = `${srcProj}\0${tgtProj}`;
    let entry = aggEdgeMap.get(key);
    if (!entry) {
      entry = {
        source: srcProj,
        target: tgtProj,
        kinds: new Set(),
        rawEdgeIds: [],
        labels: new Set(),
        isAggregated: isAgg,
      };
      aggEdgeMap.set(key, entry);
    }
    entry.kinds.add(e.kind ?? 'data');
    if (e.id) entry.rawEdgeIds.push(e.id);
    if (e.label) entry.labels.add(e.label);
    if (isAgg) entry.isAggregated = true;
  }

  const projectedEdges: ProjectedEdge[] = [];
  aggEdgeMap.forEach(entry => {
    const kinds = Array.from(entry.kinds);
    const primaryKind: GraphEdgeKind = kinds.includes('explode')
      ? 'explode'
      : kinds.includes('data')
      ? 'data'
      : kinds[0] ?? 'data';
    const weight = entry.rawEdgeIds.length || 1;
    const label = entry.isAggregated
      ? `${weight} flow${weight === 1 ? '' : 's'}`
      : entry.labels.size === 1
      ? Array.from(entry.labels)[0]
      : entry.labels.size > 1
      ? `${weight} edges`
      : undefined;

    projectedEdges.push({
      id: `${entry.source}->${entry.target}`,
      source: entry.source,
      target: entry.target,
      kind: primaryKind,
      label,
      weight,
      kinds,
      rawEdgeIds: entry.rawEdgeIds,
      isAggregated: entry.isAggregated,
    });
  });

  const allNodes = [...Array.from(projectedNodeMap.values()), ...stubNodes];
  const allEdges = [...projectedEdges, ...stubEdges];

  return {
    nodes: allNodes,
    edges: allEdges,
    totalNodes: index.doc.nodes.length,
    visibleNodes: allNodes.length,
    truncated,
    hiddenHubCount,
  };
};

export const traceColumnLineage = (
  index: GraphIndex,
  startNodeId: string,
  columnName: string
): ColumnLineageResult => {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  const columnsByNode = new Map<string, Set<string>>();

  if (!index.nodeById.has(startNodeId)) {
    return { nodeIds, edgeIds, columnsByNode };
  }

  const addCol = (nid: string, col: string) => {
    nodeIds.add(nid);
    let set = columnsByNode.get(nid);
    if (!set) {
      set = new Set();
      columnsByNode.set(nid, set);
    }
    set.add(col);
  };

  addCol(startNodeId, columnName);

  // Walk upstream
  const upQueue: Array<{ nid: string; col: string }> = [{ nid: startNodeId, col: columnName }];
  const upVisited = new Set<string>([`${startNodeId}:${columnName}`]);
  while (upQueue.length > 0) {
    const { nid, col } = upQueue.shift()!;
    const node = index.nodeById.get(nid);
    if (!node) continue;

    const colSchema = node.schema?.find(c => c.name === col);
    const explicitFrom = colSchema?.from ?? [];

    for (const edge of index.incoming.get(nid) ?? []) {
      const srcNode = index.nodeById.get(edge.source);
      if (!srcNode) continue;

      const matchedSrcCols = new Set<string>();

      // 1. Check edge.columnMap
      for (const mapping of edge.columnMap ?? []) {
        if (mapping.to === col) matchedSrcCols.add(mapping.from);
      }

      // 2. Check schema.from ("srcNode.col" or "col")
      for (const ref of explicitFrom) {
        if (ref.includes('.')) {
          const [refNode, refCol] = ref.split('.', 2);
          if (refNode === srcNode.id || refNode === srcNode.label) {
            matchedSrcCols.add(refCol);
          }
        } else if (srcNode.schema?.some(c => c.name === ref)) {
          matchedSrcCols.add(ref);
        }
      }

      // 3. Fallback: exact column name match in upstream schema
      if (matchedSrcCols.size === 0 && srcNode.schema?.some(c => c.name === col)) {
        matchedSrcCols.add(col);
      }

      if (matchedSrcCols.size > 0) {
        if (edge.id) edgeIds.add(edge.id);
        for (const sCol of matchedSrcCols) {
          addCol(srcNode.id, sCol);
          const key = `${srcNode.id}:${sCol}`;
          if (!upVisited.has(key)) {
            upVisited.add(key);
            upQueue.push({ nid: srcNode.id, col: sCol });
          }
        }
      }
    }
  }

  // Walk downstream
  const downQueue: Array<{ nid: string; col: string }> = [{ nid: startNodeId, col: columnName }];
  const downVisited = new Set<string>([`${startNodeId}:${columnName}`]);
  while (downQueue.length > 0) {
    const { nid, col } = downQueue.shift()!;
    const srcNode = index.nodeById.get(nid);
    if (!srcNode) continue;

    for (const edge of index.outgoing.get(nid) ?? []) {
      const tgtNode = index.nodeById.get(edge.target);
      if (!tgtNode) continue;

      const matchedTgtCols = new Set<string>();

      // 1. Check edge.columnMap
      for (const mapping of edge.columnMap ?? []) {
        if (mapping.from === col) matchedTgtCols.add(mapping.to);
      }

      // 2. Check target schema.from
      for (const tgtCol of tgtNode.schema ?? []) {
        for (const ref of tgtCol.from ?? []) {
          if (ref === `${nid}.${col}` || ref === `${srcNode.label}.${col}` || ref === col) {
            matchedTgtCols.add(tgtCol.name);
          }
        }
      }

      // 3. Fallback: exact column name match in downstream schema
      if (matchedTgtCols.size === 0 && tgtNode.schema?.some(c => c.name === col)) {
        matchedTgtCols.add(col);
      }

      if (matchedTgtCols.size > 0) {
        if (edge.id) edgeIds.add(edge.id);
        for (const tCol of matchedTgtCols) {
          addCol(tgtNode.id, tCol);
          const key = `${tgtNode.id}:${tCol}`;
          if (!downVisited.has(key)) {
            downVisited.add(key);
            downQueue.push({ nid: tgtNode.id, col: tCol });
          }
        }
      }
    }
  }

  return { nodeIds, edgeIds, columnsByNode };
};

export const queryGraphIndex = (
  index: GraphIndex,
  params: {
    action?: 'summary' | 'search' | 'node' | 'neighbors';
    query?: string;
    nodeId?: string;
    layer?: string;
    group?: string;
    kind?: string;
    limit?: number;
  }
): Record<string, unknown> => {
  const action = params.action ?? (params.nodeId ? 'node' : params.query ? 'search' : 'summary');
  const limit = Math.min(Math.max(params.limit ?? 25, 1), 200);

  if (action === 'summary') {
    const byLayer: Record<string, number> = {};
    const byKind: Record<string, number> = {};
    for (const n of index.doc.nodes) {
      byKind[n.kind] = (byKind[n.kind] ?? 0) + 1;
      const l = n.layer ?? '(none)';
      byLayer[l] = (byLayer[l] ?? 0) + 1;
    }
    return {
      title: index.doc.meta.title,
      nodes: index.doc.nodes.length,
      edges: index.doc.edges.length,
      layers: index.doc.layers.map(l => ({ id: l.id, label: l.label, count: byLayer[l.id] ?? 0 })),
      groups: index.doc.groups.length,
      hubs: Array.from(index.hubIds),
      traces: index.doc.traces.map(t => ({ id: t.id, label: t.label, steps: t.steps.length })),
      stories: index.doc.stories.map(s => ({ id: s.id, title: s.title, steps: s.steps.length })),
      byKind,
    };
  }

  if (action === 'node' || action === 'neighbors') {
    const node = params.nodeId ? index.nodeById.get(params.nodeId) : undefined;
    if (!node) return { error: `Node "${params.nodeId ?? ''}" not found.` };
    const incoming = (index.incoming.get(node.id) ?? []).map(e => ({
      id: e.id,
      source: e.source,
      kind: e.kind ?? 'data',
      label: e.label,
    }));
    const outgoing = (index.outgoing.get(node.id) ?? []).map(e => ({
      id: e.id,
      target: e.target,
      kind: e.kind ?? 'data',
      label: e.label,
    }));
    if (action === 'neighbors') {
      return { nodeId: node.id, incoming, outgoing };
    }
    return {
      node,
      isHub: index.hubIds.has(node.id),
      incomingCount: incoming.length,
      outgoingCount: outgoing.length,
      incoming: incoming.slice(0, limit),
      outgoing: outgoing.slice(0, limit),
    };
  }

  // search
  const q = (params.query ?? '').trim().toLowerCase();
  const matches: Array<{
    id: string;
    label: string;
    kind: string;
    layer?: string;
    group?: string;
    inDegree: number;
    outDegree: number;
  }> = [];

  for (const n of index.doc.nodes) {
    if (params.layer && n.layer !== params.layer) continue;
    if (params.group && n.group !== params.group) continue;
    if (params.kind && n.kind !== params.kind) continue;
    if (q && !(index.searchHaystackById.get(n.id) ?? '').includes(q)) continue;
    matches.push({
      id: n.id,
      label: n.label,
      kind: n.kind,
      layer: n.layer,
      group: n.group,
      inDegree: index.inDegree.get(n.id) ?? 0,
      outDegree: index.outDegree.get(n.id) ?? 0,
    });
    if (matches.length >= limit) break;
  }

  return { count: matches.length, matches };
};

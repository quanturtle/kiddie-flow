import { Edge, MarkerType, Node } from 'reactflow';
import { GraphIndex, ProjectedEdge, ProjectedGraph, ProjectedNode } from './graphIndex';
import { GraphEdgeKind } from './types';

export type SwimlaneInfo = {
  id: string;
  label: string;
  x: number;
  width: number;
  color?: string;
};

export type LayoutResult = {
  nodes: Node<ProjectedNode>[];
  edges: Edge<ProjectedEdge>[];
  swimlanes: SwimlaneInfo[];
};

const NODE_WIDTH = 260;
const NODE_HEIGHT = 104;
const SUPERNODE_WIDTH = 280;
const SUPERNODE_HEIGHT = 116;
const STUB_WIDTH = 156;
const STUB_HEIGHT = 40;
const COLUMN_GAP = 130;
const ROW_GAP = 36;

const nodeDimensions = (pn: ProjectedNode): { width: number; height: number } => {
  if (pn.kind === 'supernode') return { width: SUPERNODE_WIDTH, height: SUPERNODE_HEIGHT };
  if (pn.kind === 'stub') return { width: STUB_WIDTH, height: STUB_HEIGHT };
  return { width: NODE_WIDTH, height: NODE_HEIGHT };
};

const nodeGroupKey = (pn: ProjectedNode): string => {
  if (pn.kind === 'node') return pn.spec.group ?? pn.spec.layer ?? '';
  if (pn.kind === 'supernode') return pn.layer ?? pn.targetId;
  return '';
};

const nodeLayerKey = (pn: ProjectedNode): string | undefined => {
  if (pn.kind === 'node') return pn.spec.layer;
  if (pn.kind === 'supernode') return pn.layer ?? (pn.groupKind === 'layer' ? pn.targetId : undefined);
  return undefined;
};

const nodeLabel = (pn: ProjectedNode): string => {
  if (pn.kind === 'node') return pn.spec.label;
  return pn.label;
};

const edgeStyleForKind = (kind: GraphEdgeKind, isAggregated: boolean) => {
  const strokeWidth = isAggregated ? 3 : 2.2;
  switch (kind) {
    case 'explode':
      return { stroke: '#ea580c', strokeWidth, strokeDasharray: '6 3' };
    case 'metadata':
    case 'control':
      return { stroke: '#6b7280', strokeWidth: 1.5, strokeDasharray: '4 4' };
    case 'lookup':
      return { stroke: '#7c3aed', strokeWidth: 2, strokeDasharray: '2 3' };
    case 'data':
    default:
      return { stroke: '#111827', strokeWidth };
  }
};

export const layoutProjectedGraph = (
  projected: ProjectedGraph,
  index: GraphIndex
): LayoutResult => {
  if (projected.nodes.length === 0) {
    return { nodes: [], edges: [], swimlanes: [] };
  }

  const pNodeById = new Map<string, ProjectedNode>();
  for (const pn of projected.nodes) {
    pNodeById.set(pn.id, pn);
  }

  // Separate stubs from main nodes so stubs hug their anchor's immediate left/right
  const mainNodes = projected.nodes.filter(n => n.kind !== 'stub');
  const stubNodes = projected.nodes.filter(
    (n): n is Extract<ProjectedNode, { kind: 'stub' }> => n.kind === 'stub'
  );

  // Build main-node adjacency (cycle-safe)
  const mainOut = new Map<string, string[]>();
  const mainIn = new Map<string, string[]>();
  for (const n of mainNodes) {
    mainOut.set(n.id, []);
    mainIn.set(n.id, []);
  }
  for (const e of projected.edges) {
    const src = pNodeById.get(e.source);
    const tgt = pNodeById.get(e.target);
    if (!src || !tgt || src.kind === 'stub' || tgt.kind === 'stub') continue;
    mainOut.get(e.source)!.push(e.target);
    mainIn.get(e.target)!.push(e.source);
  }

  // Cycle breaking via DFS 3-color marking -> acyclic edge list
  const color = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
  const dagOut = new Map<string, string[]>();
  const dagIn = new Map<string, string[]>();
  for (const n of mainNodes) {
    color.set(n.id, 0);
    dagOut.set(n.id, []);
    dagIn.set(n.id, []);
  }

  const dfs = (u: string) => {
    color.set(u, 1);
    for (const v of mainOut.get(u) ?? []) {
      const c = color.get(v) ?? 0;
      if (c === 1) continue; // skip back-edge to break cycle
      dagOut.get(u)!.push(v);
      dagIn.get(v)!.push(u);
      if (c === 0) dfs(v);
    }
    color.set(u, 2);
  };
  for (const n of mainNodes) {
    if (color.get(n.id) === 0) dfs(n.id);
  }

  // Topological sort on DAG
  const inDeg = new Map<string, number>();
  const queue: string[] = [];
  for (const n of mainNodes) {
    const d = dagIn.get(n.id)!.length;
    inDeg.set(n.id, d);
    if (d === 0) queue.push(n.id);
  }
  const topoOrder: string[] = [];
  let qHead = 0;
  while (qHead < queue.length) {
    const u = queue[qHead++];
    topoOrder.push(u);
    for (const v of dagOut.get(u) ?? []) {
      const next = (inDeg.get(v) ?? 0) - 1;
      inDeg.set(v, next);
      if (next === 0) queue.push(v);
    }
  }

  const hasLayers = index.doc.layers.length > 0;
  const colIndexById = new Map<string, number>();

  if (hasLayers) {
    // Base column from layer order, sub-ranked by intra-layer dependencies
    const layerBaseRank = new Map<string, number>();
    const sortedLayers = [...index.doc.layers].sort((a, b) => a.order - b.order);
    sortedLayers.forEach((l, idx) => layerBaseRank.set(l.id, idx));

    const subRank = new Map<string, number>();
    for (const id of topoOrder) {
      const pn = pNodeById.get(id)!;
      const myLayer = nodeLayerKey(pn) ?? '';
      let r = 0;
      for (const prevId of dagIn.get(id) ?? []) {
        const prevNode = pNodeById.get(prevId)!;
        const prevLayer = nodeLayerKey(prevNode) ?? '';
        if (prevLayer === myLayer) {
          r = Math.max(r, (subRank.get(prevId) ?? 0) + 1);
        }
      }
      subRank.set(id, r);
    }

    // Compute max sub-ranks per layer to allocate contiguous global columns
    const maxSubByLayer = new Map<string, number>();
    for (const id of topoOrder) {
      const pn = pNodeById.get(id)!;
      const l = nodeLayerKey(pn) ?? '__none__';
      maxSubByLayer.set(l, Math.max(maxSubByLayer.get(l) ?? 0, subRank.get(id) ?? 0));
    }

    const layerColOffset = new Map<string, number>();
    let offset = 0;
    for (const l of sortedLayers) {
      layerColOffset.set(l.id, offset);
      if (maxSubByLayer.has(l.id)) {
        offset += (maxSubByLayer.get(l.id) ?? 0) + 1;
      }
    }
    layerColOffset.set('__none__', offset);

    for (const id of topoOrder) {
      const pn = pNodeById.get(id)!;
      const l = nodeLayerKey(pn) ?? '__none__';
      const base = layerColOffset.get(l) ?? offset;
      colIndexById.set(id, base + (subRank.get(id) ?? 0));
    }
  } else {
    // Pure longest-path topological rank
    for (const id of topoOrder) {
      let r = 0;
      for (const prevId of dagIn.get(id) ?? []) {
        r = Math.max(r, (colIndexById.get(prevId) ?? 0) + 1);
      }
      colIndexById.set(id, r);
    }
  }

  // Group main nodes into columns
  const columns = new Map<number, string[]>();
  let maxCol = 0;
  for (const id of topoOrder) {
    const col = colIndexById.get(id) ?? 0;
    maxCol = Math.max(maxCol, col);
    const list = columns.get(col) ?? [];
    list.push(id);
    columns.set(col, list);
  }

  // Initial deterministic sort within each column by (group, label)
  const rowOrder = new Map<string, number>();
  for (let c = 0; c <= maxCol; c++) {
    const list = columns.get(c);
    if (!list) continue;
    list.sort((a, b) => {
      const pa = pNodeById.get(a)!;
      const pb = pNodeById.get(b)!;
      const ga = nodeGroupKey(pa);
      const gb = nodeGroupKey(pb);
      if (ga !== gb) return ga.localeCompare(gb);
      return nodeLabel(pa).localeCompare(nodeLabel(pb));
    });
    list.forEach((id, idx) => rowOrder.set(id, idx));
  }

  // 3 forward + backward barycenter sweeps for crossing minimization
  for (let sweep = 0; sweep < 3; sweep++) {
    for (let c = 1; c <= maxCol; c++) {
      const list = columns.get(c);
      if (!list || list.length <= 1) continue;
      list.sort((a, b) => {
        const bary = (id: string): number => {
          const preds = (mainIn.get(id) ?? []).filter(p => (colIndexById.get(p) ?? -1) < c);
          if (preds.length === 0) return rowOrder.get(id) ?? 0;
          const sum = preds.reduce((acc, p) => acc + (rowOrder.get(p) ?? 0), 0);
          return sum / preds.length;
        };
        const ba = bary(a);
        const bb = bary(b);
        if (Math.abs(ba - bb) > 0.01) return ba - bb;
        const pa = pNodeById.get(a)!;
        const pb = pNodeById.get(b)!;
        const ga = nodeGroupKey(pa);
        const gb = nodeGroupKey(pb);
        if (ga !== gb) return ga.localeCompare(gb);
        return nodeLabel(pa).localeCompare(nodeLabel(pb));
      });
      list.forEach((id, idx) => rowOrder.set(id, idx));
    }

    for (let c = maxCol - 1; c >= 0; c--) {
      const list = columns.get(c);
      if (!list || list.length <= 1) continue;
      list.sort((a, b) => {
        const bary = (id: string): number => {
          const succs = (mainOut.get(id) ?? []).filter(s => (colIndexById.get(s) ?? -1) > c);
          if (succs.length === 0) return rowOrder.get(id) ?? 0;
          const sum = succs.reduce((acc, s) => acc + (rowOrder.get(s) ?? 0), 0);
          return sum / succs.length;
        };
        const ba = bary(a);
        const bb = bary(b);
        if (Math.abs(ba - bb) > 0.01) return ba - bb;
        const pa = pNodeById.get(a)!;
        const pb = pNodeById.get(b)!;
        const ga = nodeGroupKey(pa);
        const gb = nodeGroupKey(pb);
        if (ga !== gb) return ga.localeCompare(gb);
        return nodeLabel(pa).localeCompare(nodeLabel(pb));
      });
      list.forEach((id, idx) => rowOrder.set(id, idx));
    }
  }

  // Compute column X offsets & node positions (honoring explicit position if provided on small graphs)
  const colWidth = new Map<number, number>();
  for (let c = 0; c <= maxCol; c++) {
    const list = columns.get(c) ?? [];
    let w = NODE_WIDTH;
    for (const id of list) {
      w = Math.max(w, nodeDimensions(pNodeById.get(id)!).width);
    }
    colWidth.set(c, w);
  }

  const colX = new Map<number, number>();
  let currX = 0;
  for (let c = 0; c <= maxCol; c++) {
    if (!columns.has(c)) continue;
    colX.set(c, currX);
    currX += (colWidth.get(c) ?? NODE_WIDTH) + COLUMN_GAP;
  }

  const posById = new Map<string, { x: number; y: number }>();
  for (let c = 0; c <= maxCol; c++) {
    const list = columns.get(c);
    if (!list) continue;
    const x = colX.get(c) ?? 0;
    let currY = 0;
    for (const id of list) {
      const pn = pNodeById.get(id)!;
      const dims = nodeDimensions(pn);
      if (pn.kind === 'node' && pn.spec.position && Number.isFinite(pn.spec.position.x) && Number.isFinite(pn.spec.position.y)) {
        posById.set(id, { x: pn.spec.position.x, y: pn.spec.position.y });
      } else {
        posById.set(id, { x, y: currY });
      }
      currY += dims.height + ROW_GAP;
    }
  }

  // Place stub nodes adjacent to their anchor
  for (const stub of stubNodes) {
    const anchorPos = posById.get(stub.anchorId);
    const anchorNode = pNodeById.get(stub.anchorId);
    if (!anchorPos || !anchorNode) {
      posById.set(stub.id, { x: 0, y: 0 });
      continue;
    }
    const anchorDims = nodeDimensions(anchorNode);
    if (stub.direction === 'upstream') {
      posById.set(stub.id, {
        x: anchorPos.x - STUB_WIDTH - 64,
        y: anchorPos.y + Math.round((anchorDims.height - STUB_HEIGHT) / 2),
      });
    } else {
      posById.set(stub.id, {
        x: anchorPos.x + anchorDims.width + 64,
        y: anchorPos.y + Math.round((anchorDims.height - STUB_HEIGHT) / 2),
      });
    }
  }

  // Build swimlane metadata when layers exist
  const swimlanes: SwimlaneInfo[] = [];
  if (hasLayers) {
    const layerSpan = new Map<string, { minX: number; maxX: number }>();
    for (const n of mainNodes) {
      const l = nodeLayerKey(n);
      const pos = posById.get(n.id);
      if (!l || !pos) continue;
      const w = nodeDimensions(n).width;
      const existing = layerSpan.get(l);
      if (!existing) {
        layerSpan.set(l, { minX: pos.x, maxX: pos.x + w });
      } else {
        existing.minX = Math.min(existing.minX, pos.x);
        existing.maxX = Math.max(existing.maxX, pos.x + w);
      }
    }
    for (const layer of [...index.doc.layers].sort((a, b) => a.order - b.order)) {
      const span = layerSpan.get(layer.id);
      if (!span) continue;
      swimlanes.push({
        id: layer.id,
        label: layer.label,
        x: span.minX - 24,
        width: span.maxX - span.minX + 48,
        color: layer.color,
      });
    }
  }

  const rfNodes: Node<ProjectedNode>[] = projected.nodes.map(pn => {
    const pos = posById.get(pn.id) ?? { x: 0, y: 0 };
    const type =
      pn.kind === 'supernode'
        ? 'groupSuperNode'
        : pn.kind === 'stub'
        ? 'stubNode'
        : 'explorerNode';
    return {
      id: pn.id,
      type,
      position: {
        x: Number.isFinite(pos.x) ? pos.x : 0,
        y: Number.isFinite(pos.y) ? pos.y : 0,
      },
      data: pn,
    };
  });

  const rfEdges: Edge<ProjectedEdge>[] = projected.edges.map(pe => ({
    id: pe.id,
    source: pe.source,
    target: pe.target,
    label: pe.label,
    data: pe,
    style: edgeStyleForKind(pe.kind, pe.isAggregated),
    labelStyle: { fontSize: 10, fontWeight: 700, fill: '#111827' },
    labelBgStyle: { fill: '#ffffff', fillOpacity: 0.9 },
    labelBgPadding: [4, 2],
    labelBgBorderRadius: 4,
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 14,
      height: 14,
      color: edgeStyleForKind(pe.kind, pe.isAggregated).stroke,
    },
  }));

  return { nodes: rfNodes, edges: rfEdges, swimlanes };
};

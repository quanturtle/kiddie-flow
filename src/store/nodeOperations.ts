import { Node, Edge } from 'reactflow';
import { NodeData, NodeType } from './types';
import {
  createDefaultHandles,
  deriveNodeText,
  generateUniqueNodeId,
  getDefaultDescription,
  getNodeOutput,
  isImageValue,
  resizeHandlesPreservingLabels,
} from './nodeUtils';
import { nodeBehaviors } from './nodeBehaviors';

export type GraphIndexes = {
  nodesById: Record<string, Node<NodeData>>;
  incomingCountById: Record<string, number>;
  outgoingCountById: Record<string, number>;
};

export const buildGraphIndexes = (nodes: Node<NodeData>[], edges: Edge[]): GraphIndexes => {
  const nodesById: Record<string, Node<NodeData>> = {};
  const incomingCountById: Record<string, number> = {};
  const outgoingCountById: Record<string, number> = {};

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    nodesById[n.id] = n;
    incomingCountById[n.id] = 0;
    outgoingCountById[n.id] = 0;
  }

  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    if (e.target) {
      incomingCountById[e.target] = (incomingCountById[e.target] ?? 0) + 1;
    }
    if (e.source) {
      outgoingCountById[e.source] = (outgoingCountById[e.source] ?? 0) + 1;
    }
  }

  return { nodesById, incomingCountById, outgoingCountById };
};

// Reject self-loops and any edge source -> target where target can already reach source (cycle)
export const wouldCreateCycle = (edges: Edge[], source: string | null, target: string | null): boolean => {
  if (!source || !target) return true;
  if (source === target) return true;

  const outgoing = new Map<string, string[]>();
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    const list = outgoing.get(e.source);
    if (list) list.push(e.target);
    else outgoing.set(e.source, [e.target]);
  }

  const visited = new Set<string>([target]);
  const queue: string[] = [target];
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    if (curr === source) return true;
    const nexts = outgoing.get(curr);
    if (nexts) {
      for (let i = 0; i < nexts.length; i++) {
        const nxt = nexts[i];
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
  }

  return false;
};

const shallowEqualRecords = (a: Record<string, string>, b: Record<string, string>): boolean => {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (let i = 0; i < aKeys.length; i++) {
    const k = aKeys[i];
    if (a[k] !== b[k]) return false;
  }
  return true;
};

// Pure immutable topological propagation (Kahn's algorithm) over the reachable downstream subgraph.
// Handles diamond DAGs (A -> B, A -> C, B -> D, C -> D) so D computes once after both B and C are fresh.
export const updateDownstreamNodes = (
  nodes: Node<NodeData>[],
  edges: Edge[],
  sourceNodeIds: string | string[]
): Node<NodeData>[] => {
  const seeds = Array.isArray(sourceNodeIds) ? sourceNodeIds : [sourceNodeIds];
  if (seeds.length === 0 || nodes.length === 0) return nodes;

  const nodeMap = new Map<string, Node<NodeData>>();
  for (let i = 0; i < nodes.length; i++) {
    nodeMap.set(nodes[i].id, nodes[i]);
  }

  const outgoing = new Map<string, Edge[]>();
  const incoming = new Map<string, Edge[]>();
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    const outList = outgoing.get(e.source);
    if (outList) outList.push(e);
    else outgoing.set(e.source, [e]);

    const inList = incoming.get(e.target);
    if (inList) inList.push(e);
    else incoming.set(e.target, [e]);
  }

  // 1. Find all reachable nodes starting from seeds
  const reachable = new Set<string>();
  const reachQueue: string[] = [];
  for (let i = 0; i < seeds.length; i++) {
    const id = seeds[i];
    if (nodeMap.has(id) && !reachable.has(id)) {
      reachable.add(id);
      reachQueue.push(id);
    }
  }

  let rHead = 0;
  while (rHead < reachQueue.length) {
    const curr = reachQueue[rHead++];
    const outs = outgoing.get(curr);
    if (outs) {
      for (let i = 0; i < outs.length; i++) {
        const tgt = outs[i].target;
        if (tgt && nodeMap.has(tgt) && !reachable.has(tgt)) {
          reachable.add(tgt);
          reachQueue.push(tgt);
        }
      }
    }
  }

  if (reachable.size === 0) return nodes;

  // 2. Compute in-degree within the reachable subgraph for Kahn's topological order
  const inDegree = new Map<string, number>();
  reachable.forEach(id => inDegree.set(id, 0));
  reachable.forEach(id => {
    const outs = outgoing.get(id);
    if (outs) {
      for (let i = 0; i < outs.length; i++) {
        const tgt = outs[i].target;
        if (tgt && reachable.has(tgt)) {
          inDegree.set(tgt, (inDegree.get(tgt) ?? 0) + 1);
        }
      }
    }
  });

  const topoQueue: string[] = [];
  inDegree.forEach((deg, id) => {
    if (deg === 0) topoQueue.push(id);
  });

  let anyModified = false;
  let tHead = 0;
  const processed = new Set<string>();

  const processNode = (nodeId: string) => {
    processed.add(nodeId);
    const current = nodeMap.get(nodeId);
    if (!current) return;

    const validHandleIds = new Set(current.data.inputHandles.map(h => h.id));
    const incEdges = incoming.get(nodeId) ?? [];
    const connectedHandles = new Set<string>();
    const nextInputValues: Record<string, string> = {};

    // Carry over any manually stored values only on still-valid unconnected handles if needed,
    // or rebuild strictly from live incoming edges so deleted edges never leave stale keys.
    for (let i = 0; i < incEdges.length; i++) {
      const edge = incEdges[i];
      if (!edge.sourceHandle || !edge.targetHandle) continue;
      if (!validHandleIds.has(edge.targetHandle)) continue;
      const srcNode = nodeMap.get(edge.source);
      if (!srcNode) continue;
      connectedHandles.add(edge.targetHandle);
      nextInputValues[edge.targetHandle] = getNodeOutput(srcNode);
    }

    // Preserve unconnected existing inputValues only if they existed on valid handles without removed edges
    // (Wait: incoming edges are the sole source of inputValues in the DAG; keeping only connected handles ensures
    // removing an edge always clears stale downstream inputValues cleanly.)
    const nextText = deriveNodeText(current.data.type, nextInputValues, current.data.text);

    if (!shallowEqualRecords(current.data.inputValues, nextInputValues) || current.data.text !== nextText) {
      const cloned: Node<NodeData> = {
        ...current,
        data: {
          ...current.data,
          inputValues: nextInputValues,
          text: nextText,
        },
      };
      nodeMap.set(nodeId, cloned);
      anyModified = true;
    }
  };

  while (tHead < topoQueue.length) {
    const curr = topoQueue[tHead++];
    processNode(curr);

    const outs = outgoing.get(curr);
    if (outs) {
      for (let i = 0; i < outs.length; i++) {
        const tgt = outs[i].target;
        if (tgt && reachable.has(tgt)) {
          const nextDeg = (inDegree.get(tgt) ?? 0) - 1;
          inDegree.set(tgt, nextDeg);
          if (nextDeg === 0) {
            topoQueue.push(tgt);
          }
        }
      }
    }
  }

  // Fallback safety in case an imported legacy graph had a cycle
  if (processed.size < reachable.size) {
    reachable.forEach(id => {
      if (!processed.has(id)) processNode(id);
    });
  }

  if (!anyModified) return nodes;
  return nodes.map(n => nodeMap.get(n.id) ?? n);
};

export const collectDownstream = (edges: Edge[], nodeId: string, acc: Set<string>): void => {
  const outgoing = new Map<string, string[]>();
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    if (!e.target) continue;
    const list = outgoing.get(e.source);
    if (list) list.push(e.target);
    else outgoing.set(e.source, [e.target]);
  }

  const stack = [...(outgoing.get(nodeId) ?? [])];
  while (stack.length > 0) {
    const tgt = stack.pop()!;
    if (!acc.has(tgt)) {
      acc.add(tgt);
      const children = outgoing.get(tgt);
      if (children) {
        for (let i = 0; i < children.length; i++) stack.push(children[i]);
      }
    }
  }
};

export const shiftDownstream = (
  nodes: Node<NodeData>[],
  edges: Edge[],
  pivotId: string,
  dx: number
): Node<NodeData>[] => {
  if (dx === 0) return nodes;
  const downstream = new Set<string>();
  collectDownstream(edges, pivotId, downstream);
  if (downstream.size === 0) return nodes;
  return nodes.map(n =>
    downstream.has(n.id) ? { ...n, position: { x: n.position.x + dx, y: n.position.y } } : n
  );
};

const DEFAULT_NODE_WIDTH = 300;
const DEFAULT_NODE_HEIGHT = 150;
const PUSH_GAP = 32;

export type LayoutBox = { left: number; right: number; top: number; bottom: number };

const boxOf = (node: Node<NodeData>, drop: number): LayoutBox => ({
  left: node.position.x,
  right: node.position.x + (node.width ?? DEFAULT_NODE_WIDTH),
  top: node.position.y + drop,
  bottom: node.position.y + drop + (node.height ?? DEFAULT_NODE_HEIGHT),
});

export const boxesOverlap = (a: LayoutBox, b: LayoutBox): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const handleY = (node: Node<NodeData>, drop: number): number =>
  node.position.y + drop + (node.height ?? DEFAULT_NODE_HEIGHT) / 2;

export const segmentHitsBox = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
  box: LayoutBox
): boolean => {
  // Liang–Barsky: true when any part of segment a→b lies inside the box
  const dx = bx - ax;
  const dy = by - ay;
  const p = [-dx, dx, -dy, dy];
  const q = [ax - box.left, box.right - ax, ay - box.top, box.bottom - ay];
  let enter = 0;
  let exit = 1;
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) enter = Math.max(enter, t);
      else exit = Math.min(exit, t);
    }
  }
  return enter <= exit;
};

const bumpDrop = (drops: Map<string, number>, id: string, value: number): boolean => {
  if (value > (drops.get(id) ?? 0)) {
    drops.set(id, value);
    return true;
  }
  return false;
};

// Pre-indexed layout collision solver (no nested nodes.find linear scans)
export const resolveDrops = (
  nodes: Node<NodeData>[],
  edges: Edge[],
  pivotId: string
): Map<string, number> => {
  const nodeById = new Map<string, Node<NodeData>>();
  for (let i = 0; i < nodes.length; i++) {
    nodeById.set(nodes[i].id, nodes[i]);
  }

  const pivot = nodeById.get(pivotId);
  const drops = new Map<string, number>();
  if (!pivot) return drops;
  const pivotBox = boxOf(pivot, 0);

  let changed = true;
  let guard = 0;
  while (changed && guard < 16) {
    changed = false;
    guard++;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (node.id === pivotId) continue;
      const drop = drops.get(node.id) ?? 0;
      const box = boxOf(node, drop);
      let target = drop;

      if (node.position.y > pivot.position.y && boxesOverlap(pivotBox, box)) {
        target = Math.max(target, pivotBox.bottom + PUSH_GAP - node.position.y);
      }

      for (const [moverId, moverDrop] of drops) {
        if (moverId === node.id) continue;
        const mover = nodeById.get(moverId);
        if (!mover) continue;
        const moverBox = boxOf(mover, moverDrop);
        if (box.top > moverBox.top && boxesOverlap(moverBox, box)) {
          target = Math.max(target, moverBox.bottom + PUSH_GAP - node.position.y);
        }
      }
      if (bumpDrop(drops, node.id, target)) changed = true;
    }

    for (let i = 0; i < edges.length; i++) {
      const edge = edges[i];
      if (edge.source === pivotId || edge.target === pivotId) continue;
      const source = nodeById.get(edge.source);
      const targetNode = nodeById.get(edge.target);
      if (!source || !targetNode || targetNode.position.y < pivot.position.y) continue;
      const ax = source.position.x + (source.width ?? DEFAULT_NODE_WIDTH);
      const ay = handleY(source, drops.get(source.id) ?? 0);
      const bx = targetNode.position.x;
      const by = handleY(targetNode, drops.get(targetNode.id) ?? 0);
      if (segmentHitsBox(ax, ay, bx, by, pivotBox)) {
        const cleared = (drops.get(targetNode.id) ?? 0) + (pivotBox.bottom + PUSH_GAP - by);
        if (bumpDrop(drops, targetNode.id, cleared)) changed = true;
      }
    }
  }
  return drops;
};

export const pushOverlaps = (
  nodes: Node<NodeData>[],
  edges: Edge[],
  pivotId: string
): Node<NodeData>[] => {
  const drops = resolveDrops(nodes, edges, pivotId);
  if (drops.size === 0) return nodes;
  return nodes.map(n => {
    const drop = drops.get(n.id);
    return drop ? { ...n, position: { x: n.position.x, y: n.position.y + drop } } : n;
  });
};

export const applyExpansion = (
  nodes: Node<NodeData>[],
  edges: Edge[],
  pivotId: string,
  dW: number,
  dH: number
): Node<NodeData>[] => {
  const widened = shiftDownstream(nodes, edges, pivotId, dW);
  if (dH <= 0) return widened;
  return pushOverlaps(widened, edges, pivotId);
};

// Collects runnable Python ancestors + targets partitioned into parallelizable topological levels
export const collectPythonTopologicalLevels = (
  nodes: Node<NodeData>[],
  edges: Edge[],
  targetIds: string[]
): string[][] => {
  const nodeById = new Map<string, Node<NodeData>>();
  for (let i = 0; i < nodes.length; i++) nodeById.set(nodes[i].id, nodes[i]);

  const incomingByTarget = new Map<string, string[]>();
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    const list = incomingByTarget.get(e.target);
    if (list) list.push(e.source);
    else incomingByTarget.set(e.target, [e.source]);
  }

  // Find all ancestor nodes of targetIds
  const visited = new Set<string>();
  const runnableSet = new Set<string>();

  const visit = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    const parents = incomingByTarget.get(id);
    if (parents) {
      for (let i = 0; i < parents.length; i++) visit(parents[i]);
    }
    const node = nodeById.get(id);
    if (node && nodeBehaviors[node.data.type].isRunnable) {
      runnableSet.add(id);
    }
  };

  for (let i = 0; i < targetIds.length; i++) {
    visit(targetIds[i]);
  }

  if (runnableSet.size === 0) return [];

  // For each runnable node r, find its runnable ancestors (through any intermediate non-runnable nodes too!)
  const runnableDeps = new Map<string, Set<string>>();
  const runnableDependents = new Map<string, Set<string>>();
  runnableSet.forEach(id => {
    runnableDeps.set(id, new Set());
    runnableDependents.set(id, new Set());
  });

  runnableSet.forEach(rId => {
    // BFS backwards from rId's immediate parents to find upstream runnable nodes
    const seen = new Set<string>();
    const stack = [...(incomingByTarget.get(rId) ?? [])];
    while (stack.length > 0) {
      const curr = stack.pop()!;
      if (seen.has(curr)) continue;
      seen.add(curr);
      if (runnableSet.has(curr)) {
        runnableDeps.get(rId)!.add(curr);
        runnableDependents.get(curr)!.add(rId);
      } else {
        const parents = incomingByTarget.get(curr);
        if (parents) {
          for (let i = 0; i < parents.length; i++) stack.push(parents[i]);
        }
      }
    }
  });

  const inDeg = new Map<string, number>();
  let currentLevel: string[] = [];
  runnableSet.forEach(id => {
    const d = runnableDeps.get(id)!.size;
    inDeg.set(id, d);
    if (d === 0) currentLevel.push(id);
  });

  const levels: string[][] = [];
  while (currentLevel.length > 0) {
    levels.push(currentLevel);
    const nextLevel: string[] = [];
    for (let i = 0; i < currentLevel.length; i++) {
      const id = currentLevel[i];
      runnableDependents.get(id)!.forEach(depId => {
        const nextD = (inDeg.get(depId) ?? 0) - 1;
        inDeg.set(depId, nextD);
        if (nextD === 0) nextLevel.push(depId);
      });
    }
    currentLevel = nextLevel;
  }

  return levels;
};

export const collectPythonRunOrder = (
  nodes: Node<NodeData>[],
  edges: Edge[],
  targetId: string
): string[] => {
  return collectPythonTopologicalLevels(nodes, edges, [targetId]).flat();
};

// Ordered ancestor Python module sources for sharing @dataclass / class definitions without re-running them
export const collectPythonAncestorModules = (
  nodes: Node<NodeData>[],
  edges: Edge[],
  nodeId: string
): Array<{ id: string; code: string }> => {
  const order = collectPythonRunOrder(nodes, edges, nodeId);
  const nodeById = new Map(nodes.map(n => [n.id, n]));
  return order
    .filter(id => id !== nodeId)
    .map(id => ({ id, code: nodeById.get(id)?.data.text ?? '' }))
    .filter(m => m.code.trim().length > 0);
};

// Reconcile image nodes between loader and receiver roles while preserving object references when unchanged
const reconcileImageNode = (node: Node<NodeData>, hasIncoming: boolean): Node<NodeData> => {
  const isLoader = !hasIncoming && isImageValue(node.data.text);
  const targetInputs = isLoader ? 0 : 1;
  const targetOutputs = isLoader ? 1 : 0;

  if (
    node.data.inputs === targetInputs &&
    node.data.outputs === targetOutputs &&
    node.data.inputHandles.length === targetInputs &&
    node.data.outputHandles.length === targetOutputs
  ) {
    return node;
  }

  const inputHandles =
    targetInputs === 0 ? [] : resizeHandlesPreservingLabels(node.data.inputHandles, 1, 'input');
  const outputHandles =
    targetOutputs === 0 ? [] : resizeHandlesPreservingLabels(node.data.outputHandles, 1, 'output');

  return {
    ...node,
    data: {
      ...node.data,
      inputs: targetInputs,
      outputs: targetOutputs,
      inputHandles,
      outputHandles,
    },
  };
};

export const reconcileImageNodes = (nodes: Node<NodeData>[], edges: Edge[]): Node<NodeData>[] => {
  const incomingTargets = new Set<string>();
  for (let i = 0; i < edges.length; i++) {
    incomingTargets.add(edges[i].target);
  }

  let changed = false;
  const next = nodes.map(node => {
    if (node.data.type !== 'image') return node;
    const reconciled = reconcileImageNode(node, incomingTargets.has(node.id));
    if (reconciled !== node) changed = true;
    return reconciled;
  });

  return changed ? next : nodes;
};

// Reconcile handles, description, text, and edges when a user switches a node's type in Sidebar
export const reconcileNodeTypeChange = (
  node: Node<NodeData>,
  newType: NodeType,
  edges: Edge[]
): { node: Node<NodeData>; edges: Edge[] } => {
  const oldBehavior = nodeBehaviors[node.data.type];
  const newBehavior = nodeBehaviors[newType];

  const nextInputs = newBehavior.configurableInputs
    ? Math.max(newBehavior.minInputs, node.data.inputs || newBehavior.defaultInputs)
    : newBehavior.defaultInputs;
  const nextOutputs = newBehavior.configurableOutputs
    ? Math.max(newBehavior.minOutputs, node.data.outputs || newBehavior.defaultOutputs)
    : newBehavior.defaultOutputs;

  const nextInputHandles = resizeHandlesPreservingLabels(node.data.inputHandles, nextInputs, 'input');
  const nextOutputHandles = resizeHandlesPreservingLabels(node.data.outputHandles, nextOutputs, 'output');

  const validInIds = new Set(nextInputHandles.map(h => h.id));
  const validOutIds = new Set(nextOutputHandles.map(h => h.id));

  const prunedEdges = edges.filter(edge => {
    if (edge.target === node.id && (!edge.targetHandle || !validInIds.has(edge.targetHandle))) {
      return false;
    }
    if (edge.source === node.id && (!edge.sourceHandle || !validOutIds.has(edge.sourceHandle))) {
      return false;
    }
    return true;
  });

  const nextInputValues: Record<string, string> = {};
  Object.entries(node.data.inputValues).forEach(([k, v]) => {
    if (validInIds.has(k)) nextInputValues[k] = v;
  });

  const nextDescription =
    node.data.description === oldBehavior.description ? newBehavior.description : node.data.description;

  let updatedNode: Node<NodeData> = {
    ...node,
    data: {
      ...node.data,
      type: newType,
      description: nextDescription,
      inputs: nextInputs,
      outputs: nextOutputs,
      inputHandles: nextInputHandles,
      outputHandles: nextOutputHandles,
      inputValues: nextInputValues,
      text: deriveNodeText(newType, nextInputValues, node.data.text),
      isRunning: false,
      runError: undefined,
    },
  };

  if (newType === 'image') {
    const hasIncoming = prunedEdges.some(e => e.target === node.id);
    updatedNode = reconcileImageNode(updatedNode, hasIncoming);
  }

  return { node: updatedNode, edges: prunedEdges };
};

export const createNewNode = (
  type: NodeType,
  existingNodes: Node<NodeData>[],
  explicitPosition?: { x: number; y: number }
): Node<NodeData> => {
  const id = generateUniqueNodeId(existingNodes);
  const lastNode = existingNodes[existingNodes.length - 1];

  const position = explicitPosition ?? {
    x: (lastNode?.position.x ?? 50) + 50,
    y: (lastNode?.position.y ?? 50) + 50,
  };

  const behavior = nodeBehaviors[type];
  const startsEmpty = behavior.isDisplay || type === 'image';
  const defaultCode =
    type === 'python'
      ? `def python_${id}(value):\n    return value`
      : startsEmpty
      ? ''
      : `${type} ${id}`;

  return {
    id,
    type: 'flowNode',
    position,
    data: {
      title: type === 'python' ? `python_${id}` : `${type.charAt(0).toUpperCase() + type.slice(1)} ${id}`,
      description: getDefaultDescription(type),
      text: defaultCode,
      createdAt: new Date().toISOString(),
      type,
      inputs: behavior.defaultInputs,
      outputs: behavior.defaultOutputs,
      inputValues: {},
      inputHandles: createDefaultHandles(behavior.defaultInputs, 'input'),
      outputHandles: createDefaultHandles(behavior.defaultOutputs, 'output'),
      showInputs: false,
      showOutput: false,
      isCollapsed: false,
    },
  };
};

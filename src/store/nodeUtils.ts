import { Edge, Node } from 'reactflow';
import { NodeData, HandleConfig, NodeType } from './types';
import { nodeBehaviors } from './nodeBehaviors';

// Fast deterministic 53-bit string hash (cyrb53) for content-addressed DAG memoization
export const hashString = (str: string, seed = 0): string => {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
};

export const isImageValue = (value?: string): boolean => {
  if (!value) return false;
  return (
    value.startsWith('data:image') ||
    value.startsWith('blob:') ||
    value.startsWith('kf://img/') ||
    /^\/.*\.(png|jpe?g|gif|webp|avif|svg)(\?.*)?$/i.test(value)
  );
};

export const createDefaultHandles = (count: number, prefix: string): HandleConfig[] => {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i + 1}`,
    label: `${prefix}_${i + 1}`,
  }));
};

// Resize handle list while preserving user-customized handle labels on existing slots
export const resizeHandlesPreservingLabels = (
  existing: HandleConfig[],
  newCount: number,
  prefix: string
): HandleConfig[] => {
  return Array.from({ length: newCount }, (_, i) => {
    const prev = existing[i];
    if (prev) {
      return { id: `${prefix}${i + 1}`, label: prev.label };
    }
    return { id: `${prefix}${i + 1}`, label: `${prefix}_${i + 1}` };
  });
};

// Single-pass O(|text|) template substitution without compiling dynamic RegExps or interpreting '$&'/'$1'
export const processNodeText = (
  text: string,
  inputValues: Record<string, string>,
  inputHandles: Array<HandleConfig>
): string => {
  if (!text || inputHandles.length === 0 || !text.includes('{')) {
    return text;
  }
  const labelToValue = new Map<string, string>();
  for (let i = 0; i < inputHandles.length; i++) {
    const handle = inputHandles[i];
    const value = inputValues[handle.id];
    if (value !== undefined) {
      labelToValue.set(handle.label, value);
    }
  }
  if (labelToValue.size === 0) return text;

  return text.replace(/\{([^}]+)\}/g, (match, label: string) => {
    const replacement = labelToValue.get(label);
    return replacement !== undefined ? replacement : match;
  });
};

export const deriveNodeText = (
  type: NodeType,
  inputValues: Record<string, string>,
  currentText: string
): string =>
  // display nodes mirror their inputs by concatenating them; every other node keeps its own text
  nodeBehaviors[type].isDisplay ? Object.values(inputValues).join('\n\n') : currentText;

export const generateUniqueNodeId = (nodes: Node[]): string => {
  let maxId = 0;
  const existingIds = new Set<string>();
  for (let i = 0; i < nodes.length; i++) {
    const idStr = nodes[i].id;
    existingIds.add(idStr);
    const parsed = Number.parseInt(idStr, 10);
    if (!Number.isNaN(parsed) && parsed > maxId) {
      maxId = parsed;
    }
  }
  let candidate = maxId + 1;
  while (existingIds.has(String(candidate))) {
    candidate++;
  }
  return String(candidate);
};

export const getNodeOutput = (node: Node<NodeData>): string => {
  // a runnable node emits whatever its last run produced; everything else templates its text
  if (nodeBehaviors[node.data.type].isRunnable) {
    return node.data.computedOutput ?? '';
  }
  return processNodeText(node.data.text, node.data.inputValues, node.data.inputHandles);
};

export const getPythonArgs = (data: NodeData): string[] => {
  // inputs passed positionally to the node's function, in handle order
  return data.inputHandles.map(handle => data.inputValues[handle.id] ?? '');
};

export const toPythonFunctionName = (title: string): string => {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const safe = slug || 'run';
  return /^[0-9]/.test(safe) ? `_${safe}` : safe;
};

export const getDefaultDescription = (type: NodeType): string => nodeBehaviors[type].description;

// Extract ancestor Python type definitions (imports, @dataclass, classes) without function invocations
export const collectPythonAncestorCodeHash = (
  nodeId: string,
  nodesById: Record<string, Node<NodeData>>,
  edges: Edge[]
): string => {
  const visited = new Set<string>();
  const parts: string[] = [];

  const walk = (id: string) => {
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (e.target === id && !visited.has(e.source)) {
        visited.add(e.source);
        walk(e.source);
        const srcNode = nodesById[e.source];
        if (srcNode && nodeBehaviors[srcNode.data.type].isRunnable) {
          parts.push(srcNode.data.text);
        }
      }
    }
  };

  walk(nodeId);
  return hashString(parts.join('\n---\n'));
};

// Content-addressed signature for a Python node: hashes its code, function name, ancestor defs, and live input values/refs
export const computePythonNodeSignature = (
  node: Node<NodeData>,
  nodesById: Record<string, Node<NodeData>>,
  edges: Edge[]
): string => {
  const fnName = toPythonFunctionName(node.data.title);
  const ancestorHash = collectPythonAncestorCodeHash(node.id, nodesById, edges);

  const argTokens = node.data.inputHandles.map(handle => {
    const incomingEdge = edges.find(e => e.target === node.id && e.targetHandle === handle.id);
    if (incomingEdge) {
      const src = nodesById[incomingEdge.source];
      if (src) {
        if (nodeBehaviors[src.data.type].isRunnable) {
          // Depend on upstream runnable node's current signature so upstream code/input edits immediately mark downstream stale!
          const upstreamSig = computePythonNodeSignature(src, nodesById, edges);
          const refOrOut = src.data.outputRef ?? src.data.computedOutput ?? '';
          return `py:${src.id}:${upstreamSig}:${hashString(refOrOut)}`;
        }
        return `val:${hashString(getNodeOutput(src))}`;
      }
    }
    return `raw:${hashString(node.data.inputValues[handle.id] ?? '')}`;
  });

  return hashString(`${fnName}|${hashString(node.data.text)}|${ancestorHash}|${argTokens.join(',')}`);
};

export const isPythonNodeStale = (
  node: Node<NodeData>,
  nodesById: Record<string, Node<NodeData>>,
  edges: Edge[]
): boolean => {
  if (!nodeBehaviors[node.data.type].isRunnable) return false;
  if (!node.data.lastRunHash) return false;
  return node.data.lastRunHash !== computePythonNodeSignature(node, nodesById, edges);
};

import { describe, expect, it, beforeEach } from 'vitest';
import { Edge, Node } from 'reactflow';
import { NodeData } from '../types';
import {
  computePythonNodeSignature,
  createDefaultHandles,
  generateUniqueNodeId,
  isImageValue,
  isPythonNodeStale,
  processNodeText,
} from '../nodeUtils';
import {
  buildGraphIndexes,
  collectPythonRunOrder,
  collectPythonTopologicalLevels,
  createNewNode,
  reconcileImageNodes,
  reconcileNodeTypeChange,
  resolveDrops,
  segmentHitsBox,
  updateDownstreamNodes,
  wouldCreateCycle,
} from '../nodeOperations';
import { useStore } from '../flowStore';

const makeNode = (
  id: string,
  type: NodeData['type'],
  overrides: Partial<NodeData> = {},
  pos = { x: 0, y: 0 },
  dims?: { width?: number; height?: number }
): Node<NodeData> => ({
  id,
  type: 'flowNode',
  position: pos,
  ...dims,
  data: {
    title: overrides.title ?? `${type}_${id}`,
    description: overrides.description ?? '',
    text: overrides.text ?? '',
    createdAt: '2026-01-01T00:00:00.000Z',
    type,
    inputs: overrides.inputs ?? 1,
    outputs: overrides.outputs ?? 1,
    inputValues: overrides.inputValues ?? {},
    inputHandles: overrides.inputHandles ?? createDefaultHandles(overrides.inputs ?? 1, 'input'),
    outputHandles:
      overrides.outputHandles ?? createDefaultHandles(overrides.outputs ?? 1, 'output'),
    ...overrides,
  },
});

describe('processNodeText (single-pass & safe templating)', () => {
  it('replaces multiple placeholders in a single pass without cascading', () => {
    const handles = [
      { id: 'input1', label: 'a' },
      { id: 'input2', label: 'b' },
    ];
    const values = { input1: '{b}', input2: 'WORLD' };
    expect(processNodeText('Hello {a} and {b}!', values, handles)).toBe(
      'Hello {b} and WORLD!'
    );
  });

  it('safely handles regex metacharacters in custom handle labels and $ in replacement values', () => {
    const handles = [{ id: 'input1', label: 'price($)[0]+*' }];
    const values = { input1: '$100 $& $$ $1' };
    expect(processNodeText('Total: {price($)[0]+*}', values, handles)).toBe(
      'Total: $100 $& $$ $1'
    );
  });

  it('leaves unknown placeholders untouched', () => {
    const handles = [{ id: 'input1', label: 'known' }];
    expect(processNodeText('{known} / {unknown}', { input1: 'OK' }, handles)).toBe(
      'OK / {unknown}'
    );
  });
});

describe('isImageValue', () => {
  it('detects data URIs, blob URLs, and static public image paths', () => {
    expect(isImageValue('data:image/png;base64,iVBOR')).toBe(true);
    expect(isImageValue('blob:http://localhost:5173/1234-5678')).toBe(true);
    expect(isImageValue('/cat.jpg')).toBe(true);
    expect(isImageValue('plain text')).toBe(false);
    expect(isImageValue('')).toBe(false);
  });
});

describe('updateDownstreamNodes (immutability & diamond-DAG topological order)', () => {
  it('propagates diamond DAGs (A -> B, A -> C, B -> D, C -> D) without stale branches or mutation', () => {
    const nodeA = makeNode('A', 'source', {
      inputs: 0,
      inputHandles: [],
      text: 'seed',
    });
    const nodeB = makeNode('B', 'text', { text: 'B({input_1})' });
    const nodeC = makeNode('C', 'text', { text: 'C({input_1})' });
    const nodeD = makeNode('D', 'text', {
      inputs: 2,
      inputHandles: createDefaultHandles(2, 'input'),
      text: '{input_1} + {input_2}',
    });
    const nodeE = makeNode('E', 'result', { outputs: 0, outputHandles: [] });

    const originalNodes = [nodeA, nodeB, nodeC, nodeD, nodeE];
    const snapshotBInputs = { ...nodeB.data.inputValues };

    const edges: Edge[] = [
      { id: 'eAB', source: 'A', target: 'B', sourceHandle: 'output1', targetHandle: 'input1' },
      { id: 'eAC', source: 'A', target: 'C', sourceHandle: 'output1', targetHandle: 'input1' },
      { id: 'eBD', source: 'B', target: 'D', sourceHandle: 'output1', targetHandle: 'input1' },
      { id: 'eCD', source: 'C', target: 'D', sourceHandle: 'output1', targetHandle: 'input2' },
      { id: 'eDE', source: 'D', target: 'E', sourceHandle: 'output1', targetHandle: 'input1' },
    ];

    const updated = updateDownstreamNodes(originalNodes, edges, 'A');

    // Original node objects must not be mutated in place
    expect(nodeB.data.inputValues).toEqual(snapshotBInputs);
    expect(nodeE.data.text).toBe('');

    const updatedE = updated.find(n => n.id === 'E')!;
    expect(updatedE.data.text).toBe('B(seed) + C(seed)');

    // Re-running with identical state preserves object references for React.memo
    const secondPass = updateDownstreamNodes(updated, edges, 'A');
    expect(secondPass).toBe(updated);
  });
});

describe('wouldCreateCycle', () => {
  const edges: Edge[] = [
    { id: 'e1', source: '1', target: '2' },
    { id: 'e2', source: '2', target: '3' },
  ];

  it('rejects self-loops and multi-hop cycles while allowing diamond branches', () => {
    expect(wouldCreateCycle(edges, '1', '1')).toBe(true);
    expect(wouldCreateCycle(edges, '3', '1')).toBe(true);
    expect(wouldCreateCycle(edges, '2', '1')).toBe(true);
    expect(wouldCreateCycle(edges, '1', '3')).toBe(false);
  });
});

describe('Liang–Barsky segmentHitsBox & resolveDrops collision solver', () => {
  const box = { left: 100, right: 200, top: 100, bottom: 200 };

  it('accurately detects segment-box intersections', () => {
    expect(segmentHitsBox(50, 150, 250, 150, box)).toBe(true);
    expect(segmentHitsBox(120, 120, 180, 180, box)).toBe(true);
    expect(segmentHitsBox(50, 50, 250, 50, box)).toBe(false);
    expect(segmentHitsBox(50, 50, 90, 90, box)).toBe(false);
  });

  it('pushes overlapping lower nodes down with breathing room', () => {
    const pivot = makeNode('1', 'python', {}, { x: 0, y: 0 }, { width: 400, height: 300 });
    const below = makeNode('2', 'image', {}, { x: 50, y: 180 }, { width: 300, height: 150 });
    const clear = makeNode('3', 'source', {}, { x: 900, y: 180 }, { width: 300, height: 150 });

    const drops = resolveDrops([pivot, below, clear], [], '1');
    expect(drops.get('2')).toBe(300 + 32 - 180);
    expect(drops.has('3')).toBe(false);
  });
});

describe('collectPythonTopologicalLevels & collectPythonRunOrder', () => {
  it('groups independent branches into the same parallel level and orders chains sequentially', () => {
    const nodes = [
      makeNode('cat', 'image', { text: '/cat.jpg' }),
      makeNode('gray', 'python', { title: 'grayscale' }),
      makeNode('blur', 'python', { title: 'blur' }),
      makeNode('merge', 'python', { title: 'merge', inputs: 2 }),
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'cat', target: 'gray', sourceHandle: 'output1', targetHandle: 'input1' },
      { id: 'e2', source: 'cat', target: 'blur', sourceHandle: 'output1', targetHandle: 'input1' },
      { id: 'e3', source: 'gray', target: 'merge', sourceHandle: 'output1', targetHandle: 'input1' },
      { id: 'e4', source: 'blur', target: 'merge', sourceHandle: 'output1', targetHandle: 'input2' },
    ];

    const levels = collectPythonTopologicalLevels(nodes, edges, ['merge']);
    expect(levels).toHaveLength(2);
    expect(levels[0].sort()).toEqual(['blur', 'gray']);
    expect(levels[1]).toEqual(['merge']);

    const flatOrder = collectPythonRunOrder(nodes, edges, 'merge');
    expect(flatOrder.indexOf('gray')).toBeLessThan(flatOrder.indexOf('merge'));
    expect(flatOrder.indexOf('blur')).toBeLessThan(flatOrder.indexOf('merge'));
  });
});

describe('reconcileImageNodes & reconcileNodeTypeChange', () => {
  it('preserves exact node references when image role is unchanged and flips cleanly when image loads', () => {
    const emptyImg = makeNode('img1', 'image', {
      inputs: 1,
      outputs: 0,
      inputHandles: createDefaultHandles(1, 'input'),
      outputHandles: [],
      text: '',
    });
    const first = reconcileImageNodes([emptyImg], []);
    expect(first[0]).toBe(emptyImg);

    const loadedImg = { ...emptyImg, data: { ...emptyImg.data, text: 'blob:http://localhost/1' } };
    const second = reconcileImageNodes([loadedImg], []);
    expect(second[0].data.inputs).toBe(0);
    expect(second[0].data.outputs).toBe(1);
  });

  it('prunes invalid incoming edges when switching a node to source and outgoing edges when switching to result', () => {
    const mid = makeNode('2', 'text');
    const edges: Edge[] = [
      { id: 'in', source: '1', target: '2', sourceHandle: 'output1', targetHandle: 'input1' },
      { id: 'out', source: '2', target: '3', sourceHandle: 'output1', targetHandle: 'input1' },
    ];

    const asSource = reconcileNodeTypeChange(mid, 'source', edges);
    expect(asSource.node.data.inputs).toBe(0);
    expect(asSource.edges.map(e => e.id)).toEqual(['out']);

    const asResult = reconcileNodeTypeChange(mid, 'result', edges);
    expect(asResult.node.data.outputs).toBe(0);
    expect(asResult.edges.map(e => e.id)).toEqual(['in']);
  });
});

describe('node creation, staleness hashing, and store history/deletion', () => {
  beforeEach(() => {
    useStore.getState().resetDemo();
  });

  it('creates unique IDs safely even when all nodes have been deleted', () => {
    expect(generateUniqueNodeId([])).toBe('1');
    const created = createNewNode('text', [], { x: 250, y: 300 });
    expect(created.id).toBe('1');
    expect(created.position).toEqual({ x: 250, y: 300 });
  });

  it('detects staleness when upstream source text or Python code changes', () => {
    const src = makeNode('1', 'source', { inputs: 0, inputHandles: [], text: '1, 2, 3' });
    const py = makeNode('2', 'python', {
      title: 'sort_dedupe',
      text: 'def sort_dedupe(x): return x',
    });
    const edges: Edge[] = [
      { id: 'e1-2', source: '1', target: '2', sourceHandle: 'output1', targetHandle: 'input1' },
    ];
    const idx = buildGraphIndexes([src, py], edges);
    const sig1 = computePythonNodeSignature(py, idx.nodesById, edges);

    const ranPy: Node<NodeData> = { ...py, data: { ...py.data, lastRunHash: sig1 } };
    const idxAfterRun = buildGraphIndexes([src, ranPy], edges);
    expect(isPythonNodeStale(ranPy, idxAfterRun.nodesById, edges)).toBe(false);

    // Edit upstream source node -> downstream Python node immediately becomes stale!
    const editedSrc: Node<NodeData> = { ...src, data: { ...src.data, text: '1, 2, 3, 4' } };
    const idxEdited = buildGraphIndexes([editedSrc, ranPy], edges);
    expect(isPythonNodeStale(ranPy, idxEdited.nodesById, edges)).toBe(true);
  });

  it('clears selectedNode on deletion, preserves custom handle labels, prunes orphaned edges, and supports undo/redo', () => {
    const store = useStore.getState();
    const initialCount = store.nodes.length;

    const newId = store.addNode('text', { x: 120, y: 140 });
    expect(useStore.getState().nodes.length).toBe(initialCount + 1);

    // Customize handle label, then add another input -> custom label must survive!
    useStore.getState().updateHandleLabel(newId, 'input1', 'custom_key', true);
    useStore.getState().updateNodeConfig(newId, { inputs: 2 });
    const grown = useStore.getState().nodesById[newId];
    expect(grown.data.inputHandles[0].label).toBe('custom_key');
    expect(grown.data.inputHandles[1].label).toBe('input_2');

    // Select and delete node -> selectedNode must clear to null
    useStore.getState().setSelectedNode(newId);
    expect(useStore.getState().selectedNode).toBe(newId);
    useStore.getState().deleteNode(newId);
    expect(useStore.getState().selectedNode).toBeNull();
    expect(useStore.getState().nodesById[newId]).toBeUndefined();

    // Undo deletion -> node returns with its custom handle labels intact!
    useStore.getState().undo();
    expect(useStore.getState().nodesById[newId]?.data.inputHandles[0].label).toBe('custom_key');

    // Redo deletion -> node is removed again
    useStore.getState().redo();
    expect(useStore.getState().nodesById[newId]).toBeUndefined();
  });

  it('clears grandchild display nodes when an upstream edge is removed', () => {
    useStore.getState().importFlow({
      version: 1,
      nodes: [
        makeNode('1', 'source', { inputs: 0, inputHandles: [], text: 'hello' }),
        makeNode('2', 'text', { text: 'wrapped:{input_1}' }),
        makeNode('3', 'result', { outputs: 0, outputHandles: [] }),
      ],
      edges: [
        { id: 'e12', source: '1', target: '2', sourceHandle: 'output1', targetHandle: 'input1' },
        { id: 'e23', source: '2', target: '3', sourceHandle: 'output1', targetHandle: 'input1' },
      ],
    });

    expect(useStore.getState().nodesById['3'].data.text).toBe('wrapped:hello');

    // Remove edge e12 -> node 2 loses input_1, and grandchild node 3 updates immediately!
    useStore.getState().onEdgesChange([{ id: 'e12', type: 'remove' }]);
    expect(useStore.getState().nodesById['2'].data.inputValues).toEqual({});
    expect(useStore.getState().nodesById['3'].data.text).toBe('wrapped:{input_1}');
  });
});

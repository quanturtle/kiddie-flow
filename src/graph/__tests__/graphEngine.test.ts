import { describe, expect, it } from 'vitest';
import { applyGraphPatch, parseGraphInput, serializeGraphToNdjson } from '../parser';
import {
  buildGraphIndex,
  computeAutoLens,
  projectGraph,
  queryGraphIndex,
  traceColumnLineage,
} from '../graphIndex';
import { layoutProjectedGraph } from '../layout';
import { computeTransformDiff } from '../diffEngine';
import { createDemoExplorerGraph } from '../demoPipeline';
import { GraphDocument, GraphNodeSpec, KF_GRAPH_FORMAT, createDefaultLens } from '../types';

describe('kf-graph/v1 parser & serializer', () => {
  it('parses valid single JSON and round-trips through NDJSON', () => {
    const demo = createDemoExplorerGraph();
    const fromJson = parseGraphInput(JSON.stringify(demo));
    expect(fromJson.ok).toBe(true);
    if (!fromJson.ok || fromJson.kind !== 'kf-graph') return;

    const ndjson = serializeGraphToNdjson(fromJson.document);
    const parsed = parseGraphInput(ndjson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.kind !== 'kf-graph') return;
    expect(parsed.document.nodes.length).toBe(fromJson.document.nodes.length);
    expect(parsed.document.edges.length).toBe(fromJson.document.edges.length);
    expect(parsed.document.traces.length).toBe(fromJson.document.traces.length);
    expect(parsed.document.stories.length).toBe(fromJson.document.stories.length);
  });

  it('ignores comments/blank lines in NDJSON and reports exact line numbers on errors', () => {
    const ndjson = [
      '# header comment',
      '{"format":"kf-graph/v1","record":"meta","title":"Test"}',
      '',
      '{"record":"node","id":"a","label":"A","kind":"source"}',
      '{bad json}',
    ].join('\n');
    const res = parseGraphInput(ndjson);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors[0]).toContain('Line 5');
  });

  it('detects legacy Kiddie Flow v1 JSON', () => {
    const res = parseGraphInput(JSON.stringify({ version: 1, nodes: [], edges: [] }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.kind).toBe('legacy-flow');
  });

  it('applies GraphPatch immutably (upsert & remove nodes/edges)', () => {
    const base: GraphDocument = {
      format: KF_GRAPH_FORMAT,
      meta: { title: 'Base' },
      layers: [],
      groups: [],
      nodes: [
        { id: 'n1', label: 'N1', kind: 'source' },
        { id: 'n2', label: 'N2', kind: 'dataset' },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2', kind: 'data' }],
      traces: [],
      stories: [],
    };
    const patched = applyGraphPatch(base, {
      upsertNodes: [{ id: 'n3', label: 'N3', kind: 'sink' }],
      upsertEdges: [{ source: 'n1', target: 'n3', kind: 'data' }],
      removeNodeIds: ['n2'],
    });
    expect(base.nodes).toHaveLength(2);
    expect(patched.nodes.map(n => n.id)).toEqual(['n1', 'n3']);
    expect(patched.edges.every(e => e.target !== 'n2')).toBe(true);
  });
});

describe('massive graph indexing, projection, and layout (1,500 nodes)', () => {
  const buildMassiveGraph = (): GraphDocument => {
    const layers = [
      { id: 'bronze', label: 'Bronze', order: 0 },
      { id: 'staging', label: 'Staging', order: 1 },
      { id: 'silver', label: 'Silver', order: 2 },
    ];
    const groups = Array.from({ length: 15 }, (_, i) => ({
      id: `grp_${i}`,
      label: `Group ${i}`,
      layer: i < 5 ? 'bronze' : i < 10 ? 'staging' : 'silver',
    }));
    const nodes: GraphNodeSpec[] = [
      { id: 'hub_registry', label: 'registry', kind: 'hub', layer: 'bronze', group: 'grp_0' },
      { id: 'hub_ledger', label: 'ledger', kind: 'hub', layer: 'staging', group: 'grp_5' },
    ];
    for (let i = 0; i < 1498; i++) {
      const grpIdx = i % 15;
      nodes.push({
        id: `n_${i}`,
        label: `table_${i}`,
        kind: i < 500 ? ('source' as const) : ('dataset' as const),
        layer: groups[grpIdx].layer,
        group: groups[grpIdx].id,
      });
    }
    const edges = [];
    for (let i = 0; i < 1400; i++) {
      edges.push({ source: `n_${i}`, target: `n_${i + 98}`, kind: 'data' as const });
      if (i % 20 === 0) {
        edges.push({ source: 'hub_registry', target: `n_${i}`, kind: 'metadata' as const });
        edges.push({ source: `n_${i}`, target: 'hub_ledger', kind: 'metadata' as const });
      }
    }
    return {
      format: KF_GRAPH_FORMAT,
      meta: { title: 'Massive 1500' },
      layers,
      groups,
      nodes,
      edges,
      traces: [],
      stories: [],
    };
  };

  it('auto-aggregates, suppresses hubs, slices lineage cones, and lays out without NaNs', () => {
    const doc = buildMassiveGraph();
    const index = buildGraphIndex(doc);
    expect(index.hubIds.has('hub_registry')).toBe(true);
    expect(index.hubIds.has('hub_ledger')).toBe(true);

    const autoLens = computeAutoLens(index);
    expect(autoLens.aggregateBy).toBe('group');

    const macro = projectGraph(index, autoLens);
    expect(macro.nodes.length).toBeLessThanOrEqual(20);
    expect(macro.hiddenHubCount).toBe(2);

    const coneLens = createDefaultLens({
      aggregateBy: 'none',
      focusIds: ['n_200'],
      upstreamHops: 2,
      downstreamHops: 2,
      hideHubs: true,
    });
    const cone = projectGraph(index, coneLens);
    expect(cone.nodes.some(n => n.kind === 'node' && n.id === 'n_200')).toBe(true);
    expect(cone.nodes.some(n => n.kind === 'node' && n.id === 'hub_registry')).toBe(false);

    const layout = layoutProjectedGraph(cone, index);
    for (const rfNode of layout.nodes) {
      expect(Number.isFinite(rfNode.position.x)).toBe(true);
      expect(Number.isFinite(rfNode.position.y)).toBe(true);
    }

    const summary = queryGraphIndex(index, { action: 'summary' });
    expect(summary.nodes).toBe(1500);
  });
});

describe('computeTransformDiff & traceColumnLineage', () => {
  it('computes row cardinality and field-level diffs from table samples', () => {
    const diff = computeTransformDiff({
      sampleIn: {
        format: 'table',
        rows: [
          { order_id: '1', sku: ' abc ', amount_cents: 500 },
          { order_id: '1', sku: 'abc', amount_cents: 500 },
        ],
      },
      sampleOut: {
        format: 'table',
        rows: [{ order_id: '1', sku: 'ABC', amount_usd: 5.0 }],
      },
    });
    expect(diff.rowBadge).toBe('2 → 1');
    expect(diff.rowChangeKind).toBe('deduped');
    expect(diff.columnsAdded).toEqual(['amount_usd']);
    expect(diff.columnsRemoved).toEqual(['amount_cents']);
    expect(diff.columnsChanged).toEqual(['sku']);
  });

  it('traces column lineage upstream and downstream across the demo pipeline', () => {
    const demo = createDemoExplorerGraph();
    const index = buildGraphIndex(demo);
    const lineage = traceColumnLineage(index, 'stg:orders_items_clean', 'amount_usd');
    expect(lineage.nodeIds.has('bronze:order_items')).toBe(true);
    expect(lineage.nodeIds.has('silver:orders_enriched')).toBe(true);
    expect(lineage.nodeIds.has('gold:customer_360')).toBe(true);
  });
});

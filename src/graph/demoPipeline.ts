import {
  GraphDocument,
  GraphEdgeSpec,
  GraphGroup,
  GraphLayer,
  GraphNodeSpec,
  KF_GRAPH_FORMAT,
  SpecimenTrace,
  WalkthroughStory,
} from './types';

export const createDemoExplorerGraph = (): GraphDocument => {
  const layers: GraphLayer[] = [
    { id: 'raw', label: 'Raw Feeds', order: 0, color: '#e4e4e7', description: 'External object storage & webhook feeds' },
    { id: 'bronze', label: 'Bronze (Parsed)', order: 1, color: '#fed7aa', description: 'Append-only parsed & exploded raw records' },
    { id: 'staging', label: 'Staging (Clean)', order: 2, color: '#a7f3d0', description: 'Deduplicated, typed per-feed stagers' },
    { id: 'silver', label: 'Silver (Unified)', order: 3, color: '#bfdbfe', description: 'Cross-source conformed entities' },
    { id: 'gold', label: 'Gold (Serving)', order: 4, color: '#fef08a', description: 'Search, analytics, and vector-ready marts' },
  ];

  const groups: GraphGroup[] = [
    { id: 'raw_feeds', label: 'Publisher Archives', layer: 'raw', description: 'Upstream raw XML/JSON archives' },
    { id: 'bronze_orders', label: 'Bronze Orders (Exploded)', layer: 'bronze', description: '1 raw order XML → 24 child tables' },
    { id: 'bronze_catalog', label: 'Bronze Catalog', layer: 'bronze', description: 'Product & SKU snapshots' },
    { id: 'bronze_events', label: 'Bronze Clickstream', layer: 'bronze', description: 'Partitioned event logs' },
    { id: 'stg_orders', label: 'Staging Orders', layer: 'staging', description: 'Order normalization & delivery folding' },
    { id: 'stg_catalog', label: 'Staging Catalog', layer: 'staging', description: 'SKU & taxonomy standardization' },
    { id: 'stg_events', label: 'Staging Events', layer: 'staging', description: 'Sessionization & bot filtering' },
    { id: 'silver_core', label: 'Silver Core Entities', layer: 'silver', description: 'Conformed orders, customers, and products' },
    { id: 'gold_marts', label: 'Gold Serving Marts', layer: 'gold', description: 'Customer 360 & search index tables' },
    { id: 'ops_hubs', label: 'Platform Ledgers (Hubs)', layer: 'staging', description: 'High-degree metadata & file registry hubs' },
  ];

  const nodes: GraphNodeSpec[] = [];
  const edges: GraphEdgeSpec[] = [];

  // 2 High-degree Hub tables (touching 40+ nodes each so Hub Suppression is immediately visible)
  nodes.push(
    {
      id: 'hub:ingested_files',
      label: 'registry.ingested_files',
      kind: 'hub',
      layer: 'bronze',
      group: 'ops_hubs',
      subtype: 'Registry',
      description: 'Append-only ledger of every raw archive file, byte size, and transform version.',
      metrics: { rows: '148,200', readers: 44 },
      sourceRef: { repo: 'data-platform', path: 'models/registry/ingested_files.sql', line: 1 },
    },
    {
      id: 'hub:pipeline_ledger',
      label: 'metadata.folded_deliveries',
      kind: 'hub',
      layer: 'staging',
      group: 'ops_hubs',
      subtype: 'Ledger',
      description: 'Tracks which raw deliveries have been folded into incremental staging/silver tables.',
      metrics: { rows: '912,450', writers: 40 },
      sourceRef: { repo: 'data-platform', path: 'macros/shared__record_folded.sql', line: 12 },
    }
  );

  // Featured specimen pipeline nodes (with full schemas, code, and sampleIn/sampleOut)
  nodes.push(
    {
      id: 'raw:orders_xml',
      label: 'orders_daily_2026_12.xml.gz',
      kind: 'source',
      layer: 'raw',
      group: 'raw_feeds',
      subtype: 'XML Archive',
      description: 'Daily compressed XML archive from upstream order gateway.',
      metrics: { files: 365, size: '48.2 GiB' },
      sampleOut: {
        format: 'xml',
        raw: `<order id="ORD-90412" currency="USD" ts="2026-12-24T18:10:00Z">\n  <customer id="CUST-771" tier="pro"/>\n  <items>\n    <item sku="SKU-101" qty="2" price_cents="1500"/>\n    <item sku="SKU-204" qty="1" price_cents="4900"/>\n  </items>\n</order>`,
      },
    },
    {
      id: 'bronze:orders_raw',
      label: 'bronze_orders__documents',
      kind: 'transform',
      layer: 'bronze',
      group: 'bronze_orders',
      subtype: 'Rust Parser',
      description: 'Parses XML envelopes into flat NDJSON parent rows + exploded line-item child rows.',
      metrics: { rows: '14.2M', version: 'v9' },
      sourceRef: { repo: 'etl-rust', path: 'src/parsers/orders.rs', line: 42, symbol: 'explode_order_xml' },
      transform: {
        language: 'rust',
        operations: ['PARSE XML', 'EXPLODE_CHILDREN', 'HASH_DIGEST'],
        code: `pub fn explode_order_xml(doc: &OrderXml) -> (OrderRow, Vec<OrderItemRow>) {\n    let parent = OrderRow { order_id: doc.id, customer_id: doc.customer.id, currency: doc.currency };\n    let items = doc.items.iter().enumerate().map(|(i, it)| OrderItemRow {\n        order_id: doc.id,\n        line_seq: i + 1,\n        sku: it.sku,\n        amount_cents: it.qty * it.price_cents,\n    }).collect();\n    (parent, items)\n}`,
        schemaDelta: { added: ['_source_file', 'line_seq', 'amount_cents'], removed: ['raw_xml'] },
      },
      schema: [
        { name: 'order_id', type: 'STRING', key: 'pk', from: ['raw:orders_xml.id'] },
        { name: 'customer_id', type: 'STRING', key: 'fk', from: ['raw:orders_xml.customer.id'] },
        { name: 'currency', type: 'STRING' },
        { name: '_source_file', type: 'STRING', key: 'cluster' },
      ],
      sampleIn: {
        format: 'json',
        raw: JSON.stringify({ id: 'ORD-90412', customer_id: 'CUST-771', items: [{ sku: 'SKU-101', qty: 2, price_cents: 1500 }, { sku: 'SKU-204', qty: 1, price_cents: 4900 }] }, null, 2),
      },
      sampleOut: {
        format: 'table',
        columns: ['order_id', 'line_seq', 'sku', 'amount_cents', '_source_file'],
        rows: [
          { order_id: 'ORD-90412', line_seq: 1, sku: 'SKU-101', amount_cents: 3000, _source_file: 'orders_daily_2026_12.xml.gz' },
          { order_id: 'ORD-90412', line_seq: 2, sku: 'SKU-204', amount_cents: 4900, _source_file: 'orders_daily_2026_12.xml.gz' },
        ],
        totalRows: 2,
      },
    },
    {
      id: 'bronze:order_items',
      label: 'bronze_orders__items',
      kind: 'dataset',
      layer: 'bronze',
      group: 'bronze_orders',
      subtype: 'Bronze Table',
      description: 'Exploded child table storing one row per order line item.',
      metrics: { rows: '38.7M', clustering: 'order_id' },
      schema: [
        { name: 'order_id', type: 'STRING', key: 'fk', from: ['bronze:orders_raw.order_id'] },
        { name: 'line_seq', type: 'INT64', key: 'pk' },
        { name: 'sku', type: 'STRING' },
        { name: 'amount_cents', type: 'INT64' },
        { name: '_source_file', type: 'STRING' },
      ],
    },
    {
      id: 'stg:orders_items_clean',
      label: 'stg_orders__items',
      kind: 'transform',
      layer: 'staging',
      group: 'stg_orders',
      subtype: 'T1 Staging',
      description: 'Deduplicates reshipped deliveries by delivery_order and converts cents to USD.',
      metrics: { rows: '31.4M', deduped: '18.8%' },
      sourceRef: { repo: 'medallion-dbt', path: 'models/staging/stg_orders__items.sql', line: 1 },
      transform: {
        language: 'sql',
        operations: ['DEDUP_DELIVERY', 'CAST_NUMERIC', 'COMPUTE_USD'],
        code: `SELECT\n  order_id,\n  line_seq,\n  UPPER(TRIM(sku)) AS sku,\n  ROUND(amount_cents / 100.0, 2) AS amount_usd\nFROM {{ source('bronze', 'bronze_orders__items') }}\nQUALIFY ROW_NUMBER() OVER (\n  PARTITION BY order_id, line_seq\n  ORDER BY {{ shared__delivery_order('_source_file') }} DESC\n) = 1`,
        schemaDelta: {
          added: ['amount_usd'],
          removed: ['amount_cents', '_source_file'],
          modified: [{ column: 'sku', change: 'UPPER(TRIM(sku))' }],
        },
      },
      schema: [
        { name: 'order_id', type: 'STRING', key: 'pk', from: ['bronze:order_items.order_id'] },
        { name: 'line_seq', type: 'INT64', key: 'pk', from: ['bronze:order_items.line_seq'] },
        { name: 'sku', type: 'STRING', from: ['bronze:order_items.sku'] },
        { name: 'amount_usd', type: 'NUMERIC', from: ['bronze:order_items.amount_cents'] },
      ],
      sampleIn: {
        format: 'table',
        columns: ['order_id', 'line_seq', 'sku', 'amount_cents', '_source_file'],
        rows: [
          { order_id: 'ORD-90412', line_seq: 1, sku: ' sku-101 ', amount_cents: 3000, _source_file: 'orders_daily_r1.xml.gz' },
          { order_id: 'ORD-90412', line_seq: 1, sku: 'SKU-101', amount_cents: 3000, _source_file: 'orders_daily_r2.xml.gz' },
        ],
      },
      sampleOut: {
        format: 'table',
        columns: ['order_id', 'line_seq', 'sku', 'amount_usd'],
        rows: [
          { order_id: 'ORD-90412', line_seq: 1, sku: 'SKU-101', amount_usd: 30.0 },
        ],
      },
    },
    {
      id: 'silver:orders_enriched',
      label: 'silver_orders',
      kind: 'transform',
      layer: 'silver',
      group: 'silver_core',
      subtype: 'T1 Spine',
      description: 'Rolls up cleaned line items and joins customer tier into a conformed order spine.',
      metrics: { rows: '12.9M', freshness: '15m' },
      sourceRef: { repo: 'medallion-dbt', path: 'models/silver/silver_orders.sql', line: 1 },
      transform: {
        language: 'sql',
        operations: ['AGGREGATE', 'JOIN_CUSTOMER', 'BUILD_KEY'],
        code: `SELECT\n  i.order_id,\n  COUNT(*) AS item_count,\n  SUM(i.amount_usd) AS order_total_usd,\n  MAX(c.tier) AS customer_tier\nFROM {{ ref('stg_orders__items') }} i\nLEFT JOIN {{ ref('stg_customers__latest') }} c USING (order_id)\nGROUP BY 1`,
        schemaDelta: { added: ['item_count', 'order_total_usd', 'customer_tier'], removed: ['line_seq', 'sku', 'amount_usd'] },
      },
      schema: [
        { name: 'order_id', type: 'STRING', key: 'pk', from: ['stg:orders_items_clean.order_id'] },
        { name: 'item_count', type: 'INT64', from: ['stg:orders_items_clean.line_seq'] },
        { name: 'order_total_usd', type: 'NUMERIC', from: ['stg:orders_items_clean.amount_usd'] },
        { name: 'customer_tier', type: 'STRING' },
      ],
      sampleIn: {
        format: 'table',
        columns: ['order_id', 'line_seq', 'sku', 'amount_usd'],
        rows: [
          { order_id: 'ORD-90412', line_seq: 1, sku: 'SKU-101', amount_usd: 30.0 },
          { order_id: 'ORD-90412', line_seq: 2, sku: 'SKU-204', amount_usd: 49.0 },
        ],
      },
      sampleOut: {
        format: 'table',
        columns: ['order_id', 'item_count', 'order_total_usd', 'customer_tier'],
        rows: [
          { order_id: 'ORD-90412', item_count: 2, order_total_usd: 79.0, customer_tier: 'pro' },
        ],
      },
    },
    {
      id: 'gold:customer_360',
      label: 'gold_customer_search',
      kind: 'sink',
      layer: 'gold',
      group: 'gold_marts',
      subtype: 'Gold Mart',
      description: 'Flat search & vector-embedding ready customer summary table.',
      metrics: { rows: '1.8M', consumers: 'search-api' },
      sourceRef: { repo: 'medallion-dbt', path: 'models/gold/gold_customer_search.sql', line: 1 },
      transform: {
        language: 'sql',
        operations: ['AGGREGATE_BY_TIER', 'FORMAT_SUMMARY'],
        code: `SELECT\n  customer_tier,\n  COUNT(*) AS total_orders,\n  SUM(order_total_usd) AS lifetime_value_usd\nFROM {{ ref('silver_orders') }}\nGROUP BY 1`,
      },
      schema: [
        { name: 'customer_tier', type: 'STRING', key: 'pk', from: ['silver:orders_enriched.customer_tier'] },
        { name: 'total_orders', type: 'INT64', from: ['silver:orders_enriched.order_id'] },
        { name: 'lifetime_value_usd', type: 'NUMERIC', from: ['silver:orders_enriched.order_total_usd'] },
      ],
    }
  );

  edges.push(
    { id: 'e:raw-brz', source: 'raw:orders_xml', target: 'bronze:orders_raw', kind: 'data', label: 'XML stream' },
    {
      id: 'e:brz-items',
      source: 'bronze:orders_raw',
      target: 'bronze:order_items',
      kind: 'explode',
      label: '1 → N items',
      columnMap: [{ from: 'order_id', to: 'order_id' }],
    },
    {
      id: 'e:items-stg',
      source: 'bronze:order_items',
      target: 'stg:orders_items_clean',
      kind: 'data',
      columnMap: [
        { from: 'order_id', to: 'order_id' },
        { from: 'sku', to: 'sku', expr: 'UPPER(TRIM(sku))' },
        { from: 'amount_cents', to: 'amount_usd', expr: 'amount_cents / 100.0' },
      ],
    },
    {
      id: 'e:stg-silver',
      source: 'stg:orders_items_clean',
      target: 'silver:orders_enriched',
      kind: 'data',
      columnMap: [
        { from: 'order_id', to: 'order_id' },
        { from: 'amount_usd', to: 'order_total_usd', expr: 'SUM(amount_usd)' },
      ],
    },
    {
      id: 'e:silver-gold',
      source: 'silver:orders_enriched',
      target: 'gold:customer_360',
      kind: 'data',
      columnMap: [
        { from: 'order_total_usd', to: 'lifetime_value_usd', expr: 'SUM(order_total_usd)' },
      ],
    },
    { source: 'raw:orders_xml', target: 'hub:ingested_files', kind: 'metadata' },
    { source: 'hub:ingested_files', target: 'stg:orders_items_clean', kind: 'metadata' },
    { source: 'stg:orders_items_clean', target: 'hub:pipeline_ledger', kind: 'metadata' }
  );

  // Programmatically generate ~172 additional nodes across the remaining groups to reach 180 nodes total
  const groupConfigs: Array<{
    prefix: string;
    layer: string;
    group: string;
    kind: GraphNodeSpec['kind'];
    count: number;
  }> = [
    { prefix: 'raw_feed', layer: 'raw', group: 'raw_feeds', kind: 'source', count: 14 },
    { prefix: 'brz_ord_child', layer: 'bronze', group: 'bronze_orders', kind: 'dataset', count: 22 },
    { prefix: 'brz_cat', layer: 'bronze', group: 'bronze_catalog', kind: 'dataset', count: 24 },
    { prefix: 'brz_evt', layer: 'bronze', group: 'bronze_events', kind: 'dataset', count: 24 },
    { prefix: 'stg_ord', layer: 'staging', group: 'stg_orders', kind: 'transform', count: 20 },
    { prefix: 'stg_cat', layer: 'staging', group: 'stg_catalog', kind: 'transform', count: 22 },
    { prefix: 'stg_evt', layer: 'staging', group: 'stg_events', kind: 'transform', count: 20 },
    { prefix: 'slv_ent', layer: 'silver', group: 'silver_core', kind: 'dataset', count: 16 },
    { prefix: 'gld_mrt', layer: 'gold', group: 'gold_marts', kind: 'sink', count: 10 },
  ];

  const idsByPrefix: Record<string, string[]> = {};
  for (const cfg of groupConfigs) {
    idsByPrefix[cfg.prefix] = [];
    for (let i = 1; i <= cfg.count; i++) {
      const id = `${cfg.prefix}:${i}`;
      idsByPrefix[cfg.prefix].push(id);
      nodes.push({
        id,
        label: `${cfg.prefix}_${String(i).padStart(2, '0')}`,
        kind: cfg.kind,
        layer: cfg.layer,
        group: cfg.group,
        subtype: cfg.layer.toUpperCase(),
        metrics: { rows: `${(i * 1.3).toFixed(1)}M` },
      });
    }
  }

  // Wire realistic fan-out & fan-in edges + hub edges
  for (let i = 0; i < idsByPrefix.brz_ord_child.length; i++) {
    const childId = idsByPrefix.brz_ord_child[i];
    edges.push({ source: 'bronze:orders_raw', target: childId, kind: 'explode' });
    const stgTarget = idsByPrefix.stg_ord[i % idsByPrefix.stg_ord.length];
    edges.push({ source: childId, target: stgTarget, kind: 'data' });
  }

  for (let i = 0; i < idsByPrefix.brz_cat.length; i++) {
    const rawSrc = idsByPrefix.raw_feed[i % 7];
    const brzId = idsByPrefix.brz_cat[i];
    const stgId = idsByPrefix.stg_cat[i % idsByPrefix.stg_cat.length];
    edges.push({ source: rawSrc, target: brzId, kind: 'data' });
    edges.push({ source: brzId, target: stgId, kind: 'data' });
    edges.push({ source: 'hub:ingested_files', target: stgId, kind: 'metadata' });
    edges.push({ source: stgId, target: 'hub:pipeline_ledger', kind: 'metadata' });
  }

  for (let i = 0; i < idsByPrefix.brz_evt.length; i++) {
    const rawSrc = idsByPrefix.raw_feed[7 + (i % 7)];
    const brzId = idsByPrefix.brz_evt[i];
    const stgId = idsByPrefix.stg_evt[i % idsByPrefix.stg_evt.length];
    edges.push({ source: rawSrc, target: brzId, kind: 'data' });
    edges.push({ source: brzId, target: stgId, kind: 'data' });
    edges.push({ source: 'hub:ingested_files', target: stgId, kind: 'metadata' });
    edges.push({ source: stgId, target: 'hub:pipeline_ledger', kind: 'metadata' });
  }

  for (let i = 0; i < idsByPrefix.stg_ord.length; i++) {
    const slv = idsByPrefix.slv_ent[i % 6];
    edges.push({ source: idsByPrefix.stg_ord[i], target: slv, kind: 'data' });
  }
  for (let i = 0; i < idsByPrefix.stg_cat.length; i++) {
    const slv = idsByPrefix.slv_ent[6 + (i % 5)];
    edges.push({ source: idsByPrefix.stg_cat[i], target: slv, kind: 'data' });
  }
  for (let i = 0; i < idsByPrefix.stg_evt.length; i++) {
    const slv = idsByPrefix.slv_ent[11 + (i % 5)];
    edges.push({ source: idsByPrefix.stg_evt[i], target: slv, kind: 'data' });
  }
  for (let i = 0; i < idsByPrefix.slv_ent.length; i++) {
    const gld = idsByPrefix.gld_mrt[i % idsByPrefix.gld_mrt.length];
    edges.push({ source: idsByPrefix.slv_ent[i], target: gld, kind: 'data' });
  }
  edges.push({ source: idsByPrefix.slv_ent[0], target: 'silver:orders_enriched', kind: 'lookup' });

  const traces: SpecimenTrace[] = [
    {
      id: 'trace:ord-90412',
      label: 'Specimen: Order ORD-90412 (2 items → $79.00)',
      description: 'Follows a single XML order document as it explodes into 2 item rows, deduplicates a reship, and rolls up to Silver & Gold.',
      entityKey: 'ORD-90412',
      steps: [
        {
          nodeId: 'raw:orders_xml',
          summary: '1 raw XML order envelope received',
          rowsIn: 1,
          rowsOut: 1,
          status: 'ok',
        },
        {
          nodeId: 'bronze:orders_raw',
          summary: 'Exploded 1 XML order into 2 child item rows',
          rowsIn: 1,
          rowsOut: 2,
          status: 'exploded',
        },
        {
          nodeId: 'bronze:order_items',
          summary: '2 child rows landed in bronze_orders__items',
          rowsIn: 2,
          rowsOut: 2,
          status: 'ok',
        },
        {
          nodeId: 'stg:orders_items_clean',
          summary: 'Deduped r1/r2 reship & converted amount_cents → amount_usd',
          rowsIn: 4,
          rowsOut: 2,
          status: 'filtered',
          fieldDiffs: [
            { field: 'sku', status: 'changed', before: ' sku-101 ', after: 'SKU-101', reason: 'UPPER(TRIM(sku))' },
            { field: 'amount_cents', status: 'removed', before: 3000 },
            { field: 'amount_usd', status: 'added', after: 30.0, reason: 'amount_cents / 100.0' },
            { field: '_source_file', status: 'removed', before: 'orders_daily_r2.xml.gz', reason: 'Dropped after dedup' },
          ],
        },
        {
          nodeId: 'silver:orders_enriched',
          summary: 'Aggregated 2 line items into 1 conformed order row ($79.00)',
          rowsIn: 2,
          rowsOut: 1,
          status: 'merged',
        },
        {
          nodeId: 'gold:customer_360',
          summary: 'Added $79.00 to pro-tier lifetime value',
          rowsIn: 1,
          rowsOut: 1,
          status: 'ok',
        },
      ],
    },
    {
      id: 'trace:ord-90499-drop',
      label: 'Specimen: Cancelled Order ORD-90499',
      description: 'Shows an empty-item order that produces 0 child rows.',
      entityKey: 'ORD-90499',
      steps: [
        { nodeId: 'raw:orders_xml', summary: '1 cancelled XML order', rowsIn: 1, rowsOut: 1, status: 'ok' },
        { nodeId: 'bronze:orders_raw', summary: '0 items present in XML', rowsIn: 1, rowsOut: 0, status: 'filtered' },
      ],
    },
  ];

  const stories: WalkthroughStory[] = [
    {
      id: 'story:order-lineage',
      title: 'How an Order XML Becomes a Gold Metric (180-Node Pipeline)',
      description: 'Agent walkthrough demonstrating group aggregation, hub suppression, XML explosion, and SQL deduplication.',
      steps: [
        {
          id: 'step-1',
          title: '1. Macro View: 180 Tables Grouped by Stage',
          narrative: 'At 180+ nodes, rendering every table at once creates spaghetti. Explorer Mode automatically clusters tables into layer groups and hides high-degree metadata hubs.',
          focusNodeIds: [],
          lens: { aggregateBy: 'group', focusIds: [], hideHubs: true },
        },
        {
          id: 'step-2',
          title: '2. Drill Into the Order Lineage Cone',
          narrative: 'Focus on the Order XML → Gold pipeline to see only the relevant 6-node path while collapsing unrelated neighbors into compact +N stubs.',
          focusNodeIds: ['raw:orders_xml', 'bronze:orders_raw', 'bronze:order_items', 'stg:orders_items_clean', 'silver:orders_enriched', 'gold:customer_360'],
          inspectNodeId: 'bronze:orders_raw',
          inspectTab: 'diff',
          traceId: 'trace:ord-90412',
          lens: { aggregateBy: 'none', focusIds: ['stg:orders_items_clean'], upstreamHops: 3, downstreamHops: 2, hideHubs: true },
        },
        {
          id: 'step-3',
          title: '3. Staging Deduplication & Unit Conversion',
          narrative: 'In stg_orders__items, reshipped deliveries are deduplicated with ROW_NUMBER() OVER (delivery_order DESC) and amount_cents becomes amount_usd.',
          focusNodeIds: ['bronze:order_items', 'stg:orders_items_clean'],
          inspectNodeId: 'stg:orders_items_clean',
          inspectTab: 'diff',
          traceId: 'trace:ord-90412',
        },
        {
          id: 'step-4',
          title: '4. Silver Rollup (2 Items → 1 Order Spine)',
          narrative: 'silver_orders aggregates line items into item_count=2 and order_total_usd=79.00, enriching with customer_tier.',
          focusNodeIds: ['stg:orders_items_clean', 'silver:orders_enriched', 'gold:customer_360'],
          inspectNodeId: 'silver:orders_enriched',
          inspectTab: 'diff',
          traceId: 'trace:ord-90412',
        },
      ],
    },
  ];

  return {
    format: KF_GRAPH_FORMAT,
    meta: {
      title: 'Data Platform Medallion Pipeline (180 Nodes)',
      description: 'Demo kf-graph/v1 pipeline showing auto-aggregation, hub suppression, specimen diffs, and guided walkthroughs.',
      generatedBy: 'kiddie-flow demo',
    },
    layers,
    groups,
    nodes,
    edges,
    traces,
    stories,
  };
};

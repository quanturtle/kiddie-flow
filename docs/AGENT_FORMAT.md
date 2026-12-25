# Kiddie Flow Agent Format (`kf-graph/v1`)

`kf-graph/v1` is a general-purpose, domain-agnostic graph and data-transformation ingestion format designed for **AI agents** and **massive data pipelines** (hundreds to thousands of nodes).

Instead of requiring pixel coordinates (`x`, `y`) or rigid handle slots, `kf-graph/v1` separates **semantics** (layers, groups, schemas, transformation code, before/after sample diffs, specimen traces, and guided walkthrough stories) from **rendering** (auto-layout, hierarchical supernodes, hub suppression, and viewport slicing).

---

## 1. Two Supported Representations

### A. Single JSON Document (`.json`)
```json
{
  "format": "kf-graph/v1",
  "meta": {
    "title": "My Data Pipeline",
    "generatedBy": "my-etl-exporter",
    "generatedAt": "2026-12-25T00:00:00Z"
  },
  "layers": [
    { "id": "raw", "label": "Raw", "order": 0 },
    { "id": "bronze", "label": "Bronze", "order": 1 },
    { "id": "silver", "label": "Silver", "order": 2 }
  ],
  "groups": [
    { "id": "orders", "label": "Orders Feed", "layer": "bronze" }
  ],
  "nodes": [
    {
      "id": "bronze:orders",
      "label": "bronze_orders",
      "kind": "transform",
      "layer": "bronze",
      "group": "orders",
      "subtype": "Rust Parser",
      "sourceRef": { "repo": "etl", "path": "src/orders.rs", "line": 42 },
      "transform": {
        "language": "rust",
        "operations": ["PARSE_XML", "EXPLODE"],
        "code": "pub fn parse(doc: &Order) -> Vec<Item> { ... }",
        "schemaDelta": { "added": ["line_seq"], "removed": ["raw_xml"] }
      },
      "schema": [
        { "name": "order_id", "type": "STRING", "key": "pk", "from": ["raw:orders.id"] }
      ],
      "sampleIn": { "format": "json", "raw": "{\"id\": \"ORD-1\"}" },
      "sampleOut": {
        "format": "table",
        "columns": ["order_id", "line_seq"],
        "rows": [{ "order_id": "ORD-1", "line_seq": 1 }]
      }
    }
  ],
  "edges": [
    {
      "source": "raw:orders",
      "target": "bronze:orders",
      "kind": "explode",
      "label": "1 → N",
      "columnMap": [{ "from": "id", "to": "order_id" }]
    }
  ],
  "traces": [
    {
      "id": "trace:ord-1",
      "label": "Specimen: ORD-1",
      "steps": [
        { "nodeId": "bronze:orders", "summary": "Exploded into 2 items", "rowsIn": 1, "rowsOut": 2, "status": "exploded" }
      ]
    }
  ],
  "stories": [
    {
      "id": "story:main",
      "title": "How Orders Flow",
      "steps": [
        {
          "id": "s1",
          "title": "1. Bronze Explosion",
          "narrative": "Each XML order explodes into flat line items.",
          "focusNodeIds": ["raw:orders", "bronze:orders"],
          "inspectNodeId": "bronze:orders",
          "inspectTab": "diff",
          "traceId": "trace:ord-1"
        }
      ]
    }
  ]
}
```

### B. Streamable NDJSON (`.jsonl` / `.ndjson`)
Recommended for **large graphs** and **build-time exporters** (Rust, Python, dbt). Each non-empty line is a self-contained JSON record with a `"record"` discriminator:

```jsonl
{"format":"kf-graph/v1","record":"meta","title":"Warehouse Lineage"}
{"record":"layer","id":"bronze","label":"Bronze","order":0}
{"record":"layer","id":"silver","label":"Silver","order":1}
{"record":"group","id":"stg_orders","label":"Staging Orders","layer":"silver"}
{"record":"node","id":"brz_orders","label":"bronze_orders","kind":"dataset","layer":"bronze"}
{"record":"node","id":"slv_orders","label":"silver_orders","kind":"transform","layer":"silver","group":"stg_orders"}
{"record":"edge","source":"brz_orders","target":"slv_orders","kind":"data"}
{"record":"trace","id":"t1","label":"Order #1","steps":[{"nodeId":"slv_orders","rowsIn":2,"rowsOut":1,"status":"merged"}]}
{"record":"story","id":"st1","title":"Overview","steps":[{"id":"1","title":"Dedup","narrative":"...","focusNodeIds":["slv_orders"]}]}
```

Comments starting with `#` or `//` and blank lines are ignored.

---

## 2. Node & Edge Semantics

- **Node `kind`**: `source` | `dataset` | `transform` | `hub` | `sink` | `note`.
  - Any node with `kind: "hub"` or total degree `>= 35` is automatically classified as a **Hub** and suppressed by default in `Hide Hubs` mode so registry/metadata tables don't create 500 crossing wires.
- **Edge `kind`**: `data` | `explode` | `control` | `metadata` | `lookup`.
  - `metadata` and `control` edges are hidden when `Data Only` is active.
- **Column Lineage**: Attach `schema[].from` (e.g. `["upstream_node.col"]`) or `edge.columnMap` (`[{ from, to, expr }]`). Clicking **Trace** on any column in the Inspector highlights the full upstream and downstream column path.

---

## 3. Agent Bridge & Control Plane

When running `npm run dev`, Kiddie Flow exposes a two-way local bridge under `/api/agent/`:

| Mechanism | How it works |
| :--- | :--- |
| **File Watcher** | Write `.kiddie-flow/scene.json` or `.kiddie-flow/scene.jsonl` — the open browser tab updates automatically via SSE. |
| **HTTP + SSE API** | `POST /api/agent/graph` (JSON or NDJSON), `POST /api/agent/patch` (incremental `GraphPatch`), `POST /api/agent/lens` (focus/hops/story/trace), `GET /api/agent/selection` (reads `.kiddie-flow/selection.json`). |
| **MCP Server** | Run `node server/mcp-server.mjs` (or `npm run mcp`) for stdio MCP tools: `kf_load_graph`, `kf_patch_graph`, `kf_set_lens`, `kf_add_trace`, `kf_set_story`, `kf_get_selection`, `kf_query_graph`. |

### Example MCP Client Config
```json
{
  "mcpServers": {
    "kiddie-flow": {
      "command": "node",
      "args": ["/path/to/kiddie-flow/server/mcp-server.mjs"],
      "env": {
        "KIDDIE_FLOW_URL": "http://127.0.0.1:5173"
      }
    }
  }
}
```

---

## 4. Recommendations for External ETL & dbt Projects

If you control upstream generators (such as a Rust ETL binary or a dbt `manifest.json` exporter), emitting `kf-graph/v1` NDJSON directly gives agents instant, zero-cost observability:

1. **Emit `layers` and `groups` first**: Map raw/bronze/staging/silver/gold to `layers` (`order: 0..4`), and feeds/packages to `groups` so graphs with 1,000+ tables automatically open in a clean clustered view.
2. **Tag ledgers & registries as `kind: "hub"`** and their edges as `kind: "metadata"`: Keeps data lineage crystal clear while still letting users toggle hubs on when needed.
3. **Include `sourceRef` + `transform.code` + `schema[].from`**: Lets an agent point directly to the Rust parser or dbt SQL model and support interactive column-level lineage.
4. **Attach fixture `sampleIn` / `sampleOut` or `SpecimenTrace` records** from unit-test fixtures (e.g. `.expected.json` or dbt unit tests): Shows exact before/after field diffs without scanning production warehouses.

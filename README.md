# Kiddie Flow (PoC)
Simple workflow tool with neobrutalist inspired design using Reactflow.

[Demo here](https://benevolent-biscotti-ec1fce.netlify.app).



## Install
Run with `docker`:
```
docker build -t kiddie-flow .
docker run -p 5173:5173 kiddie-flow
```

## Screenshots
Use a variety of nodes to accomplish a task:

![](./img/kiddie_flow_1.png)

![](./img/kiddie_flow_2.png)

![](./img/kiddie_flow_3.png)

Simple yet powerful configuration:

![](./img/kiddie_flow_4.png)

![](./img/kiddie_flow_5.png)

## Explorer Mode & Agent Bridge (`kf-graph/v1`)
Switch to **Explorer** in the top toolbar to inspect large data pipelines (hundreds to thousands of nodes) with:
- **Auto-aggregation & Hub Suppression**: groups tables by layer/feed and hides high-degree metadata hubs.
- **Before/After Transformation Diffs**: inspect row cardinality changes, schema deltas, field-level diffs, SQL/Rust/Python code, and column-level lineage.
- **Guided Walkthroughs & Specimen Traces**: step through agent-authored narratives and concrete record journeys.
- **Live Agent Control Plane**: write `.kiddie-flow/scene.json` (or `.jsonl`), POST to `/api/agent/*`, or connect via the zero-dependency MCP server (`npm run mcp`).

See [docs/AGENT_FORMAT.md](docs/AGENT_FORMAT.md) for the full `kf-graph/v1` specification and MCP setup.
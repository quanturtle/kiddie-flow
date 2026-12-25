#!/usr/bin/env node
/**
 * Zero-dependency MCP (Model Context Protocol) stdio server for Kiddie Flow.
 * Bridges any MCP-capable agent to the live Vite dev server (/api/agent/*)
 * or falls back to .kiddie-flow/scene.json & .kiddie-flow/selection.json on disk.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const BASE_URL = (process.env.KIDDIE_FLOW_URL || 'http://127.0.0.1:5173').replace(/\/+$/, '');
const WORK_DIR = process.env.KIDDIE_FLOW_DIR || process.cwd();
const KF_DIR = path.join(WORK_DIR, '.kiddie-flow');
const SCENE_PATH = path.join(KF_DIR, 'scene.json');
const SELECTION_PATH = path.join(KF_DIR, 'selection.json');
const SPEC_PATH = path.join(WORK_DIR, 'docs', 'AGENT_FORMAT.md');

const ensureKfDir = () => {
  if (!fs.existsSync(KF_DIR)) fs.mkdirSync(KF_DIR, { recursive: true });
};

const httpRequest = async (urlPath, method = 'GET', body = undefined) => {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { ok: res.ok, status: res.status, data: json };
};

const readSceneFromDisk = () => {
  if (!fs.existsSync(SCENE_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(SCENE_PATH, 'utf8'));
  } catch {
    return null;
  }
};

const getActiveGraph = async () => {
  try {
    const res = await httpRequest('/api/agent/graph', 'GET');
    if (res.ok && res.data && res.data.format === 'kf-graph/v1') return res.data;
  } catch {
    // Dev server offline; fall back to disk
  }
  return readSceneFromDisk();
};

const TOOLS = [
  {
    name: 'kf_load_graph',
    description:
      'Load a kf-graph/v1 JSON or NDJSON graph into Kiddie Flow Explorer Mode from a file path or inline content.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Path to a .json, .jsonl, or .ndjson kf-graph/v1 file.' },
        content: { type: 'string', description: 'Inline kf-graph/v1 JSON or NDJSON string.' },
        document: { type: 'object', description: 'Inline kf-graph/v1 JSON object.' },
      },
    },
  },
  {
    name: 'kf_patch_graph',
    description:
      'Incrementally upsert/remove nodes, edges, transforms, samples, traces, or stories on the active graph.',
    inputSchema: {
      type: 'object',
      properties: {
        patch: { type: 'object', description: 'GraphPatch object (upsertNodes, upsertEdges, removeNodeIds, upsertTraces, upsertStories, lens, etc.).' },
      },
      required: ['patch'],
    },
  },
  {
    name: 'kf_set_lens',
    description:
      'Update the active Explorer viewport lens (focusIds, upstreamHops, downstreamHops, pathBetween, aggregateBy, hideHubs, search, expandedGroups, activeTraceId, activeStoryId, activeStoryStepIndex, inspectNodeId).',
    inputSchema: {
      type: 'object',
      properties: {
        lens: { type: 'object' },
        activeTraceId: { type: ['string', 'null'] },
        activeStoryId: { type: ['string', 'null'] },
        activeStoryStepIndex: { type: 'number' },
        inspectNodeId: { type: ['string', 'null'] },
      },
    },
  },
  {
    name: 'kf_add_trace',
    description: 'Upsert a SpecimenTrace (before/after record journey) and optionally activate it.',
    inputSchema: {
      type: 'object',
      properties: {
        trace: { type: 'object', description: 'SpecimenTrace object with id, label, and steps[].' },
        activate: { type: 'boolean', description: 'Activate this trace immediately in the UI.' },
      },
      required: ['trace'],
    },
  },
  {
    name: 'kf_set_story',
    description: 'Upsert a WalkthroughStory (ordered agent narrative steps) and optionally start at step 0.',
    inputSchema: {
      type: 'object',
      properties: {
        story: { type: 'object', description: 'WalkthroughStory object with id, title, and steps[].' },
        activate: { type: 'boolean', description: 'Start the walkthrough immediately at step 0.' },
      },
      required: ['story'],
    },
  },
  {
    name: 'kf_get_selection',
    description: 'Read what the user currently has selected/inspected in Kiddie Flow (node, edge, tab, column, lens).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'kf_query_graph',
    description:
      'Query the loaded massive graph without loading it all into context: get summary stats, search nodes, or inspect a node and its neighbors.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['summary', 'search', 'node', 'neighbors'] },
        query: { type: 'string' },
        nodeId: { type: 'string' },
        layer: { type: 'string' },
        group: { type: 'string' },
        kind: { type: 'string' },
        limit: { type: 'number' },
      },
    },
  },
];

const handleQueryGraph = (doc, args) => {
  if (!doc) return { error: 'No graph is currently loaded.' };
  const nodes = Array.isArray(doc.nodes) ? doc.nodes : [];
  const edges = Array.isArray(doc.edges) ? doc.edges : [];
  const action = args.action || (args.nodeId ? 'node' : args.query ? 'search' : 'summary');
  const limit = Math.min(Math.max(Number(args.limit || 25), 1), 200);

  if (action === 'summary') {
    const byLayer = {};
    const byKind = {};
    for (const n of nodes) {
      byKind[n.kind] = (byKind[n.kind] || 0) + 1;
      const l = n.layer || '(none)';
      byLayer[l] = (byLayer[l] || 0) + 1;
    }
    return {
      title: doc.meta?.title || 'Untitled',
      nodes: nodes.length,
      edges: edges.length,
      layers: (doc.layers || []).map(l => ({ id: l.id, label: l.label, count: byLayer[l.id] || 0 })),
      groups: (doc.groups || []).length,
      traces: (doc.traces || []).map(t => ({ id: t.id, label: t.label })),
      stories: (doc.stories || []).map(s => ({ id: s.id, title: s.title, steps: (s.steps || []).length })),
      byKind,
    };
  }

  if (action === 'node' || action === 'neighbors') {
    const node = nodes.find(n => n.id === args.nodeId);
    if (!node) return { error: `Node "${args.nodeId || ''}" not found.` };
    const incoming = edges.filter(e => e.target === node.id).map(e => ({ id: e.id, source: e.source, kind: e.kind || 'data', label: e.label }));
    const outgoing = edges.filter(e => e.source === node.id).map(e => ({ id: e.id, target: e.target, kind: e.kind || 'data', label: e.label }));
    if (action === 'neighbors') return { nodeId: node.id, incoming, outgoing };
    return {
      node,
      incomingCount: incoming.length,
      outgoingCount: outgoing.length,
      incoming: incoming.slice(0, limit),
      outgoing: outgoing.slice(0, limit),
    };
  }

  const q = String(args.query || '').trim().toLowerCase();
  const matches = [];
  for (const n of nodes) {
    if (args.layer && n.layer !== args.layer) continue;
    if (args.group && n.group !== args.group) continue;
    if (args.kind && n.kind !== args.kind) continue;
    if (q) {
      const hay = `${n.id} ${n.label || ''} ${n.subtype || ''} ${n.description || ''} ${(n.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    matches.push({ id: n.id, label: n.label, kind: n.kind, layer: n.layer, group: n.group });
    if (matches.length >= limit) break;
  }
  return { count: matches.length, matches };
};

const callTool = async (name, args = {}) => {
  switch (name) {
    case 'kf_load_graph': {
      let rawPayload;
      if (args.filePath) {
        const resolved = path.isAbsolute(args.filePath) ? args.filePath : path.resolve(WORK_DIR, args.filePath);
        rawPayload = fs.readFileSync(resolved, 'utf8');
      } else if (args.content) {
        rawPayload = args.content;
      } else if (args.document) {
        rawPayload = JSON.stringify(args.document);
      } else {
        throw new Error('Provide filePath, content, or document.');
      }

      try {
        const res = await httpRequest('/api/agent/graph', 'POST', rawPayload);
        if (res.ok) return res.data;
        throw new Error(JSON.stringify(res.data));
      } catch (err) {
        // Fallback: write to .kiddie-flow/scene.json or scene.jsonl so Vite watcher picks it up later
        ensureKfDir();
        const isJson = rawPayload.trim().startsWith('{') && (() => {
          try { JSON.parse(rawPayload); return true; } catch { return false; }
        })();
        const target = isJson ? SCENE_PATH : path.join(KF_DIR, 'scene.jsonl');
        fs.writeFileSync(target, rawPayload, 'utf8');
        return { ok: true, mode: 'disk-fallback', path: target, note: err instanceof Error ? err.message : String(err) };
      }
    }

    case 'kf_patch_graph': {
      const res = await httpRequest('/api/agent/patch', 'POST', args.patch);
      if (!res.ok) throw new Error(JSON.stringify(res.data));
      return res.data;
    }

    case 'kf_set_lens': {
      const res = await httpRequest('/api/agent/lens', 'POST', args);
      if (!res.ok) throw new Error(JSON.stringify(res.data));
      return res.data;
    }

    case 'kf_add_trace': {
      const patch = {
        upsertTraces: [args.trace],
        ...(args.activate ? { activeTraceId: args.trace.id } : {}),
      };
      const res = await httpRequest('/api/agent/patch', 'POST', patch);
      if (!res.ok) throw new Error(JSON.stringify(res.data));
      return res.data;
    }

    case 'kf_set_story': {
      const patch = {
        upsertStories: [args.story],
        ...(args.activate ? { activeStoryId: args.story.id, activeStoryStepIndex: 0 } : {}),
      };
      const res = await httpRequest('/api/agent/patch', 'POST', patch);
      if (!res.ok) throw new Error(JSON.stringify(res.data));
      return res.data;
    }

    case 'kf_get_selection': {
      try {
        const res = await httpRequest('/api/agent/selection', 'GET');
        if (res.ok) return res.data;
      } catch {
        // fallback to disk
      }
      if (fs.existsSync(SELECTION_PATH)) {
        return JSON.parse(fs.readFileSync(SELECTION_PATH, 'utf8'));
      }
      return { appMode: 'playground', selectedNodeId: null };
    }

    case 'kf_query_graph': {
      const doc = await getActiveGraph();
      return handleQueryGraph(doc, args);
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
};

const sendResponse = (id, result) => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
};

const sendError = (id, code, message) => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
};

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async line => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }

  const { id, method, params } = msg;

  try {
    if (method === 'initialize') {
      sendResponse(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'kiddie-flow-mcp', version: '1.0.0' },
      });
      return;
    }

    if (method === 'notifications/initialized') {
      return;
    }

    if (method === 'ping') {
      sendResponse(id, {});
      return;
    }

    if (method === 'tools/list') {
      sendResponse(id, { tools: TOOLS });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const output = await callTool(toolName, toolArgs);
      sendResponse(id, {
        content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
      });
      return;
    }

    if (method === 'resources/list') {
      sendResponse(id, {
        resources: [
          {
            uri: 'kiddie-flow://format-spec',
            name: 'Kiddie Flow kf-graph/v1 Format Specification',
            mimeType: 'text/markdown',
          },
          {
            uri: 'kiddie-flow://selection',
            name: 'Current Kiddie Flow User Selection',
            mimeType: 'application/json',
          },
        ],
      });
      return;
    }

    if (method === 'resources/read') {
      const uri = params?.uri;
      if (uri === 'kiddie-flow://format-spec') {
        const text = fs.existsSync(SPEC_PATH)
          ? fs.readFileSync(SPEC_PATH, 'utf8')
          : '# kf-graph/v1\nFormat specification not found.';
        sendResponse(id, { contents: [{ uri, mimeType: 'text/markdown', text }] });
        return;
      }
      if (uri === 'kiddie-flow://selection') {
        const sel = await callTool('kf_get_selection', {});
        sendResponse(id, {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(sel, null, 2) }],
        });
        return;
      }
      sendError(id, -32602, `Unknown resource URI: ${uri}`);
      return;
    }

    if (id !== undefined) {
      sendError(id, -32601, `Method not found: ${method}`);
    }
  } catch (err) {
    if (id !== undefined) {
      sendError(id, -32000, err instanceof Error ? err.message : String(err));
    }
  }
});

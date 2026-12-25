import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { applyGraphPatch, parseGraphInput, serializeGraphToJson } from '../src/graph/parser';
import type { AgentSelectionState, GraphDocument, GraphPatch } from '../src/graph/types';

const readBody = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    req.on('data', (chunk: unknown) => chunks.push(chunk as Uint8Array));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', err => reject(err));
  });

const sendJson = (res: ServerResponse, status: number, payload: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.end(JSON.stringify(payload));
};

export function agentBridgePlugin(): Plugin {
  const clients = new Set<ServerResponse>();
  let currentDoc: GraphDocument | null = null;
  let currentSelection: AgentSelectionState | null = null;
  let watchDebounce: ReturnType<typeof setTimeout> | null = null;

  const broadcast = (event: string, data: unknown) => {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) {
      try {
        res.write(msg);
      } catch {
        clients.delete(res);
      }
    }
  };

  return {
    name: 'kiddie-flow-agent-bridge',
    configureServer(server) {
      if (server.config.mode === 'test') return;
      const rootDir = server.config.root || process.cwd();
      const kfDir = path.join(rootDir, '.kiddie-flow');
      const sceneJsonPath = path.join(kfDir, 'scene.json');
      const sceneJsonlPath = path.join(kfDir, 'scene.jsonl');
      const selectionPath = path.join(kfDir, 'selection.json');

      const ensureDir = () => {
        if (!fs.existsSync(kfDir)) {
          fs.mkdirSync(kfDir, { recursive: true });
        }
      };

      const loadSceneFromDisk = (filePath: string): { ok: boolean; warnings?: string[]; errors?: string[] } => {
        if (!fs.existsSync(filePath)) return { ok: false, errors: ['File not found'] };
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = parseGraphInput(raw);
        if (!parsed.ok) return { ok: false, errors: parsed.errors };
        if (parsed.kind !== 'kf-graph') {
          return { ok: false, errors: ['Expected kf-graph/v1 format in scene file.'] };
        }
        currentDoc = parsed.document;
        return { ok: true, warnings: parsed.warnings };
      };

      // Seed initial document from disk if present
      if (fs.existsSync(sceneJsonPath)) {
        loadSceneFromDisk(sceneJsonPath);
      } else if (fs.existsSync(sceneJsonlPath)) {
        loadSceneFromDisk(sceneJsonlPath);
      }

      if (fs.existsSync(selectionPath)) {
        try {
          currentSelection = JSON.parse(fs.readFileSync(selectionPath, 'utf8')) as AgentSelectionState;
        } catch {
          // ignore malformed initial selection
        }
      }

      // Watch .kiddie-flow/ for external agent file writes
      let watcher: fs.FSWatcher | null = null;
      const startWatcher = () => {
        ensureDir();
        try {
          watcher = fs.watch(kfDir, (_eventType, filename) => {
            if (!filename) return;
            if (filename !== 'scene.json' && filename !== 'scene.jsonl') return;
            const targetPath = path.join(kfDir, filename);
            if (watchDebounce) clearTimeout(watchDebounce);
            watchDebounce = setTimeout(() => {
              if (!fs.existsSync(targetPath)) return;
              const res = loadSceneFromDisk(targetPath);
              if (res.ok && currentDoc) {
                broadcast('graph_loaded', {
                  document: currentDoc,
                  warnings: res.warnings ?? [],
                  source: filename,
                });
              }
            }, 80);
          });
        } catch {
          // Fallback silently if fs.watch is unsupported
        }
      };
      startWatcher();

      server.httpServer?.once('close', () => {
        if (watchDebounce) clearTimeout(watchDebounce);
        watcher?.close();
        for (const res of clients) {
          try {
            res.end();
          } catch {
            // ignore
          }
        }
        clients.clear();
      });

      const heartbeat = setInterval(() => {
        broadcast('ping', { ts: Date.now() });
      }, 25000);
      server.httpServer?.once('close', () => clearInterval(heartbeat));

      server.middlewares.use('/api/agent', async (rawReq, rawRes, next) => {
        const req = rawReq as unknown as IncomingMessage;
        const res = rawRes as unknown as ServerResponse;
        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
          res.end();
          return;
        }

        const urlPath = (req.url ?? '/').split('?')[0];

        if (req.method === 'GET' && urlPath === '/health') {
          sendJson(res, 200, {
            ok: true,
            clients: clients.size,
            hasGraph: Boolean(currentDoc),
            nodeCount: currentDoc?.nodes.length ?? 0,
            edgeCount: currentDoc?.edges.length ?? 0,
            title: currentDoc?.meta.title ?? null,
          });
          return;
        }

        if (req.method === 'GET' && urlPath === '/events') {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.flushHeaders?.();
          clients.add(res);
          res.write(`event: connected\ndata: ${JSON.stringify({ hasGraph: Boolean(currentDoc) })}\n\n`);
          req.on('close', () => {
            clients.delete(res);
          });
          return;
        }

        if (req.method === 'GET' && urlPath === '/graph') {
          if (!currentDoc) {
            sendJson(res, 404, { ok: false, error: 'No graph loaded in bridge.' });
            return;
          }
          sendJson(res, 200, currentDoc);
          return;
        }

        if (req.method === 'POST' && urlPath === '/graph') {
          try {
            const raw = await readBody(req);
            const parsed = parseGraphInput(raw);
            if (!parsed.ok) {
              sendJson(res, 400, { ok: false, errors: parsed.errors });
              return;
            }
            if (parsed.kind !== 'kf-graph') {
              sendJson(res, 400, { ok: false, errors: ['Expected kf-graph/v1 format.'] });
              return;
            }
            currentDoc = parsed.document;
            ensureDir();
            fs.writeFileSync(sceneJsonPath, serializeGraphToJson(currentDoc), 'utf8');
            broadcast('graph_loaded', {
              document: currentDoc,
              warnings: parsed.warnings,
              source: 'http',
            });
            sendJson(res, 200, {
              ok: true,
              nodeCount: currentDoc.nodes.length,
              edgeCount: currentDoc.edges.length,
              warnings: parsed.warnings,
            });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }

        if (req.method === 'POST' && urlPath === '/patch') {
          try {
            const raw = await readBody(req);
            const patch = JSON.parse(raw) as GraphPatch;
            if (!currentDoc) {
              sendJson(res, 400, { ok: false, error: 'No active graph to patch. Load a graph first.' });
              return;
            }
            currentDoc = applyGraphPatch(currentDoc, patch);
            ensureDir();
            fs.writeFileSync(sceneJsonPath, serializeGraphToJson(currentDoc), 'utf8');
            broadcast('graph_patched', { patch });
            sendJson(res, 200, {
              ok: true,
              nodeCount: currentDoc.nodes.length,
              edgeCount: currentDoc.edges.length,
            });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }

        if (req.method === 'POST' && urlPath === '/lens') {
          try {
            const raw = await readBody(req);
            const payload = JSON.parse(raw) as Record<string, unknown>;
            broadcast('lens_updated', payload);
            sendJson(res, 200, { ok: true });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }

        if (req.method === 'POST' && urlPath === '/ui-state') {
          try {
            const raw = await readBody(req);
            currentSelection = JSON.parse(raw) as AgentSelectionState;
            ensureDir();
            fs.writeFileSync(selectionPath, JSON.stringify(currentSelection, null, 2), 'utf8');
            sendJson(res, 200, { ok: true });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }

        if (req.method === 'GET' && urlPath === '/selection') {
          if (!currentSelection && fs.existsSync(selectionPath)) {
            try {
              currentSelection = JSON.parse(fs.readFileSync(selectionPath, 'utf8')) as AgentSelectionState;
            } catch {
              // ignore
            }
          }
          sendJson(res, 200, currentSelection ?? { appMode: 'playground', selectedNodeId: null });
          return;
        }

        next();
      });
    },
  };
}

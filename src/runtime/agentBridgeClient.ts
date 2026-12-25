import { useStore } from '../store/flowStore';
import { AgentSelectionState, GraphDocument, GraphLensSpec, GraphPatch } from '../graph/types';

let es: EventSource | null = null;
let selectionPushTimer: ReturnType<typeof setTimeout> | null = null;

export const startAgentBridge = (): (() => void) => {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {};
  }

  let closed = false;

  // Probe health once so static builds (nginx/Netlify) don't spam EventSource reconnect errors
  void fetch('/api/agent/health', { method: 'GET' })
    .then(async res => {
      if (closed || !res.ok) {
        useStore.getState().setBridgeStatus('offline');
        return;
      }

      const health = (await res.json()) as { ok?: boolean; hasGraph?: boolean };
      if (!health?.ok) {
        useStore.getState().setBridgeStatus('offline');
        return;
      }

      if (health.hasGraph) {
        const graphRes = await fetch('/api/agent/graph');
        if (!closed && graphRes.ok) {
          const doc = (await graphRes.json()) as GraphDocument;
          useStore.getState().loadGraphDocument(doc, { switchToExplorer: true });
        }
      }

      if (closed) return;
      es = new EventSource('/api/agent/events');
      es.addEventListener('connected', () => {
        useStore.getState().setBridgeStatus('connected');
      });

      es.addEventListener('graph_loaded', (evt: MessageEvent) => {
        try {
          const payload = JSON.parse(String(evt.data)) as { document: GraphDocument };
          if (payload?.document) {
            useStore.getState().loadGraphDocument(payload.document, { switchToExplorer: true });
          }
        } catch {
          // ignore malformed event
        }
      });

      es.addEventListener('graph_patched', (evt: MessageEvent) => {
        try {
          const payload = JSON.parse(String(evt.data)) as { patch: GraphPatch };
          if (payload?.patch) {
            useStore.getState().applyGraphPatchToStore(payload.patch);
          }
        } catch {
          // ignore
        }
      });

      es.addEventListener('lens_updated', (evt: MessageEvent) => {
        try {
          const payload = JSON.parse(String(evt.data)) as {
            lens?: Partial<GraphLensSpec>;
            activeTraceId?: string | null;
            activeStoryId?: string | null;
            activeStoryStepIndex?: number;
            inspectNodeId?: string | null;
          };
          const store = useStore.getState();
          if (payload.lens) store.updateLens(payload.lens);
          if (payload.activeTraceId !== undefined) store.setActiveTrace(payload.activeTraceId);
          if (payload.activeStoryId !== undefined) {
            store.setActiveStory(payload.activeStoryId, payload.activeStoryStepIndex ?? 0);
          } else if (payload.activeStoryStepIndex !== undefined) {
            store.goToStoryStep(payload.activeStoryStepIndex);
          }
          if (payload.inspectNodeId !== undefined) store.setInspectedNode(payload.inspectNodeId);
        } catch {
          // ignore
        }
      });

      es.onerror = () => {
        useStore.getState().setBridgeStatus('offline');
        es?.close();
        es = null;
      };
    })
    .catch(() => {
      if (!closed) {
        useStore.getState().setBridgeStatus('offline');
      }
    });

  return () => {
    closed = true;
    if (selectionPushTimer) {
      clearTimeout(selectionPushTimer);
      selectionPushTimer = null;
    }
    if (es) {
      es.close();
      es = null;
    }
  };
};

export const pushSelectionToBridge = (selection: AgentSelectionState): void => {
  if (typeof window === 'undefined') return;
  if (useStore.getState().bridgeStatus !== 'connected') return;

  if (selectionPushTimer) clearTimeout(selectionPushTimer);
  selectionPushTimer = setTimeout(() => {
    void fetch('/api/agent/ui-state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(selection),
    }).catch(() => {
      // ignore transient network errors
    });
  }, 250);
};

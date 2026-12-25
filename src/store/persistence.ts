import { Edge, Node } from 'reactflow';
import { NodeData, SerializedFlow } from './types';
import { serializeUrlForExport } from '../runtime/assetRegistry';

const STORAGE_KEY = 'kiddie-flow:flow:v1';
const AUTOSAVE_DEBOUNCE_MS = 400;

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;

export const stripTransientNodeFields = (node: Node<NodeData>): Node<NodeData> => {
  const computed =
    node.data.computedOutput && node.data.computedOutput.startsWith('blob:')
      ? undefined
      : node.data.computedOutput;

  return {
    id: node.id,
    type: node.type ?? 'flowNode',
    position: { x: node.position.x, y: node.position.y },
    ...(node.width !== undefined ? { width: node.width } : {}),
    ...(node.height !== undefined ? { height: node.height } : {}),
    data: {
      ...node.data,
      computedOutput: computed,
      outputRef: undefined,
      lastRunHash: undefined,
      isRunning: false,
      runError: undefined,
    },
  };
};

export const loadPersistedFlow = (): SerializedFlow | null => {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SerializedFlow>;
    if (
      !parsed ||
      !Array.isArray(parsed.nodes) ||
      !Array.isArray(parsed.edges)
    ) {
      return null;
    }
    return {
      version: 1,
      nodes: parsed.nodes.map(stripTransientNodeFields),
      edges: parsed.edges,
    };
  } catch {
    return null;
  }
};

export const scheduleFlowAutosave = (nodes: Node<NodeData>[], edges: Edge[]): void => {
  if (typeof window === 'undefined' || !window.localStorage) return;
  if (autosaveTimer) clearTimeout(autosaveTimer);

  autosaveTimer = setTimeout(() => {
    void (async () => {
      try {
        const sanitizedNodes = await Promise.all(
          nodes.map(async n => {
            const clean = stripTransientNodeFields(n);
            if (clean.data.text.startsWith('blob:')) {
              const dataUrl = await serializeUrlForExport(clean.data.text);
              // Only inline into localStorage if reasonable size (<2.5 MB) to respect 5 MB quota
              if (dataUrl.length < 2_500_000) {
                return { ...clean, data: { ...clean.data, text: dataUrl } };
              }
              return { ...clean, data: { ...clean.data, text: '' } };
            }
            return clean;
          })
        );
        const payload: SerializedFlow = {
          version: 1,
          nodes: sanitizedNodes,
          edges,
        };
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore QuotaExceededError or private-browsing storage restrictions
      }
    })();
  }, AUTOSAVE_DEBOUNCE_MS);
};

export const clearPersistedFlow = (): void => {
  if (autosaveTimer) {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
  }
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
};

export const buildPortableExport = async (
  nodes: Node<NodeData>[],
  edges: Edge[]
): Promise<SerializedFlow> => {
  const exportedNodes = await Promise.all(
    nodes.map(async n => {
      const clean = stripTransientNodeFields(n);
      if (clean.data.text.startsWith('blob:')) {
        const portableText = await serializeUrlForExport(clean.data.text);
        return { ...clean, data: { ...clean.data, text: portableText } };
      }
      return clean;
    })
  );
  return {
    version: 1,
    nodes: exportedNodes,
    edges,
  };
};

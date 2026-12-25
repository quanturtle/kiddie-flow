import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Handle, Position, useReactFlow, useUpdateNodeInternals } from 'reactflow';
import { Play, Eye, EyeOff, Loader2, Settings2 } from 'lucide-react';
import { useStore } from '../store/flowStore';
import { NodeData } from '../store/types';
import { nodeSpecs } from '../registry/nodeSpecs';
import { HARD_SHADOW, SOFT_SHADOW, ACCENT } from '../theme/nodeTheme';
import { isPythonNodeStale } from '../store/nodeUtils';
import { registerImageBlob } from '../runtime/assetRegistry';
import { NodeBodyProps } from './nodes/types';
import { nodeRenderers } from './nodes/registry';

interface FlowNodeProps {
  id: string;
  data: NodeData;
  selected?: boolean;
}

interface ResizeHandleProps {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
}

// Frame-paced live text propagation (~32ms) instead of 2000ms lag
const DEBOUNCE_DELAY = 32;

function ResizeHandle({ onPointerDown, onPointerMove, onPointerUp }: ResizeHandleProps) {
  return (
    <div
      className="nodrag absolute w-14 h-14 text-gray-400 hover:text-gray-600 transition-colors"
      style={{ right: -26, bottom: -26, cursor: 'nwse-resize', touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      aria-label="Resize node"
      role="separator"
    >
      <svg
        className="pointer-events-none"
        width="56"
        height="56"
        viewBox="0 0 56 56"
        fill="none"
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M47 19 L47 31 A16 16 0 0 1 31 47 L19 47" />
      </svg>
    </div>
  );
}

const calculateHandlePositions = (count: number, isCollapsed: boolean | undefined): number[] => {
  if (count === 0) return [];
  const positions: number[] = [];
  if (isCollapsed) {
    const start = 5;
    const end = 95;
    const step = (end - start) / (count + 1);
    for (let i = 1; i <= count; i++) {
      positions.push(start + step * i);
    }
  } else {
    const step = 100 / (count + 1);
    for (let i = 1; i <= count; i++) {
      positions.push(step * i);
    }
  }
  return positions;
};

export const FlowNode = React.memo(function FlowNode({ id, data, selected }: FlowNodeProps) {
  const updateNodeInternals = useUpdateNodeInternals();
  const updateNodeData = useStore(state => state.updateNodeData);
  const updateNodeConfig = useStore(state => state.updateNodeConfig);
  const resizeNode = useStore(state => state.resizeNode);
  const removeLastInput = useStore(state => state.removeLastInput);
  const runPythonNode = useStore(state => state.runPythonNode);
  const toggleCollapseNode = useStore(state => state.toggleCollapse);
  const setSelectedNode = useStore(state => state.setSelectedNode);
  const beginHistoryBatch = useStore(state => state.beginHistoryBatch);
  const endHistoryBatch = useStore(state => state.endHistoryBatch);

  // O(1) indexed selectors — zero array scans during 60–120Hz canvas drag frames!
  const hasIncomingEdge = useStore(state => (state.incomingCountById[id] ?? 0) > 0);
  const isSidebarSelected = useStore(state => state.selectedNode === id);

  const staleSelector = useCallback(
    (state: ReturnType<typeof useStore.getState>) => {
      if (data.type !== 'python' || !data.lastRunHash) return false;
      const liveNode = state.nodesById[id];
      return liveNode ? isPythonNodeStale(liveNode, state.nodesById, state.edges) : false;
    },
    [id, data.type, data.lastRunHash]
  );
  const isStale = useStore(staleSelector);

  const { getZoom } = useReactFlow();
  const nodeRef = useRef<HTMLDivElement>(null);
  const resizeStart = useRef<{ x: number; y: number; zoom: number; w: number; h: number } | null>(
    null
  );
  const [isResizing, setIsResizing] = useState(false);
  const debouncedUpdateRef = useRef<ReturnType<typeof setTimeout>>();
  const pendingTextRef = useRef<string | null>(null);
  const [localText, setLocalText] = useState(data.text);

  // Sync ReactFlow handle coordinates cleanly on handle/collapse/dimension changes via ResizeObserver
  useEffect(() => {
    const raf = requestAnimationFrame(() => updateNodeInternals(id));
    return () => cancelAnimationFrame(raf);
  }, [
    id,
    data.inputs,
    data.outputs,
    data.inputHandles.length,
    data.outputHandles.length,
    data.isCollapsed,
    data.showInputs,
    data.showOutput,
    updateNodeInternals,
  ]);

  useEffect(() => {
    const el = nodeRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => updateNodeInternals(id));
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [id, updateNodeInternals]);

  useEffect(() => {
    setLocalText(data.text);
    pendingTextRef.current = null;
  }, [data.text]);

  const flushPendingText = useCallback(() => {
    if (debouncedUpdateRef.current) {
      clearTimeout(debouncedUpdateRef.current);
      debouncedUpdateRef.current = undefined;
    }
    if (pendingTextRef.current !== null) {
      const textToCommit = pendingTextRef.current;
      pendingTextRef.current = null;
      updateNodeData(id, textToCommit);
    }
  }, [id, updateNodeData]);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const newText = e.target.value;
      setLocalText(newText);
      pendingTextRef.current = newText;

      if (debouncedUpdateRef.current) {
        clearTimeout(debouncedUpdateRef.current);
      }

      debouncedUpdateRef.current = setTimeout(() => {
        pendingTextRef.current = null;
        updateNodeData(id, newText);
      }, DEBOUNCE_DELAY);
    },
    [id, updateNodeData]
  );

  useEffect(() => {
    return () => {
      if (debouncedUpdateRef.current) {
        clearTimeout(debouncedUpdateRef.current);
      }
    };
  }, []);

  const handlePlay = useCallback(() => {
    if (debouncedUpdateRef.current) {
      clearTimeout(debouncedUpdateRef.current);
      debouncedUpdateRef.current = undefined;
    }
    pendingTextRef.current = null;
    updateNodeData(id, localText);
  }, [id, localText, updateNodeData]);

  const handleRun = useCallback(() => {
    if (debouncedUpdateRef.current) {
      clearTimeout(debouncedUpdateRef.current);
      debouncedUpdateRef.current = undefined;
    }
    pendingTextRef.current = null;
    updateNodeData(id, localText);
    void runPythonNode(id);
  }, [id, localText, runPythonNode, updateNodeData]);

  // Store lightweight blob: URL instead of pasting multi-megabyte base64 strings into React state
  const handleImageFile = useCallback(
    (file: Blob) => {
      const blobUrl = registerImageBlob(file);
      updateNodeData(id, blobUrl);
    },
    [id, updateNodeData]
  );

  const handleImageUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      handleImageFile(file);
    },
    [handleImageFile]
  );

  const handleClearImage = useCallback(() => {
    updateNodeData(id, '');
  }, [id, updateNodeData]);

  const toggleInputs = useCallback(() => {
    updateNodeConfig(id, { showInputs: !data.showInputs });
  }, [id, data.showInputs, updateNodeConfig]);

  const toggleOutput = useCallback(() => {
    updateNodeConfig(id, { showOutput: !data.showOutput });
  }, [id, data.showOutput, updateNodeConfig]);

  const toggleCollapse = useCallback(() => {
    toggleCollapseNode(id);
  }, [id, toggleCollapseNode]);

  const toggleSettings = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      setSelectedNode(isSidebarSelected ? null : id);
    },
    [id, isSidebarSelected, setSelectedNode]
  );

  const spec = nodeSpecs[data.type];
  const behavior = spec.behavior;
  const style = spec.style;
  const renderer = nodeRenderers[data.type];
  const { minWidth, minHeight } = renderer;

  const handleResizeStart = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    beginHistoryBatch();
    setIsResizing(true);
    const domW = nodeRef.current?.offsetWidth;
    const domH = nodeRef.current?.offsetHeight;
    resizeStart.current = {
      x: e.clientX,
      y: e.clientY,
      zoom: getZoom(),
      w: data.width ?? domW ?? minWidth,
      h: data.height ?? domH ?? minHeight,
    };
  };

  const handleResizeMove = (e: React.PointerEvent) => {
    const start = resizeStart.current;
    if (!start) return;
    const width = Math.max(minWidth, Math.round(start.w + (e.clientX - start.x) / start.zoom));
    const height = Math.max(minHeight, Math.round(start.h + (e.clientY - start.y) / start.zoom));
    resizeNode(id, width, height);
  };

  const handleResizeEnd = (e: React.PointerEvent) => {
    if (resizeStart.current) {
      resizeStart.current = null;
      setIsResizing(false);
      endHistoryBatch();
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const addInput = useCallback(() => {
    if (data.inputs < 24) {
      updateNodeConfig(id, {
        inputs: data.inputs + 1,
        showInputs: true,
      });
    }
  }, [id, data.inputs, updateNodeConfig]);

  const handleRemoveLastInput = useCallback(() => {
    if (data.inputs > 1) {
      removeLastInput(id);
    }
  }, [id, data.inputs, removeLastInput]);

  const inputPositions = useMemo(
    () => calculateHandlePositions(data.inputHandles.length, data.isCollapsed),
    [data.inputHandles.length, data.isCollapsed]
  );

  const outputPositions = useMemo(
    () => calculateHandlePositions(data.outputHandles.length, data.isCollapsed),
    [data.outputHandles.length, data.isCollapsed]
  );

  const Icon = style.icon;
  const Body = renderer.Body;
  const CollapsedExtras = renderer.CollapsedExtras;
  const columnMinWidth = data.isCollapsed
    ? renderer.columnMinWidth.collapsed
    : renderer.columnMinWidth.expanded;
  const canResize = renderer.showsResizeHandle
    ? renderer.showsResizeHandle(data, hasIncomingEdge)
    : true;
  const isActive = Boolean(selected || isSidebarSelected);

  const bodyProps: NodeBodyProps = {
    id,
    data,
    localText,
    hasIncomingEdge,
    onTextChange: handleChange,
    onTextBlur: flushPendingText,
    onImageUpload: handleImageUpload,
    onImageFile: handleImageFile,
    onClearImage: handleClearImage,
    onAddInput: addInput,
    onRemoveLastInput: handleRemoveLastInput,
    onToggleInputs: toggleInputs,
    onToggleOutput: toggleOutput,
    onRunNode: handleRun,
  };

  const multiInputs = data.inputHandles.length > 1;
  const multiOutputs = data.outputHandles.length > 1;

  return (
    <div
      ref={nodeRef}
      className={`group/node rounded-2xl border-4 border-black relative flex flex-col ${HARD_SHADOW} ${
        style.bg
      } ${isActive ? 'ring-4 ring-lime-400 ring-offset-2' : ''}`}
      style={{
        padding: '16px',
        minHeight: data.isCollapsed ? '48px' : 'auto',
        width: data.isCollapsed ? '100%' : (data.width ?? '100%'),
        height: data.isCollapsed ? undefined : data.height,
        transition: isResizing ? 'none' : 'box-shadow 150ms ease',
      }}
    >
      <div className="flex gap-6 relative flex-1 min-h-0">
        {/* Input handles + canvas pill labels */}
        <div
          className="absolute left-0 h-full flex flex-col justify-center"
          style={{
            width: '20px',
            transform: 'translateX(-31px)',
          }}
        >
          {data.inputHandles.map((handle, i) => (
            <React.Fragment key={handle.id}>
              <Handle
                id={handle.id}
                type="target"
                position={Position.Left}
                title={handle.label}
                className="w-3.5 h-3.5 !bg-white !border-2 !border-black hover:!bg-lime-300 transition-colors"
                style={{ top: `${inputPositions[i]}%` }}
              />
              <span
                style={{ top: `${inputPositions[i]}%` }}
                className={`pointer-events-none absolute right-5 -translate-y-1/2 whitespace-nowrap px-1.5 py-0.5 rounded bg-white text-black border border-black text-[10px] font-mono font-bold shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-opacity ${
                  multiInputs ? 'opacity-95' : 'opacity-0 group-hover/node:opacity-95'
                }`}
              >
                {handle.label}
              </span>
            </React.Fragment>
          ))}
        </div>

        <div className="w-full flex flex-col min-h-0" style={{ minWidth: columnMinWidth }}>
          <div
            className={`shrink-0 flex flex-col gap-2 ${
              !data.isCollapsed ? '-mx-4 -mt-4 px-4 pt-4 pb-3 mb-4 border-b-4 border-black' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="w-9 h-9 flex items-center justify-center bg-white text-black border-2 border-black rounded-xl shrink-0">
                  <Icon className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider ${
                        style.dark ? 'text-gray-400' : 'text-gray-600'
                      }`}
                    >
                      {spec.label}
                    </span>
                    {spec.badge && (
                      <span className="px-1 py-0.2 bg-amber-200 text-black border border-black rounded text-[9px] font-extrabold uppercase">
                        {spec.badge}
                      </span>
                    )}
                    {isStale && !data.isRunning && (
                      <span
                        title="Inputs or code changed since last run"
                        className="px-1.5 py-0.2 bg-amber-300 text-black border border-black rounded text-[9px] font-extrabold uppercase"
                      >
                        Stale
                      </span>
                    )}
                  </div>
                  <h3 className="font-extrabold leading-tight truncate">
                    {data.title || `Node ${id}`}
                  </h3>
                </div>
              </div>

              <div className="nodrag flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={toggleSettings}
                  aria-label="Configure node"
                  title="Configure node"
                  className={`p-1.5 border-2 border-black rounded-lg transition-colors ${SOFT_SHADOW} ${
                    isSidebarSelected
                      ? 'bg-lime-300 text-black'
                      : 'bg-white text-black hover:bg-gray-100'
                  }`}
                >
                  <Settings2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={toggleCollapse}
                  aria-label={data.isCollapsed ? 'Expand node' : 'Collapse node'}
                  title={data.isCollapsed ? 'Expand node' : 'Collapse node'}
                  className={`p-1.5 bg-white text-black border-2 border-black rounded-lg hover:bg-gray-100 transition-colors ${SOFT_SHADOW}`}
                >
                  {data.isCollapsed ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
                {behavior.hasManualAction && (
                  <button
                    type="button"
                    onClick={behavior.isRunnable ? handleRun : handlePlay}
                    disabled={data.isRunning}
                    aria-label={behavior.isRunnable ? 'Run Python' : 'Send text to connected nodes'}
                    title={behavior.isRunnable ? 'Run Python' : 'Send text to connected nodes'}
                    className={`p-1.5 ${ACCENT} text-black border-2 border-black rounded-lg transition-colors ${SOFT_SHADOW} disabled:opacity-60 disabled:cursor-not-allowed`}
                  >
                    {data.isRunning ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                  </button>
                )}
              </div>
            </div>

            {data.description && (
              <p className={`text-sm ${style.dark ? 'text-gray-400' : 'text-gray-600'}`}>
                {data.description}
              </p>
            )}

            {data.isCollapsed && CollapsedExtras && <CollapsedExtras {...bodyProps} />}
          </div>

          {!data.isCollapsed && (
            <div className="flex-1 min-h-0 flex flex-col">
              <Body {...bodyProps} />
            </div>
          )}
        </div>

        {/* Output handles + canvas pill labels */}
        <div
          className="absolute right-0 h-full flex flex-col justify-center"
          style={{
            width: '20px',
            transform: 'translateX(36px)',
          }}
        >
          {data.outputHandles.map((handle, i) => (
            <React.Fragment key={handle.id}>
              <Handle
                id={handle.id}
                type="source"
                position={Position.Right}
                title={handle.label}
                className="w-3.5 h-3.5 !bg-white !border-2 !border-black hover:!bg-lime-300 transition-colors"
                style={{ top: `${outputPositions[i]}%` }}
              />
              <span
                style={{ top: `${outputPositions[i]}%` }}
                className={`pointer-events-none absolute left-5 -translate-y-1/2 whitespace-nowrap px-1.5 py-0.5 rounded bg-white text-black border border-black text-[10px] font-mono font-bold shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-opacity ${
                  multiOutputs ? 'opacity-95' : 'opacity-0 group-hover/node:opacity-95'
                }`}
              >
                {handle.label}
              </span>
            </React.Fragment>
          ))}
        </div>
      </div>

      {!data.isCollapsed && canResize && (
        <ResizeHandle
          onPointerDown={handleResizeStart}
          onPointerMove={handleResizeMove}
          onPointerUp={handleResizeEnd}
        />
      )}
    </div>
  );
});

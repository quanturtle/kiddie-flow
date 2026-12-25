import React, { useEffect, useRef } from 'react';
import {
  Search,
  RotateCcw,
  Upload,
  Download,
  BookOpen,
  GitBranch,
  EyeOff,
  X,
  Plus,
  Minus,
  Radio,
} from 'lucide-react';
import { toast } from 'sonner';
import { useStore } from '../../store/flowStore';
import { parseGraphInput, serializeGraphToJson } from '../../graph/parser';
import { AggregationMode } from '../../graph/types';
import { ACCENT, SOFT_SHADOW } from '../../theme/nodeTheme';

const btnBase = `px-2.5 py-1.5 bg-white border-2 border-black rounded-lg hover:bg-gray-100 transition-colors ${SOFT_SHADOW} inline-flex items-center gap-1.5 font-bold text-xs`;

export function ExplorerToolbar() {
  const setAppMode = useStore(s => s.setAppMode);
  const graphDocument = useStore(s => s.graphDocument);
  const projectedGraph = useStore(s => s.projectedGraph);
  const lens = useStore(s => s.lens);
  const activeTraceId = useStore(s => s.activeTraceId);
  const activeStoryId = useStore(s => s.activeStoryId);
  const tracedColumn = useStore(s => s.tracedColumn);
  const bridgeStatus = useStore(s => s.bridgeStatus);

  const updateLens = useStore(s => s.updateLens);
  const resetLens = useStore(s => s.resetLens);
  const setActiveTrace = useStore(s => s.setActiveTrace);
  const setActiveStory = useStore(s => s.setActiveStory);
  const setTracedColumn = useStore(s => s.setTracedColumn);
  const loadGraphDocument = useStore(s => s.loadGraphDocument);
  const importFlow = useStore(s => s.importFlow);

  const searchRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;
      if (e.key === '/' && !isEditable) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = parseGraphInput(String(reader.result));
      if (!res.ok) {
        toast.error(res.errors[0] || 'Invalid graph file');
      } else if (res.kind === 'kf-graph') {
        loadGraphDocument(res.document, { switchToExplorer: true });
        toast.success(`Loaded "${res.document.meta.title}" (${res.document.nodes.length} nodes)`);
      } else {
        importFlow(res.flow);
        setAppMode('playground');
        toast.success(`Imported legacy flow (${res.flow.nodes.length} nodes)`);
      }
      if (fileRef.current) fileRef.current.value = '';
    };
    reader.readAsText(file);
  };

  const handleExport = () => {
    if (!graphDocument) return;
    const blob = new Blob([serializeGraphToJson(graphDocument)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${graphDocument.meta.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'graph'}.kf.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success('Exported kf-graph/v1 JSON');
  };

  const dataOnly =
    lens.hideEdgeKinds.includes('metadata') && lens.hideEdgeKinds.includes('control');

  const toggleDataOnly = () => {
    updateLens({
      hideEdgeKinds: dataOnly ? [] : ['metadata', 'control'],
    });
  };

  const isFocused = lens.focusIds.length > 0 || Boolean(lens.pathBetween);
  const traces = graphDocument?.traces ?? [];
  const stories = graphDocument?.stories ?? [];

  return (
    <div className="flex flex-wrap items-center gap-2 max-w-[calc(100vw-160px)]">
      {/* Mode Switch */}
      <div className={`inline-flex border-2 border-black rounded-lg overflow-hidden ${SOFT_SHADOW} bg-white`}>
        <button
          type="button"
          onClick={() => setAppMode('playground')}
          className="px-2.5 py-1.5 text-xs font-bold hover:bg-gray-100 border-r-2 border-black"
        >
          Playground
        </button>
        <button
          type="button"
          className={`px-2.5 py-1.5 text-xs font-extrabold ${ACCENT}`}
        >
          Explorer
        </button>
      </div>

      {/* Search */}
      <div className={`relative flex items-center bg-white border-2 border-black rounded-lg ${SOFT_SHADOW}`}>
        <Search className="w-3.5 h-3.5 ml-2 text-gray-500 shrink-0" />
        <input
          ref={searchRef}
          type="search"
          value={lens.search}
          onChange={e => updateLens({ search: e.target.value })}
          placeholder="Search tables, cols… (/)"
          className="px-2 py-1.5 text-xs bg-transparent focus:outline-none w-44"
        />
      </div>

      {/* Aggregation segmented control */}
      <div className={`inline-flex border-2 border-black rounded-lg overflow-hidden ${SOFT_SHADOW} bg-white`}>
        {(['none', 'group', 'layer'] as AggregationMode[]).map((mode, idx) => (
          <button
            key={mode}
            type="button"
            onClick={() => updateLens({ aggregateBy: mode })}
            className={`px-2.5 py-1.5 text-xs font-bold capitalize ${
              idx < 2 ? 'border-r-2 border-black' : ''
            } ${lens.aggregateBy === mode ? 'bg-lime-300' : 'hover:bg-gray-100'}`}
          >
            {mode === 'none' ? 'Nodes' : mode === 'group' ? 'Groups' : 'Layers'}
          </button>
        ))}
      </div>

      {/* Hub & Edge toggles */}
      <button
        type="button"
        onClick={() => updateLens({ hideHubs: !lens.hideHubs })}
        className={`${btnBase} ${lens.hideHubs ? 'bg-purple-200 hover:bg-purple-300' : ''}`}
        title="Hide high-degree metadata/registry hub tables"
      >
        <EyeOff className="w-3.5 h-3.5" />
        <span>Hide Hubs</span>
        {projectedGraph && projectedGraph.hiddenHubCount > 0 && (
          <span className="px-1 bg-white border border-black rounded text-[10px]">
            {projectedGraph.hiddenHubCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={toggleDataOnly}
        className={`${btnBase} ${dataOnly ? 'bg-amber-200 hover:bg-amber-300' : ''}`}
        title="Hide metadata & control edges"
      >
        <GitBranch className="w-3.5 h-3.5" />
        <span>Data Only</span>
      </button>

      {/* Focus Hops */}
      {isFocused && (
        <div className={`inline-flex items-center gap-1.5 px-2 py-1 bg-orange-200 border-2 border-black rounded-lg ${SOFT_SHADOW} text-xs font-bold`}>
          <span>↑</span>
          <button
            type="button"
            onClick={() => updateLens({ upstreamHops: Math.max(0, lens.upstreamHops - 1) })}
            className="p-0.5 bg-white border border-black rounded"
            aria-label="Decrease upstream hops"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span>{lens.upstreamHops}</span>
          <button
            type="button"
            onClick={() => updateLens({ upstreamHops: Math.min(8, lens.upstreamHops + 1) })}
            className="p-0.5 bg-white border border-black rounded"
            aria-label="Increase upstream hops"
          >
            <Plus className="w-3 h-3" />
          </button>

          <span className="ml-1">↓</span>
          <button
            type="button"
            onClick={() => updateLens({ downstreamHops: Math.max(0, lens.downstreamHops - 1) })}
            className="p-0.5 bg-white border border-black rounded"
            aria-label="Decrease downstream hops"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span>{lens.downstreamHops}</span>
          <button
            type="button"
            onClick={() => updateLens({ downstreamHops: Math.min(8, lens.downstreamHops + 1) })}
            className="p-0.5 bg-white border border-black rounded"
            aria-label="Increase downstream hops"
          >
            <Plus className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={() => updateLens({ focusIds: [], pathBetween: null, pinnedNodeIds: [] })}
            className="ml-1 px-1.5 py-0.5 bg-white border border-black rounded hover:bg-gray-100"
          >
            Clear Focus
          </button>
        </div>
      )}

      {/* Trace selector */}
      {traces.length > 0 && (
        <select
          value={activeTraceId ?? ''}
          onChange={e => setActiveTrace(e.target.value || null)}
          aria-label="Specimen trace"
          className={`px-2 py-1.5 bg-white border-2 border-black rounded-lg text-xs font-bold ${SOFT_SHADOW} max-w-[220px]`}
        >
          <option value="">No specimen trace</option>
          {traces.map(t => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      )}

      {/* Story walkthrough toggle */}
      {stories.length > 0 && (
        <button
          type="button"
          onClick={() => setActiveStory(activeStoryId ? null : stories[0].id, 0)}
          className={`${btnBase} ${activeStoryId ? 'bg-lime-300 hover:bg-lime-400' : ''}`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>{activeStoryId ? 'Hide Story' : 'Walkthrough'}</span>
        </button>
      )}

      {/* Import / Export / Reset */}
      <button type="button" onClick={() => fileRef.current?.click()} className={btnBase}>
        <Upload className="w-3.5 h-3.5" />
        <span className="hidden md:inline">Import</span>
      </button>
      <input
        ref={fileRef}
        type="file"
        accept=".json,.jsonl,.ndjson,application/json"
        onChange={handleImport}
        className="hidden"
      />

      {graphDocument && (
        <button type="button" onClick={handleExport} className={btnBase}>
          <Download className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Export</span>
        </button>
      )}

      <button type="button" onClick={resetLens} className={btnBase} title="Reset view lens">
        <RotateCcw className="w-3.5 h-3.5" />
      </button>

      {/* Status pills */}
      {projectedGraph && (
        <span className="px-2 py-1 bg-white border-2 border-black rounded-lg text-[11px] font-mono font-bold">
          {projectedGraph.visibleNodes} / {projectedGraph.totalNodes} nodes
          {projectedGraph.truncated ? ' (capped)' : ''}
        </span>
      )}

      {tracedColumn && (
        <button
          type="button"
          onClick={() => setTracedColumn(null)}
          className="px-2 py-1 bg-lime-300 border-2 border-black rounded-lg text-[11px] font-mono font-bold inline-flex items-center gap-1"
        >
          <span>Col: {tracedColumn.column}</span>
          <X className="w-3 h-3" />
        </button>
      )}

      <span
        className={`px-2 py-1 border-2 border-black rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
          bridgeStatus === 'connected' ? 'bg-emerald-200' : 'bg-gray-100 text-gray-600'
        }`}
        title={
          bridgeStatus === 'connected'
            ? 'Connected to local agent bridge (/api/agent/events)'
            : 'Agent bridge offline (file/manual mode)'
        }
      >
        <Radio className="w-3 h-3" />
        <span>{bridgeStatus === 'connected' ? 'Agent Live' : 'Offline'}</span>
      </span>
    </div>
  );
}

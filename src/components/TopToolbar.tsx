import React, { useRef } from 'react';
import {
  Play,
  Square,
  Undo2,
  Redo2,
  Download,
  Upload,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useStore } from '../store/flowStore';
import { parseGraphInput } from '../graph/parser';
import { ACCENT, SOFT_SHADOW } from '../theme/nodeTheme';

const btnBase = `p-2 bg-white border-2 border-black rounded-lg hover:bg-gray-100 transition-colors ${SOFT_SHADOW} disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white inline-flex items-center justify-center gap-1.5 font-bold text-xs`;

export function TopToolbar() {
  const isFlowRunning = useStore(state => state.isFlowRunning);
  const runtimeStatus = useStore(state => state.runtimeStatus);
  const runtimeMessage = useStore(state => state.runtimeMessage);
  const canUndo = useStore(state => state.canUndo);
  const canRedo = useStore(state => state.canRedo);
  const runAllPythonNodes = useStore(state => state.runAllPythonNodes);
  const abortPythonExecution = useStore(state => state.abortPythonExecution);
  const undo = useStore(state => state.undo);
  const redo = useStore(state => state.redo);
  const exportFlow = useStore(state => state.exportFlow);
  const importFlow = useStore(state => state.importFlow);
  const resetDemo = useStore(state => state.resetDemo);
  const setAppMode = useStore(state => state.setAppMode);
  const loadGraphDocument = useStore(state => state.loadGraphDocument);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = async () => {
    try {
      const flow = await exportFlow();
      const blob = new Blob([JSON.stringify(flow, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'kiddie-flow.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success('Exported flow as kiddie-flow.json');
    } catch {
      toast.error('Failed to export flow');
    }
  };

  const handleImportChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const res = parseGraphInput(String(reader.result));
        if (!res.ok) {
          throw new Error(res.errors[0] || 'Invalid flow format');
        }
        if (res.kind === 'kf-graph') {
          loadGraphDocument(res.document, { switchToExplorer: true });
          toast.success(`Loaded "${res.document.meta.title}" (${res.document.nodes.length} nodes)`);
        } else {
          importFlow(res.flow);
          toast.success(`Imported ${res.flow.nodes.length} nodes`);
        }
      } catch {
        toast.error('Invalid Kiddie Flow or kf-graph/v1 file');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleReset = () => {
    resetDemo();
    toast('Demo reset to default pipelines');
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className={`inline-flex border-2 border-black rounded-lg overflow-hidden ${SOFT_SHADOW} bg-white`}>
        <button
          type="button"
          className={`px-2.5 py-2 text-xs font-extrabold ${ACCENT} border-r-2 border-black`}
        >
          Playground
        </button>
        <button
          type="button"
          onClick={() => setAppMode('explorer')}
          title="Switch to Graph & Transformation Explorer"
          className="px-2.5 py-2 text-xs font-bold hover:bg-gray-100"
        >
          Explorer
        </button>
      </div>

      {isFlowRunning ? (
        <button
          type="button"
          onClick={abortPythonExecution}
          aria-label="Stop Python execution"
          title="Abort running Python execution"
          className={`p-2 bg-red-300 hover:bg-red-400 text-black border-2 border-black rounded-lg transition-colors ${SOFT_SHADOW} inline-flex items-center gap-1.5 font-bold text-sm`}
        >
          <Square className="w-4 h-4 fill-current" />
          <span>Stop</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void runAllPythonNodes()}
          aria-label="Run entire flow"
          title="Run all Python nodes (⌘/Ctrl + Enter)"
          className={`p-2 ${ACCENT} text-black border-2 border-black rounded-lg transition-colors ${SOFT_SHADOW} inline-flex items-center gap-1.5 font-bold text-sm`}
        >
          <Play className="w-4 h-4 fill-current" />
          <span>Run Flow</span>
        </button>
      )}

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={undo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (⌘/Ctrl + Z)"
          className={btnBase}
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={redo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (⌘/Ctrl + Shift + Z)"
          className={btnBase}
        >
          <Redo2 className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => void handleExport()}
          aria-label="Export flow JSON"
          title="Export flow as JSON"
          className={btnBase}
        >
          <Download className="w-4 h-4" />
          <span className="hidden md:inline">Export</span>
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Import flow JSON"
          title="Import flow from JSON"
          className={btnBase}
        >
          <Upload className="w-4 h-4" />
          <span className="hidden md:inline">Import</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.jsonl,.ndjson,application/json"
          onChange={handleImportChange}
          className="hidden"
        />
        <button
          type="button"
          onClick={handleReset}
          aria-label="Reset demo flow"
          title="Reset to default demo flow"
          className={btnBase}
        >
          <RotateCcw className="w-4 h-4" />
          <span className="hidden md:inline">Reset</span>
        </button>
      </div>

      {(runtimeStatus === 'loading' || (runtimeStatus === 'warming' && isFlowRunning)) &&
        runtimeMessage && (
          <div
            role="status"
            className="flex items-center gap-2 px-3 py-1.5 bg-amber-200 border-2 border-black rounded-lg text-xs font-bold shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{runtimeMessage}</span>
          </div>
        )}
    </div>
  );
}

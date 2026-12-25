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
import { useStore, SerializedFlow } from '../store/flowStore';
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
        const parsed = JSON.parse(String(reader.result)) as SerializedFlow;
        if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
          throw new Error('Invalid flow format');
        }
        importFlow(parsed);
        toast.success(`Imported ${parsed.nodes.length} nodes`);
      } catch {
        toast.error('Invalid Kiddie Flow JSON file');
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
          accept="application/json,.json"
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

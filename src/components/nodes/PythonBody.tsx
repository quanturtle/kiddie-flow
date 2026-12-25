import React, { Suspense, useMemo } from 'react';
import { Loader2, AlertTriangle, Image as ImageIcon } from 'lucide-react';
import { NodeBodyProps } from './types';
import { InputsPanel } from './InputsPanel';
import { previewOutput } from './format';
import { isImageValue } from '../../store/nodeUtils';
import { OutputActions } from './OutputActions';

const LazyPythonEditor = React.lazy(() => import('./LazyPythonEditor'));

const pythonSignatureOf = (text: string): string => {
  const line = text.split('\n').find(l => l.trim().startsWith('def '));
  return line ? line.trim().replace(/:\s*$/, '') : '';
};

export function PythonBody({
  data,
  localText,
  onTextChange,
  onTextBlur,
  onAddInput,
  onRemoveLastInput,
  onToggleInputs,
  onRunNode,
}: NodeBodyProps) {
  const hasImageOutput = isImageValue(data.computedOutput);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex w-full gap-4 flex-1 min-h-0">
        <InputsPanel
          data={data}
          onAddInput={onAddInput}
          onRemoveLastInput={onRemoveLastInput}
          onToggleInputs={onToggleInputs}
        />

        <div className="flex-1 min-h-0 flex flex-col">
          <div className="shrink-0 text-xs font-bold mb-2 uppercase text-gray-600 flex items-center justify-between">
            <span>Python</span>
            <span className="text-[10px] font-normal normal-case text-gray-500">
              ⌘/Ctrl + Enter to run
            </span>
          </div>
          <div
            className="nodrag nowheel flex-1 min-h-0 border-2 border-black rounded-lg overflow-auto bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
            style={{ minHeight: 340 }}
          >
            <Suspense
              fallback={
                <textarea
                  value={localText}
                  onChange={onTextChange}
                  onBlur={onTextBlur}
                  className="nodrag nowheel w-full h-full p-3 font-mono text-[13px] resize-none focus:outline-none bg-transparent"
                  style={{ minHeight: 340 }}
                />
              }
            >
              <LazyPythonEditor
                value={localText}
                onChange={onTextChange}
                onBlur={onTextBlur}
                onRunShortcut={onRunNode}
              />
            </Suspense>
          </div>
        </div>
      </div>

      <div className="mt-4 shrink-0">
        <div className="text-xs font-bold mb-2 uppercase text-gray-600 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span>Output</span>
            {data.isRunning && (
              <span className="flex items-center gap-1 text-gray-500 normal-case font-normal">
                <Loader2 className="w-3 h-3 animate-spin" /> running…
              </span>
            )}
          </div>
          {data.computedOutput && !data.runError && (
            <OutputActions value={data.computedOutput} filenameBase={data.title} />
          )}
        </div>
        {data.runError ? (
          <pre
            className="nodrag nowheel w-full p-2 border-2 border-red-500 rounded-lg bg-red-50 text-red-700 text-xs whitespace-pre-wrap overflow-auto shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
            style={{ maxHeight: 220 }}
          >
            <span className="flex items-center gap-1 font-bold mb-1">
              <AlertTriangle className="w-3 h-3" /> Error
            </span>
            {data.runError}
          </pre>
        ) : hasImageOutput ? (
          <div className="nodrag nowheel w-full p-2 border-2 border-black rounded-lg bg-gray-900 flex items-center justify-center shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
            <img
              src={data.computedOutput}
              alt={`${data.title} output`}
              className="max-h-52 object-contain rounded"
            />
          </div>
        ) : (
          <pre
            className="nodrag nowheel w-full p-2 border-2 border-black rounded-lg bg-gray-900 text-lime-300 text-xs font-mono whitespace-pre-wrap overflow-auto shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
            style={{ maxHeight: 220, minHeight: 48 }}
          >
            {data.computedOutput || 'Click ▶ Run (or press ⌘/Ctrl+Enter) to execute this node.'}
          </pre>
        )}
      </div>
    </div>
  );
}

export function PythonCollapsedExtras({ data }: NodeBodyProps) {
  const pythonSignature = useMemo(() => pythonSignatureOf(data.text), [data.text]);
  const hasImageOutput = isImageValue(data.computedOutput);

  return (
    <>
      {pythonSignature && (
        <code className="font-mono text-xs bg-white border-2 border-black rounded-md px-2 py-1 truncate">
          {pythonSignature}
        </code>
      )}

      {(data.isRunning || data.computedOutput || data.runError) && (
        <>
          {data.isRunning ? (
            <div className="flex items-center gap-1 text-xs text-gray-600 font-medium">
              <Loader2 className="w-3 h-3 animate-spin" /> running…
            </div>
          ) : data.runError ? (
            <pre
              className="nodrag nowheel font-mono text-xs bg-red-50 text-red-700 border-2 border-red-500 rounded-md px-2 py-1 whitespace-pre-wrap overflow-auto"
              style={{ maxHeight: 120 }}
            >
              {data.runError}
            </pre>
          ) : hasImageOutput ? (
            <div className="flex items-center gap-2 bg-gray-900 text-lime-300 border-2 border-black rounded-md px-2 py-1 text-xs font-mono">
              <img
                src={data.computedOutput}
                alt="thumbnail"
                className="w-6 h-6 object-cover rounded border border-gray-600 shrink-0"
              />
              <span className="flex items-center gap-1 truncate">
                <ImageIcon className="w-3 h-3 shrink-0" /> Image ready
              </span>
            </div>
          ) : (
            <pre
              className="nodrag nowheel font-mono text-xs bg-gray-900 text-lime-300 border-2 border-black rounded-md px-2 py-1 whitespace-pre-wrap overflow-auto"
              style={{ maxHeight: 120 }}
            >
              {previewOutput(data.computedOutput ?? '')}
            </pre>
          )}
        </>
      )}
    </>
  );
}

import { useMemo, useState } from 'react';
import {
  X,
  Crosshair,
  Copy,
  Play,
  ArrowRight,
  GitCommit,
  FileCode2,
  Table2,
  Columns,
} from 'lucide-react';
import { toast } from 'sonner';
import { useStore } from '../../store/flowStore';
import { computeTransformDiff } from '../../graph/diffEngine';
import { DataSample, InspectorTab } from '../../graph/types';
import { SOFT_SHADOW, ACCENT } from '../../theme/nodeTheme';
import { KIND_STYLE } from './explorerStyle';

const formatValue = (v: unknown): string => {
  if (v === undefined) return '—';
  if (v === null) return 'null';
  if (typeof v === 'string') return v;
  return JSON.stringify(v);
};

function SampleViewer({ sample, emptyText }: { sample?: DataSample; emptyText: string }) {
  if (!sample) {
    return (
      <div className="p-3 border-2 border-dashed border-black/40 rounded-lg text-xs text-gray-500">
        {emptyText}
      </div>
    );
  }

  if (sample.format === 'table' && Array.isArray(sample.rows)) {
    const cols =
      sample.columns ??
      (sample.rows.length > 0 ? Object.keys(sample.rows[0]) : []);
    const previewRows = sample.rows.slice(0, 100);
    return (
      <div className="border-2 border-black rounded-lg overflow-auto max-h-64 bg-white">
        <table className="w-full text-[11px] font-mono border-collapse">
          <thead className="bg-gray-100 border-b-2 border-black sticky top-0">
            <tr>
              {cols.map(c => (
                <th key={c} className="text-left px-2 py-1 border-r border-black/20 font-extrabold">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {previewRows.map((row, idx) => (
              <tr key={idx} className="border-b border-black/10 hover:bg-amber-50">
                {cols.map(c => (
                  <td key={c} className="px-2 py-1 border-r border-black/10 whitespace-nowrap">
                    {formatValue(row[c])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {(sample.totalRows ?? sample.rows.length) > previewRows.length && (
          <div className="px-2 py-1 text-[10px] bg-gray-50 border-t border-black/20 text-gray-600">
            Showing {previewRows.length} of {sample.totalRows ?? sample.rows.length} rows
          </div>
        )}
      </div>
    );
  }

  return (
    <pre className="p-2.5 border-2 border-black rounded-lg bg-gray-900 text-lime-300 text-[11px] font-mono overflow-auto max-h-64 whitespace-pre-wrap">
      {sample.raw ?? emptyText}
    </pre>
  );
}

export function TransformInspector() {
  const inspectedNodeId = useStore(s => s.inspectedNodeId);
  const inspectedEdgeId = useStore(s => s.inspectedEdgeId);
  const inspectedTab = useStore(s => s.inspectedTab);
  const graphIndex = useStore(s => s.graphIndex);
  const graphDocument = useStore(s => s.graphDocument);
  const activeTraceId = useStore(s => s.activeTraceId);
  const tracedColumn = useStore(s => s.tracedColumn);

  const setInspectedNode = useStore(s => s.setInspectedNode);
  const setInspectedEdge = useStore(s => s.setInspectedEdge);
  const setInspectedTab = useStore(s => s.setInspectedTab);
  const focusNodeLineage = useStore(s => s.focusNodeLineage);
  const setTracedColumn = useStore(s => s.setTracedColumn);
  const openSampleInPlayground = useStore(s => s.openSampleInPlayground);

  const [schemaFilter, setSchemaFilter] = useState('');

  const node = inspectedNodeId ? graphIndex?.nodeById.get(inspectedNodeId) : undefined;
  const edge = inspectedEdgeId ? graphIndex?.edgeById.get(inspectedEdgeId) : undefined;

  const traceStep = useMemo(() => {
    if (!activeTraceId || !graphDocument || !inspectedNodeId) return undefined;
    const trace = graphDocument.traces.find(t => t.id === activeTraceId);
    return trace?.steps.find(st => st.nodeId === inspectedNodeId);
  }, [activeTraceId, graphDocument, inspectedNodeId]);

  const diff = useMemo(() => {
    if (!node) return null;
    return computeTransformDiff({
      sampleIn: traceStep?.before ?? node.sampleIn,
      sampleOut: traceStep?.after ?? node.sampleOut,
      explicitDiffs: traceStep?.fieldDiffs,
      rowsIn: traceStep?.rowsIn,
      rowsOut: traceStep?.rowsOut,
      schemaDelta: node.transform?.schemaDelta,
    });
  }, [node, traceStep]);

  if (!node && !edge) return null;

  if (edge && !node) {
    return (
      <aside
        aria-label="Edge inspector"
        className="fixed right-0 top-0 z-30 h-screen w-[440px] max-w-[92vw] bg-white border-l-4 border-black p-5 overflow-y-auto shadow-[-4px_0px_0px_0px_rgba(0,0,0,1)]"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-extrabold uppercase">Edge Details</h2>
          <button
            type="button"
            onClick={() => setInspectedEdge(null)}
            className="p-1 border-2 border-black rounded-lg hover:bg-gray-100"
            aria-label="Close inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 bg-gray-50 border-2 border-black rounded-lg space-y-2 text-xs">
          <div className="flex items-center gap-2 font-mono font-bold">
            <span>{edge.source}</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            <span>{edge.target}</span>
          </div>
          <div>
            Kind: <span className="font-bold uppercase">{edge.kind ?? 'data'}</span>
            {edge.label ? ` · ${edge.label}` : ''}
          </div>
        </div>

        {edge.columnMap && edge.columnMap.length > 0 && (
          <div className="mt-4">
            <div className="text-xs font-extrabold uppercase mb-2">Column Mappings</div>
            <div className="border-2 border-black rounded-lg overflow-hidden">
              <table className="w-full text-xs font-mono">
                <thead className="bg-gray-100 border-b-2 border-black">
                  <tr>
                    <th className="text-left px-2 py-1">From</th>
                    <th className="text-left px-2 py-1">To</th>
                    <th className="text-left px-2 py-1">Expr</th>
                  </tr>
                </thead>
                <tbody>
                  {edge.columnMap.map((m, idx) => (
                    <tr key={idx} className="border-b border-black/10">
                      <td className="px-2 py-1">{m.from}</td>
                      <td className="px-2 py-1 font-bold">{m.to}</td>
                      <td className="px-2 py-1 text-gray-600">{m.expr ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </aside>
    );
  }

  if (!node) return null;

  const style = KIND_STYLE[node.kind] ?? KIND_STYLE.dataset;
  const Icon = style.icon;
  const sourceLocation = node.sourceRef
    ? `${node.sourceRef.repo ? `${node.sourceRef.repo}:` : ''}${node.sourceRef.path}${
        node.sourceRef.line ? `:${node.sourceRef.line}` : ''
      }`
    : null;

  const copyText = (text: string, msg: string) => {
    void navigator.clipboard?.writeText(text);
    toast.success(msg);
  };

  const filteredSchema = (node.schema ?? []).filter(col =>
    schemaFilter.trim()
      ? col.name.toLowerCase().includes(schemaFilter.toLowerCase()) ||
        col.type.toLowerCase().includes(schemaFilter.toLowerCase())
      : true
  );

  const tabs: Array<{ id: InspectorTab; label: string; icon: typeof GitCommit }> = [
    { id: 'diff', label: 'Diff', icon: GitCommit },
    { id: 'code', label: 'Code', icon: FileCode2 },
    { id: 'schema', label: `Schema (${node.schema?.length ?? 0})`, icon: Columns },
    { id: 'sample', label: 'Samples', icon: Table2 },
  ];

  return (
    <aside
      aria-label="Transformation inspector"
      className="fixed right-0 top-0 z-30 h-screen w-[460px] max-w-[92vw] bg-white border-l-4 border-black p-5 overflow-y-auto shadow-[-4px_0px_0px_0px_rgba(0,0,0,1)] flex flex-col gap-4"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className={`w-9 h-9 rounded-xl border-2 border-black flex items-center justify-center shrink-0 ${style.bg}`}>
            <Icon className="w-4 h-4 text-black" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-600">
                {node.subtype ?? style.label}
              </span>
              {node.layer && (
                <span className="px-1.5 py-0.5 bg-gray-100 border border-black rounded text-[10px] font-bold">
                  {node.layer}
                </span>
              )}
            </div>
            <h2 className="text-lg font-extrabold leading-tight break-all">{node.label}</h2>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setInspectedNode(null)}
          className="p-1 border-2 border-black rounded-lg hover:bg-gray-100 shrink-0"
          aria-label="Close inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {node.description && <p className="text-xs text-gray-700">{node.description}</p>}

      {sourceLocation && (
        <button
          type="button"
          onClick={() => copyText(sourceLocation, 'Copied source path')}
          className="text-left px-2.5 py-1.5 bg-gray-50 hover:bg-gray-100 border-2 border-black rounded-lg text-[11px] font-mono flex items-center justify-between gap-2"
          title="Copy file path"
        >
          <span className="truncate">{sourceLocation}</span>
          <Copy className="w-3.5 h-3.5 shrink-0" />
        </button>
      )}

      {/* Quick Actions */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => focusNodeLineage(node.id)}
          className={`px-2.5 py-1.5 ${ACCENT} border-2 border-black rounded-lg text-xs font-bold ${SOFT_SHADOW} inline-flex items-center gap-1.5`}
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>Focus Lineage</span>
        </button>
        <button
          type="button"
          onClick={() => copyText(node.id, 'Copied node ID')}
          className={`px-2.5 py-1.5 bg-white hover:bg-gray-100 border-2 border-black rounded-lg text-xs font-bold ${SOFT_SHADOW} inline-flex items-center gap-1.5`}
        >
          <Copy className="w-3.5 h-3.5" />
          <span>Copy ID</span>
        </button>
        {(node.sampleIn || node.sampleOut || node.transform?.code) && (
          <button
            type="button"
            onClick={() => openSampleInPlayground(node.id)}
            className={`px-2.5 py-1.5 bg-amber-200 hover:bg-amber-300 border-2 border-black rounded-lg text-xs font-bold ${SOFT_SHADOW} inline-flex items-center gap-1.5`}
          >
            <Play className="w-3.5 h-3.5" />
            <span>Try in Python</span>
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 border-2 border-black rounded-lg overflow-hidden bg-white">
        {tabs.map((tab, i) => {
          const TabIcon = tab.icon;
          const active = inspectedTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setInspectedTab(tab.id)}
              className={`px-2 py-1.5 text-[11px] font-bold flex items-center justify-center gap-1 ${
                i < 3 ? 'border-r-2 border-black' : ''
              } ${active ? 'bg-lime-300' : 'hover:bg-gray-100'}`}
            >
              <TabIcon className="w-3 h-3 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {inspectedTab === 'diff' && diff && (
        <div className="space-y-3">
          {traceStep?.summary && (
            <div className="p-2.5 bg-lime-100 border-2 border-black rounded-lg text-xs font-semibold">
              {traceStep.summary}
            </div>
          )}

          {diff.rowBadge && (
            <div className="flex items-center justify-between px-3 py-2 bg-gray-50 border-2 border-black rounded-lg text-xs font-mono font-bold">
              <span>Row Cardinality</span>
              <span className="px-2 py-0.5 bg-white border border-black rounded">
                {diff.rowBadge} ({diff.rowChangeKind})
              </span>
            </div>
          )}

          {node.transform?.operations && node.transform.operations.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {node.transform.operations.map(op => (
                <span
                  key={op}
                  className="px-2 py-0.5 bg-emerald-100 border border-black rounded text-[11px] font-mono font-bold"
                >
                  {op}
                </span>
              ))}
            </div>
          )}

          {(diff.columnsAdded.length > 0 || diff.columnsRemoved.length > 0) && (
            <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
              {diff.columnsAdded.map(c => (
                <span key={`add-${c}`} className="px-1.5 py-0.5 bg-emerald-200 border border-black rounded font-bold">
                  + {c}
                </span>
              ))}
              {diff.columnsRemoved.map(c => (
                <span key={`rem-${c}`} className="px-1.5 py-0.5 bg-red-200 border border-black rounded font-bold line-through">
                  - {c}
                </span>
              ))}
            </div>
          )}

          {diff.fieldDiffs.length > 0 ? (
            <div className="border-2 border-black rounded-lg overflow-hidden">
              <table className="w-full text-[11px] font-mono">
                <thead className="bg-gray-100 border-b-2 border-black">
                  <tr>
                    <th className="text-left px-2 py-1">Field</th>
                    <th className="text-left px-2 py-1">Before</th>
                    <th className="text-left px-2 py-1">After</th>
                  </tr>
                </thead>
                <tbody>
                  {diff.fieldDiffs.map(fd => {
                    const rowBg =
                      fd.status === 'added'
                        ? 'bg-emerald-50'
                        : fd.status === 'removed'
                        ? 'bg-red-50'
                        : fd.status === 'changed'
                        ? 'bg-amber-50'
                        : 'bg-white';
                    return (
                      <tr key={fd.field} className={`border-b border-black/10 ${rowBg}`}>
                        <td className="px-2 py-1 font-bold align-top">
                          {fd.field}
                          {fd.reason && (
                            <div className="text-[10px] font-normal text-gray-600">{fd.reason}</div>
                          )}
                        </td>
                        <td className="px-2 py-1 text-gray-700 align-top break-all">
                          {formatValue(fd.before)}
                        </td>
                        <td className="px-2 py-1 font-semibold align-top break-all">
                          {formatValue(fd.after)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-3 border-2 border-dashed border-black/40 rounded-lg text-xs text-gray-500">
              No field-level sample diff attached to this node yet.
            </div>
          )}
        </div>
      )}

      {inspectedTab === 'code' && (
        <div className="space-y-2">
          {node.transform?.code ? (
            <>
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="uppercase">{node.transform.language ?? 'code'}</span>
                <button
                  type="button"
                  onClick={() => copyText(node.transform?.code ?? '', 'Copied code')}
                  className="px-2 py-0.5 border border-black rounded hover:bg-gray-100 inline-flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" /> Copy
                </button>
              </div>
              <pre className="p-3 border-2 border-black rounded-lg bg-gray-900 text-lime-300 text-xs font-mono overflow-auto max-h-[60vh] whitespace-pre">
                {node.transform.code}
              </pre>
            </>
          ) : (
            <div className="p-3 border-2 border-dashed border-black/40 rounded-lg text-xs text-gray-500">
              No transformation code attached to this node.
            </div>
          )}
        </div>
      )}

      {inspectedTab === 'schema' && (
        <div className="space-y-2">
          <input
            type="search"
            value={schemaFilter}
            onChange={e => setSchemaFilter(e.target.value)}
            placeholder="Filter columns…"
            className="w-full px-2.5 py-1.5 border-2 border-black rounded-lg text-xs"
          />
          {filteredSchema.length > 0 ? (
            <div className="border-2 border-black rounded-lg overflow-hidden">
              <table className="w-full text-[11px] font-mono">
                <thead className="bg-gray-100 border-b-2 border-black">
                  <tr>
                    <th className="text-left px-2 py-1">Column</th>
                    <th className="text-left px-2 py-1">Type</th>
                    <th className="text-right px-2 py-1">Lineage</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSchema.map(col => {
                    const isTraced =
                      tracedColumn?.nodeId === node.id && tracedColumn.column === col.name;
                    return (
                      <tr key={col.name} className={`border-b border-black/10 ${isTraced ? 'bg-lime-100' : ''}`}>
                        <td className="px-2 py-1 font-bold">
                          {col.name}
                          {col.key && (
                            <span className="ml-1 px-1 bg-amber-200 border border-black rounded text-[9px] uppercase">
                              {col.key}
                            </span>
                          )}
                          {col.from && col.from.length > 0 && (
                            <div className="text-[10px] font-normal text-gray-500">
                              ← {col.from.join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-1 text-gray-700">{col.type}</td>
                        <td className="px-2 py-1 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setTracedColumn(isTraced ? null : { nodeId: node.id, column: col.name })
                            }
                            className={`px-1.5 py-0.5 border border-black rounded text-[10px] font-bold ${
                              isTraced ? 'bg-lime-300' : 'bg-white hover:bg-gray-100'
                            }`}
                          >
                            {isTraced ? 'Tracing' : 'Trace'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-3 border-2 border-dashed border-black/40 rounded-lg text-xs text-gray-500">
              No schema columns matching filter.
            </div>
          )}
        </div>
      )}

      {inspectedTab === 'sample' && (
        <div className="space-y-3">
          <div>
            <div className="text-xs font-extrabold uppercase mb-1">Input Sample</div>
            <SampleViewer
              sample={traceStep?.before ?? node.sampleIn}
              emptyText="No input sample attached."
            />
          </div>
          <div>
            <div className="text-xs font-extrabold uppercase mb-1">Output Sample</div>
            <SampleViewer
              sample={traceStep?.after ?? node.sampleOut}
              emptyText="No output sample attached."
            />
          </div>
        </div>
      )}
    </aside>
  );
}

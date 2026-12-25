import React, { useMemo } from 'react';
import { Handle, Position, useStore as useRfStore } from 'reactflow';
import { ProjectedNode } from '../../graph/graphIndex';
import { computeTransformDiff } from '../../graph/diffEngine';
import { useStore } from '../../store/flowStore';
import { HARD_SHADOW } from '../../theme/nodeTheme';
import { KIND_STYLE, TRACE_STATUS_BADGE, getZoomLod } from './explorerStyle';

interface ExplorerNodeProps {
  id: string;
  data: ProjectedNode;
  selected?: boolean;
}

export const ExplorerNode = React.memo(function ExplorerNode({
  id,
  data,
  selected,
}: ExplorerNodeProps) {
  const lod = useRfStore(s => getZoomLod(s.transform[2]));
  const inspectedNodeId = useStore(s => s.inspectedNodeId);
  const activeTraceId = useStore(s => s.activeTraceId);
  const activeStoryId = useStore(s => s.activeStoryId);
  const activeStoryStepIndex = useStore(s => s.activeStoryStepIndex);
  const graphDocument = useStore(s => s.graphDocument);
  const tracedColumn = useStore(s => s.tracedColumn);

  const traceStep = useMemo(() => {
    if (!activeTraceId || !graphDocument) return undefined;
    const trace = graphDocument.traces.find(t => t.id === activeTraceId);
    return trace?.steps.find(st => st.nodeId === id);
  }, [activeTraceId, graphDocument, id]);

  const isDimmed = useMemo(() => {
    if (!graphDocument) return false;
    if (activeStoryId) {
      const story = graphDocument.stories.find(s => s.id === activeStoryId);
      const step = story?.steps[activeStoryStepIndex];
      if (step && step.focusNodeIds.length > 0 && !step.focusNodeIds.includes(id)) {
        return true;
      }
    }
    if (tracedColumn && tracedColumn.nodeId !== id) {
      // Highlight nodes that share the traced column or are directly connected in schema.from
      const spec = data.kind === 'node' ? data.spec : undefined;
      const hasCol = spec?.schema?.some(
        c =>
          c.name === tracedColumn.column ||
          c.from?.some(f => f.endsWith(`.${tracedColumn.column}`) || f === tracedColumn.column)
      );
      if (!hasCol) return true;
    }
    return false;
  }, [activeStoryId, activeStoryStepIndex, data, graphDocument, id, tracedColumn]);

  const diffSummary = useMemo(() => {
    if (data.kind !== 'node') return null;
    const nodeSpec = data.spec;
    if (!nodeSpec.transform?.schemaDelta && !nodeSpec.sampleIn && !nodeSpec.sampleOut && !traceStep) {
      return null;
    }
    return computeTransformDiff({
      sampleIn: traceStep?.before ?? nodeSpec.sampleIn,
      sampleOut: traceStep?.after ?? nodeSpec.sampleOut,
      explicitDiffs: traceStep?.fieldDiffs,
      rowsIn: traceStep?.rowsIn,
      rowsOut: traceStep?.rowsOut,
      schemaDelta: nodeSpec.transform?.schemaDelta,
    });
  }, [data, traceStep]);

  if (data.kind !== 'node') return null;

  const { spec, isFocus } = data;
  const style = KIND_STYLE[spec.kind] ?? KIND_STYLE.dataset;
  const Icon = style.icon;
  const isSelected = Boolean(selected || inspectedNodeId === id);

  const ops = spec.transform?.operations?.slice(0, 3) ?? [];
  const metricEntries = Object.entries(spec.metrics ?? {}).slice(0, 3);

  return (
    <div
      className={`rounded-xl border-2 border-black ${style.bg} ${HARD_SHADOW} transition-opacity ${
        isSelected ? 'ring-4 ring-lime-400 ring-offset-2' : ''
      } ${isFocus && !isSelected ? 'ring-2 ring-orange-500 ring-offset-1' : ''} ${
        isDimmed ? 'opacity-30' : 'opacity-100'
      }`}
      style={{ width: 260, minHeight: lod === 'low' ? 48 : 96, padding: lod === 'low' ? '8px 12px' : '10px 12px' }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="w-3 h-3 !bg-white !border-2 !border-black"
      />

      {lod === 'low' ? (
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-md bg-white border border-black flex items-center justify-center shrink-0">
            <Icon className="w-3.5 h-3.5 text-black" />
          </span>
          <span className="font-extrabold text-xs truncate flex-1">{spec.label}</span>
          {traceStep && (
            <span
              className={`w-2.5 h-2.5 rounded-full border border-black shrink-0 ${
                TRACE_STATUS_BADGE[traceStep.status ?? 'ok'] ?? 'bg-lime-300'
              }`}
              title={traceStep.summary}
            />
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-white border-2 border-black flex items-center justify-center shrink-0">
                <Icon className="w-3.5 h-3.5 text-black" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1">
                  <span className="text-[9px] font-extrabold uppercase tracking-wider text-gray-700">
                    {spec.subtype ?? style.label}
                  </span>
                  {spec.transform?.language && (
                    <span className="px-1 bg-white/80 border border-black rounded text-[9px] font-mono font-bold uppercase">
                      {spec.transform.language}
                    </span>
                  )}
                </div>
                <div className="font-extrabold text-xs leading-tight truncate" title={spec.label}>
                  {spec.label}
                </div>
              </div>
            </div>
          </div>

          {ops.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {ops.map(op => (
                <span
                  key={op}
                  className="px-1.5 py-0.5 bg-white border border-black rounded text-[9px] font-mono font-bold"
                >
                  {op}
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            {metricEntries.map(([k, v]) => (
              <span
                key={k}
                className="px-1.5 py-0.5 bg-white/80 border border-black/40 rounded font-mono"
              >
                <span className="text-gray-600">{k}:</span>{' '}
                <span className="font-bold">{String(v)}</span>
              </span>
            ))}

            {diffSummary &&
              (diffSummary.columnsAdded.length > 0 || diffSummary.columnsRemoved.length > 0) && (
                <span className="px-1.5 py-0.5 bg-white border border-black rounded font-mono font-bold">
                  {diffSummary.columnsAdded.length > 0 && (
                    <span className="text-emerald-700">+{diffSummary.columnsAdded.length} </span>
                  )}
                  {diffSummary.columnsRemoved.length > 0 && (
                    <span className="text-red-700">-{diffSummary.columnsRemoved.length}</span>
                  )}
                </span>
              )}

            {traceStep && (
              <span
                className={`px-1.5 py-0.5 border border-black rounded font-mono font-bold ${
                  TRACE_STATUS_BADGE[traceStep.status ?? 'ok'] ?? 'bg-lime-300'
                }`}
                title={traceStep.summary}
              >
                {diffSummary?.rowBadge ? `${diffSummary.rowBadge} · ` : ''}
                {traceStep.status ?? 'ok'}
              </span>
            )}
          </div>
        </div>
      )}

      <Handle
        type="source"
        position={Position.Right}
        className="w-3 h-3 !bg-white !border-2 !border-black"
      />
    </div>
  );
});

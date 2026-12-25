import React from 'react';
import { Handle, Position } from 'reactflow';
import { Maximize2 } from 'lucide-react';
import { ProjectedNode } from '../../graph/graphIndex';
import { useStore } from '../../store/flowStore';
import { HARD_SHADOW } from '../../theme/nodeTheme';
import { SUPERNODE_ICON } from './explorerStyle';

interface GroupSuperNodeProps {
  data: ProjectedNode;
}

export const GroupSuperNode = React.memo(function GroupSuperNode({ data }: GroupSuperNodeProps) {
  const toggleGroupExpanded = useStore(s => s.toggleGroupExpanded);
  const updateLens = useStore(s => s.updateLens);
  const aggregateBy = useStore(s => s.lens.aggregateBy);

  if (data.kind !== 'supernode') return null;

  const Icon = SUPERNODE_ICON;
  const kindEntries = Object.entries(data.kindCounts);

  const handleExpand = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (aggregateBy === 'layer') {
      // Drill from Layer view down to Group view filtered to this layer
      updateLens({ aggregateBy: 'group', layers: [data.targetId] });
      return;
    }
    toggleGroupExpanded(data.targetId);
  };

  return (
    <div
      className={`rounded-2xl border-2 border-black bg-white ${HARD_SHADOW} relative`}
      style={{ width: 280, minHeight: 112, padding: '12px 14px' }}
    >
      {/* Stacked card visual accent */}
      <div className="pointer-events-none absolute -bottom-1.5 -right-1.5 inset-0 rounded-2xl border-2 border-black bg-gray-100 -z-10" />

      <Handle
        type="target"
        position={Position.Left}
        className="w-3.5 h-3.5 !bg-lime-300 !border-2 !border-black"
      />

      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-8 h-8 rounded-lg border-2 border-black flex items-center justify-center shrink-0"
            style={{ backgroundColor: data.color ?? '#fde68a' }}
          >
            <Icon className="w-4 h-4 text-black" />
          </span>
          <div className="min-w-0">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-gray-500">
              {data.groupKind} · {data.memberIds.length} nodes
            </div>
            <div className="font-extrabold text-sm leading-tight truncate" title={data.label}>
              {data.label}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExpand}
          title={aggregateBy === 'layer' ? 'Drill into groups' : 'Expand group nodes'}
          className="nodrag p-1.5 bg-lime-300 hover:bg-lime-400 border-2 border-black rounded-lg shrink-0"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {data.description && (
        <p className="text-[11px] text-gray-600 mt-1.5 line-clamp-2">{data.description}</p>
      )}

      <div className="flex flex-wrap gap-1 mt-2">
        {kindEntries.map(([kind, count]) => (
          <span
            key={kind}
            className="px-1.5 py-0.5 bg-gray-100 border border-black rounded text-[10px] font-mono font-bold"
          >
            {count} {kind}
          </span>
        ))}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="w-3.5 h-3.5 !bg-lime-300 !border-2 !border-black"
      />
    </div>
  );
});

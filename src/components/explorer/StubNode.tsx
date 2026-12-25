import React from 'react';
import { Handle, Position } from 'reactflow';
import { PlusCircle } from 'lucide-react';
import { ProjectedNode } from '../../graph/graphIndex';
import { useStore } from '../../store/flowStore';
import { SOFT_SHADOW } from '../../theme/nodeTheme';

interface StubNodeProps {
  id: string;
  data: ProjectedNode;
}

export const StubNode = React.memo(function StubNode({ id, data }: StubNodeProps) {
  const expandStub = useStore(s => s.expandStub);

  if (data.kind !== 'stub') return null;

  return (
    <button
      type="button"
      onClick={() => expandStub(id)}
      title={`Expand ${data.hiddenIds.length} hidden ${data.direction} nodes`}
      className={`nodrag px-3 py-2 bg-white hover:bg-lime-200 border-2 border-dashed border-black rounded-full ${SOFT_SHADOW} flex items-center gap-1.5 text-xs font-extrabold transition-colors`}
      style={{ width: 156, height: 40 }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="w-2.5 h-2.5 !bg-white !border-2 !border-black"
      />
      <PlusCircle className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate">{data.label}</span>
      <Handle
        type="source"
        position={Position.Right}
        className="w-2.5 h-2.5 !bg-white !border-2 !border-black"
      />
    </button>
  );
});

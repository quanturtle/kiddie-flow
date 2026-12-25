import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useReactFlow } from 'reactflow';
import { useStore, NodeType } from '../store/flowStore';
import { NODE_TYPES_ORDER, nodeSpecs } from '../registry/nodeSpecs';
import { ACCENT, SOFT_SHADOW } from '../theme/nodeTheme';

let spawnOffsetIndex = 0;

export function AddNodeMenu() {
  const [isOpen, setIsOpen] = useState(false);
  const addNode = useStore(state => state.addNode);
  const setSelectedNode = useStore(state => state.setSelectedNode);
  const { screenToFlowPosition } = useReactFlow();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [isOpen]);

  const handleAddNode = (type: NodeType) => {
    // Spawn near the center of the user's current viewport with slight stagger
    const stagger = (spawnOffsetIndex++ % 6) * 32;
    const centerScreen = {
      x: window.innerWidth / 2 - 160 + stagger,
      y: window.innerHeight / 2 - 100 + stagger,
    };
    const flowPos = screenToFlowPosition(centerScreen);
    const createdId = addNode(type, {
      x: Math.round(flowPos.x),
      y: Math.round(flowPos.y),
    });
    setSelectedNode(createdId);
    setIsOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        aria-label="Add node"
        aria-expanded={isOpen}
        aria-haspopup="menu"
        className={`p-2 ${ACCENT} border-2 border-black rounded-lg transition-colors ${SOFT_SHADOW} flex items-center gap-1.5 font-bold text-sm`}
        title="Add node"
      >
        <Plus className={`w-5 h-5 transition-transform ${isOpen ? 'rotate-45' : ''}`} />
        <span className="hidden sm:inline pr-1">Add Node</span>
      </button>

      {isOpen && (
        <div
          role="menu"
          className="absolute top-full left-0 mt-2 bg-white border-2 border-black rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] overflow-hidden min-w-[195px] z-30"
        >
          {NODE_TYPES_ORDER.map((type, i) => {
            const spec = nodeSpecs[type];
            const { icon: Icon, bg, dark } = spec.style;
            return (
              <button
                type="button"
                role="menuitem"
                key={type}
                onClick={() => handleAddNode(type)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-left font-semibold text-sm hover:bg-gray-100 transition-colors ${
                  i < NODE_TYPES_ORDER.length - 1 ? 'border-b-2 border-black' : ''
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    className={`w-6 h-6 flex items-center justify-center border-2 border-black rounded-md ${bg}`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${dark ? 'text-white' : 'text-black'}`} />
                  </span>
                  <span>{spec.label}</span>
                </span>
                {spec.badge && (
                  <span className="px-1.5 py-0.5 bg-amber-200 border border-black rounded text-[10px] font-extrabold uppercase">
                    {spec.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

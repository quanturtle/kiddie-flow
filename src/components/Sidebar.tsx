import { useEffect } from 'react';
import { X, Plus, Minus, Trash2 } from 'lucide-react';
import { useStore, NodeType } from '../store/flowStore';
import { NODE_TYPES_ORDER, nodeSpecs } from '../registry/nodeSpecs';

const stepperBtnClass =
  'p-1 bg-white border-2 border-black rounded-lg hover:bg-gray-100 transition-colors shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white';

export function Sidebar() {
  const selectedNode = useStore(state => state.selectedNode);
  const node = useStore(state => (state.selectedNode ? state.nodesById[state.selectedNode] : undefined));
  const edges = useStore(state => state.edges);
  const nodesById = useStore(state => state.nodesById);
  const setSelectedNode = useStore(state => state.setSelectedNode);
  const updateNodeConfig = useStore(state => state.updateNodeConfig);
  const updateHandleLabel = useStore(state => state.updateHandleLabel);
  const deleteNode = useStore(state => state.deleteNode);

  useEffect(() => {
    if (!selectedNode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedNode(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedNode, setSelectedNode]);

  if (!selectedNode || !node) return null;

  const spec = nodeSpecs[node.data.type];
  const { behavior, style: typeStyle } = spec;
  const TypeIcon = typeStyle.icon;

  const parentConnections = edges
    .filter(edge => edge.target === selectedNode)
    .flatMap(edge => {
      const parent = nodesById[edge.source];
      return parent ? [{ edge, node: parent }] : [];
    });

  const childConnections = edges
    .filter(edge => edge.source === selectedNode)
    .flatMap(edge => {
      const child = nodesById[edge.target];
      return child ? [{ edge, node: child }] : [];
    });

  const createdAt = new Date(node.data.createdAt).toLocaleString();

  const handleTypeChange = (type: NodeType) => {
    updateNodeConfig(selectedNode, { type });
  };

  const handleInputsChange = (change: number) => {
    const newValue = Math.max(behavior.minInputs, Math.min(24, node.data.inputs + change));
    updateNodeConfig(selectedNode, { inputs: newValue });
  };

  const handleOutputsChange = (change: number) => {
    const newValue = Math.max(behavior.minOutputs, Math.min(24, node.data.outputs + change));
    updateNodeConfig(selectedNode, { outputs: newValue });
  };

  const handleLabelChange = (handleId: string, newLabel: string, isInput: boolean) => {
    updateHandleLabel(selectedNode, handleId, newLabel, isInput);
  };

  const handleTitleChange = (title: string) => {
    updateNodeConfig(selectedNode, { title });
  };

  const handleDescriptionChange = (description: string) => {
    updateNodeConfig(selectedNode, { description });
  };

  const handleDelete = () => {
    deleteNode(selectedNode);
  };

  return (
    <aside
      aria-label="Node configuration"
      className="fixed right-0 top-0 z-30 h-screen w-80 bg-white border-l-4 border-black p-6 overflow-y-auto shadow-[-4px_0px_0px_0px_rgba(0,0,0,1)] flex flex-col justify-between"
    >
      <div>
        <div className="flex justify-between items-center mb-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-9 h-9 flex items-center justify-center border-2 border-black rounded-xl shrink-0 ${typeStyle.bg}`}
            >
              <TypeIcon className={`w-4 h-4 ${typeStyle.dark ? 'text-white' : 'text-black'}`} />
            </span>
            <h2 className="text-xl font-extrabold uppercase truncate">Node Config</h2>
          </div>
          <button
            type="button"
            onClick={() => setSelectedNode(null)}
            aria-label="Close configuration sidebar"
            title="Close (Esc)"
            className="p-1 rounded-lg hover:bg-gray-100 transition-colors border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-6">
          <div className="space-y-2">
            <label className="font-bold text-sm uppercase">Node Title</label>
            <input
              type="text"
              value={node.data.title}
              onChange={e => handleTitleChange(e.target.value)}
              className="w-full p-2 border-2 border-black rounded-lg bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
              placeholder="Enter node title..."
            />
          </div>

          <div className="space-y-2">
            <label className="font-bold text-sm uppercase">Description</label>
            <textarea
              value={node.data.description}
              onChange={e => handleDescriptionChange(e.target.value)}
              className="w-full p-2 border-2 border-black rounded-lg bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
              placeholder="Enter node description..."
              rows={2}
            />
          </div>

          <div className="space-y-2">
            <label className="font-bold text-sm uppercase">Node Type</label>
            <select
              value={node.data.type}
              onChange={e => handleTypeChange(e.target.value as NodeType)}
              className="w-full p-2 border-2 border-black rounded-lg bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
            >
              {NODE_TYPES_ORDER.map(t => {
                const s = nodeSpecs[t];
                return (
                  <option key={t} value={t}>
                    {s.label}
                    {s.badge ? ` (${s.badge})` : ''}
                  </option>
                );
              })}
            </select>
          </div>

          {behavior.configurableInputs && (
            <div className="border-2 border-black rounded-lg p-4 space-y-4 bg-gray-50 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
              <div className="flex items-center justify-between">
                <label className="font-bold text-sm uppercase">Number of Inputs</label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleInputsChange(-1)}
                    aria-label="Decrease inputs"
                    className={stepperBtnClass}
                    disabled={node.data.inputs <= behavior.minInputs}
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-8 text-center font-bold">{node.data.inputs}</span>
                  <button
                    type="button"
                    onClick={() => handleInputsChange(1)}
                    aria-label="Increase inputs"
                    className={stepperBtnClass}
                    disabled={node.data.inputs >= 24}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {node.data.inputHandles.length > 0 && (
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-600">Input Labels</label>
                  <div className="space-y-2">
                    {node.data.inputHandles.map(handle => (
                      <input
                        key={handle.id}
                        type="text"
                        value={handle.label}
                        onChange={e => handleLabelChange(handle.id, e.target.value, true)}
                        className="w-full p-2 border-2 border-black rounded-lg bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                        placeholder={`Label for ${handle.id}`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {behavior.configurableOutputs && (
            <div className="border-2 border-black rounded-lg p-4 space-y-4 bg-gray-50 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
              <div className="flex items-center justify-between">
                <label className="font-bold text-sm uppercase">Number of Outputs</label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOutputsChange(-1)}
                    aria-label="Decrease outputs"
                    className={stepperBtnClass}
                    disabled={node.data.outputs <= behavior.minOutputs}
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-8 text-center font-bold">{node.data.outputs}</span>
                  <button
                    type="button"
                    onClick={() => handleOutputsChange(1)}
                    aria-label="Increase outputs"
                    className={stepperBtnClass}
                    disabled={node.data.outputs >= 24}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {node.data.outputHandles.length > 0 && (
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-600">Output Labels</label>
                  <div className="space-y-2">
                    {node.data.outputHandles.map(handle => (
                      <input
                        key={handle.id}
                        type="text"
                        value={handle.label}
                        onChange={e => handleLabelChange(handle.id, e.target.value, false)}
                        className="w-full p-2 border-2 border-black rounded-lg bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                        placeholder={`Label for ${handle.id}`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <label className="font-bold text-sm uppercase">Created At</label>
            <div className="p-2 border-2 border-black rounded-lg bg-gray-50 text-sm">{createdAt}</div>
          </div>

          <div className="space-y-2">
            <label className="font-bold text-sm uppercase">Parent Nodes</label>
            {parentConnections.length > 0 ? (
              <ul className="list-disc pl-5 space-y-1">
                {parentConnections.map(({ edge, node: parent }) => (
                  <li
                    key={`parent-${edge.id}-${parent.id}`}
                    className="text-sm cursor-pointer hover:text-blue-600"
                    onClick={() => setSelectedNode(parent.id)}
                  >
                    {parent.data.title} ({parent.data.type})
                    <div className="text-xs text-gray-500 mt-0.5">
                      Connected to:{' '}
                      {parent.data.outputHandles.find(h => h.id === edge.sourceHandle)?.label ||
                        edge.sourceHandle}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="p-2 border-2 border-black rounded-lg bg-gray-50 text-sm">
                No parent nodes
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className="font-bold text-sm uppercase">Child Nodes</label>
            {childConnections.length > 0 ? (
              <ul className="list-disc pl-5 space-y-1">
                {childConnections.map(({ edge, node: child }) => (
                  <li
                    key={`child-${edge.id}-${child.id}`}
                    className="text-sm cursor-pointer hover:text-blue-600"
                    onClick={() => setSelectedNode(child.id)}
                  >
                    {child.data.title} ({child.data.type})
                    <div className="text-xs text-gray-500 mt-0.5">
                      Connected to:{' '}
                      {child.data.inputHandles.find(h => h.id === edge.targetHandle)?.label ||
                        edge.targetHandle}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="p-2 border-2 border-black rounded-lg bg-gray-50 text-sm">
                No child nodes
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="pt-6 mt-6 border-t-2 border-black">
        <button
          type="button"
          onClick={handleDelete}
          aria-label="Delete node"
          className="w-full py-2 px-4 bg-red-300 hover:bg-red-400 text-black font-bold text-sm uppercase border-2 border-black rounded-lg transition-colors shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] flex items-center justify-center gap-2"
        >
          <Trash2 className="w-4 h-4" />
          Delete Node
        </button>
      </div>
    </aside>
  );
}

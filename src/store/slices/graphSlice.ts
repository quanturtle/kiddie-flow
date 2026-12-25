import {
  Connection,
  Edge,
  EdgeChange,
  Node,
  NodeChange,
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
} from 'reactflow';
import { StateCreator } from 'zustand';
import { NodeData, NodeType, RFState, SerializedFlow } from '../types';
import {
  deriveNodeText,
  resizeHandlesPreservingLabels,
} from '../nodeUtils';
import {
  applyExpansion,
  buildGraphIndexes,
  createNewNode,
  pushOverlaps,
  reconcileImageNodes,
  reconcileNodeTypeChange,
  updateDownstreamNodes,
  wouldCreateCycle,
} from '../nodeOperations';
import { createInitialEdges, createInitialNodes } from '../initialData';
import {
  buildPortableExport,
  clearPersistedFlow,
  scheduleFlowAutosave,
  stripTransientNodeFields,
} from '../persistence';
import { clearPythonMemoCache } from '../../runtime/pythonRuntime';
import { HistoryController } from './historySlice';

export type GraphSlice = Pick<
  RFState,
  | 'nodes'
  | 'edges'
  | 'nodesById'
  | 'incomingCountById'
  | 'outgoingCountById'
  | 'onNodesChange'
  | 'onEdgesChange'
  | 'onConnect'
  | 'isValidConnection'
  | 'updateNodeData'
  | 'updateNodeConfig'
  | 'updateHandleLabel'
  | 'removeLastInput'
  | 'addNode'
  | 'deleteNode'
  | 'exportFlow'
  | 'importFlow'
  | 'resetDemo'
>;

export const seedRootNodesFlow = (nodes: Node<NodeData>[], edges: Edge[]): Node<NodeData>[] => {
  const rootIds = nodes
    .filter(n => n.data.type === 'source' || n.data.type === 'image')
    .map(n => n.id);
  const propagated = updateDownstreamNodes(nodes, edges, rootIds);
  return reconcileImageNodes(propagated, edges);
};

export const createGraphSlice = (
  initialGraph: { nodes: Node<NodeData>[]; edges: Edge[] },
  history: HistoryController
): StateCreator<RFState, [], [], GraphSlice> => {
  const seededNodes = seedRootNodesFlow(initialGraph.nodes, initialGraph.edges);
  const initialIndexes = buildGraphIndexes(seededNodes, initialGraph.edges);
  const activeDragIds = new Set<string>();

  return (set, get) => {
    const commitGraph = (
      nextNodes: Node<NodeData>[],
      nextEdges: Edge[],
      extra?: Partial<RFState>,
      autosave = true
    ) => {
      const indexes = buildGraphIndexes(nextNodes, nextEdges);
      const selected =
        get().selectedNode && !indexes.nodesById[get().selectedNode!]
          ? null
          : extra?.selectedNode !== undefined
          ? extra.selectedNode
          : get().selectedNode;

      set({
        ...extra,
        nodes: nextNodes,
        edges: nextEdges,
        ...indexes,
        selectedNode: selected,
        ...history.getFlags(),
      });

      if (autosave) {
        scheduleFlowAutosave(nextNodes, nextEdges);
      }
    };

    return {
      nodes: seededNodes,
      edges: initialGraph.edges,
      ...initialIndexes,

      isValidConnection: (connection: Connection) => {
        return !wouldCreateCycle(get().edges, connection.source, connection.target);
      },

      onNodesChange: (changes: NodeChange[]) => {
        const prevNodes = get().nodes;
        const prevById = get().nodesById;

        // Track drag start/end for clean 1-step Undo history
        for (let i = 0; i < changes.length; i++) {
          const c = changes[i];
          if (c.type === 'position') {
            if (c.dragging && !activeDragIds.has(c.id)) {
              if (activeDragIds.size === 0) {
                history.beginBatch(prevNodes, get().edges);
              }
              activeDragIds.add(c.id);
            } else if (c.dragging === false && activeDragIds.has(c.id)) {
              activeDragIds.delete(c.id);
              if (activeDragIds.size === 0) {
                history.endBatch();
              }
            }
          }
        }

        const hasRemovals = changes.some(c => c.type === 'remove');
        if (hasRemovals) {
          history.pushSnapshot(prevNodes, get().edges);
        }

        const updated = applyNodeChanges(changes, prevNodes);
        const pending = get().pendingExpand;

        const resized =
          pending !== null &&
          changes.some(c => c.type === 'dimensions' && c.id === pending.id);
        if (pending !== null && resized) {
          const snapshot = get().preExpandLayout[pending.id];
          const node = updated.find(n => n.id === pending.id);
          if (snapshot && node) {
            const dW = Math.max(0, (node.width ?? pending.baseWidth) - pending.baseWidth);
            const dH = Math.max(0, (node.height ?? pending.baseHeight) - pending.baseHeight);
            const reset = updated.map(n =>
              snapshot[n.id]
                ? { ...n, position: { x: snapshot[n.id].x, y: snapshot[n.id].y } }
                : n
            );
            const expanded = applyExpansion(reset, get().edges, pending.id, dW, dH);
            commitGraph(expanded, get().edges, undefined, false);
            return;
          }
        }

        const grownIds: string[] = [];
        for (let i = 0; i < changes.length; i++) {
          const change = changes[i];
          if (change.type !== 'dimensions') continue;
          const before = prevById[change.id];
          const after = updated.find(n => n.id === change.id);
          if (
            before?.height != null &&
            after?.height != null &&
            after.height > before.height + 1
          ) {
            grownIds.push(change.id);
          }
        }

        if (grownIds.length > 0) {
          let laid = updated;
          for (let i = 0; i < grownIds.length; i++) {
            laid = pushOverlaps(laid, get().edges, grownIds[i]);
          }
          commitGraph(laid, get().edges, undefined, false);
          return;
        }

        // Fast path for pure drag/selection/dimension frames: avoid triggering autosave on every 120Hz frame
        const isPersistentChange =
          hasRemovals ||
          changes.some(c => c.type === 'position' && c.dragging === false);
        commitGraph(updated, get().edges, undefined, isPersistentChange);
      },

      onEdgesChange: (changes: EdgeChange[]) => {
        const oldEdges = get().edges;
        const hasRemovals = changes.some(c => c.type === 'remove');
        if (hasRemovals) {
          history.pushSnapshot(get().nodes, oldEdges);
        }

        const newEdges = applyEdgeChanges(changes, oldEdges);
        if (!hasRemovals) {
          commitGraph(get().nodes, newEdges, undefined, false);
          return;
        }

        const newEdgeIds = new Set(newEdges.map(e => e.id));
        const affectedTargets: string[] = [];
        for (let i = 0; i < oldEdges.length; i++) {
          const oldEdge = oldEdges[i];
          if (!newEdgeIds.has(oldEdge.id) && oldEdge.target) {
            affectedTargets.push(oldEdge.target);
          }
        }

        // Topological propagation clears inputs on immediate targets AND updates all downstream descendants!
        const propagated = updateDownstreamNodes(get().nodes, newEdges, affectedTargets);
        const reconciled = reconcileImageNodes(propagated, newEdges);
        commitGraph(reconciled, newEdges);
      },

      onConnect: (connection: Connection) => {
        if (!connection.source || !connection.target || !connection.targetHandle) return;
        if (wouldCreateCycle(get().edges, connection.source, connection.target)) return;

        const sourceNode = get().nodesById[connection.source];
        const targetNode = get().nodesById[connection.target];
        if (!sourceNode || !targetNode) return;

        const targetHandle = connection.targetHandle;
        const existingConnection = get().edges.some(
          edge => edge.target === connection.target && edge.targetHandle === targetHandle
        );
        if (existingConnection) return;

        history.pushSnapshot(get().nodes, get().edges);
        const newEdges = addEdge(connection, get().edges);
        const updatedNodes = reconcileImageNodes(
          updateDownstreamNodes(get().nodes, newEdges, targetNode.id),
          newEdges
        );

        commitGraph(updatedNodes, newEdges);
      },

      updateNodeData: (nodeId: string, text: string) => {
        const current = get().nodesById[nodeId];
        if (!current || current.data.text === text) return;

        const nodes = get().nodes.map(node =>
          node.id === nodeId ? { ...node, data: { ...node.data, text } } : node
        );
        const updatedNodes = reconcileImageNodes(
          updateDownstreamNodes(nodes, get().edges, nodeId),
          get().edges
        );
        commitGraph(updatedNodes, get().edges);
      },

      updateNodeConfig: (nodeId: string, config: Partial<NodeData>) => {
        const currentNode = get().nodesById[nodeId];
        if (!currentNode) return;

        // Record undo history for structural/config changes (ignore panel toggle clicks)
        const isPanelToggleOnly =
          Object.keys(config).every(k => k === 'showInputs' || k === 'showOutput');
        if (!isPanelToggleOnly) {
          history.pushSnapshot(get().nodes, get().edges);
        }

        // 1. Handle node type switching cleanly (reconciles handles, prunes orphaned edges, updates defaults)
        if (config.type !== undefined && config.type !== currentNode.data.type) {
          const { node: switchedNode, edges: prunedEdges } = reconcileNodeTypeChange(
            currentNode,
            config.type,
            get().edges
          );

          // Find any former downstream nodes whose incoming edge from nodeId was pruned
          const prunedEdgeTargets = get()
            .edges.filter(e => e.source === nodeId && !prunedEdges.some(pe => pe.id === e.id))
            .map(e => e.target);

          const replacedNodes = get().nodes.map(n => (n.id === nodeId ? switchedNode : n));
          const propagated = reconcileImageNodes(
            updateDownstreamNodes(replacedNodes, prunedEdges, [nodeId, ...prunedEdgeTargets]),
            prunedEdges
          );
          commitGraph(propagated, prunedEdges);
          return;
        }

        if (currentNode.data.type === 'source' && config.inputs !== undefined) return;

        // 2. Handle input count change while preserving existing custom handle labels!
        if (config.inputs !== undefined && config.inputs !== currentNode.data.inputs) {
          const newInputHandles = resizeHandlesPreservingLabels(
            currentNode.data.inputHandles,
            config.inputs,
            'input'
          );
          const validInIds = new Set(newInputHandles.map(h => h.id));

          const updatedEdges = get().edges.filter(
            edge =>
              edge.target !== nodeId ||
              (Boolean(edge.targetHandle) && validInIds.has(edge.targetHandle!))
          );

          const newInputValues: Record<string, string> = {};
          Object.entries(currentNode.data.inputValues).forEach(([k, v]) => {
            if (validInIds.has(k)) newInputValues[k] = v;
          });

          const nodes = get().nodes.map(node => {
            if (node.id === nodeId) {
              return {
                ...node,
                data: {
                  ...node.data,
                  ...config,
                  inputHandles: newInputHandles,
                  inputValues: newInputValues,
                  text: deriveNodeText(node.data.type, newInputValues, node.data.text),
                },
              };
            }
            return node;
          });

          const updatedNodes = reconcileImageNodes(
            updateDownstreamNodes(nodes, updatedEdges, nodeId),
            updatedEdges
          );
          commitGraph(updatedNodes, updatedEdges);
          return;
        }

        // 3. Handle output count change while preserving custom handle labels & pruning orphaned outgoing edges!
        if (config.outputs !== undefined && config.outputs !== currentNode.data.outputs) {
          const newOutputHandles = resizeHandlesPreservingLabels(
            currentNode.data.outputHandles,
            config.outputs,
            'output'
          );
          const validOutIds = new Set(newOutputHandles.map(h => h.id));

          const orphanedTargets: string[] = [];
          const updatedEdges = get().edges.filter(edge => {
            if (
              edge.source === nodeId &&
              (!edge.sourceHandle || !validOutIds.has(edge.sourceHandle))
            ) {
              if (edge.target) orphanedTargets.push(edge.target);
              return false;
            }
            return true;
          });

          const nodes = get().nodes.map(node =>
            node.id === nodeId
              ? {
                  ...node,
                  data: {
                    ...node.data,
                    ...config,
                    outputHandles: newOutputHandles,
                  },
                }
              : node
          );

          const updatedNodes = reconcileImageNodes(
            updateDownstreamNodes(nodes, updatedEdges, [nodeId, ...orphanedTargets]),
            updatedEdges
          );
          commitGraph(updatedNodes, updatedEdges);
          return;
        }

        // 4. Metadata-only update (title, description, showInputs, showOutput)
        const nodes = get().nodes.map(node =>
          node.id === nodeId ? { ...node, data: { ...node.data, ...config } } : node
        );
        commitGraph(nodes, get().edges);
      },

      updateHandleLabel: (
        nodeId: string,
        handleId: string,
        newLabel: string,
        isInput: boolean
      ) => {
        history.pushSnapshot(get().nodes, get().edges);

        const connectedTargetHandles = !isInput
          ? new Map(
              get()
                .edges.filter(e => e.source === nodeId && e.sourceHandle === handleId && e.targetHandle)
                .map(e => [e.target, e.targetHandle!])
            )
          : null;

        const updatedNodes = get().nodes.map(node => {
          if (node.id === nodeId) {
            const handleType = isInput ? 'inputHandles' : 'outputHandles';
            const handles = node.data[handleType].map(h =>
              h.id === handleId ? { ...h, label: newLabel } : h
            );
            return {
              ...node,
              data: { ...node.data, [handleType]: handles },
            };
          }
          if (connectedTargetHandles?.has(node.id)) {
            const tgtHandleId = connectedTargetHandles.get(node.id)!;
            const handles = node.data.inputHandles.map(h =>
              h.id === tgtHandleId ? { ...h, label: newLabel } : h
            );
            return {
              ...node,
              data: { ...node.data, inputHandles: handles },
            };
          }
          return node;
        });

        const finalNodes = updateDownstreamNodes(updatedNodes, get().edges, nodeId);
        commitGraph(finalNodes, get().edges);
      },

      removeLastInput: (nodeId: string) => {
        const currentNode = get().nodesById[nodeId];
        if (!currentNode || currentNode.data.inputs <= 1) return;

        history.pushSnapshot(get().nodes, get().edges);
        const newInputCount = currentNode.data.inputs - 1;
        const newInputHandles = resizeHandlesPreservingLabels(
          currentNode.data.inputHandles,
          newInputCount,
          'input'
        );

        const lastHandleId =
          currentNode.data.inputHandles[currentNode.data.inputHandles.length - 1]?.id;
        const updatedEdges = get().edges.filter(
          edge => !(edge.target === nodeId && edge.targetHandle === lastHandleId)
        );

        const validInIds = new Set(newInputHandles.map(h => h.id));
        const newInputValues: Record<string, string> = {};
        Object.entries(currentNode.data.inputValues).forEach(([key, value]) => {
          if (validInIds.has(key)) {
            newInputValues[key] = value;
          }
        });

        const nodes = get().nodes.map(node =>
          node.id === nodeId
            ? {
                ...node,
                data: {
                  ...node.data,
                  inputs: newInputCount,
                  inputHandles: newInputHandles,
                  inputValues: newInputValues,
                  text: deriveNodeText(node.data.type, newInputValues, node.data.text),
                },
              }
            : node
        );

        const updatedNodes = reconcileImageNodes(
          updateDownstreamNodes(nodes, updatedEdges, nodeId),
          updatedEdges
        );
        commitGraph(updatedNodes, updatedEdges);
      },

      addNode: (type: NodeType, position?: { x: number; y: number }) => {
        history.pushSnapshot(get().nodes, get().edges);
        const newNode = createNewNode(type, get().nodes, position);
        // Mark newly added node as selected in ReactFlow as well
        const deselected = get().nodes.map(n => (n.selected ? { ...n, selected: false } : n));
        const nextNodes = [...deselected, { ...newNode, selected: true }];
        commitGraph(nextNodes, get().edges, { selectedNode: null });
        return newNode.id;
      },

      deleteNode: (nodeId: string) => {
        if (!get().nodesById[nodeId]) return;
        history.pushSnapshot(get().nodes, get().edges);

        const formerChildren = get()
          .edges.filter(e => e.source === nodeId && e.target !== nodeId)
          .map(e => e.target);

        const nextEdges = get().edges.filter(
          e => e.source !== nodeId && e.target !== nodeId
        );
        const remainingNodes = get().nodes.filter(n => n.id !== nodeId);
        const propagated = reconcileImageNodes(
          updateDownstreamNodes(remainingNodes, nextEdges, formerChildren),
          nextEdges
        );

        commitGraph(propagated, nextEdges, {
          selectedNode: get().selectedNode === nodeId ? null : get().selectedNode,
        });
      },

      exportFlow: async () => {
        return buildPortableExport(get().nodes, get().edges);
      },

      importFlow: (flow: SerializedFlow) => {
        if (!flow || !Array.isArray(flow.nodes) || !Array.isArray(flow.edges)) return;
        history.pushSnapshot(get().nodes, get().edges);
        const cleanNodes = flow.nodes.map(stripTransientNodeFields);
        const seeded = seedRootNodesFlow(cleanNodes, flow.edges);
        commitGraph(seeded, flow.edges, {
          selectedNode: null,
          pendingExpand: null,
          preExpandLayout: {},
        });
      },

      resetDemo: () => {
        history.pushSnapshot(get().nodes, get().edges);
        clearPersistedFlow();
        clearPythonMemoCache();
        const demoNodes = createInitialNodes();
        const demoEdges = createInitialEdges();
        const seeded = seedRootNodesFlow(demoNodes, demoEdges);
        commitGraph(
          seeded,
          demoEdges,
          {
            selectedNode: null,
            pendingExpand: null,
            preExpandLayout: {},
          },
          false
        );
      },
    };
  };
};

import { Type, Image, Mic, Braces, Code, Sparkles, Eye, FileOutput, LucideIcon } from 'lucide-react';
import { NodeData, NodeType } from '../store/types';

export type NodeBehaviorSpec = {
  // display nodes mirror their inputs by concatenating them into their own text
  isDisplay: boolean;
  // runnable nodes execute their body on demand (their output is whatever the run produced)
  isRunnable: boolean;
  // nodes whose output is produced on a manual trigger, so the header shows a Play/Run button
  hasManualAction: boolean;
  // whether the config panel lets the user change input/output handle counts
  configurableInputs: boolean;
  configurableOutputs: boolean;
  // minimum/default handle counts
  minInputs: number;
  minOutputs: number;
  defaultInputs: number;
  defaultOutputs: number;
  description: string;
};

export type NodeStyleSpec = {
  bg: string;
  minimapColor: string;
  icon: LucideIcon;
  dark: boolean;
};

export type NodeDimensionSpec = {
  minWidth: number;
  minHeight: number;
  columnMinWidth: { collapsed: number; expanded: number };
  showsResizeHandle?: (data: NodeData, hasIncomingEdge: boolean) => boolean;
};

export type NodeSpec = {
  type: NodeType;
  label: string;
  badge?: 'WIP';
  behavior: NodeBehaviorSpec;
  style: NodeStyleSpec;
  dimensions: NodeDimensionSpec;
};

const STANDARD_COLUMN = { collapsed: 300, expanded: 300 };
const STANDARD_SIZE = { minWidth: 340, minHeight: 200 };

const isImageLike = (v?: string): boolean =>
  !!v &&
  (v.startsWith('data:image') ||
    v.startsWith('blob:') ||
    v.startsWith('kf://img/') ||
    /^\/.*\.(png|jpe?g|gif|webp|avif|svg)(\?.*)?$/i.test(v));

export const showsImageContentSpec = (data: NodeData, hasIncomingEdge: boolean): boolean => {
  const incoming = data.inputValues[data.inputHandles[0]?.id ?? ''] ?? '';
  const loaderActive = !hasIncomingEdge && isImageLike(data.text);
  return loaderActive || (hasIncomingEdge && isImageLike(incoming));
};

export const NODE_TYPES_ORDER: NodeType[] = [
  'text',
  'image',
  'python',
  'source',
  'preview',
  'result',
  'javascript',
  'voice',
];

export const nodeSpecs: Record<NodeType, NodeSpec> = {
  text: {
    type: 'text',
    label: 'Text',
    behavior: {
      isDisplay: false,
      isRunnable: false,
      hasManualAction: true,
      configurableInputs: true,
      configurableOutputs: true,
      minInputs: 1,
      minOutputs: 0,
      defaultInputs: 1,
      defaultOutputs: 1,
      description: 'Transforms text input using template syntax',
    },
    style: { bg: 'bg-blue-200', minimapColor: '#bfdbfe', icon: Type, dark: false },
    dimensions: { ...STANDARD_SIZE, columnMinWidth: STANDARD_COLUMN },
  },
  image: {
    type: 'image',
    label: 'Image',
    behavior: {
      isDisplay: false,
      isRunnable: false,
      hasManualAction: false,
      configurableInputs: false,
      configurableOutputs: false,
      minInputs: 0,
      minOutputs: 0,
      defaultInputs: 1,
      defaultOutputs: 0,
      description: 'Processes image data',
    },
    style: { bg: 'bg-red-200', minimapColor: '#fecaca', icon: Image, dark: false },
    dimensions: {
      ...STANDARD_SIZE,
      columnMinWidth: STANDARD_COLUMN,
      showsResizeHandle: showsImageContentSpec,
    },
  },
  python: {
    type: 'python',
    label: 'Python',
    behavior: {
      isDisplay: false,
      isRunnable: true,
      hasManualAction: true,
      configurableInputs: true,
      configurableOutputs: true,
      minInputs: 1,
      minOutputs: 0,
      defaultInputs: 1,
      defaultOutputs: 1,
      description: 'Runs Python code in WebAssembly',
    },
    style: { bg: 'bg-green-200', minimapColor: '#bbf7d0', icon: Code, dark: false },
    dimensions: {
      minWidth: 800,
      minHeight: 460,
      columnMinWidth: { collapsed: 440, expanded: 760 },
    },
  },
  source: {
    type: 'source',
    label: 'Source',
    behavior: {
      isDisplay: false,
      isRunnable: false,
      hasManualAction: false,
      configurableInputs: false,
      configurableOutputs: true,
      minInputs: 0,
      minOutputs: 0,
      defaultInputs: 0,
      defaultOutputs: 1,
      description: 'Provides initial input data',
    },
    style: { bg: 'bg-zinc-200', minimapColor: '#e4e4e7', icon: Sparkles, dark: false },
    dimensions: { ...STANDARD_SIZE, columnMinWidth: STANDARD_COLUMN },
  },
  preview: {
    type: 'preview',
    label: 'Preview',
    behavior: {
      isDisplay: true,
      isRunnable: false,
      hasManualAction: false,
      configurableInputs: true,
      configurableOutputs: true,
      minInputs: 1,
      minOutputs: 0,
      defaultInputs: 1,
      defaultOutputs: 1,
      description: 'Shows live preview of changes',
    },
    style: { bg: 'bg-amber-200', minimapColor: '#fde68a', icon: Eye, dark: false },
    dimensions: { ...STANDARD_SIZE, columnMinWidth: STANDARD_COLUMN },
  },
  result: {
    type: 'result',
    label: 'Result',
    behavior: {
      isDisplay: true,
      isRunnable: false,
      hasManualAction: false,
      configurableInputs: true,
      configurableOutputs: false,
      minInputs: 1,
      minOutputs: 0,
      defaultInputs: 1,
      defaultOutputs: 0,
      description: 'Displays final output',
    },
    style: { bg: 'bg-neutral-900 text-white', minimapColor: '#171717', icon: FileOutput, dark: true },
    dimensions: { ...STANDARD_SIZE, columnMinWidth: STANDARD_COLUMN },
  },
  javascript: {
    type: 'javascript',
    label: 'JavaScript',
    badge: 'WIP',
    behavior: {
      isDisplay: false,
      isRunnable: false,
      hasManualAction: true,
      configurableInputs: true,
      configurableOutputs: true,
      minInputs: 1,
      minOutputs: 0,
      defaultInputs: 1,
      defaultOutputs: 1,
      description: 'Template mode — JS engine execution WIP',
    },
    style: { bg: 'bg-purple-200', minimapColor: '#e9d5ff', icon: Braces, dark: false },
    dimensions: { ...STANDARD_SIZE, columnMinWidth: STANDARD_COLUMN },
  },
  voice: {
    type: 'voice',
    label: 'Voice',
    badge: 'WIP',
    behavior: {
      isDisplay: false,
      isRunnable: false,
      hasManualAction: true,
      configurableInputs: true,
      configurableOutputs: true,
      minInputs: 1,
      minOutputs: 0,
      defaultInputs: 1,
      defaultOutputs: 1,
      description: 'Template mode — audio processing WIP',
    },
    style: { bg: 'bg-yellow-200', minimapColor: '#fef08a', icon: Mic, dark: false },
    dimensions: { ...STANDARD_SIZE, columnMinWidth: STANDARD_COLUMN },
  },
};

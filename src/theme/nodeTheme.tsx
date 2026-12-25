import { NodeType } from '../store/types';
import { NodeStyleSpec, nodeSpecs } from '../registry/nodeSpecs';

// Classic Pop design tokens — derived from the unified nodeSpecs registry.
export const HARD_SHADOW = 'shadow-[5px_5px_0px_0px_rgba(0,0,0,1)]';
export const SOFT_SHADOW = 'shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]';
export const ACCENT = 'bg-lime-300 hover:bg-lime-400';

// The dotted canvas ground.
export const CANVAS_BG = '#f5f5f4';
export const CANVAS_DOT = '#00000038';

export type NodeStyle = NodeStyleSpec;

export const nodeStyles: Record<NodeType, NodeStyle> = {
  text: nodeSpecs.text.style,
  image: nodeSpecs.image.style,
  voice: nodeSpecs.voice.style,
  javascript: nodeSpecs.javascript.style,
  python: nodeSpecs.python.style,
  result: nodeSpecs.result.style,
  source: nodeSpecs.source.style,
  preview: nodeSpecs.preview.style,
};

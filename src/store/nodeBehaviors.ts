import { NodeType } from './types';
import { NodeBehaviorSpec, nodeSpecs } from '../registry/nodeSpecs';

export type NodeBehavior = NodeBehaviorSpec;

export const nodeBehaviors: Record<NodeType, NodeBehavior> = {
  text: nodeSpecs.text.behavior,
  image: nodeSpecs.image.behavior,
  voice: nodeSpecs.voice.behavior,
  javascript: nodeSpecs.javascript.behavior,
  python: nodeSpecs.python.behavior,
  result: nodeSpecs.result.behavior,
  source: nodeSpecs.source.behavior,
  preview: nodeSpecs.preview.behavior,
};

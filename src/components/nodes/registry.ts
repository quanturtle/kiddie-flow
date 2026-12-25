import { NodeType } from '../../store/types';
import { nodeSpecs } from '../../registry/nodeSpecs';
import { NodeRenderer } from './types';
import { TransformBody } from './TransformBody';
import { PythonBody, PythonCollapsedExtras } from './PythonBody';
import { ImageBody } from './ImageBody';
import { PreviewBody } from './PreviewBody';
import { ResultBody } from './ResultBody';
import { SourceBody } from './SourceBody';

export const nodeRenderers: Record<NodeType, NodeRenderer> = {
  text: { ...nodeSpecs.text.dimensions, Body: TransformBody },
  voice: { ...nodeSpecs.voice.dimensions, Body: TransformBody },
  javascript: { ...nodeSpecs.javascript.dimensions, Body: TransformBody },
  python: {
    ...nodeSpecs.python.dimensions,
    Body: PythonBody,
    CollapsedExtras: PythonCollapsedExtras,
  },
  image: {
    ...nodeSpecs.image.dimensions,
    Body: ImageBody,
  },
  preview: { ...nodeSpecs.preview.dimensions, Body: PreviewBody },
  result: { ...nodeSpecs.result.dimensions, Body: ResultBody },
  source: { ...nodeSpecs.source.dimensions, Body: SourceBody },
};

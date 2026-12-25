import { isImageValue } from '../../store/nodeUtils';

const MAX_OUTPUT_CHARS = 60;
const MAX_INPUT_PREVIEW_CHARS = 80;

export const previewOutput = (value: string): string => {
  if (!value) return '';
  if (isImageValue(value)) return '[Image output]';
  return value.length > MAX_OUTPUT_CHARS ? `${value.slice(0, MAX_OUTPUT_CHARS)}…` : value;
};

export const formatInputPreview = (value?: string): string => {
  if (!value) return 'value';
  if (isImageValue(value)) return '[Image]';
  return value.length > MAX_INPUT_PREVIEW_CHARS
    ? `${value.slice(0, MAX_INPUT_PREVIEW_CHARS)}…`
    : value;
};

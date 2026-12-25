import { isImageValue } from '../../store/nodeUtils';
import { NodeBodyProps } from './types';
import { OutputActions } from './OutputActions';

export function PreviewBody({ data }: NodeBodyProps) {
  return (
    <div className="w-full flex-1 min-h-0 flex flex-col">
      <div className="shrink-0 text-xs font-bold mb-2 uppercase text-gray-600 flex items-center justify-between gap-2">
        <span>Preview</span>
        {data.text && <OutputActions value={data.text} filenameBase={data.title} />}
      </div>
      {isImageValue(data.text) ? (
        <img
          src={data.text}
          alt={data.title || 'preview'}
          className="w-full flex-1 min-h-0 object-contain rounded-lg border-2 border-black bg-white/50 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
        />
      ) : (
        <textarea
          value={data.text}
          readOnly
          className="nodrag nowheel w-full flex-1 min-h-0 p-2 border-2 border-black rounded-lg bg-white text-sm shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] resize-none"
          rows={8}
          placeholder="Connected input will appear here..."
        />
      )}
    </div>
  );
}

import React, { useState } from 'react';
import { Upload, X } from 'lucide-react';
import { isImageValue } from '../../store/nodeUtils';
import { NodeBodyProps } from './types';
import { incomingImageOf, imageLoaderActive } from './imageRole';
import { OutputActions } from './OutputActions';

export function ImageBody({
  data,
  hasIncomingEdge,
  onImageUpload,
  onImageFile,
  onClearImage,
}: NodeBodyProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const incomingImage = incomingImageOf(data);
  const isImageLoader = imageLoaderActive(data, hasIncomingEdge);
  const activeImageSrc = hasIncomingEdge
    ? isImageValue(incomingImage)
      ? incomingImage
      : ''
    : isImageLoader
    ? data.text
    : '';

  const handleDragOver = (e: React.DragEvent) => {
    if (hasIncomingEdge) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (hasIncomingEdge) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const file = Array.from(e.dataTransfer.files).find(f => f.type.startsWith('image/'));
    if (file) {
      onImageFile(file);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (hasIncomingEdge) return;
    const item = Array.from(e.clipboardData.items).find(i => i.type.startsWith('image/'));
    const file = item?.getAsFile();
    if (file) {
      e.preventDefault();
      onImageFile(file);
    }
  };

  return (
    <div
      className="w-full flex-1 min-h-0 flex flex-col focus:outline-none"
      tabIndex={hasIncomingEdge ? -1 : 0}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPaste={handlePaste}
    >
      <div className="shrink-0 text-xs font-bold mb-2 uppercase text-gray-600 flex items-center justify-between gap-1">
        <span>Image</span>
        <div className="flex items-center gap-1">
          {activeImageSrc && <OutputActions value={activeImageSrc} filenameBase={data.title} />}
          {isImageLoader && (
            <button
              type="button"
              onClick={onClearImage}
              aria-label="Clear image"
              className="nodrag flex items-center gap-1 text-[10px] normal-case font-semibold px-1.5 py-0.5 bg-white border-2 border-black rounded shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] hover:bg-gray-100"
              title="Clear image"
            >
              <X className="w-3 h-3" /> Clear
            </button>
          )}
        </div>
      </div>

      {hasIncomingEdge ? (
        activeImageSrc ? (
          <img
            src={activeImageSrc}
            alt={data.title || 'image'}
            className="w-full flex-1 min-h-0 object-contain rounded-lg border-2 border-black bg-white/50 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
          />
        ) : (
          <div className="text-sm text-gray-500 p-4 border-2 border-dashed border-gray-400 rounded-lg text-center">
            Waiting for image…
          </div>
        )
      ) : isImageLoader ? (
        <img
          src={data.text}
          alt={data.title || 'image'}
          className="w-full flex-1 min-h-0 object-contain rounded-lg border-2 border-black bg-white/50 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
        />
      ) : (
        <label
          className={`nodrag flex flex-col items-center justify-center gap-2 p-6 border-2 border-dashed border-black rounded-lg cursor-pointer transition-colors text-gray-700 ${
            isDragOver ? 'bg-lime-200' : 'hover:bg-white/60'
          }`}
        >
          <Upload className="w-6 h-6" />
          <span className="text-sm font-semibold text-center">
            Choose, drop, or paste an image
          </span>
          <input type="file" accept="image/*" onChange={onImageUpload} className="hidden" />
        </label>
      )}
    </div>
  );
}

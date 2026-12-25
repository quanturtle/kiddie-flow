import { Copy, Download, Check } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { isImageValue } from '../../store/nodeUtils';
import { getBlobForUrl } from '../../runtime/assetRegistry';

interface OutputActionsProps {
  value: string;
  filenameBase?: string;
  dark?: boolean;
}

export function OutputActions({ value, filenameBase = 'output', dark = false }: OutputActionsProps) {
  const [copied, setCopied] = useState(false);

  if (!value) return null;
  const isImage = isImageValue(value);

  const handleCopy = async () => {
    try {
      if (isImage && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const blob = await getBlobForUrl(value);
        // Browsers universally support image/png on clipboard; convert if needed
        let pngBlob = blob;
        if (blob.type !== 'image/png') {
          const bmp = await createImageBitmap(blob);
          const canvas = document.createElement('canvas');
          canvas.width = bmp.width;
          canvas.height = bmp.height;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(bmp, 0, 0);
          bmp.close();
          pngBlob = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob(b => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png')
          );
        }
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      } else {
        await navigator.clipboard.writeText(value);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  const handleDownload = async () => {
    try {
      let href = value;
      let revokeAfter = false;
      let ext = 'txt';

      if (isImage) {
        const blob = await getBlobForUrl(value);
        ext = blob.type === 'image/jpeg' ? 'jpg' : 'png';
        if (!value.startsWith('blob:') && !value.startsWith('data:')) {
          href = URL.createObjectURL(blob);
          revokeAfter = true;
        }
      } else {
        const blob = new Blob([value], { type: 'text/plain;charset=utf-8' });
        href = URL.createObjectURL(blob);
        revokeAfter = true;
      }

      const a = document.createElement('a');
      a.href = href;
      a.download = `${filenameBase.toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || 'output'}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (revokeAfter) {
        setTimeout(() => URL.revokeObjectURL(href), 1000);
      }
    } catch {
      toast.error('Could not download output');
    }
  };

  const btnClass = dark
    ? 'bg-neutral-800 text-gray-200 border-gray-600 hover:bg-neutral-700'
    : 'bg-white text-black border-black hover:bg-gray-100';

  return (
    <div className="nodrag flex items-center gap-1">
      <button
        type="button"
        onClick={handleCopy}
        aria-label={isImage ? 'Copy image' : 'Copy text'}
        title={isImage ? 'Copy image' : 'Copy text'}
        className={`flex items-center gap-1 text-[10px] normal-case font-semibold px-1.5 py-0.5 border-2 rounded shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-colors ${btnClass}`}
      >
        {copied ? <Check className="w-3 h-3 text-green-600" /> : <Copy className="w-3 h-3" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
      <button
        type="button"
        onClick={handleDownload}
        aria-label={isImage ? 'Download image' : 'Download text'}
        title={isImage ? 'Download image' : 'Download text'}
        className={`flex items-center gap-1 text-[10px] normal-case font-semibold px-1.5 py-0.5 border-2 rounded shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-colors ${btnClass}`}
      >
        <Download className="w-3 h-3" />
        Save
      </button>
    </div>
  );
}

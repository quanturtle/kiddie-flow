// Central registry for lightweight browser Blob URLs, raw decoded pixel buffers,
// and Web Worker Python object references (kf://ref/<workerId>:<id>).
// Keeps multi-megabyte image strings out of React state, Zustand, and the DOM.

export type RawImagePixels = {
  width: number;
  height: number;
  mode: 'RGB' | 'RGBA';
  data: Uint8Array;
};

export type WorkerObjectRefMeta = {
  refToken: string;
  workerId: number;
  kind: 'object' | 'image';
  preview: string;
  blobUrl?: string;
  pickleBytes?: Uint8Array;
};

const blobByUrl = new Map<string, Blob>();
const rawPixelsByUrl = new Map<string, RawImagePixels>();
const refMetaByToken = new Map<string, WorkerObjectRefMeta>();
const refTokenByBlobUrl = new Map<string, string>();

const createCanvas2D = (width: number, height: number): {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
} => {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context');
  return { canvas, ctx };
};

const canvasToPngBlob = async (canvas: OffscreenCanvas | HTMLCanvasElement): Promise<Blob> => {
  if ('convertToBlob' in canvas && typeof canvas.convertToBlob === 'function') {
    return canvas.convertToBlob({ type: 'image/png' });
  }
  return new Promise<Blob>((resolve, reject) => {
    (canvas as HTMLCanvasElement).toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode canvas to PNG Blob'));
    }, 'image/png');
  });
};

// Register an uploaded File or pasted Blob and return a short blob: URL (~63 chars instead of multi-MB base64)
export const registerImageBlob = (fileOrBlob: Blob): string => {
  const url = URL.createObjectURL(fileOrBlob);
  blobByUrl.set(url, fileOrBlob);
  return url;
};

// Convert raw RGBA pixels transferred from a Python worker into a displayable blob: URL
export const registerWorkerRgbaImage = async (
  rgbaBuffer: ArrayBuffer,
  width: number,
  height: number,
  workerId: number,
  refToken: string
): Promise<string> => {
  const rgbaCopy = new Uint8Array(rgbaBuffer.byteLength);
  rgbaCopy.set(new Uint8Array(rgbaBuffer));

  const { canvas, ctx } = createCanvas2D(width, height);
  const clamped = new Uint8ClampedArray(
    rgbaCopy.buffer,
    rgbaCopy.byteOffset,
    rgbaCopy.byteLength
  );
  const imageData = new ImageData(clamped, width, height);
  ctx.putImageData(imageData, 0, 0);

  const blob = await canvasToPngBlob(canvas);
  const blobUrl = URL.createObjectURL(blob);

  blobByUrl.set(blobUrl, blob);
  rawPixelsByUrl.set(blobUrl, {
    width,
    height,
    mode: 'RGBA',
    data: rgbaCopy,
  });

  const meta: WorkerObjectRefMeta = {
    refToken,
    workerId,
    kind: 'image',
    preview: blobUrl,
    blobUrl,
  };
  refMetaByToken.set(refToken, meta);
  refTokenByBlobUrl.set(blobUrl, refToken);

  return blobUrl;
};

export const registerWorkerObjectRef = (meta: WorkerObjectRefMeta): void => {
  refMetaByToken.set(meta.refToken, meta);
  if (meta.blobUrl) {
    refTokenByBlobUrl.set(meta.blobUrl, meta.refToken);
  }
};

export const getWorkerRefMeta = (refToken?: string): WorkerObjectRefMeta | undefined => {
  if (!refToken) return undefined;
  return refMetaByToken.get(refToken);
};

export const getRefTokenForBlobUrl = (url: string): string | undefined => {
  return refTokenByBlobUrl.get(url);
};

export const invalidateWorkerRefs = (workerId?: number): void => {
  if (workerId === undefined) {
    refMetaByToken.clear();
    refTokenByBlobUrl.clear();
    return;
  }
  for (const [token, meta] of refMetaByToken.entries()) {
    if (meta.workerId === workerId) {
      refMetaByToken.delete(token);
      if (meta.blobUrl) {
        refTokenByBlobUrl.delete(meta.blobUrl);
      }
    }
  }
};

// Decode any image URL (blob:, /cat.jpg, data:image/...) once using native browser C++ ImageBitmap
// into raw RGB/RGBA pixels so Python workers never run base64 or zlib/PNG decode.
export const decodeImageToRawPixels = async (url: string): Promise<RawImagePixels> => {
  const cached = rawPixelsByUrl.get(url);
  if (cached) return cached;

  let blob = blobByUrl.get(url);
  if (!blob) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to load image asset: ${url}`);
    }
    blob = await response.blob();
    if (url.startsWith('blob:')) {
      blobByUrl.set(url, blob);
    }
  }

  const bitmap = await createImageBitmap(blob);
  const width = bitmap.width;
  const height = bitmap.height;
  const { ctx } = createCanvas2D(width, height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const imageData = ctx.getImageData(0, 0, width, height);
  const rgba = imageData.data;

  // Preserve 3-channel RGB mode for JPEG sources so PIL.Image.mode == 'RGB'
  const isJpeg =
    blob.type === 'image/jpeg' ||
    blob.type === 'image/jpg' ||
    /\.jpe?g(\?.*)?$/i.test(url) ||
    url.startsWith('data:image/jpeg');

  let pixels: RawImagePixels;
  if (isJpeg) {
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
      rgb[j] = rgba[i];
      rgb[j + 1] = rgba[i + 1];
      rgb[j + 2] = rgba[i + 2];
    }
    pixels = { width, height, mode: 'RGB', data: rgb };
  } else {
    const copy = new Uint8Array(rgba.byteLength);
    copy.set(rgba);
    pixels = { width, height, mode: 'RGBA', data: copy };
  }

  rawPixelsByUrl.set(url, pixels);
  return pixels;
};

export const getBlobForUrl = async (url: string): Promise<Blob> => {
  const existing = blobByUrl.get(url);
  if (existing) return existing;
  const resp = await fetch(url);
  return resp.blob();
};

// Convert session-local blob: URLs to portable data URLs when exporting a flow to JSON
export const serializeUrlForExport = async (value: string): Promise<string> => {
  if (!value || !value.startsWith('blob:')) return value;
  try {
    const blob = await getBlobForUrl(value);
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : value);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return value;
  }
};

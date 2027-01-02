import type { BBox } from "examslice";

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Only the visible page needs a full-size backing store. Reuse it across crops
// and exports without keeping an extra RGBA copy of every visited PDF page.
let source: { image: WeakRef<ImageData>; canvas: HTMLCanvasElement } | undefined;
const previews = new WeakMap<ImageData, Map<string, string>>();

function sourceCanvas(imageData: ImageData) {
  if (source?.image.deref() === imageData) return source.canvas;
  const canvas = source?.canvas ?? document.createElement("canvas");
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable for cropping");
  ctx.putImageData(imageData, 0, 0);
  source = { image: new WeakRef(imageData), canvas };
  return canvas;
}

/**
 * Renders a single-box or cross-column multi-box region into a stitched canvas.
 */
function renderStitchedBboxesCanvas(
  imageData: ImageData,
  bboxes: readonly BBox[],
  maxWidth?: number,
): HTMLCanvasElement | null {
  if (bboxes.length === 0) return null;

  const srcCanvas = sourceCanvas(imageData);

  const rects = bboxes.map((bbox) => {
    const x1 = Math.max(0, Math.floor(bbox[0]));
    const y1 = Math.max(0, Math.floor(bbox[1]));
    const x2 = Math.min(imageData.width, Math.ceil(bbox[2]));
    const y2 = Math.min(imageData.height, Math.ceil(bbox[3]));
    return { x1, y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
  });

  const gap = 8;
  const rawW = Math.max(...rects.map((r) => r.w));
  const rawH = rects.reduce((acc, r) => acc + r.h, 0) + gap * Math.max(0, rects.length - 1);
  const scale = maxWidth && rawW > maxWidth ? maxWidth / rawW : 1;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = Math.max(1, Math.round(rawW * scale));
  outCanvas.height = Math.max(1, Math.round(rawH * scale));
  const ctx = outCanvas.getContext("2d");
  if (!ctx) {
    outCanvas.width = 0;
    outCanvas.height = 0;
    throw new Error("Canvas 2D context unavailable for cropping");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  let yCursor = 0;
  for (const r of rects) {
    ctx.drawImage(
      srcCanvas,
      r.x1,
      r.y1,
      r.w,
      r.h,
      0,
      Math.round(yCursor * scale),
      Math.round(r.w * scale),
      Math.round(r.h * scale),
    );
    yCursor += r.h + gap;
  }
  return outCanvas;
}

/**
 * Generates a lightweight JPEG preview data URL for displaying a sliced node thumbnail in the tree.
 */
export function buildCropPreviewDataUrl(
  imageData: ImageData,
  bboxes: readonly BBox[],
  maxWidth = 420,
): string | null {
  let cache = previews.get(imageData);
  if (!cache) {
    cache = new Map();
    previews.set(imageData, cache);
  }
  const key = JSON.stringify([maxWidth, bboxes]);
  const cached = cache.get(key);
  if (cached) return cached;
  const canvas = renderStitchedBboxesCanvas(imageData, bboxes, maxWidth);
  if (!canvas) return null;
  let url: string;
  try {
    url = canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
  if (cache.size >= 256) cache.delete(cache.keys().next().value!);
  cache.set(key, url);
  return url;
}

/**
 * Exports a single-box or cross-column multi-box question/figure as a high-res PNG file.
 */
export async function exportQuestionCropPng(
  imageData: ImageData,
  bboxes: readonly BBox[],
  filename: string,
): Promise<void> {
  const canvas = renderStitchedBboxesCanvas(imageData, bboxes);
  if (!canvas) return;
  let blob: Blob | null;
  try {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
  if (!blob) throw new Error("Failed to encode PNG crop");
  downloadBlob(blob, filename);
}

export function formatBboxSize(bboxes: readonly BBox[]): string {
  if (bboxes.length === 0) return "";
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x1, y1, x2, y2] of bboxes) {
    minX = Math.min(minX, x1);
    minY = Math.min(minY, y1);
    maxX = Math.max(maxX, x2);
    maxY = Math.max(maxY, y2);
  }
  return `${Math.round(maxX - minX)}×${Math.round(maxY - minY)}`;
}

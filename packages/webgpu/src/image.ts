import { type BBox, checkedPageBbox, validatePageSize } from "@examslice/core";

/**
 * Environment-agnostic RGBA image buffer (compatible with browser ImageData, OffscreenCanvas, and Node decoders).
 */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

function isUint8ClampedArray(value: unknown): value is Uint8ClampedArray {
  return (
    value instanceof Uint8ClampedArray ||
    (ArrayBuffer.isView(value) &&
      Object.prototype.toString.call(value) === "[object Uint8ClampedArray]")
  );
}

export function validateRgbaImage(image: RgbaImage): void {
  validatePageSize(image.width, image.height);
  if (!isUint8ClampedArray(image.data) || image.data.byteLength < image.width * image.height * 4) {
    throw new RangeError("Invalid RGBA buffer length");
  }
}

// Composite before interpolation so invisible RGB never bleeds into adjacent strokes.
// Keep the caller's pixels intact and avoid allocating a copy for opaque pages.
function onWhite(image: RgbaImage): Uint8ClampedArray {
  const { data, width, height } = image;
  const length = width * height * 4;
  let copy: Uint8ClampedArray | undefined;
  for (let p = 0; p < length; p += 4) {
    const alpha = data[p + 3]!;
    if (alpha === 255) continue;
    copy ??= data.slice(0, length);
    for (let c = 0; c < 3; c++) {
      copy[p + c] = Math.round((data[p + c]! * alpha + 255 * (255 - alpha)) / 255);
    }
    copy[p + 3] = 255;
  }
  return copy ?? data;
}

/**
 * Bilinear resize of an RGBA image to target `(dstW, dstH)` in pure TypeScript.
 */
export function resizeRgbaBilinear(image: RgbaImage, dstW: number, dstH: number): RgbaImage {
  validateRgbaImage(image);
  validatePageSize(dstW, dstH);
  const { width: srcW, height: srcH } = image;
  const src = onWhite(image);
  const out = new Uint8ClampedArray(dstW * dstH * 4);

  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let y = 0; y < dstH; y += 1) {
    const fy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(fy)));
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = Math.max(0, fy - y0);
    const wy0 = 1 - wy;

    for (let x = 0; x < dstW; x += 1) {
      const fx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(fx)));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const wx = Math.max(0, fx - x0);
      const wx0 = 1 - wx;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const dstIdx = (y * dstW + x) * 4;

      for (let c = 0; c < 3; c += 1) {
        const top = (src[i00 + c] ?? 0) * wx0 + (src[i10 + c] ?? 0) * wx;
        const bot = (src[i01 + c] ?? 0) * wx0 + (src[i11 + c] ?? 0) * wx;
        out[dstIdx + c] = Math.round(top * wy0 + bot * wy);
      }
      out[dstIdx + 3] = 255;
    }
  }

  return { width: dstW, height: dstH, data: out };
}

/**
 * Crops a rectangular region from an RGBA image (clamped to image bounds).
 */
export function cropRgba(image: RgbaImage, bbox: BBox): RgbaImage {
  validateRgbaImage(image);
  bbox = checkedPageBbox(bbox, image.width, image.height);
  const x1 = Math.max(0, Math.min(image.width - 1, Math.floor(bbox[0])));
  const y1 = Math.max(0, Math.min(image.height - 1, Math.floor(bbox[1])));
  const x2 = Math.max(x1 + 1, Math.min(image.width, Math.ceil(bbox[2])));
  const y2 = Math.max(y1 + 1, Math.min(image.height, Math.ceil(bbox[3])));
  const w = x2 - x1;
  const h = y2 - y1;
  const out = new Uint8ClampedArray(w * h * 4);

  for (let row = 0; row < h; row += 1) {
    const srcStart = ((y1 + row) * image.width + x1) * 4;
    const dstStart = row * w * 4;
    out.set(image.data.subarray(srcStart, srcStart + w * 4), dstStart);
  }

  return { width: w, height: h, data: out };
}

/**
 * Packs an RGBA image into `PP-DocLayout-Plus-L` inputs (`[1, 3, 800, 800]` RGB [0, 1]).
 */
export function prepareDocLayoutTensor(
  image: RgbaImage,
  targetSize = 800,
): {
  imageData: Float32Array;
  imShape: Float32Array;
  scaleFactor: Float32Array;
  dims: [1, 3, number, number];
} {
  const resized = resizeRgbaBilinear(image, targetSize, targetSize);
  const hw = targetSize * targetSize;
  const chw = new Float32Array(3 * hw);
  const src = resized.data;

  for (let i = 0; i < hw; i += 1) {
    const p = i * 4;
    chw[i] = (src[p] ?? 0) / 255.0;
    chw[hw + i] = (src[p + 1] ?? 0) / 255.0;
    chw[2 * hw + i] = (src[p + 2] ?? 0) / 255.0;
  }

  return {
    imageData: chw,
    imShape: new Float32Array([targetSize, targetSize]),
    scaleFactor: new Float32Array([targetSize / image.height, targetSize / image.width]),
    dims: [1, 3, targetSize, targetSize],
  };
}

/**
 * Packs an RGBA image into `PP-OCRv5_server_det` CHW tensor (BGR, ImageNet mean/std,
 * long side resized to <= `maxSide` and dimensions rounded to multiples of 32).
 */
export function prepareOcrDetTensor(
  image: RgbaImage,
  maxSide = 960,
): {
  tensorData: Float32Array;
  dims: [1, 3, number, number];
  scaleX: number;
  scaleY: number;
} {
  validatePageSize(maxSide, maxSide);
  const longSide = Math.max(image.width, image.height);
  const ratio = longSide > maxSide ? maxSide / longSide : 1.0;
  // Round to a multiple of 32 without crossing maxSide: rounding a scaled
  // side of 112 up to 128 would break the documented long-side cap whenever
  // maxSide itself is not a multiple of 32. The 32-pixel floor still applies
  // when maxSide is below it.
  const alignedMaxSide = Math.max(32, Math.floor(maxSide / 32) * 32);
  const resizeW = Math.min(
    alignedMaxSide,
    Math.max(32, Math.round((image.width * ratio) / 32) * 32),
  );
  const resizeH = Math.min(
    alignedMaxSide,
    Math.max(32, Math.round((image.height * ratio) / 32) * 32),
  );

  const resized = resizeRgbaBilinear(image, resizeW, resizeH);
  const hw = resizeW * resizeH;
  const chw = new Float32Array(3 * hw);
  const src = resized.data;

  // PaddleOCR Det uses BGR order with standard mean/std applied to [B, G, R]
  const mean0 = 0.485;
  const mean1 = 0.456;
  const mean2 = 0.406;
  const std0 = 0.229;
  const std1 = 0.224;
  const std2 = 0.225;

  for (let i = 0; i < hw; i += 1) {
    const p = i * 4;
    const r = (src[p] ?? 0) / 255.0;
    const g = (src[p + 1] ?? 0) / 255.0;
    const b = (src[p + 2] ?? 0) / 255.0;
    chw[i] = (b - mean0) / std0;
    chw[hw + i] = (g - mean1) / std1;
    chw[2 * hw + i] = (r - mean2) / std2;
  }

  return {
    tensorData: chw,
    dims: [1, 3, resizeH, resizeW],
    scaleX: image.width / resizeW,
    scaleY: image.height / resizeH,
  };
}

function ocrRecRawWidth(crop: RgbaImage, targetHeight: number, maxWidth: number): number {
  const aspect = crop.width / Math.max(crop.height, 1);
  // Cap at the largest multiple of 8 within maxWidth, so the padding to a
  // multiple of 8 cannot push the tensor past maxWidth (100 -> 96, not 104).
  // The 32-pixel floor still applies when maxWidth is below it.
  const alignedMaxWidth = Math.max(32, Math.floor(maxWidth / 8) * 8);
  return Math.max(32, Math.min(alignedMaxWidth, Math.ceil(targetHeight * aspect)));
}

/**
 * Packs a cropped text-line strip into `PP-OCRv5_server_rec` CHW tensor (`[1, 3, 48, W]`, BGR [-1, 1]).
 */
export function prepareOcrRecTensor(
  crop: RgbaImage,
  targetHeight = 48,
  maxWidth = 1600,
): {
  tensorData: Float32Array;
  dims: [1, 3, number, number];
} {
  validatePageSize(targetHeight, maxWidth);
  const rawW = ocrRecRawWidth(crop, targetHeight, maxWidth);
  const targetW = Math.ceil(rawW / 8) * 8;
  const resized = resizeRgbaBilinear(crop, rawW, targetHeight);

  const hw = targetHeight * targetW;
  const chw = new Float32Array(3 * hw);
  const src = resized.data;

  for (let y = 0; y < targetHeight; y += 1) {
    for (let x = 0; x < rawW; x += 1) {
      const p = (y * rawW + x) * 4;
      const dst = y * targetW + x;
      const r = (src[p] ?? 0) / 255.0;
      const g = (src[p + 1] ?? 0) / 255.0;
      const b = (src[p + 2] ?? 0) / 255.0;
      chw[dst] = (b - 0.5) / 0.5;
      chw[hw + dst] = (g - 0.5) / 0.5;
      chw[2 * hw + dst] = (r - 0.5) / 0.5;
    }
  }

  return {
    tensorData: chw,
    dims: [1, 3, targetHeight, targetW],
  };
}

/**
 * Packs a batch of cropped text-line strips into a single `[B, 3, 48, maxBatchW]`
 * CHW tensor (BGR, [-1, 1], right-padded with 0s to a multiple of 8) for batched OCR Rec.
 */
export function prepareOcrRecBatchTensor(
  crops: readonly RgbaImage[],
  targetHeight = 48,
  maxWidth = 1600,
): {
  tensorData: Float32Array;
  dims: [number, 3, number, number];
} {
  validatePageSize(targetHeight, maxWidth);
  const batchSize = crops.length;
  if (batchSize === 0) {
    return { tensorData: new Float32Array(0), dims: [0, 3, targetHeight, 32] };
  }

  const resizedWidths: number[] = [];
  let maxRawW = 32;
  for (const crop of crops) {
    validateRgbaImage(crop);
    const rawW = ocrRecRawWidth(crop, targetHeight, maxWidth);
    resizedWidths.push(rawW);
    if (rawW > maxRawW) {
      maxRawW = rawW;
    }
  }

  const targetW = Math.ceil(maxRawW / 8) * 8;
  const hw = targetHeight * targetW;
  const planeStride = 3 * hw;
  const tensorData = new Float32Array(batchSize * planeStride);

  for (let b = 0; b < batchSize; b += 1) {
    const crop = crops[b];
    const rawW = resizedWidths[b];
    if (!crop || !rawW) continue;
    const resized = resizeRgbaBilinear(crop, rawW, targetHeight);
    const src = resized.data;
    const baseOffset = b * planeStride;

    for (let y = 0; y < targetHeight; y += 1) {
      for (let x = 0; x < rawW; x += 1) {
        const p = (y * rawW + x) * 4;
        const dst = baseOffset + y * targetW + x;
        const r = (src[p] ?? 0) / 255.0;
        const g = (src[p + 1] ?? 0) / 255.0;
        const blue = (src[p + 2] ?? 0) / 255.0;
        tensorData[dst] = (blue - 0.5) / 0.5;
        tensorData[dst + hw] = (g - 0.5) / 0.5;
        tensorData[dst + 2 * hw] = (r - 0.5) / 0.5;
      }
    }
  }

  return {
    tensorData,
    dims: [batchSize, 3, targetHeight, targetW],
  };
}

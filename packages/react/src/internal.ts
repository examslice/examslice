import type {
  BBox,
  BlockSliceRunOptions,
  ExecutionBackend,
  ImageSliceRunOptions,
  PageSliceResult,
  PrecomputedPageInput,
  RgbaImage,
  SliceProgressEvent,
  WebGpuCapability,
  WebGpuRuntimeConfig,
} from "examslice";
import { validatePageSize } from "examslice";

export type ExamSlicerStatus = "idle" | "initializing" | "ready" | "slicing" | "error";

export type ImageSliceInput =
  RgbaImage | ImageData | HTMLImageElement | HTMLCanvasElement | ImageBitmap | Blob;

export interface ExamSliceRuntimeLike {
  probeCapability(): Promise<WebGpuCapability>;
  initModels(options?: {
    preferredBackend?: ExecutionBackend | "auto";
    onProgress?: (event: SliceProgressEvent) => void;
    signal?: AbortSignal;
  }): Promise<ExecutionBackend>;
  sliceImage(image: RgbaImage, options?: ImageSliceRunOptions): Promise<PageSliceResult>;
  sliceBlocks(
    input: PrecomputedPageInput,
    options?: BlockSliceRunOptions,
  ): Promise<PageSliceResult>;
  dispose(): Promise<void>;
}

export interface ExamSliceSelectionEvent {
  multi: boolean;
}

export type BoxCornerHandle = "nw" | "ne" | "sw" | "se";

export const NODE_STYLE_MAP = {
  section: { stroke: "#7c3aed", fill: "rgba(124, 58, 237, 0.08)", badge: "#7c3aed" },
  material: { stroke: "#0284c7", fill: "rgba(2, 132, 199, 0.10)", badge: "#0284c7" },
  question: { stroke: "#2563eb", fill: "rgba(37, 99, 235, 0.12)", badge: "#2563eb" },
  sub_question: { stroke: "#0d9488", fill: "rgba(13, 148, 136, 0.12)", badge: "#0d9488" },
  figure: { stroke: "#d97706", fill: "rgba(217, 119, 6, 0.10)", badge: "#d97706" },
} as const;

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("Image decode aborted", "AbortError");
}

function pixels(input: RgbaImage): RgbaImage {
  const { width, height, data } = input;
  validatePageSize(width, height);
  if (
    !ArrayBuffer.isView(data) ||
    Object.prototype.toString.call(data) !== "[object Uint8ClampedArray]" ||
    ("pixelFormat" in input && input.pixelFormat === "rgba-float16")
  ) {
    throw new TypeError("Expected 8-bit RGBA pixels in a Uint8ClampedArray");
  }
  if (!data.buffer.byteLength || data.byteLength < width * height * 4)
    throw new RangeError("Detached or short RGBA buffer");
  return { width, height, data };
}

async function decodeImage(image: HTMLImageElement, signal?: AbortSignal) {
  const src = image.src;
  const srcset = image.srcset;
  const initialSrc = image.currentSrc || src;
  const changed = () =>
    image.src !== src ||
    image.srcset !== srcset ||
    (!!initialSrc &&
      (!srcset || (!!image.currentSrc && initialSrc !== src)) &&
      (image.currentSrc || image.src) !== initialSrc);
  if (!image.complete) {
    await new Promise<void>((resolve, reject) => {
      const observer =
        typeof MutationObserver !== "undefined"
          ? new MutationObserver(() => {
              if (changed()) finish(new Error("HTMLImageElement source changed"));
            })
          : null;
      const finish = (reason?: Error) => {
        observer?.disconnect();
        image.removeEventListener("load", load);
        image.removeEventListener("error", error);
        signal?.removeEventListener("abort", abort);
        if (reason) reject(reason);
        else resolve();
      };
      const load = () => finish();
      const error = () => finish(new Error("Failed to load HTMLImageElement"));
      const abort = () => finish(new DOMException("Image decode aborted", "AbortError"));
      image.addEventListener("load", load);
      image.addEventListener("error", error);
      signal?.addEventListener("abort", abort, { once: true });
      observer?.observe(image, { attributeFilter: ["src", "srcset"] });
      if (image.loading === "lazy") image.loading = "eager";
      if (!src && !srcset) queueMicrotask(error);
    });
    checkAbort(signal);
  }
  if (changed()) throw new Error("HTMLImageElement source changed");
  if (!image.naturalWidth || !image.naturalHeight)
    throw new Error("Failed to load HTMLImageElement");
  return rasterizeDrawable(image, image.naturalWidth, image.naturalHeight);
}

function decodeBitmap(input: Blob, signal?: AbortSignal): Promise<ImageBitmap> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException("Image decode aborted", "AbortError"));
    const pending = createImageBitmap(input);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    pending.then(
      (bitmap) => {
        signal?.removeEventListener("abort", abort);
        if (signal?.aborted) bitmap.close();
        else resolve(bitmap);
      },
      (error) => {
        signal?.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });
}

export async function decodeImageToRgba(
  input: ImageSliceInput,
  signal?: AbortSignal,
): Promise<RgbaImage> {
  checkAbort(signal);
  if (input && typeof input === "object" && "data" in input) return pixels(input);
  if (typeof HTMLCanvasElement !== "undefined" && input instanceof HTMLCanvasElement) {
    validatePageSize(input.width, input.height);
    const ctx = input.getContext("2d");
    if (ctx) return pixels(ctx.getImageData(0, 0, input.width, input.height));
    return rasterizeDrawable(input, input.width, input.height);
  }
  if (typeof ImageBitmap !== "undefined" && input instanceof ImageBitmap) {
    return rasterizeDrawable(input, input.width, input.height);
  }
  if (typeof HTMLImageElement !== "undefined" && input instanceof HTMLImageElement) {
    return decodeImage(input, signal);
  }
  if (typeof Blob !== "undefined" && input instanceof Blob) {
    if (typeof createImageBitmap === "function") {
      const bitmap = await decodeBitmap(input, signal);
      try {
        checkAbort(signal);
        return rasterizeDrawable(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    }
    if (
      typeof Image !== "undefined" &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function"
    ) {
      const url = URL.createObjectURL(input);
      try {
        const image = new Image();
        image.src = url;
        const result = await decodeImageToRgba(image, signal);
        checkAbort(signal);
        return result;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }
  throw new TypeError("Unsupported image input for ExamSlice");
}

function rasterizeDrawable(source: CanvasImageSource, width: number, height: number): RgbaImage {
  validatePageSize(width, height);
  let ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null =
    typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(width, height).getContext("2d")
      : null;
  if (!ctx && typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    ctx = canvas.getContext("2d");
  }
  if (!ctx) throw new Error("Failed to acquire 2D canvas context");
  ctx.drawImage(source, 0, 0);
  return pixels(ctx.getImageData(0, 0, width, height));
}

export function clampResizedBbox(
  origin: BBox,
  corner: BoxCornerHandle,
  px: number,
  py: number,
  imageWidth: number,
  imageHeight: number,
  minSize = 8,
): BBox {
  const cx = Math.max(0, Math.min(imageWidth, px));
  const cy = Math.max(0, Math.min(imageHeight, py));
  let [x1, y1, x2, y2] = origin;

  if (corner === "nw") {
    x1 = Math.min(cx, x2 - minSize);
    y1 = Math.min(cy, y2 - minSize);
  } else if (corner === "ne") {
    x2 = Math.max(cx, x1 + minSize);
    y1 = Math.min(cy, y2 - minSize);
  } else if (corner === "sw") {
    x1 = Math.min(cx, x2 - minSize);
    y2 = Math.max(cy, y1 + minSize);
  } else {
    x2 = Math.max(cx, x1 + minSize);
    y2 = Math.max(cy, y1 + minSize);
  }

  return [
    Math.round(Math.max(0, x1)),
    Math.round(Math.max(0, y1)),
    Math.round(Math.min(imageWidth, x2)),
    Math.round(Math.min(imageHeight, y2)),
  ] as const;
}

export function normalizeDragBbox(
  startX: number,
  startY: number,
  curX: number,
  curY: number,
  imageWidth: number,
  imageHeight: number,
): BBox {
  const x1 = Math.round(Math.max(0, Math.min(startX, curX)));
  const y1 = Math.round(Math.max(0, Math.min(startY, curY)));
  const x2 = Math.round(Math.min(imageWidth, Math.max(startX, curX)));
  const y2 = Math.round(Math.min(imageHeight, Math.max(startY, curY)));
  return [x1, y1, x2, y2] as const;
}

export type RuntimeFactory = (config: WebGpuRuntimeConfig) => ExamSliceRuntimeLike;

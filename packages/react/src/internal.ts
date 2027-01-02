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

function objectTag(value: unknown): string {
  return Object.prototype.toString.call(value);
}

function isCanvasElement(value: unknown): value is HTMLCanvasElement {
  if (!value || typeof value !== "object") return false;
  if (typeof HTMLCanvasElement !== "undefined" && value instanceof HTMLCanvasElement) return true;
  if (objectTag(value) === "[object HTMLCanvasElement]") return true;
  const candidate = value as {
    tagName?: unknown;
    nodeName?: unknown;
    getContext?: unknown;
    width?: unknown;
    height?: unknown;
  };
  return (
    (candidate.tagName === "CANVAS" || candidate.nodeName === "CANVAS") &&
    typeof candidate.getContext === "function" &&
    typeof candidate.width === "number" &&
    typeof candidate.height === "number"
  );
}

function isImageBitmap(value: unknown): value is ImageBitmap {
  if (!value || typeof value !== "object") return false;
  if (typeof ImageBitmap !== "undefined" && value instanceof ImageBitmap) return true;
  return objectTag(value) === "[object ImageBitmap]";
}

function isImageElement(value: unknown): value is HTMLImageElement {
  if (!value || typeof value !== "object") return false;
  if (typeof HTMLImageElement !== "undefined" && value instanceof HTMLImageElement) return true;
  if (objectTag(value) === "[object HTMLImageElement]") return true;
  const candidate = value as {
    tagName?: unknown;
    nodeName?: unknown;
    complete?: unknown;
    naturalWidth?: unknown;
    naturalHeight?: unknown;
  };
  return (
    (candidate.tagName === "IMG" || candidate.nodeName === "IMG") &&
    typeof candidate.complete === "boolean" &&
    typeof candidate.naturalWidth === "number" &&
    typeof candidate.naturalHeight === "number"
  );
}

function isBlob(value: unknown): value is Blob {
  if (!value || typeof value !== "object") return false;
  if (typeof Blob !== "undefined" && value instanceof Blob) return true;
  const tag = objectTag(value);
  if (tag === "[object Blob]" || tag === "[object File]") return true;
  const candidate = value as {
    size?: unknown;
    type?: unknown;
    arrayBuffer?: unknown;
    slice?: unknown;
  };
  return (
    typeof candidate.size === "number" &&
    typeof candidate.type === "string" &&
    typeof candidate.arrayBuffer === "function" &&
    typeof candidate.slice === "function"
  );
}

export function safeDimension(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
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
  const hasSources = Boolean(srcset || image.parentElement?.tagName?.toUpperCase() === "PICTURE");
  const initialSrc = image.currentSrc || src;
  const changed = () =>
    image.src !== src ||
    image.srcset !== srcset ||
    (!!initialSrc &&
      (!hasSources || (!!image.currentSrc && initialSrc !== src)) &&
      (image.currentSrc || image.src) !== initialSrc);
  if (!image.complete) {
    await new Promise<void>((resolve, reject) => {
      const targetWindow = image.ownerDocument?.defaultView;
      const NodeCtor = targetWindow?.Node ?? (typeof Node !== "undefined" ? Node : null);
      const Observer =
        targetWindow?.MutationObserver ??
        (typeof MutationObserver !== "undefined" ? MutationObserver : null);
      let observer =
        Observer && NodeCtor && image instanceof NodeCtor
          ? new Observer(() => {
              if (changed()) finish(new Error("HTMLImageElement source changed"));
            })
          : null;
      const finish = (reason?: Error) => {
        try {
          observer?.disconnect();
        } catch {
          /* Ignore observer teardown failures on foreign nodes. */
        }
        observer = null;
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
      try {
        observer?.observe(image, { attributeFilter: ["src", "srcset"] });
      } catch {
        observer = null;
      }
      if (image.loading === "lazy") image.loading = "eager";
      if (!src && !hasSources) queueMicrotask(error);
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
  if (isCanvasElement(input)) {
    validatePageSize(input.width, input.height);
    const ctx = input.getContext("2d");
    if (ctx) return pixels(ctx.getImageData(0, 0, input.width, input.height));
    return rasterizeDrawable(input, input.width, input.height);
  }
  if (isImageBitmap(input)) {
    return rasterizeDrawable(input, input.width, input.height);
  }
  if (isImageElement(input)) {
    return decodeImage(input, signal);
  }
  if (isBlob(input)) {
    const canFallbackToImage =
      typeof Image !== "undefined" &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function";
    const isSvg = input.type.toLowerCase().split(";")[0]?.trim() === "image/svg+xml";
    let bitmap: ImageBitmap | null = null;
    let bitmapError: unknown = null;

    if (typeof createImageBitmap === "function" && (!isSvg || !canFallbackToImage)) {
      try {
        bitmap = await decodeBitmap(input, signal);
      } catch (error) {
        if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
          throw error;
        }
        bitmapError = error;
      }
    }
    if (bitmap) {
      try {
        checkAbort(signal);
        return rasterizeDrawable(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    }
    if (canFallbackToImage) {
      const url = URL.createObjectURL(input);
      try {
        const image = new Image();
        image.src = url;
        const result = await decodeImage(image, signal);
        checkAbort(signal);
        return result;
      } catch (fallbackError) {
        if (
          signal?.aborted ||
          (fallbackError instanceof Error && fallbackError.name === "AbortError")
        ) {
          throw fallbackError;
        }
        if (bitmapError !== null) throw bitmapError;
        throw fallbackError;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (bitmapError !== null) throw bitmapError;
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
  const safeW = safeDimension(imageWidth);
  const safeH = safeDimension(imageHeight);
  const effMinW = Math.min(Math.max(1, Number.isFinite(minSize) ? minSize : 1), safeW);
  const effMinH = Math.min(Math.max(1, Number.isFinite(minSize) ? minSize : 1), safeH);

  const ox1 = Math.max(0, Math.min(safeW - effMinW, Number.isFinite(origin[0]) ? origin[0] : 0));
  const oy1 = Math.max(0, Math.min(safeH - effMinH, Number.isFinite(origin[1]) ? origin[1] : 0));
  const ox2 = Math.max(
    ox1 + effMinW,
    Math.min(safeW, Number.isFinite(origin[2]) ? origin[2] : safeW),
  );
  const oy2 = Math.max(
    oy1 + effMinH,
    Math.min(safeH, Number.isFinite(origin[3]) ? origin[3] : safeH),
  );

  const safePx = Number.isFinite(px) ? px : corner === "nw" || corner === "sw" ? ox1 : ox2;
  const safePy = Number.isFinite(py) ? py : corner === "nw" || corner === "ne" ? oy1 : oy2;
  const cx = Math.max(0, Math.min(safeW, safePx));
  const cy = Math.max(0, Math.min(safeH, safePy));

  let x1 = ox1;
  let y1 = oy1;
  let x2 = ox2;
  let y2 = oy2;

  if (corner === "nw") {
    x1 = Math.min(cx, x2 - effMinW);
    y1 = Math.min(cy, y2 - effMinH);
  } else if (corner === "ne") {
    x2 = Math.max(cx, x1 + effMinW);
    y1 = Math.min(cy, y2 - effMinH);
  } else if (corner === "sw") {
    x1 = Math.min(cx, x2 - effMinW);
    y2 = Math.max(cy, y1 + effMinH);
  } else {
    x2 = Math.max(cx, x1 + effMinW);
    y2 = Math.max(cy, y1 + effMinH);
  }

  let rx1 = Math.round(Math.max(0, x1));
  let ry1 = Math.round(Math.max(0, y1));
  let rx2 = Math.round(Math.min(safeW, x2));
  let ry2 = Math.round(Math.min(safeH, y2));

  if (rx2 <= rx1) {
    const step = Math.min(1, safeW);
    if (rx1 >= safeW) {
      rx1 = Math.max(0, safeW - step);
      rx2 = safeW;
    } else {
      rx2 = Math.min(safeW, rx1 + step);
    }
  }
  if (ry2 <= ry1) {
    const step = Math.min(1, safeH);
    if (ry1 >= safeH) {
      ry1 = Math.max(0, safeH - step);
      ry2 = safeH;
    } else {
      ry2 = Math.min(safeH, ry1 + step);
    }
  }

  return [rx1, ry1, rx2, ry2] as const;
}

export function normalizeDragBbox(
  startX: number,
  startY: number,
  curX: number,
  curY: number,
  imageWidth: number,
  imageHeight: number,
): BBox {
  const safeW = safeDimension(imageWidth);
  const safeH = safeDimension(imageHeight);
  const sx = Number.isFinite(startX) ? startX : 0;
  const sy = Number.isFinite(startY) ? startY : 0;
  const cx = Number.isFinite(curX) ? curX : sx;
  const cy = Number.isFinite(curY) ? curY : sy;
  const x1 = Math.round(Math.max(0, Math.min(safeW, Math.min(sx, cx))));
  const y1 = Math.round(Math.max(0, Math.min(safeH, Math.min(sy, cy))));
  const x2 = Math.round(Math.max(0, Math.min(safeW, Math.max(sx, cx))));
  const y2 = Math.round(Math.max(0, Math.min(safeH, Math.max(sy, cy))));
  return [x1, y1, x2, y2] as const;
}

export type RuntimeFactory = (config: WebGpuRuntimeConfig) => ExamSliceRuntimeLike;

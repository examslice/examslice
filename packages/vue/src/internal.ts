import type {
  BBox,
  ExecutionBackend,
  ImageSliceRunOptions,
  PageSliceResult,
  PrecomputedPageInput,
  RgbaImage,
  SliceOptions,
  SliceProgressEvent,
  WebGpuCapability,
  WebGpuRuntimeConfig,
} from "examslice";

export type ExamSlicerStatus = "idle" | "initializing" | "ready" | "slicing" | "error";

export type ImageSliceInput =
  | RgbaImage
  | ImageData
  | HTMLImageElement
  | HTMLCanvasElement
  | ImageBitmap
  | Blob;

export interface ExamSliceRuntimeLike {
  probeCapability(): Promise<WebGpuCapability>;
  initModels(options?: {
    preferredBackend?: ExecutionBackend | "auto";
    onProgress?: (event: SliceProgressEvent) => void;
    signal?: AbortSignal;
  }): Promise<ExecutionBackend>;
  sliceImage(image: RgbaImage, options?: ImageSliceRunOptions): Promise<PageSliceResult>;
  sliceBlocks(input: PrecomputedPageInput, options?: SliceOptions): Promise<PageSliceResult>;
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

export function isRgbaImage(value: unknown): value is RgbaImage {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<RgbaImage>;
  return (
    typeof candidate.width === "number" &&
    typeof candidate.height === "number" &&
    candidate.data instanceof Uint8ClampedArray
  );
}

/**
 * Decodes browser image inputs (File, Blob, HTMLImageElement, HTMLCanvasElement, ImageBitmap,
 * ImageData, or RgbaImage) into an environment-agnostic `RgbaImage`.
 */
export async function decodeImageToRgba(
  input: ImageSliceInput,
  signal?: AbortSignal,
): Promise<RgbaImage> {
  if (signal?.aborted) {
    throw new DOMException("Image decode aborted", "AbortError");
  }

  if (isRgbaImage(input)) {
    return input;
  }

  if (typeof ImageData !== "undefined" && input instanceof ImageData) {
    return { width: input.width, height: input.height, data: input.data };
  }

  if (typeof HTMLCanvasElement !== "undefined" && input instanceof HTMLCanvasElement) {
    const ctx = input.getContext("2d");
    if (!ctx) throw new Error("Failed to acquire 2D canvas context");
    const imgData = ctx.getImageData(0, 0, input.width, input.height);
    return { width: imgData.width, height: imgData.height, data: imgData.data };
  }

  if (typeof ImageBitmap !== "undefined" && input instanceof ImageBitmap) {
    return rasterizeDrawable(input, input.width, input.height);
  }

  if (typeof HTMLImageElement !== "undefined" && input instanceof HTMLImageElement) {
    if (input.complete) {
      if (input.naturalWidth === 0 || input.naturalHeight === 0) {
        throw new Error("Failed to load HTMLImageElement");
      }
    } else {
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException("Image decode aborted", "AbortError"));
          return;
        }
        const onLoad = () => {
          cleanup();
          if (input.naturalWidth === 0 || input.naturalHeight === 0) {
            reject(new Error("Failed to load HTMLImageElement"));
          } else {
            resolve();
          }
        };
        const onError = () => {
          cleanup();
          reject(new Error("Failed to load HTMLImageElement"));
        };
        const onAbort = () => {
          cleanup();
          reject(new DOMException("Image decode aborted", "AbortError"));
        };
        const cleanup = () => {
          input.removeEventListener("load", onLoad);
          input.removeEventListener("error", onError);
          signal?.removeEventListener("abort", onAbort);
        };
        input.addEventListener("load", onLoad);
        input.addEventListener("error", onError);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    }
    return rasterizeDrawable(
      input,
      input.naturalWidth || input.width,
      input.naturalHeight || input.height,
    );
  }

  if (typeof Blob !== "undefined" && input instanceof Blob) {
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(input);
      try {
        if (signal?.aborted) {
          throw new DOMException("Image decode aborted", "AbortError");
        }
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
        const img = new Image();
        img.src = url;
        return await decodeImageToRgba(img, signal);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }

  throw new TypeError("Unsupported image input for ExamSlice");
}

function rasterizeDrawable(
  source: CanvasImageSource,
  width: number,
  height: number,
): RgbaImage {
  if (width <= 0 || height <= 0) {
    throw new RangeError("Image dimensions must be positive");
  }
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(source, 0, 0, width, height);
      const imgData = ctx.getImageData(0, 0, width, height);
      return { width: imgData.width, height: imgData.height, data: imgData.data };
    }
  }
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Failed to acquire 2D canvas context");
    ctx.drawImage(source, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    return { width: imgData.width, height: imgData.height, data: imgData.data };
  }
  throw new Error("No Canvas implementation available to decode image input");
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

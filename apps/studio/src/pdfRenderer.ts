import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface RenderedPageAsset {
  pageIndex: number;
  label: string;
  previewUrl: string;
  jpegDataUrl: string;
  imageData: ImageData;
  width: number;
  height: number;
}

/**
 * Renders all pages (up to `maxPages`) of a local PDF File directly in the browser
 * using `pdfjs-dist` — 100% zero server upload.
 */
export async function renderPdfFileToPages(
  file: File,
  options: { scale?: number; maxSide?: number; maxPages?: number; signal?: AbortSignal } = {},
): Promise<{ pages: RenderedPageAsset[]; totalPdfPages: number }> {
  const { maxSide = 1800, maxPages = 30, signal } = options;
  signal?.throwIfAborted();
  const bytes = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  let rejectAbort: (reason: unknown) => void;
  const aborted = new Promise<never>((_, reject) => {
    rejectAbort = reject;
  });
  aborted.catch(() => {});
  const onAbort = () => rejectAbort(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    loadingTask.promise.catch(() => {});
    const pdf = await Promise.race([loadingTask.promise, aborted]);
    const pages: RenderedPageAsset[] = [];
    const total = Math.min(pdf.numPages, maxPages);
    for (let p = 1; p <= total; p += 1) {
      signal?.throwIfAborted();
      const pagePromise = pdf.getPage(p);
      pagePromise.catch(() => {});
      const page = await Promise.race([pagePromise, aborted]);
      try {
        signal?.throwIfAborted();
        const base = page.getViewport({ scale: 1 });
        const scale =
          options.scale ?? Math.min(2.2, maxSide / Math.max(base.width, base.height, 1));
        const viewport = page.getViewport({ scale });
        const width = Math.max(1, Math.round(viewport.width));
        const height = Math.max(1, Math.round(viewport.height));
        const canvas = document.createElement("canvas");
        try {
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Canvas 2D context unavailable for PDF rendering");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, width, height);
          const render = page.render({ canvasContext: ctx, viewport, canvas });
          render.promise.catch(() => {});
          const cancel = () => render.cancel();
          signal?.addEventListener("abort", cancel, { once: true });
          try {
            await Promise.race([render.promise, aborted]);
          } finally {
            signal?.removeEventListener("abort", cancel);
          }
          signal?.throwIfAborted();
          const imageData = ctx.getImageData(0, 0, width, height);
          const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.88);
          pages.push({
            pageIndex: p - 1,
            label: `Page ${p}/${pdf.numPages}`,
            previewUrl: jpegDataUrl,
            jpegDataUrl,
            imageData,
            width,
            height,
          });
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      } finally {
        page.cleanup();
      }
    }
    return { pages, totalPdfPages: pdf.numPages };
  } finally {
    signal?.removeEventListener("abort", onAbort);
    await loadingTask.destroy();
  }
}

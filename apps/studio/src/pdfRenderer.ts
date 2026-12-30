import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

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
  options: { scale?: number; maxSide?: number; maxPages?: number } = {},
): Promise<RenderedPageAsset[]> {
  const maxSide = options.maxSide ?? 1800;
  const maxPages = options.maxPages ?? 30;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const pdf = await loadingTask.promise;
  const total = Math.min(pdf.numPages, maxPages);
  const pages: RenderedPageAsset[] = [];

  for (let p = 1; p <= total; p += 1) {
    const page = await pdf.getPage(p);
    const baseViewport = page.getViewport({ scale: 1 });
    const targetScale =
      options.scale ??
      Math.min(2.2, maxSide / Math.max(baseViewport.width, baseViewport.height, 1));
    const viewport = page.getViewport({ scale: targetScale });

    const width = Math.max(1, Math.round(viewport.width));
    const height = Math.max(1, Math.round(viewport.height));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable for PDF rendering");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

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
  }

  return pages;
}

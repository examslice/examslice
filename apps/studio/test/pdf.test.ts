import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";

function samplePdf() {
  const content = "0 0 12 12 re f\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    ...Array<string>(2).fill(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 48 32] /Resources << >> /Contents 5 0 R >>",
    ),
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
  ];
  let text = "%PDF-1.4\n";
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  for (const [index, object] of objects.entries()) {
    xref += `${String(text.length).padStart(10, "0")} 00000 n \n`;
    text += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  return new File(
    [`${text + xref}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${text.length}\n%%EOF\n`],
    "exam.pdf",
  );
}

it("renders a generated PDF without native Map.getOrInsertComputed", async () => {
  const require = createRequire(import.meta.url);
  const pdfRequire = createRequire(require.resolve("pdfjs-dist/legacy/build/pdf.mjs"));
  // Use PDF.js's own native canvas dependency and Node worker fallback.
  const { createCanvas } = pdfRequire("@napi-rs/canvas");
  const descriptor = Object.getOwnPropertyDescriptor(Map.prototype, "getOrInsertComputed");
  Reflect.deleteProperty(Map.prototype, "getOrInsertComputed");
  try {
    expect(Reflect.get(Map.prototype, "getOrInsertComputed")).toBeUndefined();
    const { renderPdfFileToPages } = await import("../src/pdfRenderer.js");
    const { GlobalWorkerOptions } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    expect(GlobalWorkerOptions.workerSrc).toContain("legacy/build/pdf.worker.mjs");
    GlobalWorkerOptions.workerSrc = require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
    vi.stubGlobal("document", { createElement: () => createCanvas(1, 1) });
    const { pages } = await renderPdfFileToPages(samplePdf(), { scale: 1 });
    expect(pages).toHaveLength(2);
    for (const page of pages) {
      expect([page.width, page.height]).toEqual([48, 32]);
      expect(page.imageData.data[0]).toBe(255);
      expect(page.imageData.data[48 * 31 * 4]).toBe(0);
    }
  } finally {
    vi.unstubAllGlobals();
    if (descriptor) Object.defineProperty(Map.prototype, "getOrInsertComputed", descriptor);
    else Reflect.deleteProperty(Map.prototype, "getOrInsertComputed");
  }
});

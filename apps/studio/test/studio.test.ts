import type { WorkerRequest } from "examslice/worker";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioRoutes } from "../src/App.js";
import {
  buildLocalizedPath,
  detectPreferredLocale,
  getLocaleFromPath,
  isExplicitLocalePath,
  isSearchCrawler,
  resolveInitialAutoRedirectLocale,
  resolveUnknownRouteLocale,
  StudioProvider,
  stripLocalePrefix,
  useStudio,
} from "../src/context/StudioContext.js";
import { buildCropPreviewDataUrl, exportQuestionCropPng } from "../src/cropUtils.js";
import { renderPdfFileToPages } from "../src/pdfRenderer.js";
import { StudioWorkerClient } from "../src/slicerWorkerClient.js";

class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  postMessage = vi.fn<(request: WorkerRequest, transfer?: Transferable[]) => void>();
  terminate = vi.fn();

  constructor() {
    super();
    FakeWorker.instances.push(this);
  }

  ready() {
    const id = this.postMessage.mock.calls[0]![0].id;
    this.dispatchEvent(
      new MessageEvent("message", { data: { id, type: "ready", backend: "wasm" } }),
    );
  }
}

afterEach(() => vi.unstubAllGlobals());

describe("StudioWorkerClient", () => {
  const image = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as ImageData;
  beforeEach(() => {
    FakeWorker.instances = [];
    vi.stubGlobal("Worker", FakeWorker);
  });

  it.each(["cancel", "dispose", "error", "messageerror", "postMessage"])(
    "rejects every pending request and recovers after %s",
    async (failure) => {
      const client = new StudioWorkerClient();
      const init = client.init({});
      const worker = FakeWorker.instances[0]!;
      const slice = client.sliceImageData(image);
      const pending = [init, slice];
      if (failure === "postMessage") {
        worker.postMessage.mockImplementationOnce(() => {
          throw new Error("clone failed");
        });
        pending.push(client.sliceImageData(image));
      } else if (failure === "cancel") {
        client.cancel();
      } else if (failure === "dispose") {
        client.dispose();
      } else {
        worker.dispatchEvent(new Event(failure));
      }
      const results = await Promise.allSettled(pending);
      expect(results.every((result) => result.status === "rejected")).toBe(true);
      if (failure === "cancel") {
        expect(
          results.every(
            (result) =>
              result.status === "rejected" &&
              result.reason instanceof Error &&
              result.reason.name === "AbortError",
          ),
        ).toBe(true);
      }
      expect(worker.terminate).toHaveBeenCalledOnce();

      const retry = client.init({});
      expect(FakeWorker.instances).toHaveLength(2);
      worker.dispatchEvent(new Event("error"));
      FakeWorker.instances[1]!.ready();
      await expect(retry).resolves.toBe("wasm");
      client.dispose();
    },
  );

  it("shares pending and ready initialization, invalidates on config change and error", async () => {
    const client = new StudioWorkerClient();
    const config = { mirror: "modelscope", preferredBackend: "wasm" } as const;
    const first = client.init(config);
    const second = client.init({ ...config });
    const worker = FakeWorker.instances[0]!;
    worker.ready();
    expect(await Promise.all([first, second, client.init(config)])).toEqual([
      "wasm",
      "wasm",
      "wasm",
    ]);
    expect(worker.postMessage).toHaveBeenCalledOnce();

    const changed = { ...config, verifySha256: true };
    const failed = client.init(changed);
    expect(worker.terminate).toHaveBeenCalledOnce();
    const replacement = FakeWorker.instances[1]!;
    const id = replacement.postMessage.mock.calls[0]![0].id;
    replacement.dispatchEvent(
      new MessageEvent("message", {
        data: { id, type: "error", message: "init failed" },
      }),
    );
    await expect(failed).rejects.toThrow("init failed");
    const retry = client.init(changed);
    FakeWorker.instances[2]!.ready();
    await expect(retry).resolves.toBe("wasm");
    client.dispose();
  });
});

vi.mock("../src/components/Layout.js", async () => ({
  Layout: (await import("react-router-dom")).Outlet,
}));
vi.mock("../src/pages/PlaygroundPage.js", () => ({ PlaygroundPage: StatefulPage }));
vi.mock("../src/pages/DocsPage.js", () => ({ DocsPage: StatefulPage }));
vi.mock("../src/pages/HomePage.js", () => ({ HomePage: StatefulPage }));

let current: ReturnType<typeof useStudio>;
let location: ReturnType<typeof useLocation>;
let navigate: ReturnType<typeof useNavigate>;
let documentName: string;
let edit: (value: string) => void;
function StatefulPage() {
  current = useStudio();
  navigate = useNavigate();
  location = useLocation();
  [documentName, edit] = useState("demo");
  return null;
}

// Only the Suspense fallback needs a host node. Use real React reconciliation
// and MemoryRouter navigation without requiring a browser DOM dependency.
function createTestRoot() {
  const doc = Object.assign(new EventTarget(), {
    createElement: () => ({ setAttribute() {}, style: {} }),
  });
  const host = Object.assign(new EventTarget(), {
    nodeType: 1,
    tagName: "DIV",
    ownerDocument: doc,
    appendChild() {},
    removeChild() {},
  });
  vi.stubGlobal("window", { document: doc, HTMLIFrameElement: class {} });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  return createRoot(host as unknown as HTMLElement);
}

describe("localized routes", () => {
  it("normalizes paths without changing query strings or fragments", () => {
    expect(getLocaleFromPath("/EN/missing")).toBe("en");
    expect(stripLocalePrefix("/en/Docs/")).toBe("/docs");
    expect(stripLocalePrefix("/Playground")).toBe("/playground");
    expect(buildLocalizedPath("/zh-CN/Compare?next=/Docs?part=2#Contact", "en")).toBe(
      "/en/compare?next=/Docs?part=2#Contact",
    );
    expect(buildLocalizedPath("/en/#top", "zh")).toBe("/#top");
  });

  it.each(["playground", "docs"])("preserves state across %s locale transitions", async (path) => {
    const root = createTestRoot();
    const suffix = "?next=/Docs?part=2#Contact";
    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: [`/${path}?lang=en&next=/Docs?part=2#Contact`] },
          createElement(StudioProvider, null, createElement(StudioRoutes)),
        ),
      );
    });
    expect(location.pathname + location.search + location.hash).toBe(`/en/${path}${suffix}`);
    await act(async () => edit("edited.pdf"));
    for (const prefix of ["", "/en", "/zh-CN"]) {
      await act(async () => navigate(`${prefix}/${path}${suffix}`));
      expect(current.locale).toBe(prefix === "/en" ? "en" : "zh");
      expect(documentName).toBe("edited.pdf");
    }
    await act(async () => current.toggleLocale());
    expect(location.pathname + location.search + location.hash).toBe(`/en/${path}${suffix}`);
    expect(documentName).toBe("edited.pdf");
    await act(async () => navigate("/en/missing?foo=1#bar"));
    expect(location.pathname + location.search + location.hash).toBe("/en/?foo=1#bar");
    await act(async () => navigate("/zh-CN/missing?lang=en&foo=%2f#bar"));
    expect(location.pathname + location.search + location.hash).toBe("/en/?foo=%2f#bar");
    await act(async () => root.unmount());
  });

  it("auto-detects browser locale while exempting crawlers, explicit paths, and saved preferences", () => {
    expect(isExplicitLocalePath("/en/docs")).toBe(true);
    expect(isExplicitLocalePath("/zh-CN/")).toBe(true);
    expect(isExplicitLocalePath("/playground")).toBe(false);

    expect(isSearchCrawler("Mozilla/5.0 (compatible; Googlebot/2.1)")).toBe(true);
    expect(isSearchCrawler("Mozilla/5.0 (compatible; Baiduspider/2.0)")).toBe(true);
    expect(isSearchCrawler("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe(false);

    expect(detectPreferredLocale({ languages: ["zh-CN", "en-US"] })).toBe("zh");
    expect(detectPreferredLocale({ languages: ["zh-TW"] })).toBe("zh");
    expect(detectPreferredLocale({ languages: ["en-US", "zh-CN"] })).toBe("en");
    expect(detectPreferredLocale({ language: "ja-JP" })).toBe("en");
    expect(
      detectPreferredLocale({
        languages: ["en-US"],
        userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)",
      }),
    ).toBeNull();

    // First visit to `/` with English browser -> redirect to `/en/`
    expect(
      resolveInitialAutoRedirectLocale({
        pathname: "/",
        search: "",
        storedLocale: null,
        navigatorLike: { languages: ["en-US"], userAgent: "Mozilla/5.0" },
      }),
    ).toBe("en");

    // First visit to `/` with Chinese browser -> stay on `/`
    expect(
      resolveInitialAutoRedirectLocale({
        pathname: "/",
        search: "",
        storedLocale: null,
        navigatorLike: { languages: ["zh-CN"], userAgent: "Mozilla/5.0" },
      }),
    ).toBeNull();

    // Explicit `/zh-CN/` link opened in an English browser -> stay Chinese
    expect(
      resolveInitialAutoRedirectLocale({
        pathname: "/zh-CN/playground",
        search: "",
        storedLocale: null,
        navigatorLike: { languages: ["en-US"], userAgent: "Mozilla/5.0" },
      }),
    ).toBeNull();

    // Saved manual preference overrides browser language
    expect(
      resolveInitialAutoRedirectLocale({
        pathname: "/",
        search: "",
        storedLocale: "zh",
        navigatorLike: { languages: ["en-US"], userAgent: "Mozilla/5.0" },
      }),
    ).toBeNull();
    expect(
      resolveInitialAutoRedirectLocale({
        pathname: "/docs",
        search: "",
        storedLocale: "en",
        navigatorLike: { languages: ["zh-CN"], userAgent: "Mozilla/5.0" },
      }),
    ).toBe("en");
  });

  it("redirects non-Chinese first-time visitors on unprefixed routes to /en/* preserving query and hash", async () => {
    const root = createTestRoot();
    vi.stubGlobal("navigator", {
      languages: ["en-US", "en"],
      language: "en-US",
      userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
    });

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ["/playground?sample=math-2col#canvas"] },
          createElement(StudioProvider, null, createElement(StudioRoutes)),
        ),
      );
    });
    expect(location.pathname + location.search + location.hash).toBe(
      "/en/playground?sample=math-2col#canvas",
    );
    expect(current.locale).toBe("en");
    await act(async () => root.unmount());
  });

  it("redirects unknown routes according to saved preference, browser language, and explicit prefix", async () => {
    expect(
      resolveUnknownRouteLocale({
        pathname: "/nonexistent",
        search: "",
        storedLocale: "en",
        navigatorLike: { languages: ["zh-CN"], userAgent: "Mozilla/5.0" },
      }),
    ).toBe("en");
    expect(
      resolveUnknownRouteLocale({
        pathname: "/nonexistent",
        search: "",
        storedLocale: "zh",
        navigatorLike: { languages: ["en-US"], userAgent: "Mozilla/5.0" },
      }),
    ).toBe("zh");
    expect(
      resolveUnknownRouteLocale({
        pathname: "/nonexistent",
        search: "",
        storedLocale: null,
        navigatorLike: { languages: ["en-US"], userAgent: "Mozilla/5.0" },
      }),
    ).toBe("en");
    expect(
      resolveUnknownRouteLocale({
        pathname: "/nonexistent",
        search: "",
        storedLocale: null,
        navigatorLike: { languages: ["zh-CN"], userAgent: "Mozilla/5.0" },
      }),
    ).toBe("zh");
    expect(
      resolveUnknownRouteLocale({
        pathname: "/nonexistent",
        search: "",
        storedLocale: "en",
        navigatorLike: {
          languages: ["en-US"],
          userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)",
        },
      }),
    ).toBe("zh");

    // End-to-end UnknownRoute redirect with stored EN preference
    const rootEn = createTestRoot();
    vi.stubGlobal("window", {
      ...window,
      localStorage: { getItem: (k: string) => (k === "examslice_locale" ? "en" : null) },
    });
    vi.stubGlobal("navigator", {
      languages: ["zh-CN"],
      language: "zh-CN",
      userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
    });
    await act(async () => {
      rootEn.render(
        createElement(
          MemoryRouter,
          { initialEntries: ["/nonexistent?ref=1#top"] },
          createElement(StudioProvider, null, createElement(StudioRoutes)),
        ),
      );
    });
    expect(location.pathname + location.search + location.hash).toBe("/en/?ref=1#top");
    expect(current.locale).toBe("en");
    await act(async () => rootEn.unmount());

    // End-to-end UnknownRoute redirect with stored ZH preference even on EN browser
    const rootZh = createTestRoot();
    vi.stubGlobal("window", {
      ...window,
      localStorage: { getItem: (k: string) => (k === "examslice_locale" ? "zh" : null) },
    });
    vi.stubGlobal("navigator", {
      languages: ["en-US"],
      language: "en-US",
      userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
    });
    await act(async () => {
      rootZh.render(
        createElement(
          MemoryRouter,
          { initialEntries: ["/nonexistent"] },
          createElement(StudioProvider, null, createElement(StudioRoutes)),
        ),
      );
    });
    expect(location.pathname).toBe("/");
    expect(current.locale).toBe("zh");
    await act(async () => rootZh.unmount());
  });
});

const getDocument = vi.hoisted(() => vi.fn());
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({ GlobalWorkerOptions: {}, getDocument }));

describe("PDF lifetime", () => {
  const file = new File(["PDF"], "exam.pdf");
  it("aborts a pending loading task without waiting for it to settle", async () => {
    const controller = new AbortController();
    const destroy = vi.fn();
    getDocument.mockImplementationOnce(() => {
      queueMicrotask(() => controller.abort());
      return { promise: new Promise(() => {}), destroy };
    });
    await expect(renderPdfFileToPages(file, { signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("destroys a failed loading task", async () => {
    const destroy = vi.fn();
    getDocument.mockReturnValue({ promise: Promise.reject(new Error("invalid")), destroy });
    await expect(renderPdfFileToPages(file)).rejects.toThrow("invalid");
    expect(destroy).toHaveBeenCalledOnce();
  });

  it.each(["success", "failure", "abort"])("releases page and canvas on %s", async (scenario) => {
    const controller = new AbortController();
    const cancel = vi.fn();
    const destroy = vi.fn();
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ fillRect() {}, getImageData() {} }),
      toDataURL: () => "data:image/jpeg,",
    };
    vi.stubGlobal("document", { createElement: () => canvas });
    const page = {
      getViewport: () => ({ width: 10, height: 10 }),
      cleanup: vi.fn(),
      render: () => {
        if (scenario === "abort") queueMicrotask(() => controller.abort());
        return {
          promise:
            scenario === "failure"
              ? Promise.reject(new Error("render"))
              : scenario === "abort"
                ? new Promise(() => {})
                : Promise.resolve(),
          cancel,
        };
      },
    };
    getDocument.mockReturnValue({
      promise: Promise.resolve({ numPages: 31, getPage: async () => page }),
      destroy,
    });
    const job = renderPdfFileToPages(file, { signal: controller.signal });
    if (scenario === "success") {
      const result = await job;
      expect(result.totalPdfPages).toBe(31);
      expect(result.pages).toHaveLength(30);
    } else {
      await expect(job).rejects.toThrow();
    }
    if (scenario === "abort") expect(cancel).toHaveBeenCalledOnce();
    expect(page.cleanup).toHaveBeenCalledTimes(scenario === "success" ? 30 : 1);
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
    expect(destroy).toHaveBeenCalledOnce();
  });
});

it("reuses source pixels, caches previews, and releases detached output canvases", async () => {
  const putImageData = vi.fn();
  const toDataURL = vi.fn(() => "data:image/jpeg,preview");
  const created: Array<{ width: number; height: number }> = [];
  vi.stubGlobal("document", {
    createElement: (tag: string) => {
      if (tag === "a") return { href: "", download: "", click: vi.fn() };
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({ putImageData, fillRect() {}, drawImage() {} }),
        toDataURL,
        toBlob: (cb: (blob: Blob | null) => void) => cb(new Blob(["png"], { type: "image/png" })),
      };
      created.push(canvas);
      return canvas;
    },
  });
  vi.stubGlobal("URL", {
    createObjectURL: vi.fn(() => "blob:crop"),
    revokeObjectURL: vi.fn(),
  });
  const page = { width: 100, height: 100 } as ImageData;
  buildCropPreviewDataUrl(page, [[1, 2, 30, 40]]);
  buildCropPreviewDataUrl(page, [[1, 2, 30, 40]]);
  buildCropPreviewDataUrl(page, [[1, 2, 31, 40]]);
  buildCropPreviewDataUrl(page, [[1, 2, 31, 40]], 240);
  expect(putImageData).toHaveBeenCalledOnce();
  expect(toDataURL).toHaveBeenCalledTimes(3);
  buildCropPreviewDataUrl({ ...page }, [[1, 2, 30, 40]]);
  expect(putImageData).toHaveBeenCalledTimes(2);
  expect(toDataURL).toHaveBeenCalledTimes(4);
  await exportQuestionCropPng(page, [[1, 2, 30, 40]], "q1.png");
  // Index 0 is the shared source canvas; all detached output canvases must be zeroed.
  expect(created.length).toBeGreaterThan(1);
  for (const out of created.slice(1)) {
    expect([out.width, out.height]).toEqual([0, 0]);
  }
});

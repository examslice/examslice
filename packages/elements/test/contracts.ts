import {
  DEFAULT_MODEL_MANIFEST,
  ExamSliceRuntime,
  type ImageSliceRunOptions,
  isValidBbox,
  MemoryModelCache,
  type PageSliceResult,
  type QuestionNode,
  type WebGpuRuntimeConfig,
} from "examslice";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clampResizedBbox,
  type decodeImageToRgba,
  type ExamSliceRuntimeLike,
  type RuntimeFactory,
  safeDimension,
} from "../src/internal.js";
import { binding, type SlicerActions, type SlicerSnapshot } from "../src/slicer.js";

export const pixels = { width: 1, height: 1, data: new Uint8ClampedArray(4) };
const page = { imageWidth: 100, imageHeight: 100, blocks: [] };
export function sample(id = "A"): QuestionNode {
  return {
    id,
    label: id,
    nodeType: "question",
    text: "",
    bboxes: [
      [10, 10, 40, 40],
      [50, 10, 80, 40],
    ],
    figureBboxes: [],
    blockIds: [],
    sharedRefIds: [],
    children: [],
  };
}
export function result(): PageSliceResult {
  return {
    ...page,
    schemaVersion: "0.1.0",
    backendUsed: "wasm",
    nodes: [sample(), sample("B")],
    atomicBlocks: [],
    ignoredBlockIds: [],
    stageTimings: [],
    warnings: [],
  };
}
export function runtime(overrides: Partial<ExamSliceRuntimeLike> = {}): ExamSliceRuntimeLike {
  return {
    probeCapability: async () => ({
      webgpuSupported: false,
      recommendedBackend: "wasm",
      adapterName: null,
      reason: "test",
    }),
    initModels: async () => "wasm",
    sliceBlocks: async () => result(),
    sliceImage: async (_, opts) => {
      opts?.onProgress?.({ stage: "done", message: "done" });
      return result();
    },
    dispose: vi.fn(async () => {}),
    ...overrides,
  };
}
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { resolve, reject, promise };
}
interface Harness {
  api: SlicerActions;
  snapshot: () => SlicerSnapshot;
  update: (change: () => void | Promise<void>) => Promise<void>;
  close: () => Promise<void>;
  configure: (config: WebGpuRuntimeConfig) => Promise<void>;
}
type Mount = (factory: RuntimeFactory, config?: WebGpuRuntimeConfig) => Promise<Harness>;
const aborted = { name: "AbortError" };
export function lifecycle(mount: Mount, terminal: boolean) {
  describe("shared lifecycle", () => {
    let owner: Harness | undefined;
    async function setup(factory: RuntimeFactory, config?: WebGpuRuntimeConfig) {
      owner = await mount(factory, config);
      return owner;
    }
    afterEach(async () => {
      await owner?.close();
      owner = undefined;
    });
    it("retires transports and pending dispatches on tenant, VLM and mode changes", async () => {
      const transport = vi.fn();
      const factory = vi.fn((cfg: WebGpuRuntimeConfig) =>
        runtime({
          sliceImage: async () => {
            if (cfg.mode === "pro" || cfg.vlm) transport();
            return result();
          },
        }),
      );
      const { api, configure, update, snapshot } = await setup(factory, {
        mode: "pro",
        pro: { apiKey: "a" },
      });
      await update(async () => {
        await api.init();
      });
      await configure({ pro: { apiKey: "a" }, mode: "pro" });
      await update(async () => {
        await api.init();
      });
      expect(factory).toHaveBeenCalledTimes(1);
      await configure({ mode: "pro", pro: { apiKey: "b" } });
      expect(snapshot()).toMatchObject({ status: "idle", backend: null });
      await update(async () => {
        await api.init();
      });
      expect(factory).toHaveBeenCalledTimes(2);
      let pending!: Promise<unknown>;
      await update(() => {
        pending = api.slice(pendingImage()).catch((error) => error);
      });
      await configure({ mode: "local", vlm: { baseUrl: "https://mock.invalid", model: "model" } });
      await update(async () => {
        await api.init();
      });
      await configure({ mode: "local" });
      await update(async () => {
        await api.slice(pixels);
      });
      await configure({ mode: "local" });
      await update(async () => {
        await api.slice(pixels);
      });
      expect(await pending).toMatchObject(aborted);
      expect(factory).toHaveBeenCalledTimes(4);
      expect(transport).not.toHaveBeenCalled();
      for (const entry of factory.mock.results.slice(0, 3))
        expect(entry.value.dispose).toHaveBeenCalledTimes(1);
    });

    it("retries a cancelled real runtime download immediately and finishes local slicing", async () => {
      const started = deferred<void>();
      const gate = deferred<void>();
      const config: WebGpuRuntimeConfig = {
        preferredBackend: "wasm",
        cache: new MemoryModelCache(),
        verifySha256: false,
        manifest: {
          ...DEFAULT_MODEL_MANIFEST,
          artifacts: DEFAULT_MODEL_MANIFEST.artifacts.filter(
            (item) => !item.id.startsWith("grouper"),
          ),
        },
        fetchFn: async () => {
          started.resolve();
          await gate.promise;
          return new Response("A");
        },
      };
      const { api, update, snapshot } = await setup((cfg) => {
        const rt = new ExamSliceRuntime(cfg);
        // Exercise real admission, model loading, retry and slicing without ONNX binaries.
        Object.defineProperty(rt, "createOrtSession", {
          value: async () => ({
            backend: "wasm",
            session: {
              run: async () => ({ fetch_name_0: { data: new Float32Array(0) } }),
              release: async () => {},
            },
          }),
        });
        return rt;
      }, config);
      await update(async () => {
        const first = expect(api.init()).rejects.toMatchObject(aborted);
        await started.promise;
        const second = api.slice(pixels, { enableOcr: false });
        gate.resolve();
        await first;
        await expect(second).resolves.toMatchObject({ backendUsed: "wasm" });
      });
      expect(snapshot()).toMatchObject({ isLoading: false, status: "ready" });
    });

    it("aborts an external signal even if the adapter ignores it", async () => {
      const source = new AbortController();
      const { api, update, snapshot } = await setup(() =>
        runtime({ sliceBlocks: () => new Promise(() => {}) }),
      );
      await update(async () => {
        const pending = api.sliceBlocks(page, { signal: source.signal });
        source.abort();
        await expect(pending).rejects.toMatchObject(aborted);
      });
      expect(snapshot()).toMatchObject({ isLoading: false, status: "idle" });
    });

    it("isolates a real Pro runtime from subsequent local operations and surfaces a timeout", async () => {
      const fetchFn = vi.fn<typeof fetch>(() => new Promise(() => {}));
      const { api, update, configure, snapshot } = await setup((cfg) => new ExamSliceRuntime(cfg), {
        mode: "pro",
        pro: { apiKey: "dummy", endpointUrl: "https://mock.invalid", timeoutMs: 10 },
        fetchFn,
      });
      await update(async () => {
        await api.init();
        await expect(
          api.slice(pixels, { imageDataUrl: "data:image/png;base64,AAAA" }),
        ).rejects.toMatchObject({ name: "TimeoutError" });
      });
      expect(snapshot()).toMatchObject({ isLoading: false, status: "error" });
      expect(fetchFn).toHaveBeenCalledTimes(1);
      fetchFn.mockClear();
      const localFetch = vi.fn<typeof fetch>(async () => new Response("missing", { status: 404 }));
      await configure({
        mode: "local",
        preferredBackend: "wasm",
        fetchFn: localFetch,
        cache: new MemoryModelCache(),
      });
      await update(async () => {
        await expect(
          api.slice(pixels, { imageDataUrl: "data:image/png;base64,AAAA" }),
        ).rejects.toThrow(/404/);
      });
      expect(localFetch).toHaveBeenCalled();
      expect(fetchFn).not.toHaveBeenCalled();
    });

    const kinds = ["init", "image", "blocks"] as const;
    for (const first of kinds)
      it.each(kinds)(
        `supersedes ${first} with %s and ignores a late completion`,
        async (second) => {
          const gate = deferred<void>();
          const started = deferred<void>();
          const signals: AbortSignal[] = [];
          const admit = async (signal?: AbortSignal) => {
            signals.push(signal!);
            if (signals.length === 1) {
              started.resolve();
              await gate.promise;
            }
          };
          const { api, update, snapshot } = await setup(() =>
            runtime({
              initModels: async (opts) => {
                await admit(opts?.signal);
                return "wasm";
              },
              sliceBlocks: async (_, opts) => {
                await admit(opts?.signal);
                return result();
              },
              sliceImage: async (_, opts) => {
                await admit(opts?.signal);
                return result();
              },
            }),
          );
          const calls = {
            init: () => api.init(),
            image: () => api.slice(pixels),
            blocks: () => api.sliceBlocks(page),
          };
          await update(async () => {
            const pending = expect(calls[first]()).rejects.toMatchObject(aborted);
            await started.promise;
            const next = calls[second]();
            expect(signals[0]?.aborted).toBe(true);
            await pending;
            await next;
            expect(signals[1]?.aborted).toBe(false);
            gate.resolve();
          });
          expect(snapshot()).toMatchObject({
            status: "ready",
            isLoading: false,
            pageWidth: second === "init" ? 0 : 100,
          });
        },
      );

    it("changes runtimes when cache or transport identities change", async () => {
      const factory = vi.fn(() => runtime());
      const cache = new MemoryModelCache();
      const fetchFn = vi.fn<typeof fetch>();
      const { api, configure, update } = await setup(factory, { cache, fetchFn });
      await update(async () => {
        await api.init();
      });
      for (const config of [
        { fetchFn, cache },
        { fetchFn: vi.fn<typeof fetch>(), cache },
        { fetchFn, cache: new MemoryModelCache() },
      ]) {
        await configure(config);
        await update(async () => {
          await api.init();
        });
      }
      expect(factory).toHaveBeenCalledTimes(3);
    });

    it("pre-aborted and runtime AbortErrors always end loading", async () => {
      const controller = new AbortController();
      controller.abort();
      const { api, update, snapshot, configure } = await setup(
        () =>
          runtime({
            sliceImage: async () => {
              throw new DOMException("timeout", "AbortError");
            },
          }),
        { signal: controller.signal },
      );
      await update(async () => {
        await expect(api.init()).rejects.toMatchObject(aborted);
      });
      expect(snapshot().isLoading).toBe(false);
      await configure({});
      await update(async () => {
        await expect(api.slice(pixels)).rejects.toMatchObject(aborted);
      });
      expect(snapshot().isLoading).toBe(false);
    });

    it.each(["cancel", "reset", "dispose", "config"] as const)(
      "aborts pending inference and suppresses late progress on %s",
      async (action) => {
        let saved!: ImageSliceRunOptions;
        const gate = deferred<PageSliceResult>();
        const cb = vi.fn();
        const { api, update, snapshot, configure } = await setup(() =>
          runtime({
            sliceImage: (_, options) => {
              saved = options!;
              return gate.promise;
            },
          }),
        );
        let pending!: Promise<unknown>;
        await update(() => {
          pending = api.slice(pixels, { onProgress: cb }).catch((e) => e);
        });
        if (action === "config") await configure({ mode: "local", modelBaseUrl: "/other" });
        else await update(api[action]);
        expect(saved.signal?.aborted).toBe(true);
        saved.onProgress?.({ stage: "done", message: "late" });
        gate.reject(new Error("stale"));
        expect(await pending).toMatchObject(aborted);
        expect(cb).not.toHaveBeenCalled();
        expect(snapshot()).toMatchObject({
          result: null,
          nodes: [],
          isLoading: false,
          pageWidth: 0,
          pageHeight: 0,
          progress: null,
          error: null,
        });
      },
    );

    it("aborts image listeners when blocks take over and revokes block publication on reset", async () => {
      const gate = deferred<PageSliceResult>();
      let signal: AbortSignal | undefined;
      const { api, update, snapshot } = await setup(() =>
        runtime({
          sliceBlocks: (_, opts) => {
            signal = opts?.signal;
            return gate.promise;
          },
        }),
      );
      const image = pendingImage();
      const remove = vi.spyOn(image, "removeEventListener");
      await update(async () => {
        const old = expect(api.slice(image)).rejects.toMatchObject(aborted);
        const next = expect(api.sliceBlocks(page)).rejects.toMatchObject(aborted);
        await old;
        expect(remove).toHaveBeenCalledWith("load", expect.any(Function));
        expect(signal?.aborted).toBe(false);
        api.reset();
        expect(signal?.aborted).toBe(true);
        gate.resolve(result());
        await next;
      });
      expect(snapshot()).toMatchObject({
        result: null,
        nodes: [],
        status: "idle",
        pageWidth: 0,
        pageHeight: 0,
      });
    });

    it("prevents pending init from resurrecting readiness", async () => {
      const gate = deferred<"wasm">();
      let signal: AbortSignal | undefined;
      const { api, update, snapshot } = await setup(() =>
        runtime({
          initModels: (opts) => {
            signal = opts?.signal;
            return gate.promise;
          },
        }),
      );
      await update(async () => {
        const pending = expect(api.init()).rejects.toMatchObject(aborted);
        await Promise.resolve();
        api.reset();
        expect(signal?.aborted).toBe(true);
        gate.resolve("wasm");
        await pending;
      });
      expect(snapshot()).toMatchObject({ status: "idle", isLoading: false, backend: null });
    });

    it.each([false, true])(
      "detaches before disposal and preserves the next runtime (reject=%s)",
      async (reject) => {
        const gate = deferred<void>();
        const factory = vi
          .fn(() => runtime())
          .mockReturnValueOnce(runtime({ dispose: () => gate.promise }));
        const { api, update, snapshot } = await setup(factory);
        await update(async () => {
          await api.init();
        });
        let draining!: Promise<void>;
        await update(() => {
          draining = api.dispose();
        });
        expect(snapshot()).toMatchObject({
          status: "idle",
          progress: null,
          error: null,
          backend: null,
          capability: null,
        });
        await update(async () => {
          await api.sliceBlocks(page);
        });
        if (reject) {
          gate.reject(new Error("cleanup"));
          await expect(draining).rejects.toThrow("cleanup");
        } else {
          gate.resolve();
          await draining;
        }
        expect(snapshot()).toMatchObject({ status: "ready", backend: "wasm", pageWidth: 100 });
        await update(api.reset);
        expect(snapshot().status).toBe("idle");
      },
    );

    it("clears image progress on blocks and keeps initialized readiness on reset", async () => {
      const { api, update, snapshot } = await setup(() => runtime());
      await update(async () => {
        await api.slice(pixels);
      });
      expect(snapshot().progress?.stage).toBe("done");
      await update(async () => {
        await api.sliceBlocks(page);
      });
      expect(snapshot().progress).toBeNull();
      await update(api.reset);
      expect(snapshot().status).toBe("ready");
    });

    it("publishes synchronous factory errors and clears them on cancel and dispose", async () => {
      const failure = new Error("factory");
      const { api, update, snapshot } = await setup(() => {
        throw failure;
      });
      for (const clear of [api.cancel, api.dispose]) {
        await update(async () => {
          await expect(api.init()).rejects.toBe(failure);
        });
        expect(snapshot()).toMatchObject({ status: "error", error: failure, isLoading: false });
        await update(clear);
        expect(snapshot().error).toBeNull();
      }
    });

    if (terminal)
      it("consumes automatic cleanup rejection and rejects all retained entry points", async () => {
        const dispose = vi.fn(async () => {
          throw new Error("automatic cleanup");
        });
        const factory = vi.fn(() => runtime({ dispose }));
        const { api, update, close } = await setup(factory);
        await update(async () => {
          await api.init();
        });
        await close();
        owner = undefined;
        await expect(api.init()).rejects.toThrow(/disposed/);
        await expect(api.slice(pixels)).rejects.toThrow(/disposed/);
        await expect(api.sliceBlocks(page)).rejects.toThrow(/disposed/);
        expect(factory).toHaveBeenCalledTimes(1);
        expect(dispose).toHaveBeenCalledTimes(1);
      });

    it("preserves invalid edits and publishes every valid edit with its result", async () => {
      const { api, update, snapshot } = await setup(() => runtime());
      await update(async () => {
        await api.sliceBlocks(page);
      });
      const original = snapshot().nodes;
      await update(() => {
        for (const index of [-1, 0.1, 2])
          expect(api.updateNodeBox("A", [5, 5, 20, 20], index)).toBe(false);
        expect(api.addManualNode([10, 10, NaN, 40])).toBe(false);
        expect(api.addManualNode([110, 110, 115, 120])).toBe(false);
        expect(api.mergeNodes(["A", "missing"])).toBe(false);
      });
      expect(snapshot().nodes).toBe(original);
      for (const edit of [
        () => api.updateNodeBox("A", [50, 20, 85, 50], 1),
        () => api.mergeNodes(["A", "B"]),
        () => api.addManualNode([1, 1, 20, 20]),
        () => api.deleteNodes(["A"]),
        () => api.setNodes([sample()]),
      ]) {
        await update(() => {
          expect(edit()).toBe(true);
        });
        expect(snapshot().result?.nodes).toBe(snapshot().nodes);
      }
      const nodes = [sample()];
      await update(() => {
        api.reset();
        expect(api.setNodes(nodes, { width: 0, height: 100 })).toBe(false);
        expect(api.setNodes(nodes, { width: 300, height: 200 })).toBe(true);
      });
      nodes[0]!.bboxes.length = 0;
      nodes.length = 0;
      expect(snapshot().nodes[0]?.bboxes).toHaveLength(2);
      await update(() => {
        expect(api.updateNodeBox("A", [1, 1, 240, 160])).toBe(true);
      });
      expect(snapshot().nodes[0]?.bboxes[0]).toEqual([1, 1, 240, 160]);
    });

    it("returns false on no-op deleteNode/deleteNodes and rejects invalid bboxes in setNodes", async () => {
      const { api, update, snapshot } = await setup(() => runtime());
      await update(() => {
        expect(api.deleteNode("MISSING")).toBe(false);
        expect(api.deleteNodes([])).toBe(false);
        expect(api.deleteNodes(["MISSING"])).toBe(false);
      });

      const badNanNode: QuestionNode = {
        ...sample("BAD_NAN"),
        bboxes: [[10, 10, Number.NaN, 40]],
      };
      const badInvertedNode: QuestionNode = {
        ...sample("BAD_INV"),
        bboxes: [[50, 50, 10, 10]],
      };
      const badChildNode: QuestionNode = {
        ...sample("PARENT"),
        children: [badNanNode],
      };
      const badFigureNode: QuestionNode = {
        ...sample("BAD_FIG"),
        figureBboxes: [[20, 20, 10, 10]],
      };

      await update(() => {
        expect(api.setNodes([badNanNode])).toBe(false);
        expect(api.setNodes([badInvertedNode])).toBe(false);
        expect(api.setNodes([badChildNode])).toBe(false);
        expect(api.setNodes([badFigureNode])).toBe(false);
      });
      expect(snapshot().nodes).toEqual([]);

      await update(async () => {
        await api.sliceBlocks(page);
      });
      const before = snapshot().nodes;
      await update(() => {
        expect(api.deleteNode("DOES_NOT_EXIST")).toBe(false);
        expect(api.deleteNodes([])).toBe(false);
        expect(api.deleteNodes(["DOES_NOT_EXIST"])).toBe(false);
        expect(api.setNodes([badNanNode])).toBe(false);
      });
      expect(snapshot().nodes).toBe(before);

      await update(() => {
        expect(api.deleteNodes(["A", "DOES_NOT_EXIST"])).toBe(true);
      });
      expect(snapshot().nodes.map((n) => n.id)).toEqual(["B"]);
    });

    it("handles null config and strips non-finite numeric options in binding()", () => {
      const fromNull = binding(null as unknown as WebGpuRuntimeConfig);
      expect(fromNull.signature).toBe("{}");

      const fromNonFinite = binding({
        mode: "pro",
        pro: {
          apiKey: "k",
          timeoutMs: Number.NaN,
        },
        vlm: {
          baseUrl: "https://example.invalid",
          model: "m",
          timeoutMs: Number.POSITIVE_INFINITY,
        },
      });
      expect(fromNonFinite.config.pro?.timeoutMs).toBeUndefined();
      expect("timeoutMs" in (fromNonFinite.config.pro ?? {})).toBe(false);
      expect(fromNonFinite.config.vlm?.timeoutMs).toBeUndefined();
      expect("timeoutMs" in (fromNonFinite.config.vlm ?? {})).toBe(false);
    });
  });
}

function pendingImage() {
  const img = document.createElement("img");
  Object.defineProperties(img, {
    complete: { value: false },
    src: { value: "initial", writable: true },
    naturalWidth: { value: 1 },
    naturalHeight: { value: 1 },
  });
  return img;
}

export function decoder(decode: typeof decodeImageToRgba) {
  describe("shared decoder", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER, Infinity])(
      "rejects invalid width %s",
      async (width) => {
        await expect(decode({ ...pixels, width })).rejects.toThrow(/dimension/);
      },
    );
    it("rejects short, detached and float16 data and accepts foreign typed arrays", async () => {
      await expect(decode({ ...pixels, height: 2 })).rejects.toThrow(/short/);
      const data = new Uint8ClampedArray(4);
      structuredClone(data.buffer, { transfer: [data.buffer] });
      await expect(decode({ ...pixels, data })).rejects.toThrow(/Detached/);
      await expect(
        decode({
          ...pixels,
          data: new Uint16Array(4),
          pixelFormat: "rgba-float16",
        } as unknown as ImageData),
      ).rejects.toThrow(TypeError);
      const vm = await import("node:vm");
      const image = vm.runInNewContext("({width:1,height:1,data:new Uint8ClampedArray(4)})");
      expect(image.data instanceof Uint8ClampedArray).toBe(false);
      expect((await decode(image)).data).toBe(image.data);
    });
    it("forces lazy loading and rejects a changed source", async () => {
      const img = pendingImage();
      img.loading = "lazy";
      const pending = decode(img);
      expect(img.loading).toBe("eager");
      img.src = "replacement";
      img.dispatchEvent(new Event("load"));
      await expect(pending).rejects.toThrow(/changed/);
    });
    it("checks abort after load before reading pixels", async () => {
      const img = pendingImage();
      const controller = new AbortController();
      const pending = decode(img, controller.signal);
      img.dispatchEvent(new Event("load"));
      controller.abort();
      await expect(pending).rejects.toMatchObject(aborted);
    });
    it("rejects before bitmap completion and closes a late bitmap exactly once", async () => {
      const gate = deferred<ImageBitmap>();
      const close = vi.fn();
      vi.stubGlobal("createImageBitmap", () => gate.promise);
      const controller = new AbortController();
      const pending = decode(new Blob(), controller.signal);
      controller.abort();
      await expect(pending).rejects.toMatchObject(aborted);
      gate.resolve({ close } as unknown as ImageBitmap);
      await gate.promise;
      expect(close).toHaveBeenCalledTimes(1);
    });
    it("copies a non-2D canvas into a readable surface", async () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      vi.spyOn(canvas, "getContext").mockReturnValue(null);
      const drawImage = vi.fn();
      vi.stubGlobal(
        "OffscreenCanvas",
        class {
          getContext() {
            return { drawImage, getImageData: () => pixels };
          }
        },
      );
      expect(await decode(canvas)).toEqual(pixels);
      expect(drawImage).toHaveBeenCalledWith(canvas, 0, 0);
    });

    it("accepts cross-realm canvas, image, ImageBitmap, and Blob objects", async () => {
      const drawImage = vi.fn();
      vi.stubGlobal(
        "OffscreenCanvas",
        class {
          getContext() {
            return { drawImage, getImageData: () => pixels };
          }
        },
      );

      // Cross-realm canvas (not instanceof HTMLCanvasElement)
      const foreignCanvas = {
        [Symbol.toStringTag]: "HTMLCanvasElement",
        tagName: "CANVAS",
        width: 1,
        height: 1,
        getContext: () => ({ getImageData: () => pixels }),
      };
      expect(foreignCanvas instanceof HTMLCanvasElement).toBe(false);
      expect(await decode(foreignCanvas as unknown as HTMLCanvasElement)).toEqual(pixels);

      // Cross-realm ImageBitmap (not instanceof ImageBitmap)
      const foreignBitmap = {
        [Symbol.toStringTag]: "ImageBitmap",
        width: 1,
        height: 1,
        close: vi.fn(),
      };
      expect(await decode(foreignBitmap as unknown as ImageBitmap)).toEqual(pixels);
      expect(drawImage).toHaveBeenCalledWith(foreignBitmap, 0, 0);

      // Cross-realm HTMLImageElement (not instanceof HTMLImageElement)
      const foreignImg = {
        [Symbol.toStringTag]: "HTMLImageElement",
        tagName: "IMG",
        src: "https://example.invalid/a.png",
        srcset: "",
        currentSrc: "https://example.invalid/a.png",
        complete: true,
        naturalWidth: 1,
        naturalHeight: 1,
      };
      expect(foreignImg instanceof HTMLImageElement).toBe(false);
      expect(await decode(foreignImg as unknown as HTMLImageElement)).toEqual(pixels);

      // Cross-realm Blob (not instanceof Blob)
      const close = vi.fn();
      const createBitmap = vi.fn(async () => ({ width: 1, height: 1, close }));
      vi.stubGlobal("createImageBitmap", createBitmap);
      const foreignBlob = {
        [Symbol.toStringTag]: "Blob",
        size: 4,
        type: "image/png",
        arrayBuffer: async () => new ArrayBuffer(4),
        slice: () => foreignBlob,
      };
      expect(foreignBlob instanceof Blob).toBe(false);
      expect(await decode(foreignBlob as unknown as Blob)).toEqual(pixels);
      expect(createBitmap).toHaveBeenCalledWith(foreignBlob);
      expect(close).toHaveBeenCalledTimes(1);
    });

    it("supports <picture> elements when <source> resolves into img.currentSrc", async () => {
      const drawImage = vi.fn();
      vi.stubGlobal(
        "OffscreenCanvas",
        class {
          getContext() {
            return { drawImage, getImageData: () => pixels };
          }
        },
      );
      const picture = document.createElement("picture");
      const source = document.createElement("source");
      source.setAttribute("srcset", "https://example.invalid/slow.png");
      const img = document.createElement("img");
      let currentSrc = "";
      Object.defineProperties(img, {
        complete: { value: false, writable: true, configurable: true },
        src: { value: "https://example.invalid/img1.png", writable: true, configurable: true },
        srcset: { value: "", writable: true, configurable: true },
        currentSrc: { get: () => currentSrc, configurable: true },
        naturalWidth: { value: 1, configurable: true },
        naturalHeight: { value: 1, configurable: true },
      });
      picture.append(source, img);

      const pending = decode(img);
      // Browser selects <source> URL into currentSrc when load completes
      currentSrc = "https://example.invalid/slow.png";
      img.dispatchEvent(new Event("load"));
      await expect(pending).resolves.toEqual(pixels);
    });

    it("falls back to Image + ObjectURL for SVG blobs and when createImageBitmap fails, revoking URL", async () => {
      const drawImage = vi.fn();
      vi.stubGlobal(
        "OffscreenCanvas",
        class {
          getContext() {
            return { drawImage, getImageData: () => pixels };
          }
        },
      );
      const createObjectURL = vi.fn(() => "blob:mock-svg");
      const revokeObjectURL = vi.fn();
      vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
      const createImageBitmapSpy = vi.fn(async () => {
        throw new DOMException("The source image could not be decoded.", "InvalidStateError");
      });
      vi.stubGlobal("createImageBitmap", createImageBitmapSpy);

      class MockImage extends EventTarget {
        src = "";
        srcset = "";
        currentSrc = "";
        complete = true;
        naturalWidth = 1;
        naturalHeight = 1;
        loading = "auto";
      }
      vi.stubGlobal("Image", MockImage);

      const svgBlob = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'], {
        type: "image/svg+xml",
      });
      expect(await decode(svgBlob)).toEqual(pixels);
      expect(createImageBitmapSpy).not.toHaveBeenCalled();
      expect(createObjectURL).toHaveBeenCalledWith(svgBlob);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-svg");

      // Untyped SVG blob where createImageBitmap fails -> falls back to Image + ObjectURL
      const untypedBlob = new Blob([
        '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
      ]);
      expect(await decode(untypedBlob)).toEqual(pixels);
      expect(createImageBitmapSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledTimes(2);

      // Respects AbortSignal during fallback and still revokes ObjectURL
      class PendingMockImage extends EventTarget {
        src = "";
        srcset = "";
        currentSrc = "";
        complete = false;
        naturalWidth = 0;
        naturalHeight = 0;
        loading = "auto";
      }
      vi.stubGlobal("Image", PendingMockImage);
      const ac = new AbortController();
      const pending = decode(svgBlob, ac.signal);
      ac.abort();
      await expect(pending).rejects.toMatchObject(aborted);
      expect(revokeObjectURL).toHaveBeenCalledTimes(3);
    });

    it("sanitizes dimensions and never emits inverted bboxes from clampResizedBbox", () => {
      expect(safeDimension(0)).toBe(1);
      expect(safeDimension(-50)).toBe(1);
      expect(safeDimension(Number.NaN)).toBe(1);
      expect(safeDimension(Number.POSITIVE_INFINITY)).toBe(1);
      expect(safeDimension(640)).toBe(640);

      for (const dim of [0, -10, Number.NaN, Number.POSITIVE_INFINITY, 1, 5]) {
        for (const corner of ["nw", "ne", "sw", "se"] as const) {
          const box = clampResizedBbox([10, 10, 50, 50], corner, 25, 25, dim, dim);
          expect(isValidBbox(box)).toBe(true);
        }
      }
    });
  });
}

interface CanvasProps {
  nodes: QuestionNode[];
  selectedIds: string[];
  editable: boolean;
  drawMode: boolean;
  imageSrc: string;
  imageWidth: number;
  imageHeight: number;
}
interface Canvas {
  svg: SVGSVGElement;
  render: (changes: Partial<CanvasProps>) => Promise<void>;
  flush: (fn: () => void) => Promise<void>;
  close: () => Promise<void>;
}

export function interactions(
  mount: (
    props: CanvasProps,
    select: (id: string, options: { multi: boolean }) => void,
    resize: (id: string, bbox: readonly number[], index: number) => void,
    add: (box: readonly number[]) => void,
  ) => Promise<Canvas>,
) {
  describe("shared pointer and keyboard contracts", () => {
    const select = vi.fn(),
      resize = vi.fn(),
      add = vi.fn();
    let canvas: Canvas;
    async function setup(drawMode = false) {
      select.mockClear();
      resize.mockClear();
      add.mockClear();
      canvas = await mount(
        {
          nodes: [sample(), { id: "B", bboxes: [] } as unknown as QuestionNode],
          imageSrc: "data:,a",
          imageWidth: 100,
          imageHeight: 100,
          selectedIds: ["A"],
          editable: true,
          drawMode,
        },
        select,
        resize,
        add,
      );
      const { svg } = canvas;
      vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
        width: 100,
        height: 100,
        left: 0,
        top: 0,
      } as DOMRect);
      svg.setPointerCapture = () => {
        throw new Error("no capture");
      };
      svg.releasePointerCapture = () => {
        throw new Error("no release");
      };
      return svg;
    }
    afterEach(async () => {
      await canvas.close();
    });
    function pointer(el: Element, type: string, x = 10, id = 1, button = 0) {
      el.dispatchEvent(
        new PointerEvent(type, {
          pointerType: "mouse",
          pointerId: id,
          button,
          bubbles: true,
          clientX: x,
          clientY: x,
        }),
      );
    }
    it("paints handles last, selects even boxless nodes by keyboard and resizes the owning fragment", async () => {
      const svg = await setup();
      expect(svg.lastElementChild?.getAttribute("data-layer")).toBe("handles");
      const handle = svg.lastElementChild!.querySelector('[data-handle="A-1-se"]')!;
      expect(handle).toBeTruthy();
      const group = svg.querySelector<SVGGElement>('[data-node-id="B"]')!;
      expect(group.getAttribute("tabindex")).toBe("0");
      expect(group.getAttribute("role")).toBe("button");
      expect(group.getAttribute("aria-label")).toBe("B");
      expect(group.getAttribute("aria-pressed")).toBe("false");
      await canvas.flush(() => {
        group.focus();
        for (const key of ["Enter", " "])
          group.dispatchEvent(
            new KeyboardEvent("keydown", { key, ctrlKey: key === " ", bubbles: true }),
          );
        pointer(handle, "pointerdown", 10, 1, 2);
        pointer(svg, "pointerup", 80);
        pointer(handle, "pointerdown");
        pointer(svg, "pointermove", 90, 2);
        pointer(svg, "pointerup", 90, 2);
        pointer(svg, "pointercancel", 90, 2);
        pointer(svg, "pointerup", 95);
      });
      expect(select.mock.calls).toEqual([
        ["B", { multi: false }],
        ["B", { multi: true }],
      ]);
      expect(resize.mock.calls).toEqual([["A", [50, 10, 95, 95], 1]]);
    });
    it("ignores right clicks, foreign contacts and lost capture, committing the release point", async () => {
      const svg = await setup(true);
      await canvas.flush(() => {
        pointer(svg, "pointerdown", 10, 1, 2);
        pointer(svg, "pointerup", 60);
        pointer(svg, "pointerdown");
        pointer(svg, "lostpointercapture");
        pointer(svg, "pointerup", 60);
        pointer(svg, "pointerdown");
        pointer(svg, "pointermove", 75, 2);
        pointer(svg, "pointerup", 75, 2);
        pointer(svg, "pointerup", 45);
        pointer(svg, "pointerdown", 80);
        pointer(svg, "pointermove", 30);
        pointer(svg, "pointerup", -5);
      });
      expect(add.mock.calls).toEqual([[[10, 10, 45, 45]], [[0, 0, 80, 80]]]);
    });
    it.each(["Escape", "editable", "drawMode", "imageSrc", "imageWidth", "nodes", "selection"])(
      "cancels a resize on %s",
      async (reason) => {
        const svg = await setup();
        const handle = svg.querySelector('[data-handle="A-0-se"]')!;
        await canvas.flush(() => {
          pointer(handle, "pointerdown");
          pointer(svg, "pointermove", 55);
        });
        if (reason === "Escape")
          await canvas.flush(() => {
            svg.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          });
        else
          await canvas.render(
            (
              {
                editable: { editable: false },
                drawMode: { drawMode: true },
                imageSrc: { imageSrc: "data:,b" },
                imageWidth: { imageWidth: 120 },
                nodes: { nodes: [] },
                selection: { selectedIds: [] },
              } as Record<string, Partial<CanvasProps>>
            )[reason]!,
          );
        await canvas.flush(() => pointer(svg, "pointerup", 60));
        expect(resize).not.toHaveBeenCalled();
      },
    );

    it("cancels an active resize when the target node bbox changes externally mid-drag", async () => {
      const svg = await setup();
      const handle = svg.querySelector('[data-handle="A-0-se"]')!;
      await canvas.flush(() => {
        pointer(handle, "pointerdown", 40);
        pointer(svg, "pointermove", 55);
      });
      await canvas.render({
        nodes: [
          {
            ...sample("A"),
            bboxes: [
              [20, 20, 60, 60],
              [50, 10, 80, 40],
            ],
          },
        ],
      });
      await canvas.flush(() => pointer(svg, "pointerup", 90));
      expect(resize).not.toHaveBeenCalled();
    });

    it("updates live preview via window pointermove fallback without pointer capture and cleans up", async () => {
      const svg = await setup();
      const handle = svg.querySelector('[data-handle="A-0-se"]')!;
      await canvas.flush(() => {
        pointer(handle, "pointerdown", 40);
        // Move pointer outside SVG by dispatching directly on window
        window.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerType: "mouse",
            pointerId: 1,
            button: 0,
            clientX: 90,
            clientY: 90,
          }),
        );
      });
      const updatedHandle = svg.querySelector('[data-handle="A-0-se"]')!;
      expect(Number(updatedHandle.getAttribute("cx"))).toBe(90);
      expect(Number(updatedHandle.getAttribute("cy"))).toBe(90);

      await canvas.flush(() => {
        window.dispatchEvent(
          new PointerEvent("pointerup", {
            pointerType: "mouse",
            pointerId: 1,
            button: 0,
            clientX: 90,
            clientY: 90,
          }),
        );
      });
      expect(resize).toHaveBeenCalledWith("A", [10, 10, 90, 90], 0);
    });

    it("sanitizes zero/NaN/Infinity dimensions in viewBox and never emits inverted bboxes", async () => {
      const svg = await setup();
      for (const badDim of [0, Number.NaN, Number.POSITIVE_INFINITY, -20]) {
        await canvas.render({ imageWidth: badDim, imageHeight: badDim });
        expect(svg.getAttribute("viewBox")).toBe("0 0 1 1");
      }
      const handle = svg.querySelector('[data-handle="A-0-se"]')!;
      await canvas.flush(() => {
        pointer(handle, "pointerdown", 40);
        pointer(svg, "pointermove", 50);
        pointer(svg, "pointerup", 50);
      });
      for (const call of resize.mock.calls) {
        expect(isValidBbox(call[1] as [number, number, number, number])).toBe(true);
      }
    });
  });
}

import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_MANIFEST,
  ExamSliceRuntime,
  MemoryModelCache,
  detectWebGpuCapability,
  isByokVlmConfigured,
  resolveArtifactUrl,
} from "../src/index.js";

describe("@examslice/webgpu", () => {
  it("falls back safely to wasm when navigator.gpu is unavailable", async () => {
    const cap = await detectWebGpuCapability();
    expect(cap.webgpuSupported).toBe(false);
    expect(cap.recommendedBackend).toBe("wasm");
  });

  it("resolves Hugging Face and ModelScope artifact URLs cleanly", () => {
    const layout = DEFAULT_MODEL_MANIFEST.artifacts[0];
    expect(layout).toBeDefined();
    if (!layout) return;
    expect(resolveArtifactUrl(layout, DEFAULT_MODEL_MANIFEST, "huggingface")).toBe(
      "https://huggingface.co/examslice/models/resolve/main/pp_doclayout_plus_l_fp16.onnx",
    );
    expect(resolveArtifactUrl(layout, DEFAULT_MODEL_MANIFEST, "modelscope")).toBe(
      "https://modelscope.cn/models/examslice/models/resolve/master/pp_doclayout_plus_l_fp16.onnx",
    );
  });

  it("stores and reads model blobs in MemoryModelCache", async () => {
    const cache = new MemoryModelCache();
    const bytes = new Uint8Array([1, 2, 3, 4]);
    await cache.set("layout", bytes);
    expect(await cache.get("layout")).toEqual(bytes);
    await cache.delete("layout");
    expect(await cache.get("layout")).toBeNull();
  });

  it("slices blocks through ExamSliceRuntime with timings", async () => {
    const runtime = new ExamSliceRuntime();
    const result = await runtime.sliceBlocks({
      imageWidth: 1000,
      imageHeight: 1400,
      blocks: [
        { id: "B1", blockType: "text", bbox: [40, 80, 900, 140], text: "1. Calculate 2 + 2.", confidence: 0.99 },
        { id: "B2", blockType: "text", bbox: [40, 180, 900, 240], text: "2. Solve x^2 = 9.", confidence: 0.99 },
      ],
    });

    expect(result.backendUsed).toBe("wasm");
    expect(result.nodes).toHaveLength(2);
    expect(result.stageTimings.map((s) => s.stage)).toEqual([
      "column_order",
      "deterministic_group",
    ]);
    expect(isByokVlmConfigured(undefined)).toBe(false);
    expect(isByokVlmConfigured({ baseUrl: "https://api.openai.com/v1", model: "gpt-4o" })).toBe(
      true,
    );
  });
});

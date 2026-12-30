import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_MANIFEST,
  ExamSliceRuntime,
  MemoryModelCache,
  ModelLoader,
  OpenAiCompatibleVlmRefiner,
  ProCloudClient,
  decodeCtcGreedy,
  decodeCtcGreedyBatch,
  decodeDocLayoutDetections,
  decodeOcrDetHeatmap,
  detectWebGpuCapability,
  isByokVlmConfigured,
  isProCloudConfigured,
  parseOcrCharacterDict,
  prepareDocLayoutTensor,
  prepareOcrDetTensor,
  prepareOcrRecBatchTensor,
  prepareOcrRecTensor,
  resolveArtifactUrl,
  type RgbaImage,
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

  it("stores and reads model blobs in MemoryModelCache and loads via custom baseUrl", async () => {
    const cache = new MemoryModelCache();
    const payload = new TextEncoder().encode("一\n二\n三\n");
    let fetchCount = 0;
    const loader = new ModelLoader({
      cache,
      baseUrl: "/models",
      verifySha256: false,
      fetchFn: async () => {
        fetchCount += 1;
        return new Response(payload, { status: 200 });
      },
    });

    const first = await loader.loadText("ocr-dict");
    const second = await loader.loadText("ocr-dict");
    expect(first).toBe("一\n二\n三\n");
    expect(second).toBe(first);
    expect(fetchCount).toBe(1);
  });

  it("prepares DocLayout and OCR tensors and decodes outputs cleanly", () => {
    const img: RgbaImage = {
      width: 120,
      height: 80,
      data: new Uint8ClampedArray(120 * 80 * 4).fill(200),
    };
    const dl = prepareDocLayoutTensor(img, 800);
    expect(dl.dims).toEqual([1, 3, 800, 800]);
    expect(dl.imageData.length).toBe(3 * 800 * 800);

    const det = prepareOcrDetTensor(img, 960);
    expect(det.dims[2] % 32).toBe(0);
    expect(det.dims[3] % 32).toBe(0);

    const rec = prepareOcrRecTensor(img);
    expect(rec.dims[2]).toBe(48);
    expect(rec.dims[3] % 8).toBe(0);

    const rawLayout = new Float32Array([
      2, 0.95, 10, 10, 100, 40, // text
      2, 0.85, 11, 11, 99, 39,  // duplicate overlapping text -> NMS drops
      1, 0.92, 10, 45, 90, 75,  // image -> figure
    ]);
    const blocks = decodeDocLayoutDetections(rawLayout, 120, 80);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.blockType).toBe("text");
    expect(blocks[1]?.blockType).toBe("figure");

    const mapW = 32;
    const mapH = 32;
    const prob = new Float32Array(mapW * mapH);
    for (let y = 10; y <= 14; y += 1) {
      for (let x = 4; x <= 20; x += 1) {
        prob[y * mapW + x] = 0.9;
      }
    }
    const detBoxes = decodeOcrDetHeatmap(prob, mapW, mapH, 4, 4, 128, 128);
    expect(detBoxes).toHaveLength(1);

    const dict = parseOcrCharacterDict("一\n二\n三\n");
    const vocab = dict.length;
    const logits = new Float32Array(4 * vocab);
    logits[0 * vocab + 1] = 0.95; // 一
    logits[1 * vocab + 1] = 0.92; // duplicate 一 -> collapsed
    logits[2 * vocab + 0] = 0.99; // blank
    logits[3 * vocab + 2] = 0.91; // 二
    const decoded = decodeCtcGreedy(logits, 4, vocab, dict);
    expect(decoded.text).toBe("一二");
    expect(decoded.confidence).toBeGreaterThan(0.9);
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

  it("packs batched OCR Rec tensors and decodes batched CTC logits", () => {
    const c1: RgbaImage = { width: 60, height: 24, data: new Uint8ClampedArray(60 * 24 * 4).fill(180) };
    const c2: RgbaImage = { width: 120, height: 24, data: new Uint8ClampedArray(120 * 24 * 4).fill(210) };
    const batch = prepareOcrRecBatchTensor([c1, c2]);
    expect(batch.dims[0]).toBe(2);
    expect(batch.dims[2]).toBe(48);
    expect(batch.dims[3] % 8).toBe(0);

    const dict = parseOcrCharacterDict("甲\n乙\n丙\n");
    const vocab = dict.length;
    const T = 3;
    const logits = new Float32Array(2 * T * vocab);
    // Sample 0: 甲丙
    logits[0 * vocab + 1] = 0.95;
    logits[1 * vocab + 0] = 0.99;
    logits[2 * vocab + 3] = 0.91;
    // Sample 1: 乙
    logits[T * vocab + 0 * vocab + 2] = 0.94;
    logits[T * vocab + 1 * vocab + 2] = 0.93;
    logits[T * vocab + 2 * vocab + 0] = 0.99;

    const decoded = decodeCtcGreedyBatch(logits, 2, T, vocab, dict);
    expect(decoded[0]?.text).toBe("甲丙");
    expect(decoded[1]?.text).toBe("乙");
  });

  it("refines question grouping with OpenAiCompatibleVlmRefiner and supports ProCloudClient", async () => {
    const blocks = [
      { id: "B1", blockType: "text" as const, bbox: [40, 60, 460, 110] as const, text: "1. Question stem", confidence: 0.99 },
      { id: "B2", blockType: "figure" as const, bbox: [80, 120, 320, 260] as const, text: "", confidence: 0.96 },
    ];
    const refiner = new OpenAiCompatibleVlmRefiner(
      { baseUrl: "https://example.vlm/v1", apiKey: "sk-test", model: "qwen-vl" },
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    '```json\n{"nodes":[{"id":"Q1","nodeType":"question","label":"第1题","blockIds":["B1","B2"],"sharedRefIds":[]}],"ignoredBlockIds":[]}\n```',
                },
              },
            ],
          }),
          { status: 200 },
        ),
    );
    const refined = await refiner.refine({ atomicBlocks: blocks, draftNodes: [] });
    expect(refined.nodes).toHaveLength(1);
    expect(refined.nodes[0]?.blockIds).toEqual(["B1", "B2"]);
    expect(refined.nodes[0]?.figureBboxes).toHaveLength(1);

    expect(isProCloudConfigured({ apiKey: "pk_live_123" })).toBe(true);
    const proClient = new ProCloudClient(
      { endpointUrl: "https://pro.examslice.dev", apiKey: "pk_live_123" },
      async () =>
        new Response(
          JSON.stringify({
            code: 0,
            message: "ok",
            data: {
              imageWidth: 1000,
              imageHeight: 1400,
              atomicBlocks: blocks,
              ignoredBlockIds: [],
              nodes: refined.nodes,
              stageTimings: [{ stage: "pro_vlm", durationMs: 420 }],
              warnings: [],
            },
          }),
          { status: 200 },
        ),
    );
    const proRes = await proClient.sliceImage({
      imageBase64: "AAAA",
      mimeType: "image/jpeg",
      imageWidth: 1000,
      imageHeight: 1400,
    });
    expect(proRes.nodes).toHaveLength(1);
    expect(proRes.stageTimings[0]?.stage).toBe("pro_vlm");
  });
});

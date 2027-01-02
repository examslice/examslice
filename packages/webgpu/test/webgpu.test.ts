import * as grouper from "../src/grouper.js";
import * as ort from "onnxruntime-web";
import { flattenNodes, type AtomicBlock } from "@examslice/core";
import { attachWorker, type WorkerResponse } from "../src/worker.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MODEL_MANIFEST,
  GROUPER_BLOCK_TYPES,
  GROUPER_ROLES,
  ROLE_I_SUBQ,
  parseGrouperVocab,
  materializeVlmNodes,
  computeNeuralReadingOrder,
  ExamSliceRuntime,
  MemoryModelCache,
  ModelLoader,
  OpenAiCompatibleVlmRefiner,
  ProCloudClient,
  ROLE_B_MATERIAL,
  ROLE_B_QUESTION,
  ROLE_B_SECTION,
  ROLE_B_SUBQ,
  ROLE_IGNORE,
  ROLE_I_MATERIAL,
  ROLE_I_QUESTION,
  ROLE_I_SECTION,
  decodeCtcGreedy,
  decodeCtcGreedyBatch,
  decodeDocLayoutDetections,
  decodeNeuralGroupTree,
  decodeOcrDetHeatmap,
  detectWebGpuCapability,
  featurizeBlocksForGrouper,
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
      "https://huggingface.co/examslice/examslice-models/resolve/main/pp_doclayout_plus_l_fp16.onnx",
    );
    expect(resolveArtifactUrl(layout, DEFAULT_MODEL_MANIFEST, "modelscope")).toBe(
      "https://modelscope.cn/models/neatfold/examslice-models/resolve/master/pp_doclayout_plus_l_fp16.onnx",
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

  it("evicts a corrupt cached model and refetches it instead of returning it forever", async () => {
    const payload = new TextEncoder().encode("good-model-bytes");
    const manifest = {
      ...DEFAULT_MODEL_MANIFEST,
      artifacts: DEFAULT_MODEL_MANIFEST.artifacts.map((a) =>
        a.id === "ocr-dict"
          ? {
              ...a,
              sizeBytes: payload.byteLength,
              sha256: "bbdc5719fbf37c42bc1001406e0819c469388b01e1d2a87177836733769915e9",
            }
          : a,
      ),
    };
    const cacheKey = "pp_ocr_v5_dict.txt__bbdc5719fbf3";

    for (const corrupt of ["good-model", "bad!-model-bytes"]) {
      const cache = new MemoryModelCache();
      await cache.set(cacheKey, new TextEncoder().encode(corrupt));
      let fetchCount = 0;
      const loader = new ModelLoader({
        cache,
        manifest,
        baseUrl: "/models",
        fetchFn: async () => {
          fetchCount += 1;
          return new Response(payload, { status: 200 });
        },
      });

      // Truncated and same-size-corrupt entries are both rejected, deleted
      // and replaced by a verified download.
      expect(await loader.loadText("ocr-dict")).toBe("good-model-bytes");
      expect(fetchCount).toBe(1);
      expect(await loader.loadText("ocr-dict")).toBe("good-model-bytes");
      expect(fetchCount).toBe(1);
    }
  });

  it("never caches a download that fails size or SHA-256 verification", async () => {
    const payload = new TextEncoder().encode("good-model-bytes");
    const manifest = {
      ...DEFAULT_MODEL_MANIFEST,
      artifacts: DEFAULT_MODEL_MANIFEST.artifacts.map((a) =>
        a.id === "ocr-dict"
          ? {
              ...a,
              sizeBytes: payload.byteLength,
              sha256: "bbdc5719fbf37c42bc1001406e0819c469388b01e1d2a87177836733769915e9",
            }
          : a,
      ),
    };
    const cacheKey = "pp_ocr_v5_dict.txt__bbdc5719fbf3";

    for (const [body, pattern] of [
      ["bad!-model-bytes", /SHA-256 mismatch/],
      ["good-model", /size mismatch/],
    ] as const) {
      const cache = new MemoryModelCache();
      let fetchCount = 0;
      const loader = new ModelLoader({
        cache,
        manifest,
        baseUrl: "/models",
        fetchFn: async () => {
          fetchCount += 1;
          return new Response(new TextEncoder().encode(body), { status: 200 });
        },
      });

      await expect(loader.loadBytes("ocr-dict")).rejects.toThrow(pattern);
      expect(await cache.get(cacheKey)).toBeNull();
      await expect(loader.loadBytes("ocr-dict")).rejects.toThrow(pattern);
      expect(fetchCount).toBe(2);
    }
  });

  it("keeps MemoryModelCache bytes isolated from caller mutation", async () => {
    const cache = new MemoryModelCache();
    const original = new Uint8Array([1, 2, 3]);
    await cache.set("k", original);
    original[0] = 9;
    const first = await cache.get("k");
    expect(first).toEqual(new Uint8Array([1, 2, 3]));
    if (first) first[1] = 9;
    expect(await cache.get("k")).toEqual(new Uint8Array([1, 2, 3]));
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

  it("featurizes blocks and decodes neural section -> material/question -> sub_question trees", () => {
    const blocks = [
      { id: "B1", blockType: "header" as const, bbox: [40, 10, 960, 40] as const, text: "Header", confidence: 0.95, columnIndex: 0 },
      { id: "B2", blockType: "title" as const, bbox: [40, 60, 440, 95] as const, text: "Part I", confidence: 0.98, columnIndex: 0 },
      { id: "B3", blockType: "text" as const, bbox: [40, 110, 440, 260] as const, text: "Passage text...", confidence: 0.98, columnIndex: 0 },
      { id: "B4", blockType: "text" as const, bbox: [40, 280, 440, 340] as const, text: "1. Question stem", confidence: 0.99, columnIndex: 0 },
      { id: "B5", blockType: "figure" as const, bbox: [40, 350, 300, 460] as const, text: "", confidence: 0.96, columnIndex: 0 },
      { id: "B6", blockType: "text" as const, bbox: [40, 470, 440, 520] as const, text: "(1) Sub-question", confidence: 0.97, columnIndex: 0 },
    ];
    const vocabCfg = {
      schemaVersion: "0.2.0",
      maxCharLen: 32,
      geomDim: 16,
      hasOrderHead: true,
      blockTypes: ["text", "title", "figure", "table", "formula", "caption", "header", "footer", "other"],
      roles: ["IGNORE", "B_SECTION", "I_SECTION", "B_MATERIAL", "I_MATERIAL", "B_QUESTION", "I_QUESTION", "B_SUBQ", "I_SUBQ"],
      vocab: { "<PAD>": 0, "<UNK>": 1, "1": 2 },
    };
    const feats = featurizeBlocksForGrouper(blocks, 1000, 1400, vocabCfg);
    expect(feats.numBlocks).toBe(6);
    expect(feats.geom.length).toBe(6 * 16);
    expect(feats.charIds.length).toBe(6 * 32);

    const n = blocks.length;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    const roles = [ROLE_IGNORE, ROLE_B_SECTION, ROLE_B_MATERIAL, ROLE_B_QUESTION, ROLE_I_QUESTION, ROLE_B_SUBQ];
    roles.forEach((r, idx) => {
      roleLogits[idx * 9 + r] = 5;
    });

    const attachLogits = new Float32Array(n * n).fill(-5);
    attachLogits[4 * n + 3] = 5; // B5 figure -> B4 question
    attachLogits[5 * n + 3] = 5; // B6 sub_question -> B4 parent question

    const matRefLogits = new Float32Array(n * n).fill(-5);
    matRefLogits[3 * n + 2] = 3; // B4 question references B3 material

    const decoded = decodeNeuralGroupTree(blocks, roleLogits, attachLogits, matRefLogits);
    expect(decoded.ignoredBlockIds).toEqual(["B1"]);
    expect(decoded.nodes).toHaveLength(1);
    expect(decoded.nodes[0]?.nodeType).toBe("section");
    expect(decoded.nodes[0]?.children).toHaveLength(2);
    const q1 = decoded.nodes[0]?.children[1];
    expect(q1?.nodeType).toBe("question");
    expect(q1?.sharedRefIds).toEqual(["M1"]);
    expect(q1?.blockIds).toEqual(["B4", "B5", "B6"]);
    expect(q1?.children).toHaveLength(1);
    expect(q1?.children[0]?.nodeType).toBe("sub_question");
  });

  it("enforces causal reading-order attachment for non-figure continuations and sub-questions", () => {
    const blocks = [
      { id: "B1", blockType: "text" as const, bbox: [40, 100, 440, 150] as const, text: "1. First question", confidence: 0.99, columnIndex: 0 },
      { id: "B2", blockType: "text" as const, bbox: [40, 160, 440, 200] as const, text: "A.1  B.2  C.3  D.4", confidence: 0.98, columnIndex: 0 },
      { id: "B3", blockType: "text" as const, bbox: [40, 210, 440, 250] as const, text: "(1) Sub-question of Q1", confidence: 0.98, columnIndex: 0 },
      { id: "B4", blockType: "text" as const, bbox: [40, 280, 440, 330] as const, text: "2. Second question", confidence: 0.99, columnIndex: 0 },
    ];
    const n = blocks.length;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    [ROLE_B_QUESTION, ROLE_I_QUESTION, ROLE_B_SUBQ, ROLE_B_QUESTION].forEach((r, idx) => {
      roleLogits[idx * 9 + r] = 5;
    });

    // Even if noisy logits point B2/B3 forward toward B4, causal tree decoding keeps them under B1
    const attachLogits = new Float32Array(n * n).fill(-5);
    attachLogits[1 * n + 3] = 8; // noisy forward pointer for text options
    attachLogits[1 * n + 0] = 2;
    attachLogits[2 * n + 3] = 8; // noisy forward pointer for sub-question
    attachLogits[2 * n + 0] = 2;

    const decoded = decodeNeuralGroupTree(blocks, roleLogits, attachLogits, new Float32Array(n * n).fill(-5));
    expect(decoded.nodes).toHaveLength(2);
    expect(decoded.nodes[0]?.blockIds).toEqual(["B1", "B2", "B3"]);
    expect(decoded.nodes[0]?.children).toHaveLength(1);
    expect(decoded.nodes[1]?.blockIds).toEqual(["B4"]);
  });

  it("excludes page footers/headers and enforces section barriers & non-crossing attachment", () => {
    const blocks = [
      { id: "B1", blockType: "text" as const, bbox: [40, 200, 440, 260] as const, text: "8. Question eight", confidence: 0.99, columnIndex: 0 },
      { id: "B2", blockType: "footer" as const, bbox: [460, 1700, 520, 1730] as const, text: "26", confidence: 0.95, columnIndex: 0 },
      { id: "B3", blockType: "title" as const, bbox: [540, 170, 740, 210] as const, text: "Section Two", confidence: 0.98, columnIndex: 1 },
      { id: "B4", blockType: "text" as const, bbox: [800, 175, 960, 205] as const, text: "Subtitle", confidence: 0.97, columnIndex: 1 },
      { id: "B5", blockType: "text" as const, bbox: [540, 230, 960, 310] as const, text: "9. Question nine", confidence: 0.99, columnIndex: 1 },
      { id: "B6", blockType: "text" as const, bbox: [540, 330, 960, 410] as const, text: "10. Question ten", confidence: 0.99, columnIndex: 1 },
      { id: "B7", blockType: "figure" as const, bbox: [560, 420, 940, 560] as const, text: "", confidence: 0.96, columnIndex: 1 },
    ];
    const n = blocks.length;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    [
      ROLE_B_QUESTION,
      ROLE_I_QUESTION, // even if model misclassifies footer as I_QUESTION
      ROLE_B_SECTION,
      ROLE_B_SUBQ,     // even if model misclassifies section subtitle as B_SUBQ
      ROLE_B_QUESTION,
      ROLE_B_QUESTION,
      ROLE_I_QUESTION, // figure after Q10
    ].forEach((r, idx) => {
      roleLogits[idx * 9 + r] = 5;
    });
    const attachLogits = new Float32Array(n * n).fill(-5);
    attachLogits[1 * n + 0] = 9; // footer tries to attach to Q8
    attachLogits[3 * n + 0] = 9; // col-1 subtitle tries to cross section into col-0 Q8
    attachLogits[6 * n + 4] = 9; // figure after Q10 tries to jump over Q10 to Q9

    const decoded = decodeNeuralGroupTree(blocks, roleLogits, attachLogits, new Float32Array(n * n).fill(-5));
    expect(decoded.ignoredBlockIds).toContain("B2");
    // Q8 in col 0 must NOT include footer B2 or col-1 subtitle B4
    const q8 = decoded.nodes.find((nd) => nd.nodeType === "question");
    expect(q8?.blockIds).toEqual(["B1"]);
    // Section Two holds B3 + same-row subtitle B4, with Q9 and Q10 inside; B7 figure attaches to Q10 (non-crossing!)
    const sec2 = decoded.nodes.find((nd) => nd.nodeType === "section");
    expect(sec2?.blockIds).toEqual(["B3", "B4"]);
    expect(sec2?.children[0]?.blockIds).toEqual(["B5"]);
    expect(sec2?.children[1]?.blockIds).toEqual(["B6", "B7"]);
  });

  it("recovers 2D reading order from neural order_logits even when input blocks are shuffled", () => {
    // Pass blocks in intentionally scrambled order (col 2, col 0, col 1)
    const shuffled = [
      { id: "C3", blockType: "text" as const, bbox: [820, 100, 1140, 220] as const, text: "3. Third col", confidence: 0.99 },
      { id: "C1", blockType: "text" as const, bbox: [40, 100, 340, 220] as const, text: "1. First col", confidence: 0.99 },
      { id: "C2", blockType: "text" as const, bbox: [420, 100, 740, 220] as const, text: "2. Second col", confidence: 0.99 },
    ];
    const n = 3;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    for (let i = 0; i < n; i += 1) roleLogits[i * 9 + ROLE_B_QUESTION] = 5;
    const attachLogits = new Float32Array(n * n).fill(-5);
    for (let i = 0; i < n; i += 1) attachLogits[i * n + i] = 5;
    const matLogits = new Float32Array(n * n).fill(-5);

    // True reading order: C1 (idx 1) < C2 (idx 2) < C3 (idx 0)
    const orderLogits = new Float32Array(n * n);
    const setBefore = (a: number, b: number) => {
      orderLogits[a * n + b] = 6;
      orderLogits[b * n + a] = -6;
    };
    setBefore(1, 2);
    setBefore(1, 0);
    setBefore(2, 0);

    const decoded = decodeNeuralGroupTree(shuffled, roleLogits, attachLogits, matLogits, orderLogits);
    expect(decoded.orderedBlocks.map((b) => b.id)).toEqual(["C1", "C2", "C3"]);
    expect(decoded.nodes.map((nd) => nd.label)).toEqual(["第1题", "第2题", "第3题"]);
  });

  it("attaches a bottom-of-column figure to the question directly above it rather than top of next column", () => {
    const blocks = [
      { id: "Q11", blockType: "text" as const, bbox: [120, 960, 620, 1280] as const, text: "11. Left bottom question", confidence: 0.99, columnIndex: 0 },
      { id: "FIG11", blockType: "figure" as const, bbox: [440, 1300, 610, 1520] as const, text: "", confidence: 0.96, columnIndex: 0 },
      { id: "Q12", blockType: "text" as const, bbox: [660, 80, 1160, 360] as const, text: "12. Right top question", confidence: 0.99, columnIndex: 1 },
    ];
    const n = 3;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    roleLogits[0 * 9 + ROLE_B_QUESTION] = 5;
    roleLogits[1 * 9 + ROLE_I_QUESTION] = 5;
    roleLogits[2 * 9 + ROLE_B_QUESTION] = 5;

    // Even if noisy order_logits ranks top-right Q12 slightly ahead of bottom-left FIG11,
    // locality-preserving Kahn order + 2D horizontal band guard keeps FIG11 attached to Q11!
    const orderLogits = new Float32Array(n * n);
    orderLogits[0 * n + 1] = 4; orderLogits[1 * n + 0] = -4;
    orderLogits[0 * n + 2] = 4; orderLogits[2 * n + 0] = -4;
    orderLogits[2 * n + 1] = 1; orderLogits[1 * n + 2] = -1; // noisy: Q12 before FIG11

    const attachLogits = new Float32Array(n * n).fill(-5);
    attachLogits[1 * n + 2] = 4; // noisy: FIG11 -> Q12
    attachLogits[1 * n + 0] = 2; // FIG11 -> Q11

    const decoded = decodeNeuralGroupTree(
      blocks,
      roleLogits,
      attachLogits,
      new Float32Array(n * n).fill(-5),
      orderLogits,
    );
    expect(decoded.orderedBlocks.map((b) => b.id)).toEqual(["Q11", "FIG11", "Q12"]);
    expect(decoded.nodes).toHaveLength(2);
    expect(decoded.nodes[0]?.blockIds).toEqual(["Q11", "FIG11"]);
    expect(decoded.nodes[0]?.figureBboxes).toHaveLength(1);
    expect(decoded.nodes[1]?.blockIds).toEqual(["Q12"]);
  });

  it("filters binding-margin furniture, demotes choice-option splits, and binds explicit 第X题图 figures without overlapping bboxes", () => {
    const blocks = [
      // Left binding-margin seal line furniture
      { id: "SEAL1", blockType: "text" as const, bbox: [18, 220, 42, 244] as const, text: "线", confidence: 0.9, columnIndex: 0 },
      { id: "SEAL2", blockType: "text" as const, bbox: [20, 320, 46, 440] as const, text: "学号：", confidence: 0.9, columnIndex: 0 },
      // Question 2 + its options (wrongly predicted as B_QUESTION)
      { id: "Q2", blockType: "text" as const, bbox: [100, 120, 560, 190] as const, text: "2. 矩形 ABCD 的对角线相交于点 O", confidence: 0.99, columnIndex: 0 },
      { id: "Q2_OPT", blockType: "text" as const, bbox: [100, 200, 560, 245] as const, text: "A. 1/2  B. 1  C. 2  D. 3", confidence: 0.98, columnIndex: 0 },
      // Shared horizontal strip of 3 figures (`第2题图`, `第3题图`, `第4题图`) right under Q2!
      { id: "FIG2", blockType: "figure" as const, bbox: [110, 255, 240, 360] as const, text: "", confidence: 0.96, columnIndex: 0 },
      { id: "CAP2", blockType: "caption" as const, bbox: [130, 364, 220, 384] as const, text: "第2题图", confidence: 0.95, columnIndex: 0 },
      { id: "FIG3", blockType: "figure" as const, bbox: [265, 255, 395, 360] as const, text: "", confidence: 0.96, columnIndex: 0 },
      { id: "CAP3", blockType: "caption" as const, bbox: [285, 364, 375, 384] as const, text: "第3题图", confidence: 0.95, columnIndex: 0 },
      { id: "FIG4", blockType: "figure" as const, bbox: [420, 255, 550, 360] as const, text: "", confidence: 0.96, columnIndex: 0 },
      { id: "CAP4", blockType: "caption" as const, bbox: [440, 364, 530, 384] as const, text: "第4题图", confidence: 0.95, columnIndex: 0 },
      // Question 3 and Question 4 below the shared figure strip
      { id: "Q3", blockType: "text" as const, bbox: [100, 400, 560, 490] as const, text: "3. 如图，在正方形 ABCD 中...", confidence: 0.99, columnIndex: 0 },
      { id: "Q4", blockType: "text" as const, bbox: [100, 510, 560, 600] as const, text: "4. 如图，四边形 ABCD 是菱形...", confidence: 0.99, columnIndex: 0 },
      // Question 10 in col 1 with conclusion line `正确的是 ( ) A.①②` wrongly predicted as B_QUESTION
      { id: "Q10", blockType: "text" as const, bbox: [640, 120, 1120, 210] as const, text: "10. 如图，有下列判断：", confidence: 0.99, columnIndex: 1 },
      { id: "Q10_END", blockType: "text" as const, bbox: [640, 220, 1120, 265] as const, text: "正确的是 ( ) A.①② B.①③", confidence: 0.98, columnIndex: 1 },
    ];

    const n = blocks.length;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    const rawRoles = [
      ROLE_B_QUESTION, // SEAL1 (must be ignored!)
      ROLE_I_QUESTION, // SEAL2 (must be ignored!)
      ROLE_B_QUESTION, // Q2
      ROLE_B_QUESTION, // Q2_OPT (must be demoted to I_QUESTION under Q2!)
      ROLE_I_QUESTION, // FIG2
      ROLE_I_QUESTION, // CAP2
      ROLE_I_QUESTION, // FIG3
      ROLE_I_QUESTION, // CAP3
      ROLE_I_QUESTION, // FIG4
      ROLE_I_QUESTION, // CAP4
      ROLE_B_QUESTION, // Q3
      ROLE_B_QUESTION, // Q4
      ROLE_B_QUESTION, // Q10
      ROLE_B_QUESTION, // Q10_END (must be demoted to I_QUESTION under Q10!)
    ];
    rawRoles.forEach((r, idx) => {
      roleLogits[idx * 9 + r] = 5;
    });

    const decoded = decodeNeuralGroupTree(
      blocks,
      roleLogits,
      new Float32Array(n * n).fill(-5),
      new Float32Array(n * n).fill(-5),
    );

    expect(decoded.ignoredBlockIds).toEqual(expect.arrayContaining(["SEAL1", "SEAL2"]));
    expect(decoded.nodes.map((nd) => nd.label)).toEqual(["第2题", "第3题", "第4题", "第10题"]);

    const q2 = decoded.nodes[0]!;
    const q3 = decoded.nodes[1]!;
    const q4 = decoded.nodes[2]!;
    const q10 = decoded.nodes[3]!;

    expect(q2.blockIds).toContain("Q2_OPT");
    expect(q2.figureBboxes).toEqual([[110, 255, 240, 360]]);
    expect(q3.figureBboxes).toEqual([[265, 255, 395, 360]]);
    expect(q4.figureBboxes).toEqual([[420, 255, 550, 360]]);
    // Q4's main text bbox must stay around y=510..600 and NOT stretch up over Q3 to y=255!
    expect(q4.bboxes[0]?.[1]).toBeGreaterThanOrEqual(500);
    expect(q10.blockIds).toEqual(["Q10", "Q10_END"]);
  });

  it("prevents top-of-next-column question from merging into previous column section and blocks figures from crossing section barriers", () => {
    const blocks = [
      { id: "S1", blockType: "title" as const, bbox: [80, 100, 560, 145] as const, text: "四、解答题（二）", confidence: 0.99, columnIndex: 0 },
      { id: "Q20", blockType: "text" as const, bbox: [80, 160, 560, 260] as const, text: "20. 如图，在菱形 ABCD 中...", confidence: 0.99, columnIndex: 0 },
      // Top of column 1: Q23 stem wrongly predicted as ROLE_I_SECTION, followed by Q23 figure
      { id: "Q23", blockType: "text" as const, bbox: [620, 100, 1120, 210] as const, text: "23. 如图，在 ABCD 中...", confidence: 0.99, columnIndex: 1 },
      { id: "FIG23", blockType: "figure" as const, bbox: [920, 215, 1110, 310] as const, text: "", confidence: 0.96, columnIndex: 1 },
      // Next section header + Q24 below in column 1
      { id: "S2", blockType: "title" as const, bbox: [620, 440, 1120, 475] as const, text: "五、解答题（三）", confidence: 0.99, columnIndex: 1 },
      { id: "Q24", blockType: "text" as const, bbox: [620, 490, 1120, 620] as const, text: "24. 如图，在四边形 ABFC 中...", confidence: 0.99, columnIndex: 1 },
    ];
    const n = blocks.length;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    [ROLE_B_SECTION, ROLE_B_QUESTION, ROLE_I_SECTION, ROLE_I_QUESTION, ROLE_B_SECTION, ROLE_B_QUESTION].forEach(
      (r, idx) => {
        roleLogits[idx * 9 + r] = 5;
      },
    );
    const decoded = decodeNeuralGroupTree(
      blocks,
      roleLogits,
      new Float32Array(n * n).fill(-5),
      new Float32Array(n * n).fill(-5),
    );
    // S1 contains Q20 and Q23 (with FIG23 attached to Q23, NOT Q24!); S2 contains Q24 cleanly!
    expect(decoded.nodes).toHaveLength(2);
    expect(decoded.nodes[0]?.blockIds).toEqual(["S1"]);
    expect(decoded.nodes[0]?.children.map((c) => c.label)).toEqual(["第20题", "第23题"]);
    expect(decoded.nodes[0]?.children[1]?.figureBboxes).toHaveLength(1);
    expect(decoded.nodes[1]?.blockIds).toEqual(["S2"]);
    expect(decoded.nodes[1]?.children.map((c) => c.label)).toEqual(["第24题"]);
    expect(decoded.nodes[1]?.children[0]?.figureBboxes).toHaveLength(0);
  });

  it("keeps stacked-fraction formula option blocks attached to their preceding question instead of creating phantom questions", () => {
    const blocks = [
      { id: "Q1", blockType: "text" as const, bbox: [80, 140, 560, 175] as const, text: "1. 一个家庭有两个孩子，两个都是男孩的概率是 ( )", confidence: 0.99, columnIndex: 0 },
      // Browser PP-DocLayout emits stacked-fraction options (`A. 1/2  B. 1/3  C. 1/4  D. 无法确定`) as `formula` blocks
      { id: "F1", blockType: "formula" as const, bbox: [85, 180, 210, 215] as const, text: "1\nA. 2", confidence: 0.92, columnIndex: 0 },
      { id: "F2", blockType: "formula" as const, bbox: [220, 180, 340, 215] as const, text: "1 3", confidence: 0.91, columnIndex: 0 },
      { id: "F3", blockType: "formula" as const, bbox: [350, 180, 440, 215] as const, text: "", confidence: 0.90, columnIndex: 0 },
      { id: "Q2", blockType: "text" as const, bbox: [80, 240, 560, 320] as const, text: "2. 某校组织九年级学生参加中考体育测试...", confidence: 0.99, columnIndex: 0 },
    ];
    const n = blocks.length;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    // Even if model misclassifies all 3 stacked-fraction formula blocks as B_QUESTION
    [ROLE_B_QUESTION, ROLE_B_QUESTION, ROLE_B_QUESTION, ROLE_B_QUESTION, ROLE_B_QUESTION].forEach(
      (r, idx) => {
        roleLogits[idx * 9 + r] = 5;
      },
    );
    const decoded = decodeNeuralGroupTree(
      blocks,
      roleLogits,
      new Float32Array(n * n).fill(-5),
      new Float32Array(n * n).fill(-5),
    );
    expect(decoded.nodes).toHaveLength(2);
    expect(decoded.nodes[0]?.blockIds).toEqual(["Q1", "F1", "F2", "F3"]);
    expect(decoded.nodes[1]?.blockIds).toEqual(["Q2"]);
  });

  it("keeps reading-passage paragraphs and footnotes unified while promoting numbered questions out of I_MATERIAL", () => {
    const blocks = [
      { id: "P1", blockType: "text" as const, bbox: [80, 120, 900, 210] as const, text: "Many people assume that siblings naturally grow up to be close...", confidence: 0.99, columnIndex: 0 },
      { id: "P2", blockType: "text" as const, bbox: [80, 220, 900, 310] as const, text: "This emotional distance still affects me in daily life.", confidence: 0.98, columnIndex: 0 },
      { id: "P3", blockType: "text" as const, bbox: [80, 320, 900, 410] as const, text: "Understanding the causes helped me start healing.", confidence: 0.98, columnIndex: 0 },
      { id: "FN", blockType: "text" as const, bbox: [80, 420, 900, 450] as const, text: "[注]① 原文有删节。", confidence: 0.95, columnIndex: 0 },
      { id: "Q24", blockType: "text" as const, bbox: [80, 470, 900, 500] as const, text: "24. What can be inferred from the first paragraph?", confidence: 0.99, columnIndex: 0 },
      { id: "OPT", blockType: "text" as const, bbox: [80, 510, 900, 540] as const, text: "A. One  B. Two  C. Three  D. Four", confidence: 0.98, columnIndex: 0 },
    ];
    const n = blocks.length;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    // Simulate real model mistake: P2 mispredicted as B_QUESTION, FN as B_QUESTION, Q24 swallowed as I_MATERIAL!
    [ROLE_I_MATERIAL, ROLE_B_QUESTION, ROLE_I_MATERIAL, ROLE_B_QUESTION, ROLE_I_MATERIAL, ROLE_I_QUESTION].forEach(
      (r, idx) => {
        roleLogits[idx * 9 + r] = 5;
      },
    );
    const decoded = decodeNeuralGroupTree(
      blocks,
      roleLogits,
      new Float32Array(n * n).fill(-5),
      new Float32Array(n * n).fill(-5),
    );
    expect(decoded.nodes).toHaveLength(2);
    expect(decoded.nodes[0]?.nodeType).toBe("material");
    expect(decoded.nodes[0]?.blockIds).toEqual(["P1", "P2", "P3", "FN"]);
    expect(decoded.nodes[1]?.nodeType).toBe("question");
    expect(decoded.nodes[1]?.label).toBe("第24题");
    expect(decoded.nodes[1]?.blockIds).toEqual(["Q24", "OPT"]);
  });

  it("filters adjacent-page bleed outside binding line and left-column masthead above section 1 without harming right-column top questions", () => {
    // Reproduces an A3 two-column workbook spread:
    // - Far left (x=0..85): adjacent-page bleed slivers outside `弥封线` (x=115..145)
    // - Col 0 top (x=220..860, y=90..390): masthead badge, title, time/score, evaluation box above `一、积累与运用`
    // - Col 1 top (x=920..1680, y=95..320): Question 7 directly at the top of column 1 (MUST be preserved!)
    const blocks = [
      { id: "BLEED1", blockType: "text" as const, bbox: [10, 120, 82, 260] as const, text: "幸福的", confidence: 0.85, columnIndex: 0 },
      { id: "BLEED2", blockType: "text" as const, bbox: [12, 310, 78, 590] as const, text: "半截胡", confidence: 0.82, columnIndex: 0 },
      { id: "SEAL", blockType: "text" as const, bbox: [118, 420, 146, 520] as const, text: "弥封线", confidence: 0.91, columnIndex: 0 },
      { id: "BADGE", blockType: "figure" as const, bbox: [220, 95, 390, 230] as const, text: "同步单元练习", confidence: 0.95, columnIndex: 0 },
      { id: "TITLE", blockType: "title" as const, bbox: [400, 150, 620, 220] as const, text: "期中巩固练习 A卷", confidence: 0.98, columnIndex: 0 },
      { id: "META_TIME", blockType: "text" as const, bbox: [260, 250, 560, 340] as const, text: "时间：70分钟\n满分：100分+卷面分5分", confidence: 0.97, columnIndex: 0 },
      { id: "META_EVAL", blockType: "text" as const, bbox: [610, 120, 860, 310] as const, text: "全优卷 小学语文 三年级上册\n评价", confidence: 0.96, columnIndex: 0 },
      { id: "S1", blockType: "title" as const, bbox: [220, 410, 620, 455] as const, text: "一、积累与运用。(共45分)", confidence: 0.99, columnIndex: 0 },
      { id: "Q1", blockType: "text" as const, bbox: [220, 470, 860, 620] as const, text: "1. 看拼音，写词语。(6分)", confidence: 0.99, columnIndex: 0 },
      { id: "Q2", blockType: "text" as const, bbox: [220, 640, 860, 780] as const, text: "2. 下列加点字的读音完全正确的是哪一项？", confidence: 0.99, columnIndex: 0 },
      { id: "Q7", blockType: "text" as const, bbox: [920, 100, 1680, 320] as const, text: "7. 我们已经学到了好多阅读方法。下列说法不正确的是哪一项？", confidence: 0.99, columnIndex: 1 },
      { id: "Q8", blockType: "text" as const, bbox: [920, 340, 1680, 520] as const, text: "8. 故事会上，同学们分享了自己喜欢的童话故事。", confidence: 0.99, columnIndex: 1 },
    ];
    const n = blocks.length;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    // Simulate the neural grouper misclassifying bleed slivers and masthead blocks as questions/sections
    [
      ROLE_B_QUESTION, // BLEED1
      ROLE_B_QUESTION, // BLEED2
      ROLE_B_QUESTION, // SEAL
      ROLE_B_QUESTION, // BADGE
      ROLE_B_SECTION,  // TITLE
      ROLE_B_QUESTION, // META_TIME
      ROLE_B_QUESTION, // META_EVAL
      ROLE_B_SECTION,  // S1
      ROLE_B_QUESTION, // Q1
      ROLE_B_QUESTION, // Q2
      ROLE_B_QUESTION, // Q7
      ROLE_B_QUESTION, // Q8
    ].forEach((r, idx) => {
      roleLogits[idx * 9 + r] = 5;
    });

    const decoded = decodeNeuralGroupTree(
      blocks,
      roleLogits,
      new Float32Array(n * n).fill(-5),
      new Float32Array(n * n).fill(-5),
    );

    expect(decoded.ignoredBlockIds).toEqual(
      expect.arrayContaining(["BLEED1", "BLEED2", "SEAL", "BADGE", "TITLE", "META_TIME", "META_EVAL"]),
    );
    expect(decoded.nodes).toHaveLength(1);
    expect(decoded.nodes[0]?.nodeType).toBe("section");
    expect(decoded.nodes[0]?.blockIds).toEqual(["S1"]);
    expect(decoded.nodes[0]?.children.map((c) => c.label)).toEqual(["第1题", "第2题", "第7题", "第8题"]);
  });

  it("drops outer-gutter edge bleed without OCR seal text while preserving continuation questions above section 2", () => {
    const blocks = [
      // Extreme-left narrow adjacent-page sliver separated by a wide gutter from main body (x>=220)
      { id: "SLIVER", blockType: "text" as const, bbox: [8, 220, 72, 410] as const, text: "多么美好", confidence: 0.88, columnIndex: 0 },
      // Continuation page: Q7 and Q8 sit ABOVE Section 2 (`二、填空题`) and MUST NOT be dropped
      { id: "Q7", blockType: "text" as const, bbox: [220, 120, 860, 260] as const, text: "7. 已知函数 f(x) = x^2 + 1，求最大值。", confidence: 0.99, columnIndex: 0 },
      { id: "Q8", blockType: "text" as const, bbox: [220, 280, 860, 420] as const, text: "8. 如图，在三角形 ABC 中求角 B。", confidence: 0.99, columnIndex: 0 },
      { id: "S2", blockType: "title" as const, bbox: [220, 450, 620, 495] as const, text: "二、填空题（共20分）", confidence: 0.99, columnIndex: 0 },
      { id: "Q9", blockType: "text" as const, bbox: [220, 520, 860, 660] as const, text: "9. 计算 sin 30° + cos 60° = ___。", confidence: 0.99, columnIndex: 0 },
      { id: "Q10", blockType: "text" as const, bbox: [920, 120, 1680, 300] as const, text: "10. 某校八年级数学竞赛成绩统计如下。", confidence: 0.99, columnIndex: 1 },
    ];
    const n = blocks.length;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    [ROLE_B_QUESTION, ROLE_B_QUESTION, ROLE_B_QUESTION, ROLE_B_SECTION, ROLE_B_QUESTION, ROLE_B_QUESTION].forEach(
      (r, idx) => {
        roleLogits[idx * 9 + r] = 5;
      },
    );

    const decoded = decodeNeuralGroupTree(
      blocks,
      roleLogits,
      new Float32Array(n * n).fill(-5),
      new Float32Array(n * n).fill(-5),
    );

    expect(decoded.ignoredBlockIds).toContain("SLIVER");
    expect(decoded.ignoredBlockIds).not.toContain("Q7");
    expect(decoded.ignoredBlockIds).not.toContain("Q8");
    const allLabels = decoded.nodes.flatMap((nd) =>
      nd.nodeType === "section" ? nd.children.map((c) => c.label) : [nd.label],
    );
    expect(allLabels).toEqual(["第7题", "第8题", "第9题", "第10题"]);
  });

  it("enforces monotonic question numbering: splits 7->8 swallowed as I_QUESTION and merges unnumbered diary paragraph between 10 and 11", () => {
    const blocks = [
      { id: "Q7", blockType: "text" as const, bbox: [900, 100, 1660, 260] as const, text: "7. 我们已经学到了好多阅读方法。下列说法不正确的是哪一项？\nA. 多读几遍\nB. 查词典\nC. 想象越奇特越好\nD. 阅读童话", confidence: 0.99, columnIndex: 1 },
      // Model mistakenly predicts `8.` as ROLE_I_QUESTION directly below Q7's option D!
      { id: "Q8", blockType: "text" as const, bbox: [900, 270, 1660, 340] as const, text: "8. 故事会上，同学们分享了自己喜欢的童话故事。请你将故事情节和故事名称一一对应起来。", confidence: 0.99, columnIndex: 1 },
      { id: "Q8_S1", blockType: "text" as const, bbox: [920, 350, 1650, 390] as const, text: "① 丑小鸭  ☆她用声音换取了能长出人类双腿的药水。", confidence: 0.98, columnIndex: 1 },
      { id: "Q8_S2", blockType: "text" as const, bbox: [920, 395, 1650, 435] as const, text: "② 海的女儿  ☆她虽身处逆境，却仍保持善良。", confidence: 0.98, columnIndex: 1 },
      { id: "Q9", blockType: "text" as const, bbox: [900, 460, 1660, 560] as const, text: "9. 秋日里，学校组织同学们参加秋游活动。", confidence: 0.99, columnIndex: 1 },
      { id: "Q10", blockType: "text" as const, bbox: [900, 580, 1660, 740] as const, text: "10. 小明回家后写了一则秋游日记，请你仔细阅读日记内容并完成练习。\n11月13日 星期五 晴\n全年级师生和班主任都参加了这次秋游活动。", confidence: 0.99, columnIndex: 1 },
      // Model mistakenly predicts paragraph 2 of Q10's diary as a brand-new unnumbered ROLE_B_QUESTION!
      { id: "Q10_P2", blockType: "text" as const, bbox: [900, 750, 1660, 830] as const, text: "我们来到草地上，原计划布置野餐区需要一小时，但在老师和同学们的默契配合下，半小时就完成了。", confidence: 0.98, columnIndex: 1 },
      { id: "Q10_S1", blockType: "text" as const, bbox: [920, 835, 1640, 875] as const, text: "(1) 日记第一自然段里有三处错误，请你用修改符号修改。(3分)", confidence: 0.98, columnIndex: 1 },
      { id: "Q10_S2", blockType: "text" as const, bbox: [920, 880, 1640, 920] as const, text: "(2) 在日记中的横线上写出你学过的一句名言。(2分)", confidence: 0.98, columnIndex: 1 },
      { id: "Q11", blockType: "text" as const, bbox: [900, 940, 1660, 1040] as const, text: "11. 面对满山红叶，我会想到《山行》中的诗句。", confidence: 0.99, columnIndex: 1 },
    ];
    const n = blocks.length;
    const roleLogits = new Float32Array(n * 9).fill(-5);
    [
      ROLE_B_QUESTION, // Q7
      ROLE_I_QUESTION, // Q8 (swallowed!)
      ROLE_B_SUBQ,     // Q8_S1
      ROLE_B_SUBQ,     // Q8_S2
      ROLE_B_QUESTION, // Q9
      ROLE_B_QUESTION, // Q10
      ROLE_B_QUESTION, // Q10_P2 (phantom split!)
      ROLE_B_SUBQ,     // Q10_S1
      ROLE_B_SUBQ,     // Q10_S2
      ROLE_B_QUESTION, // Q11
    ].forEach((r, idx) => {
      roleLogits[idx * 9 + r] = 5;
    });

    const decoded = decodeNeuralGroupTree(
      blocks,
      roleLogits,
      new Float32Array(n * n).fill(-5),
      new Float32Array(n * n).fill(-5),
    );

    expect(decoded.nodes.map((nd) => nd.label)).toEqual(["第7题", "第8题", "第9题", "第10题", "第11题"]);
    expect(decoded.nodes[0]?.blockIds).toEqual(["Q7"]);
    expect(decoded.nodes[1]?.blockIds).toEqual(["Q8", "Q8_S1", "Q8_S2"]);
    expect(decoded.nodes[1]?.children.map((c) => c.label)).toEqual(["①", "②"]);
    expect(decoded.nodes[3]?.blockIds).toEqual(["Q10", "Q10_P2", "Q10_S1", "Q10_S2"]);
    expect(decoded.nodes[3]?.children.map((c) => c.label)).toEqual(["(1)", "(2)"]);
  });
});

const vocab = {
  schemaVersion: "0.2.0", maxCharLen: 32, geomDim: 16,
  roles: GROUPER_ROLES, blockTypes: GROUPER_BLOCK_TYPES, vocab: { "<PAD>": 0, "<UNK>": 1 },
};
const image = { width: 120, height: 60, data: new Uint8ClampedArray(120 * 60 * 4) };
const layout = { fetch_name_0: { data: new Float32Array([2, .99, 5, 5, 50, 40, 2, .95, 65, 5, 115, 40]) } };
const empty = { fetch_name_0: { data: new Float32Array(0) } };
const modelFetch: typeof fetch = async (url) =>
  new Response(String(url).endsWith(".json") ? JSON.stringify(vocab) : "A");
const config = { verifySha256: false, fetchFn: modelFetch, preferredBackend: "wasm" as const };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

function mockSessions(run: (index: number) => Promise<unknown> = async () => empty, failAt = -1) {
  const releases: ReturnType<typeof vi.fn>[] = [];
  let next = 0;
  const create = vi.spyOn(ort.InferenceSession, "create").mockImplementation(async () => {
    const index = next++;
    if (index === failAt) throw new Error("session creation failed");
    const release = vi.fn(async () => {});
    releases.push(release);
    return { release, run: () => run(index) } as unknown as ort.InferenceSession;
  });
  return { create, releases };
}

function roleScores(roles: number[]) {
  const scores = new Float32Array(roles.length * GROUPER_ROLES.length);
  roles.forEach((role, i) => { scores[i * GROUPER_ROLES.length + role] = 5; });
  return scores;
}

function block(text: string, i: number, blockType: AtomicBlock["blockType"] = "text"): AtomicBlock {
  return { id: "B" + i, text, blockType, bbox: [10, 5 + 30 * i, 110, 30 + 30 * i], confidence: .9 };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("runtime session ownership", () => {
  it("deduplicates cold init and drains it before dispose", async () => {
    const { releases } = mockSessions();
    const runtime = new ExamSliceRuntime(config);
    await Promise.all([runtime.initModels(), runtime.initModels(), runtime.dispose()]);
    expect(releases).toHaveLength(4);
    for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
  });

  it.each([1, 3])("rolls back sessions before failed creation at index %i and retries", async (index) => {
    const { releases } = mockSessions(undefined, index);
    const runtime = new ExamSliceRuntime(config);
    await expect(runtime.initModels()).rejects.toThrow("session creation");
    expect(releases).toHaveLength(index);
    for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
    await runtime.initModels();
    await runtime.dispose();
    expect(releases).toHaveLength(index + 4);
    for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
  });

  it("parses metadata before creating sessions", async () => {
    const { create } = mockSessions();
    const runtime = new ExamSliceRuntime({ ...config, fetchFn: async () => new Response("{}") });
    await expect(runtime.initModels()).rejects.toThrow(/grouper/);
    expect(create).not.toHaveBeenCalled();
  });

  it("pins a slice across OCR while switching backends and disposing", async () => {
    const pause = deferred();
    const entered = deferred();
    const { releases } = mockSessions(async (index) => {
      if (index === 0) {
        entered.resolve();
        await pause.promise;
      }
      if (index === 1) return { fetch_name_0: { data: new Float32Array(128 * 64) } };
      return empty;
    });
    const runtime = new ExamSliceRuntime(config);
    vi.spyOn(runtime, "resolveBackend").mockResolvedValueOnce("wasm").mockResolvedValue("webgpu");
    const slice = runtime.sliceImage(image);
    await entered.promise;
    const change = runtime.initModels({ preferredBackend: "webgpu" });
    const drain = runtime.dispose();
    await Promise.resolve();
    expect(releases[0]).not.toHaveBeenCalled();
    pause.resolve();
    expect((await slice).backendUsed).toBe("wasm");
    expect(await change).toBe("webgpu");
    await drain;
    expect(releases).toHaveLength(8);
    for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
  });

  it("shares one WASM fallback after concurrent GPU failures and drains outstanding users", async () => {
    const pause = deferred();
    const entered = deferred();
    let calls = 0;
    const { releases, create } = mockSessions(async (index) => {
      if (index === 0) {
        if (++calls === 2) {
          entered.resolve();
          await pause.promise;
        }
        throw new Error("GPU failed");
      }
      return empty;
    });
    const runtime = new ExamSliceRuntime(config);
    vi.spyOn(runtime, "resolveBackend").mockResolvedValue("webgpu");
    const slices = [runtime.sliceImage(image, { enableOcr: false }), runtime.sliceImage(image, { enableOcr: false })];
    await entered.promise;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(releases[0]).not.toHaveBeenCalled();
    pause.resolve();
    const results = await Promise.all(slices);
    expect(results.every((res) => res.warnings[0]?.includes("fallback_layout"))).toBe(true);
    expect(create).toHaveBeenCalledTimes(5);
    expect(create.mock.calls[4]?.[1]).toMatchObject({ executionProviders: ["wasm"] });
    await runtime.dispose();
    for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
  });

  it("invalidates a failed fallback and reinitializes cleanly", async () => {
    const { releases } = mockSessions(async (index) => {
      if (!index) throw new Error("GPU failed");
      return empty;
    }, 4);
    const runtime = new ExamSliceRuntime(config);
    vi.spyOn(runtime, "resolveBackend").mockResolvedValue("webgpu");
    await expect(runtime.sliceImage(image, { enableOcr: false })).rejects.toThrow("session creation");
    await runtime.sliceImage(image, { enableOcr: false });
    await runtime.dispose();
    expect(releases).toHaveLength(8);
    for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
  });

  it("warns and falls back when a decoder omits a block without ignoring it", async () => {
    mockSessions(async (index) => index === 0 ? layout : {
      role_logits: { data: roleScores([ROLE_B_QUESTION, ROLE_B_QUESTION]) },
      attach_logits: { data: new Float32Array(4) },
      mat_ref_logits: { data: new Float32Array(4) },
    });
    vi.spyOn(grouper, "decodeNeuralGroupTree").mockImplementationOnce((blocks) => ({
      nodes: [], ignoredBlockIds: ["B1"], orderedBlocks: [...blocks].reverse(),
    }));
    const runtime = new ExamSliceRuntime(config);
    const result = await runtime.sliceImage(image, { enableOcr: false });
    expect(result.warnings[0]).toMatch(/neural_grouper_fallback:.*omitted/);
    expect(result.nodes.flatMap((node) => node.blockIds)).toEqual(["B1", "B2"]);
    await runtime.dispose();
  });

  it("retains layout-only text regions, forwards neural order to VLM and preserves the draft on partial output", async () => {
    mockSessions(async (index) => index === 0 ? layout : {
      role_logits: { data: roleScores([ROLE_B_QUESTION, ROLE_IGNORE]) },
      order_logits: { data: new Float32Array([0, -10, 10, 0]) },
      attach_logits: { data: new Float32Array(4) },
      mat_ref_logits: { data: new Float32Array(4) },
    });
    let request = "";
    const runtime = new ExamSliceRuntime({ ...config, fetchFn: async (url, init) => {
      if (!String(url).endsWith("/completions")) return modelFetch(url, init);
      request = String(init?.body);
      const content = JSON.stringify({ nodes: [{ id: "AI", nodeType: "question", blockIds: ["B1"] }] });
      return Response.json({ choices: [{ message: { content } }] });
    } });
    const result = await runtime.sliceImage(image, {
      enableOcr: false, vlm: { baseUrl: "https://example.invalid", model: "test" },
    });
    expect(result.atomicBlocks.map((b) => [b.id, b.readingOrder])).toEqual([["B2", 0], ["B1", 1]]);
    expect(request.indexOf("B2 [text]")).toBeLessThan(request.indexOf("B1 [text]"));
    expect(result.warnings[0]).toMatch(/byok_vlm_fallback:Incomplete/);
    expect(result.ignoredBlockIds).toEqual([]);
    expect(result.nodes.map((n) => n.bboxes[0])).toEqual(result.atomicBlocks.map((b) => b.bbox));
    const preview = await runtime.sliceImage(image, { enableOcr: false, enableNeuralGrouper: false });
    expect(preview.nodes).toHaveLength(2);
    await runtime.dispose();
  });
});

describe("bounded downloads and cache isolation", () => {
  it("coalesces cold loads without sharing mutable bytes or mixing unchecked sources", async () => {
    const cache = new MemoryModelCache();
    const write = vi.spyOn(cache, "set");
    const fetchFn = vi.fn(async (url: RequestInfo | URL) => new Response(String(url).includes("/A/") ? "A" : "B"));
    const loader = (baseUrl: string) => new ModelLoader({ cache, baseUrl, verifySha256: false, fetchFn });
    const a = loader("https://user:password@example.invalid/A?token=secret");
    const [first, second] = await Promise.all([a.loadBytes("ocr-dict"), a.loadBytes("ocr-dict")]);
    first[0] = 0;
    expect(second[0]).toBe(65);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]?.[0]).not.toMatch(/password|secret|token/);
    expect(await loader("https://example.invalid/B").loadText("ocr-dict")).toBe("B");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it.each(["verified", "unchecked", "progress", "timeout", "abort"])("cancels and unlocks a %s stream", async (scenario) => {
    const cancelled = vi.fn();
    const controller = new AbortController();
    const stream = new ReadableStream<Uint8Array>({
      start(c) { c.enqueue(new Uint8Array(3)); },
      cancel: cancelled,
    });
    let signal: AbortSignal | null | undefined;
    const onProgress = vi.fn(() => {
      if (scenario === "progress") throw new Error("progress failed");
      if (scenario === "abort") controller.abort();
    });
    const loader = new ModelLoader({
      cache: new MemoryModelCache(), signal: controller.signal, timeoutMs: scenario === "timeout" ? 20 : 1000,
      maxBytes: scenario === "unchecked" ? 2 : 10, verifySha256: scenario === "verified",
      manifest: { ...DEFAULT_MODEL_MANIFEST, artifacts: DEFAULT_MODEL_MANIFEST.artifacts.map((a) => ({ ...a, sizeBytes: 2 })) },
      fetchFn: async (_, init) => {
        signal = init?.signal;
        return new Response(stream);
      },
      onProgress,
    });
    const pattern = scenario === "progress" ? /progress failed/ : scenario === "timeout" ? /timed out/
      : scenario === "abort" ? /abort/i : /size mismatch/;
    await expect(loader.loadText("ocr-dict")).rejects.toThrow(pattern);
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
    expect(stream.locked).toBe(false);
    expect(signal).toBeInstanceOf(AbortSignal);
    if (scenario === "verified" || scenario === "unchecked") expect(onProgress).not.toHaveBeenCalled();
    else expect(signal?.aborted).toBe(true);
  });

  it("keeps the shared request alive when only one subscriber cancels", async () => {
    const cache = new MemoryModelCache();
    const controller = new AbortController();
    const gate = deferred();
    const entered = deferred();
    const fetchFn = vi.fn(async (_: RequestInfo | URL, init?: RequestInit) => {
      entered.resolve();
      await gate.promise;
      init?.signal?.throwIfAborted();
      return new Response("ok");
    });
    const options = { cache, fetchFn, verifySha256: false };
    const a = new ModelLoader({ ...options, signal: controller.signal }).loadText("ocr-dict");
    const b = new ModelLoader(options).loadText("ocr-dict");
    await entered.promise;
    controller.abort();
    await expect(a).rejects.toThrow(/abort/i);
    gate.resolve();
    expect(await b).toBe("ok");
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it("aborts sibling fetches on a failed required download", async () => {
    const signals: AbortSignal[] = [];
    const runtime = new ExamSliceRuntime({
      preferredBackend: "wasm",
      fetchFn: async (url, init) => {
        if (String(url).includes("doclayout")) return new Response(null, { status: 404 });
        signals.push(init!.signal!);
        return new Promise<Response>(() => {});
      },
    });
    await expect(runtime.initModels()).rejects.toThrow(/404/);
    expect(signals).toHaveLength(5);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it.each(["directory", "write"])("continues after OPFS %s failure", async (failure) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const abort = vi.fn(async () => {});
    const dir = {
      getFileHandle: async () => ({
        getFile: async () => { throw new Error("missing"); },
        createWritable: async () => ({
          abort, write: async () => { throw new Error("quota"); },
        }),
      }),
    };
    vi.stubGlobal("navigator", { storage: {
      getDirectory: async () => {
        if (failure === "directory") throw new Error("denied");
        return { getDirectoryHandle: async () => dir };
      },
    } });
    const runtime = new ExamSliceRuntime();
    const loader = new ModelLoader({ cache: runtime.cache, verifySha256: false, fetchFn: modelFetch });
    expect(await loader.loadText("ocr-dict")).toBe("A");
    expect(warn).toHaveBeenCalledOnce();
    if (failure === "write") expect(abort).toHaveBeenCalledOnce();
  });
});

describe("worker protocol", () => {
  function worker() {
    const messages: WorkerResponse[] = [];
    const scope = {
      onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
      postMessage: (message: WorkerResponse) => { messages.push(message); },
    };
    attachWorker(scope);
    return { messages, send: (data: unknown) => scope.onmessage!(new MessageEvent("message", { data })) };
  }

  it("rejects invalid and duplicate requests and suppresses stale progress and ready", async () => {
    const { messages, send } = worker();
    const gate = deferred();
    const entered = deferred();
    const dispose = vi.spyOn(ExamSliceRuntime.prototype, "dispose");
    vi.spyOn(ExamSliceRuntime.prototype, "initModels").mockImplementation(async (options) => {
      entered.resolve();
      await gate.promise;
      options?.onProgress?.({ stage: "load_models", message: "late" });
      return "wasm";
    });
    send(null);
    send({ id: "unknown", type: "bad" });
    send({ id: "bad", type: "sliceImage", image: null });
    send({ id: "one", type: "init", config: {} });
    await entered.promise;
    send({ id: "one", type: "dispose" });
    send({ id: "two", type: "dispose" });
    gate.resolve();
    await vi.waitFor(() => expect(messages.at(-1)?.type).toBe("disposed"));
    expect(messages.map((m) => m.type)).toEqual(["error", "error", "error", "error", "error", "disposed"]);
    expect(messages[3]).toMatchObject({ id: "", message: expect.stringMatching(/duplicate/i) });
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("disposes replaced runtimes and drains a slice using the supplied byte range", async () => {
    const { messages, send } = worker();
    const dispose = vi.spyOn(ExamSliceRuntime.prototype, "dispose");
    const gate = deferred();
    const entered = deferred();
    vi.spyOn(ExamSliceRuntime.prototype, "initModels").mockResolvedValue("wasm");
    const slice = vi.spyOn(ExamSliceRuntime.prototype, "sliceImage").mockImplementation(async () => {
      entered.resolve();
      await gate.promise;
      return new ExamSliceRuntime().sliceBlocks({ imageWidth: 1, imageHeight: 1, blocks: [] });
    });
    send({ id: "a", type: "init", config: {} });
    await vi.waitFor(() => expect(messages[0]?.type).toBe("ready"));
    send({ id: "b", type: "init", config: {} });
    const buffer = new Uint8Array([0, 0, 0, 0, 1, 2, 3, 255, 42]).buffer;
    send({ id: "c", type: "sliceImage", image: { width: 1, height: 1, buffer, byteOffset: 4, byteLength: 4 } });
    await entered.promise;
    send({ id: "d", type: "dispose" });
    expect(dispose).toHaveBeenCalledOnce();
    expect(Array.from(slice.mock.calls[0]![0].data)).toEqual([1, 2, 3, 255]);
    gate.resolve();
    await vi.waitFor(() => expect(messages.at(-1)?.type).toBe("disposed"));
    expect(messages.map((m) => m.type)).toEqual(["ready", "ready", "result", "disposed"]);
    expect(dispose).toHaveBeenCalledTimes(2);
  });
});

describe("decoder guardrails", () => {
  it.each([ROLE_I_MATERIAL, ROLE_I_SUBQ])("recovers an orphan role %i despite later anchors", (role) => {
    const blocks = [block("Intro", 0), block("Another", 1), block("Last", 2)];
    const roles = role === ROLE_I_MATERIAL
      ? [role, ROLE_B_MATERIAL, ROLE_B_QUESTION] : [role, ROLE_B_QUESTION, ROLE_B_SUBQ];
    const scores = new Float32Array(9);
    const result = decodeNeuralGroupTree(blocks, roleScores(roles), scores, scores);
    expect(result.nodes[0]?.blockIds).toEqual(["B0"]);
    expect(new Set(flattenNodes(result.nodes).flatMap((node) => node.blockIds))).toEqual(new Set(["B0", "B1", "B2"]));
  });

  it("resolves restarted question numbers in the figure's own section", () => {
    const blocks = [
      block("第一卷", 0, "title"), block("1. First", 1),
      block("第二卷", 2, "title"), block("1. Second", 3),
      block("", 4, "figure"), block("第1题图", 5, "caption"),
    ];
    const scores = new Float32Array(36);
    const result = decodeNeuralGroupTree(blocks, roleScores([
      ROLE_B_SECTION, ROLE_B_QUESTION, ROLE_B_SECTION, ROLE_B_QUESTION, ROLE_I_QUESTION, ROLE_B_SECTION,
    ]), scores, scores);
    expect(result.nodes[0]?.children[0]?.blockIds).toEqual(["B1"]);
    expect(result.nodes[1]?.children[0]?.blockIds).toEqual(["B3", "B4", "B5"]);
  });

  it("rejects incompatible metadata before tensor allocation", () => {
    expect(parseGrouperVocab(JSON.stringify(vocab))).toEqual(vocab);
    for (const invalid of [{ vocab: null }, { vocab: [] }, { vocab: { bad: -1 } },
      { geomDim: 10 }, { maxCharLen: 1e12 }, { roles: [] }, { blockTypes: ["text"] }]) {
      expect(() => parseGrouperVocab(JSON.stringify({ ...vocab, ...invalid }))).toThrow();
    }
  });

  it("validates RGBA views before model loads and rejects invalid tensor dimensions", async () => {
    const fetchFn = vi.fn(modelFetch);
    const runtime = new ExamSliceRuntime({ ...config, fetchFn });
    for (const width of [0, -1, NaN, Infinity, .5]) {
      await expect(runtime.sliceImage({ ...image, width })).rejects.toThrow();
    }
    await expect(runtime.sliceImage({ ...image, data: image.data.subarray(1) })).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
    const data = new Uint8ClampedArray([0, 0, 0, 0, 255, 0, 0, 255]).subarray(4);
    expect(prepareDocLayoutTensor({ width: 1, height: 1, data }, 1).imageData[0]).toBe(1);
    expect(() => prepareOcrRecBatchTensor([{ width: 2, height: 1, data }])).toThrow();
    expect(() => prepareDocLayoutTensor(image, 0)).toThrow();
  });

  it("filters nonfinite detections and preserves every index for invalid ordering logits", () => {
    const boxes = new Float32Array([2, NaN, 0, 0, 90, 90, 2, .99, 0, 0, Infinity, 90]);
    expect(decodeDocLayoutDetections(boxes, 100, 100)).toEqual([]);
    const map = new Float32Array(16).fill(.8);
    map[0] = NaN;
    map[5] = Infinity;
    expect(decodeOcrDetHeatmap(map, 4, 4, 3, 3, 12, 12)[0]?.score).toBeCloseTo(.8);
    const blocks = [block("A", 0), { ...block("B", 1), bbox: [120, 5, 210, 30] as const }];
    expect(computeNeuralReadingOrder(blocks, new Float32Array([0, NaN, 1, 0]))).toEqual([0, 1]);
  });
});

describe("remote contract validation", () => {
  const blocks = [block("1. First", 0), block("2. Second", 1)];
  const first = { id: "Q1", nodeType: "question", blockIds: ["B0"] };
  const second = { id: "Q2", nodeType: "question", blockIds: ["B1"] };
  const payload = { imageWidth: 120, imageHeight: 60, imageBase64: "AA==", mimeType: "image/jpeg" };
  const draft = materializeVlmNodes({ nodes: [first, second] }, blocks).nodes;

  it("rejects ambiguous, incomplete, or contradictory refinements", () => {
    for (const response of [
      { nodes: [first] },
      { nodes: [first, { ...second, id: "Q1" }] },
      { nodes: [first, { ...second, blockIds: ["B0", "B1"] }] },
      { nodes: [first, { ...second, blockIds: ["B1", "B1"] }] },
      { nodes: [first, { ...second, blockIds: ["B1", "unknown"] }] },
      { nodes: [first, { ...second, sharedRefIds: ["M9"] }] },
      { nodes: [first, second], ignoredBlockIds: ["B1"] },
      { nodes: [first], ignoredBlockIds: ["B1"] },
    ]) {
      expect(() => materializeVlmNodes(response, blocks, draft)).toThrow();
    }
  });

  it("rejects invalid Pro envelopes, page fields and nested nodes", async () => {
    const node = draft[0]!;
    for (const response of [
      { code: "FAILED", data: { nodes: [] } },
      { data: { nodes: [] } },
      { code: 0, data: { imageWidth: -1, nodes: [] } },
      { code: 0, data: { nodes: [{ ...node, children: [{}] }] } },
      { code: 0, data: { nodes: [{ ...node, bboxes: [[1, 1, 1, 1]] }] } },
      { code: 0, data: { nodes: [], atomicBlocks: [{}] } },
    ]) {
      const client = new ProCloudClient({ apiKey: "test" }, async () => Response.json(response));
      await expect(client.sliceImage(payload)).rejects.toThrow();
    }
  });

  it("caps decoded bytes for both remote clients before parsing JSON", async () => {
    const fetchFn = async () => new Response("超限", { headers: { "content-length": "2" } });
    const pro = new ProCloudClient({ apiKey: "test", maxResponseBytes: 4 }, fetchFn);
    const vlm = new OpenAiCompatibleVlmRefiner({ baseUrl: "https://example.invalid", model: "test", maxResponseBytes: 4 }, fetchFn);
    await expect(pro.sliceImage(payload)).rejects.toThrow(/exceeded 4 bytes/);
    await expect(vlm.refine({ atomicBlocks: blocks, draftNodes: draft })).rejects.toThrow(/exceeded 4 bytes/);
  });
});

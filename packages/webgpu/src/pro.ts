import type { AtomicBlock, BBox, PageSliceResult, QuestionNode } from "@examslice/core";

export interface ProCloudConfig {
  /**
   * Commercial Pro Cloud API base URL (defaults to `https://api.examslice.dev`).
   */
  endpointUrl?: string;
  apiKey: string;
  timeoutMs?: number;
}

export interface ProSliceImagePayload {
  imageBase64: string;
  mimeType: string;
  imageWidth: number;
  imageHeight: number;
}

const DEFAULT_PRO_ENDPOINT = "https://api.examslice.dev";

export function isProCloudConfigured(config?: ProCloudConfig | null): config is ProCloudConfig {
  return Boolean(config && config.apiKey.trim().length > 0);
}

interface RawProResponse {
  code?: number;
  message?: string;
  data?: {
    imageWidth?: number;
    imageHeight?: number;
    atomicBlocks?: AtomicBlock[];
    ignoredBlockIds?: string[];
    nodes?: QuestionNode[];
    warnings?: string[];
    stageTimings?: Array<{ stage: string; durationMs: number }>;
  };
}

/**
 * Drop-in client for upgrading `createExamSlicer({ mode: "pro", pro: { apiKey } })`
 * to the commercial high-precision cloud engine (97%+ F1, handwriting erasure, LaTeX & Word export)
 * without changing downstream consumer code.
 */
export class ProCloudClient {
  readonly config: ProCloudConfig;
  private readonly fetchFn: typeof fetch;

  constructor(config: ProCloudConfig, fetchFn?: typeof fetch) {
    this.config = config;
    this.fetchFn = fetchFn ?? globalThis.fetch.bind(globalThis);
  }

  async sliceImage(payload: ProSliceImagePayload): Promise<PageSliceResult> {
    if (!isProCloudConfigured(this.config)) {
      throw new Error("ExamSlice Pro Cloud mode requires a non-empty `pro.apiKey`");
    }

    const base = (this.config.endpointUrl ?? DEFAULT_PRO_ENDPOINT).replace(/\/+$/, "");
    const url = `${base}/api/v1/splits/slice-image`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 90000);

    try {
      const resp = await this.fetchFn(url, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.apiKey.trim()}`,
        },
        body: JSON.stringify({
          imageBase64: payload.imageBase64,
          mimeType: payload.mimeType,
        }),
      });

      if (!resp.ok) {
        throw new Error(`ExamSlice Pro Cloud request failed (${resp.status} ${resp.statusText})`);
      }

      const envelope = (await resp.json()) as RawProResponse;
      if (typeof envelope.code === "number" && envelope.code !== 0) {
        throw new Error(
          `ExamSlice Pro Cloud error (${envelope.code}): ${envelope.message ?? "unknown"}`,
        );
      }

      const data = envelope.data;
      if (!data || !Array.isArray(data.nodes)) {
        throw new Error("ExamSlice Pro Cloud response missing `data.nodes`");
      }

      return {
        schemaVersion: "0.1.0",
        imageWidth: data.imageWidth ?? payload.imageWidth,
        imageHeight: data.imageHeight ?? payload.imageHeight,
        backendUsed: "webgpu",
        atomicBlocks: Array.isArray(data.atomicBlocks) ? data.atomicBlocks : [],
        ignoredBlockIds: Array.isArray(data.ignoredBlockIds) ? data.ignoredBlockIds : [],
        nodes: data.nodes.map((n) => ({
          ...n,
          bboxes: (n.bboxes ?? []) as BBox[],
          figureBboxes: (n.figureBboxes ?? []) as BBox[],
          children: n.children ?? [],
        })),
        stageTimings: Array.isArray(data.stageTimings) ? data.stageTimings : [],
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

import {
  type AtomicBlock,
  type BBox,
  flattenNodes,
  isValidBbox,
  type PageSliceResult,
  type QuestionNode,
  validatePageSize,
} from "@examslice/core";
import { GROUPER_BLOCK_TYPES } from "./grouper.js";
import { postBoundedJson } from "./response.js";

export interface ProCloudConfig {
  /**
   * Commercial Pro Cloud API base URL (defaults to `https://api.examslice.dev`).
   */
  endpointUrl?: string;
  apiKey: string;
  timeoutMs?: number;
  maxResponseBytes?: number;
}

export interface ProSliceImagePayload {
  imageBase64: string;
  mimeType: string;
  imageWidth: number;
  imageHeight: number;
  enableDeskew?: boolean;
}

const DEFAULT_PRO_ENDPOINT = "https://api.examslice.dev";

export function isProCloudConfigured(config?: ProCloudConfig | null): config is ProCloudConfig {
  return Boolean(config && config.apiKey.trim().length > 0);
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((s) => typeof s === "string");
}

function uniqueNonEmptyStrings(value: unknown): value is string[] {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") return false;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) return false;
    seen.add(trimmed);
  }
  return true;
}

function box(value: unknown): value is BBox {
  return Array.isArray(value) && value.length === 4 && isValidBbox(value as unknown as BBox);
}

function validBlock(value: unknown): value is AtomicBlock {
  return (
    record(value) &&
    typeof value.id === "string" &&
    !!value.id.trim() &&
    GROUPER_BLOCK_TYPES.some((type) => type === value.blockType) &&
    typeof value.text === "string" &&
    Number.isFinite(value.confidence) &&
    box(value.bbox) &&
    (value.columnIndex === undefined || Number.isInteger(value.columnIndex)) &&
    (value.readingOrder === undefined || Number.isInteger(value.readingOrder))
  );
}

function validNodes(value: unknown, seen = new Set<string>(), depth = 0): value is QuestionNode[] {
  return (
    depth <= 32 &&
    Array.isArray(value) &&
    value.every((node: unknown) => {
      if (!record(node) || typeof node.id !== "string") return false;
      const trimmedId = node.id.trim();
      if (!trimmedId || seen.has(trimmedId)) return false;
      seen.add(trimmedId);
      return (
        (node.nodeType === "section" ||
          node.nodeType === "material" ||
          node.nodeType === "question" ||
          node.nodeType === "sub_question") &&
        typeof node.label === "string" &&
        typeof node.text === "string" &&
        uniqueNonEmptyStrings(node.blockIds) &&
        uniqueNonEmptyStrings(node.sharedRefIds) &&
        Array.isArray(node.bboxes) &&
        node.bboxes.length > 0 &&
        node.bboxes.every(box) &&
        Array.isArray(node.figureBboxes) &&
        node.figureBboxes.every(box) &&
        validNodes(node.children, seen, depth + 1)
      );
    })
  );
}

function normalizeNodes(nodes: readonly QuestionNode[]): QuestionNode[] {
  return nodes.map((node) => ({
    ...node,
    id: node.id.trim(),
    blockIds: node.blockIds.map((id) => id.trim()),
    sharedRefIds: node.sharedRefIds.map((id) => id.trim()),
    children: normalizeNodes(node.children),
  }));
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

  async sliceImage(payload: ProSliceImagePayload, signal?: AbortSignal): Promise<PageSliceResult> {
    if (!isProCloudConfigured(this.config)) {
      throw new Error("ExamSlice Pro Cloud mode requires a non-empty `pro.apiKey`");
    }

    const base = (this.config.endpointUrl ?? DEFAULT_PRO_ENDPOINT).replace(/\/+$/, "");
    const url = `${base}/api/v1/splits/slice-image`;
    const envelope = await postBoundedJson(
      this.fetchFn,
      url,
      {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.apiKey.trim()}`,
        },
        body: JSON.stringify({
          imageBase64: payload.imageBase64,
          mimeType: payload.mimeType,
          ...(payload.enableDeskew !== undefined ? { enableDeskew: payload.enableDeskew } : {}),
        }),
      },
      {
        service: "ExamSlice Pro Cloud",
        signal,
        timeoutMs: this.config.timeoutMs ?? 90_000,
        maxResponseBytes: this.config.maxResponseBytes,
      },
    );
    if (!record(envelope) || envelope.code !== 0 || !record(envelope.data)) {
      throw new Error("Invalid ExamSlice Pro Cloud response envelope");
    }
    const {
      imageWidth = payload.imageWidth,
      imageHeight = payload.imageHeight,
      nodes,
      atomicBlocks = [],
      ignoredBlockIds = [],
      stageTimings = [],
      warnings = [],
    } = envelope.data;
    if (
      typeof imageWidth !== "number" ||
      typeof imageHeight !== "number" ||
      !validNodes(nodes) ||
      !Array.isArray(atomicBlocks) ||
      !atomicBlocks.every(validBlock) ||
      !uniqueNonEmptyStrings(ignoredBlockIds) ||
      !strings(warnings) ||
      !Array.isArray(stageTimings) ||
      !stageTimings.every(
        (t) =>
          record(t) &&
          typeof t.stage === "string" &&
          typeof t.durationMs === "number" &&
          Number.isFinite(t.durationMs) &&
          t.durationMs >= 0,
      )
    ) {
      throw new Error("Invalid ExamSlice Pro Cloud page data");
    }
    validatePageSize(imageWidth, imageHeight);
    const inBounds = ([x1, y1, x2, y2]: BBox) =>
      x1 >= 0 && y1 >= 0 && x2 <= imageWidth && y2 <= imageHeight;
    const hasAtomicBlocks = envelope.data.atomicBlocks !== undefined;
    const normalizedBlocks = atomicBlocks.map((block) => ({ ...block, id: block.id.trim() }));
    const blockIds = new Set(normalizedBlocks.map((block) => block.id));
    if (
      blockIds.size !== normalizedBlocks.length ||
      normalizedBlocks.some((block) => !inBounds(block.bbox))
    ) {
      throw new Error("Invalid ExamSlice Pro Cloud atomic block bounds or duplicate ID");
    }
    const normalizedIgnored = ignoredBlockIds.map((id) => id.trim());
    const ignored = new Set(normalizedIgnored);
    if (hasAtomicBlocks && normalizedIgnored.some((id) => !blockIds.has(id))) {
      throw new Error("ExamSlice Pro Cloud ignored block does not exist in atomicBlocks");
    }
    const normalizedNodes = normalizeNodes(nodes);
    const all = flattenNodes(normalizedNodes);
    const nodeIds = new Set(all.map((node) => node.id));
    for (const node of all) {
      if (!node.bboxes.every(inBounds) || !node.figureBboxes.every(inBounds)) {
        throw new Error("ExamSlice Pro Cloud bounding box outside page");
      }
      if (node.sharedRefIds.some((id) => id === node.id || !nodeIds.has(id))) {
        throw new Error("Invalid ExamSlice Pro Cloud shared reference");
      }
      if (node.blockIds.some((id) => ignored.has(id))) {
        throw new Error("ExamSlice Pro Cloud block is both ignored and assigned");
      }
      if (hasAtomicBlocks && node.blockIds.some((id) => !blockIds.has(id))) {
        throw new Error("ExamSlice Pro Cloud node references unknown atomic block");
      }
    }
    return {
      schemaVersion: "0.1.0",
      imageWidth,
      imageHeight,
      backendUsed: "webgpu",
      atomicBlocks: normalizedBlocks,
      ignoredBlockIds: normalizedIgnored,
      nodes: normalizedNodes,
      stageTimings,
      warnings,
    };
  }
}

import {
  type AtomicBlock,
  type BBox,
  buildPerColumnBboxes,
  flattenNodes,
  type QuestionNode,
  type QuestionNodeType,
} from "@examslice/core";
import { postBoundedJson } from "./response.js";

export interface ByokVlmConfig {
  baseUrl: string;
  apiKey?: string;
  model: string;
  timeoutMs?: number;
  maxResponseBytes?: number;
}

export interface VlmRefineInput {
  imageDataUrl?: string;
  atomicBlocks: readonly AtomicBlock[];
  draftNodes: readonly QuestionNode[];
  draftIgnoredBlockIds?: readonly string[];
}

export interface VlmRefineResult {
  nodes: QuestionNode[];
  ignoredBlockIds: string[];
  modelUsed: string;
}

export interface VlmRefiner {
  refine(input: VlmRefineInput, signal?: AbortSignal): Promise<VlmRefineResult>;
}

const GENERIC_BYOK_SYSTEM_PROMPT = [
  "You are an exam-paper question grouping assistant.",
  "Given ordered layout/OCR blocks (B1..Bn) from a single exam page, group them into clean top-level nodes.",
  'Return strictly valid JSON: {"nodes":[{"id":"Q1","nodeType":"section|material|question|sub_question","label":"Q1","blockIds":["B1","B2"],"sharedRefIds":[]}],"ignoredBlockIds":[]}.',
  "Rules:",
  "1. Keep options (A/B/C/D), sub-questions ((1)/(2)), and diagrams attached to their parent question.",
  "2. Ignore running headers, page numbers, and exam cover notices in ignoredBlockIds.",
  "3. Every block ID must appear exactly once in nodes or ignoredBlockIds.",
].join("\n");

export function isByokVlmConfigured(config?: ByokVlmConfig | null): config is ByokVlmConfig {
  if (!config) return false;
  return config.baseUrl.trim().length > 0 && config.model.trim().length > 0;
}

function nodeType(raw: unknown): QuestionNodeType {
  if (raw === "section" || raw === "material" || raw === "question" || raw === "sub_question") {
    return raw;
  }
  throw new Error("Invalid VLM node type");
}

function ids(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    throw new Error("Invalid or repeated VLM IDs");
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") {
      throw new Error("Invalid or repeated VLM IDs");
    }
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) {
      throw new Error("Invalid or repeated VLM IDs");
    }
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function extractBalancedJsonObjects(text: string): Record<string, unknown>[] {
  const objects: Record<string, unknown>[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "{") {
      i += 1;
      continue;
    }
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let j = i; j < text.length; j += 1) {
      const ch = text[j];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end > i) {
      try {
        const parsed: unknown = JSON.parse(text.slice(i, end + 1));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          objects.push(parsed as Record<string, unknown>);
          i = end + 1;
          continue;
        }
      } catch {
        // Ignore non-JSON brace expressions (e.g. prose `{B1, B2}` or LaTeX `\frac{1}{2}`).
      }
    }
    i += 1;
  }
  return objects;
}

function extractFencedBlocks(text: string): string[] {
  const blocks: string[] = [];
  const lines = text.split(/\r?\n/);
  let inFence = false;
  let current: string[] = [];
  for (const line of lines) {
    if (!inFence) {
      if (/^\s*```(?:[A-Za-z0-9_-]+)?\s*$/.test(line)) {
        inFence = true;
        current = [];
      }
    } else if (/^\s*```\s*$/.test(line)) {
      blocks.push(current.join("\n"));
      inFence = false;
      current = [];
    } else {
      current.push(line);
    }
  }
  return blocks;
}

function pickPreferredJsonObject(
  candidates: readonly Record<string, unknown>[],
): Record<string, unknown> | undefined {
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const candidate = candidates[i];
    if (candidate && Object.hasOwn(candidate, "nodes")) {
      return candidate;
    }
  }
  return candidates[candidates.length - 1];
}

/**
 * Extracts a JSON object from raw LLM/VLM text (handling optional ```json fences,
 * multiple fenced blocks, inline backticks inside JSON strings, and prose/LaTeX braces).
 */
export function extractJsonObjectFromText(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fencedCandidates: Record<string, unknown>[] = [];
  for (const block of extractFencedBlocks(trimmed)) {
    fencedCandidates.push(...extractBalancedJsonObjects(block));
  }
  const fromFence = pickPreferredJsonObject(fencedCandidates);
  if (fromFence) return fromFence;

  const fromFullText = pickPreferredJsonObject(extractBalancedJsonObjects(trimmed));
  if (fromFullText) return fromFullText;

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    throw new Error("VLM JSON root must be an object");
  } catch (error) {
    if (error instanceof Error && error.message === "VLM JSON root must be an object") {
      throw error;
    }
    throw new Error("VLM response did not contain a JSON object");
  }
}

/**
 * Maps a raw VLM grouping payload back onto verified `AtomicBlock` bboxes and texts.
 */
export function materializeVlmNodes(
  payload: Record<string, unknown>,
  atomicBlocks: readonly AtomicBlock[],
  draftNodes: readonly QuestionNode[] = [],
  draftIgnoredBlockIds: readonly string[] = [],
): { nodes: QuestionNode[]; ignoredBlockIds: string[] } {
  const remaining = new Map(atomicBlocks.map((b) => [b.id, b]));
  const content = new Set(flattenNodes(draftNodes).flatMap((n) => n.blockIds));
  const allowedIgnored = new Set(draftIgnoredBlockIds);
  const nodeIds = new Set<string>();
  const nodes: QuestionNode[] = [];
  const ignoredBlockIds = ids(payload.ignoredBlockIds === undefined ? [] : payload.ignoredBlockIds);
  for (const id of ignoredBlockIds) {
    const block = remaining.get(id);
    if (
      !block ||
      content.has(id) ||
      (!allowedIgnored.has(id) && block.blockType !== "header" && block.blockType !== "footer")
    ) {
      throw new Error("Invalid ignored VLM block");
    }
    remaining.delete(id);
  }
  if (!Array.isArray(payload.nodes) || (!payload.nodes.length && remaining.size > 0)) {
    throw new Error("Missing VLM nodes");
  }
  for (const raw of payload.nodes) {
    if (
      !raw ||
      typeof raw !== "object" ||
      typeof raw.id !== "string" ||
      !raw.id.trim() ||
      nodeIds.has(raw.id.trim()) ||
      (raw.label !== undefined && typeof raw.label !== "string") ||
      (raw.children !== undefined && (!Array.isArray(raw.children) || raw.children.length))
    ) {
      throw new Error("Invalid or repeated VLM node");
    }
    const id = raw.id.trim();
    nodeIds.add(id);
    const blockIds = ids(raw.blockIds);
    if (blockIds.length === 0) throw new Error("Empty VLM node");
    const blocks = blockIds.map((blockId) => {
      const block = remaining.get(blockId);
      if (!block) throw new Error("Unknown or repeated VLM block");
      remaining.delete(blockId);
      return block;
    });
    const bboxes = buildPerColumnBboxes(blocks);
    if (bboxes.length === 0) throw new Error("Invalid VLM node bounding boxes");
    const figureBboxes: BBox[] = blocks.filter((b) => b.blockType === "figure").map((b) => b.bbox);
    nodes.push({
      id,
      nodeType: nodeType(raw.nodeType),
      label: raw.label?.trim() || id,
      blockIds,
      sharedRefIds: ids(raw.sharedRefIds === undefined ? [] : raw.sharedRefIds),
      bboxes,
      figureBboxes,
      text: blocks
        .map((b) => b.text.trim())
        .filter(Boolean)
        .join("\n"),
      children: [],
    });
  }
  for (const node of nodes) {
    if (node.sharedRefIds.some((id) => id === node.id || !nodeIds.has(id))) {
      throw new Error("Invalid VLM reference");
    }
  }
  if (remaining.size) throw new Error("Incomplete VLM block coverage");
  return { nodes, ignoredBlockIds };
}

/**
 * OpenAI-compatible BYOK VLM refiner supporting OpenAI, Qwen/DashScope, Gemini OpenAI compat,
 * and local Ollama / vLLM endpoints.
 */
export class OpenAiCompatibleVlmRefiner implements VlmRefiner {
  readonly config: ByokVlmConfig;
  private readonly fetchFn: typeof fetch;

  constructor(config: ByokVlmConfig, fetchFn?: typeof fetch) {
    this.config = config;
    this.fetchFn = fetchFn ?? globalThis.fetch.bind(globalThis);
  }

  async refine(input: VlmRefineInput, signal?: AbortSignal): Promise<VlmRefineResult> {
    const endpoint = `${this.config.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const blockSummary = input.atomicBlocks
      .map((b) => {
        const box = b.bbox.map((n) => Math.round(n)).join(",");
        const txt = b.text.replace(/\s+/g, " ").slice(0, 140);
        return `${b.id} [${b.blockType}] (${box}): ${txt}`;
      })
      .join("\n");

    const userContent: Array<Record<string, unknown>> = [
      {
        type: "text",
        text: `Group these ordered exam page blocks into questions:\n${blockSummary}`,
      },
    ];
    if (input.imageDataUrl) {
      userContent.push({
        type: "image_url",
        image_url: { url: input.imageDataUrl },
      });
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.config.apiKey?.trim()) {
      headers.Authorization = `Bearer ${this.config.apiKey.trim()}`;
    }

    const data = (await postBoundedJson(
      this.fetchFn,
      endpoint,
      {
        headers,
        body: JSON.stringify({
          model: this.config.model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: GENERIC_BYOK_SYSTEM_PROMPT },
            { role: "user", content: userContent },
          ],
        }),
      },
      {
        service: "BYOK VLM",
        signal,
        timeoutMs: this.config.timeoutMs ?? 60_000,
        maxResponseBytes: this.config.maxResponseBytes,
      },
    )) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content) {
      throw new Error("BYOK VLM returned an empty message content");
    }
    const parsed = extractJsonObjectFromText(content);
    const { nodes, ignoredBlockIds } = materializeVlmNodes(
      parsed,
      input.atomicBlocks,
      input.draftNodes,
      input.draftIgnoredBlockIds,
    );
    return {
      nodes,
      ignoredBlockIds,
      modelUsed: this.config.model,
    };
  }
}

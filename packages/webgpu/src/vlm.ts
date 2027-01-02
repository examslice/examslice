import { readBoundedJson } from "./response.js";
import {
  buildPerColumnBboxes,
  flattenNodes,
  type AtomicBlock,
  type BBox,
  type QuestionNode,
  type QuestionNodeType,
} from "@examslice/core";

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
  refine(input: VlmRefineInput): Promise<VlmRefineResult>;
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
  if (!Array.isArray(raw) || !raw.every((id) => typeof id === "string" && id.trim()) ||
      new Set(raw).size !== raw.length) {
    throw new Error("Invalid or repeated VLM IDs");
  }
  return raw;
}

/**
 * Extracts a JSON object from raw LLM/VLM text (handling optional ```json fences).
 */
export function extractJsonObjectFromText(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace < 0 || lastBrace <= firstBrace) {
    throw new Error("VLM response did not contain a JSON object");
  }
  const parsed: unknown = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("VLM JSON root must be an object");
  }
  return parsed as Record<string, unknown>;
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
    if (!block || content.has(id) ||
        (!allowedIgnored.has(id) && block.blockType !== "header" && block.blockType !== "footer")) {
      throw new Error("Invalid ignored VLM block");
    }
    remaining.delete(id);
  }
  if (!Array.isArray(payload.nodes) || !payload.nodes.length) throw new Error("Missing VLM nodes");
  for (const raw of payload.nodes) {
    if (!raw || typeof raw !== "object" || typeof raw.id !== "string" ||
        !raw.id.trim() || nodeIds.has(raw.id.trim()) ||
        (raw.label !== undefined && typeof raw.label !== "string") ||
        (raw.children !== undefined && (!Array.isArray(raw.children) || raw.children.length))) {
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
    const figureBboxes: BBox[] = blocks.filter((b) => b.blockType === "figure").map((b) => b.bbox);
    nodes.push({
      id,
      nodeType: nodeType(raw.nodeType),
      label: raw.label?.trim() || id,
      blockIds,
      sharedRefIds: ids(raw.sharedRefIds === undefined ? [] : raw.sharedRefIds),
      bboxes: buildPerColumnBboxes(blocks),
      figureBboxes,
      text: blocks.map((b) => b.text.trim()).filter(Boolean).join("\n"),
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

  async refine(input: VlmRefineInput): Promise<VlmRefineResult> {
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
      headers["Authorization"] = `Bearer ${this.config.apiKey.trim()}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 60000);
    try {
      const resp = await this.fetchFn(endpoint, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: this.config.model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: GENERIC_BYOK_SYSTEM_PROMPT },
            { role: "user", content: userContent },
          ],
        }),
      });
      if (!resp.ok) {
        throw new Error(`BYOK VLM request failed (${resp.status} ${resp.statusText})`);
      }
      const data = (await readBoundedJson(resp, controller.signal, this.config.maxResponseBytes)) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content) {
        throw new Error("BYOK VLM returned an empty message content");
      }
      const parsed = extractJsonObjectFromText(content);
      const { nodes, ignoredBlockIds } = materializeVlmNodes(
        parsed, input.atomicBlocks, input.draftNodes, input.draftIgnoredBlockIds,
      );
      return {
        nodes,
        ignoredBlockIds,
        modelUsed: this.config.model,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

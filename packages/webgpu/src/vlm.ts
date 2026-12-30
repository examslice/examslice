import {
  unionBboxes,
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
}

export interface VlmRefineInput {
  imageDataUrl?: string;
  atomicBlocks: readonly AtomicBlock[];
  draftNodes: readonly QuestionNode[];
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
  "3. Every content block ID should appear at most once in nodes or ignoredBlockIds.",
].join("\n");

export function isByokVlmConfigured(config?: ByokVlmConfig | null): config is ByokVlmConfig {
  if (!config) return false;
  return config.baseUrl.trim().length > 0 && config.model.trim().length > 0;
}

interface RawVlmNode {
  id?: unknown;
  nodeType?: unknown;
  label?: unknown;
  blockIds?: unknown;
  sharedRefIds?: unknown;
}

function normalizeNodeType(raw: unknown): QuestionNodeType {
  if (raw === "section" || raw === "material" || raw === "question" || raw === "sub_question") {
    return raw;
  }
  return "question";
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
): { nodes: QuestionNode[]; ignoredBlockIds: string[] } {
  const blockMap = new Map<string, AtomicBlock>();
  for (const blk of atomicBlocks) {
    blockMap.set(blk.id, blk);
  }

  const rawNodes = Array.isArray(payload["nodes"]) ? (payload["nodes"] as RawVlmNode[]) : [];
  const rawIgnored = Array.isArray(payload["ignoredBlockIds"])
    ? payload["ignoredBlockIds"].filter((v): v is string => typeof v === "string" && blockMap.has(v))
    : [];

  const nodes: QuestionNode[] = [];
  let seq = 0;

  for (const rn of rawNodes) {
    if (!rn || typeof rn !== "object") continue;
    const ids = Array.isArray(rn.blockIds)
      ? rn.blockIds.filter((v): v is string => typeof v === "string" && blockMap.has(v))
      : [];
    if (ids.length === 0) continue;

    const blocks = ids
      .map((id) => blockMap.get(id))
      .filter((b): b is AtomicBlock => b !== undefined);
    const merged = unionBboxes(blocks.map((b) => b.bbox));
    const figureBboxes: BBox[] = blocks
      .filter((b) => b.blockType === "figure")
      .map((b) => b.bbox);

    seq += 1;
    const nodeType = normalizeNodeType(rn.nodeType);
    const id = typeof rn.id === "string" && rn.id.trim() ? rn.id.trim() : `Q${seq}`;
    const label = typeof rn.label === "string" && rn.label.trim() ? rn.label.trim() : id;
    const sharedRefIds = Array.isArray(rn.sharedRefIds)
      ? rn.sharedRefIds.filter((v): v is string => typeof v === "string")
      : [];

    nodes.push({
      id,
      nodeType,
      label,
      blockIds: ids,
      sharedRefIds,
      bboxes: merged ? [merged] : [],
      figureBboxes,
      text: blocks
        .map((b) => b.text.trim())
        .filter(Boolean)
        .join("\n"),
      children: [],
    });
  }

  return { nodes, ignoredBlockIds: rawIgnored };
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
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("BYOK VLM returned an empty message content");
      }
      const parsed = extractJsonObjectFromText(content);
      const { nodes, ignoredBlockIds } = materializeVlmNodes(parsed, input.atomicBlocks);
      if (nodes.length === 0) {
        throw new Error("BYOK VLM produced zero valid question nodes");
      }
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

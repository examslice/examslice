import type { AtomicBlock, QuestionNode } from "@examslice/core";

export interface ByokVlmConfig {
  baseUrl: string;
  apiKey?: string;
  model: string;
  timeoutMs?: number;
}

export interface VlmRefineInput {
  imageDataUrl: string;
  atomicBlocks: readonly AtomicBlock[];
  draftNodes: readonly QuestionNode[];
}

export interface VlmRefiner {
  refine(input: VlmRefineInput): Promise<QuestionNode[]>;
}

/**
 * Placeholder OpenAI-compatible BYOK VLM refiner interface.
 * Keeps ExamSlice 100% local by default while allowing opt-in strong VLM refinement.
 */
export function isByokVlmConfigured(config?: ByokVlmConfig | null): config is ByokVlmConfig {
  if (!config) return false;
  return config.baseUrl.trim().length > 0 && config.model.trim().length > 0;
}

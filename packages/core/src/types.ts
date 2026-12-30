export type BBox = readonly [x1: number, y1: number, x2: number, y2: number];

export type BlockType =
  | "text"
  | "title"
  | "figure"
  | "table"
  | "formula"
  | "caption"
  | "header"
  | "footer"
  | "other";

export type QuestionNodeType = "section" | "material" | "question" | "sub_question";

export type ExecutionBackend = "webgpu" | "wasm";

export interface AtomicBlock {
  id: string;
  blockType: BlockType;
  bbox: BBox;
  text: string;
  confidence: number;
  columnIndex?: number;
  readingOrder?: number;
}

export interface QuestionNode {
  id: string;
  nodeType: QuestionNodeType;
  label: string;
  blockIds: string[];
  sharedRefIds: string[];
  bboxes: BBox[];
  figureBboxes: BBox[];
  text: string;
  children: QuestionNode[];
}

export interface StageTiming {
  stage: string;
  durationMs: number;
}

export interface SliceOptions {
  enableDeskew?: boolean;
  enableAntiMergeSplit?: boolean;
  enableHeuristicGuardrails?: boolean;
  preferredBackend?: ExecutionBackend | "auto";
}

export interface PageSliceResult {
  schemaVersion: "0.1.0";
  imageWidth: number;
  imageHeight: number;
  backendUsed: ExecutionBackend;
  atomicBlocks: AtomicBlock[];
  ignoredBlockIds: string[];
  nodes: QuestionNode[];
  stageTimings: StageTiming[];
  warnings: string[];
}

export * from "@examslice/core";
export * from "@examslice/webgpu";

import { ExamSliceRuntime, type WebGpuRuntimeConfig } from "@examslice/webgpu";

/**
 * Creates a ready-to-use local-first ExamSlice runtime instance.
 */
export function createExamSlicer(config: WebGpuRuntimeConfig = {}): ExamSliceRuntime {
  return new ExamSliceRuntime(config);
}

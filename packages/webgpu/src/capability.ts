import type { ExecutionBackend } from "@examslice/core";

export interface WebGpuCapability {
  webgpuSupported: boolean;
  recommendedBackend: ExecutionBackend;
  adapterName: string | null;
  reason: string | null;
}

interface NavigatorWithGpu {
  gpu?: {
    requestAdapter: () => Promise<{
      info?: {
        vendor?: string;
        architecture?: string;
        device?: string;
        description?: string;
      };
    } | null>;
  };
}

/**
 * Safely probes browser WebGPU availability and recommends either `"webgpu"` or `"wasm"`.
 */
export async function detectWebGpuCapability(): Promise<WebGpuCapability> {
  const nav =
    typeof navigator !== "undefined" ? (navigator as unknown as NavigatorWithGpu) : undefined;
  if (!nav?.gpu) {
    return {
      webgpuSupported: false,
      recommendedBackend: "wasm",
      adapterName: null,
      reason: "navigator.gpu is unavailable in this environment",
    };
  }

  try {
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) {
      return {
        webgpuSupported: false,
        recommendedBackend: "wasm",
        adapterName: null,
        reason: "No compatible WebGPU adapter found",
      };
    }
    const info = adapter.info;
    const label =
      info?.description ||
      [info?.vendor, info?.architecture, info?.device].filter(Boolean).join(" ") ||
      "WebGPU Adapter";
    return {
      webgpuSupported: true,
      recommendedBackend: "webgpu",
      adapterName: label,
      reason: null,
    };
  } catch (error) {
    return {
      webgpuSupported: false,
      recommendedBackend: "wasm",
      adapterName: null,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

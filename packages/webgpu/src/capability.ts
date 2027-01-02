import type { ExecutionBackend } from "@examslice/core";

export interface WebGpuCapability {
  webgpuSupported: boolean;
  shaderF16Supported?: boolean;
  recommendedBackend: ExecutionBackend;
  adapterName: string | null;
  reason: string | null;
}

interface NavigatorWithGpu {
  gpu?: {
    requestAdapter: () => Promise<{
      features?: {
        has?: (feature: string) => boolean;
      };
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
 * Safely probes browser WebGPU availability and `shader-f16` support,
 * recommending `"webgpu"` only when FP16 ONNX kernels can run natively on GPU
 * without silent per-node CPU/GPU fallback copies.
 */
export async function detectWebGpuCapability(): Promise<WebGpuCapability> {
  const nav =
    typeof navigator !== "undefined" ? (navigator as unknown as NavigatorWithGpu) : undefined;
  if (!nav?.gpu) {
    return {
      webgpuSupported: false,
      shaderF16Supported: false,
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
        shaderF16Supported: false,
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

    // Older integrated and mobile GPUs can expose navigator.gpu without shader-f16.
    // When adapter.features is present and shader-f16 is absent, FP16 ONNX weights
    // can fail compilation or trigger silent CPU<->GPU copies slower than pure WASM.
    const hasFeatureProbe = typeof adapter.features?.has === "function";
    const shaderF16Supported = hasFeatureProbe ? Boolean(adapter.features!.has!("shader-f16")) : true;
    if (!shaderF16Supported) {
      return {
        webgpuSupported: true,
        shaderF16Supported: false,
        recommendedBackend: "wasm",
        adapterName: label,
        reason:
          "WebGPU adapter lacks shader-f16 support for FP16 ONNX weights; recommending CPU WASM",
      };
    }

    return {
      webgpuSupported: true,
      shaderF16Supported: true,
      recommendedBackend: "webgpu",
      adapterName: label,
      reason: null,
    };
  } catch (error) {
    return {
      webgpuSupported: false,
      shaderF16Supported: false,
      recommendedBackend: "wasm",
      adapterName: null,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

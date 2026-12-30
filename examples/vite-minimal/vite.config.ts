import { defineConfig } from "vite";

export default defineConfig({
  server: {
    headers: {
      // Enables SharedArrayBuffer for multi-threaded CPU (WASM SIMD) fallback
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["onnxruntime-web"],
  },
});

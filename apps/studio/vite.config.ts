import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_MODELS_DIR = path.resolve(__dirname, "../../models");

/**
 * Serves local FP16 ONNX models from `../../models/` under `/models/*` during development
 * so developers can test real WebGPU inference locally without uploading weights first.
 */
function serveLocalModelsPlugin(): Plugin {
  return {
    name: "examslice-local-models",
    configureServer(server) {
      server.middlewares.use("/models", (req, res, next) => {
        const cleanPath = (req.url ?? "").split("?")[0]?.replace(/^\/+/, "") ?? "";
        if (!cleanPath || cleanPath.includes("..")) {
          next();
          return;
        }
        const filePath = path.join(LOCAL_MODELS_DIR, cleanPath);
        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          next();
          return;
        }
        const stat = fs.statSync(filePath);
        res.setHeader("Content-Length", String(stat.size));
        res.setHeader(
          "Content-Type",
          filePath.endsWith(".json")
            ? "application/json"
            : filePath.endsWith(".txt")
              ? "text/plain; charset=utf-8"
              : "application/octet-stream",
        );
        res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serveLocalModelsPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  optimizeDeps: {
    exclude: ["onnxruntime-web"],
  },
  worker: {
    format: "es",
  },
  server: {
    port: 4173,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  build: {
    target: "es2022",
    outDir: "dist",
  },
});

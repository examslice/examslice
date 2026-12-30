import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_MODELS_DIR = path.resolve(__dirname, "../../models");
const ortPkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "node_modules/onnxruntime-web/package.json"), "utf8"),
) as { version: string };
const ORT_WASM_CDN_URL = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ortPkg.version}/dist/`;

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

/**
 * Removes bundled `ort-wasm-*.wasm` (>25 MiB) from `dist/assets/` in production builds so
 * static hosts with per-file size limits (such as Cloudflare Pages' 25 MiB cap) deploy cleanly.
 * Production Studio loads the matching ONNX Runtime Web WASM binaries from jsDelivr CDN
 * (which serves CORS + `Cross-Origin-Resource-Policy: cross-origin` headers for COOP/COEP).
 */
function stripBundledOrtWasmPlugin(): Plugin {
  const removeOversizedWasm = () => {
    const assetsDir = path.resolve(__dirname, "dist/assets");
    if (!fs.existsSync(assetsDir)) return;
    for (const entry of fs.readdirSync(assetsDir)) {
      if (/^ort-wasm-.*\.wasm$/i.test(entry)) {
        fs.rmSync(path.join(assetsDir, entry), { force: true });
      }
    }
  };
  return {
    name: "examslice-strip-ort-wasm",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (/ort-wasm-.*\.wasm$/i.test(fileName)) {
          delete bundle[fileName];
        }
      }
    },
    closeBundle: removeOversizedWasm,
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serveLocalModelsPlugin(), stripBundledOrtWasmPlugin()],
  define: {
    __ORT_WASM_CDN_URL__: JSON.stringify(ORT_WASM_CDN_URL),
  },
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
    plugins: () => [stripBundledOrtWasmPlugin()],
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

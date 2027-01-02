import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import {
  buildSeoGraph,
  buildStaticPrerenderHtml,
  getRouteSeo,
  seoRouteKeys,
  serializeJsonLd,
} from "./src/seo-schema.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_MODELS_DIR = path.resolve(__dirname, "../../models");
const { version } = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../packages/examslice/package.json"), "utf8"),
) as { version: string };
const manifest = JSON.parse(
  fs.readFileSync(path.join(LOCAL_MODELS_DIR, "manifest.json"), "utf8"),
) as { artifacts: { filename: string; required: boolean; sizeBytes: number }[] };
const localModelsAvailable = manifest.artifacts.every(({ filename, required, sizeBytes }) => {
  if (!required) return true;
  const stat = fs.statSync(path.join(LOCAL_MODELS_DIR, filename), { throwIfNoEntry: false });
  return stat?.isFile() && stat.size === sizeBytes;
});
const ortPkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "node_modules/onnxruntime-web/package.json"), "utf8"),
) as { version: string };
const ORT_WASM_CDN_URL = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ortPkg.version}/dist/`;

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, () => "&amp;")
    .replace(/"/g, () => "&quot;")
    .replace(/</g, () => "&lt;")
    .replace(/>/g, () => "&gt;");
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, () => "&amp;").replace(/</g, () => "&lt;").replace(/>/g, () => "&gt;");
}

/**
 * Serves local FP16 ONNX models from `../../models/` under `/models/*` during development
 * so developers can test real WebGPU inference locally without uploading weights first.
 */
function serveLocalModelsPlugin(): Plugin {
  return {
    name: "examslice-local-models",
    configureServer(server) {
      server.middlewares.use("/models", (req, res, next) => {
        const cleanPath = (req.url ?? "").split("?")[0]?.replace(/^\/+/, () => "") ?? "";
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

/**
 * Emits static per-route, per-locale HTML files (default ZH at `/`, EN at `/en/`,
 * plus backward-compatible ZH aliases at `/zh-CN/`) so search crawlers and link
 * unfurlers read exact localized `<title>`, `<meta>`, `canonical`, `hreflang`,
 * Open Graph, and JSON-LD without executing JavaScript.
 */
function generateMultilingualSeoHtmlPlugin(): Plugin {
  return {
    name: "examslice-multilingual-seo-html",
    apply: "build",
    closeBundle() {
      const distDir = path.resolve(__dirname, "dist");
      const baseIndexPath = path.join(distDir, "index.html");
      if (!fs.existsSync(baseIndexPath)) return;

      const templateHtml = fs.readFileSync(baseIndexPath, "utf8");
      const renderHtmlFor = (routeKey: string, locale: "en" | "zh"): string => {
        const { meta, htmlLang, zhUrl, enUrl, canonicalUrl } = getRouteSeo(routeKey, locale);
        const ogLocale = locale === "zh" ? "zh_CN" : "en_US";
        const ogLocaleAlt = locale === "zh" ? "en_US" : "zh_CN";

        const jsonLd = serializeJsonLd(buildSeoGraph(routeKey, locale, version));
        const prerenderHtml = buildStaticPrerenderHtml(routeKey, locale);

        return templateHtml
          .replace(/<html\s+lang="[^"]*"/i, () => `<html lang="${htmlLang}"`)
          .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtmlText(meta.title)}</title>`)
          .replace(
            /<meta\s+name="description"[\s\S]*?content="[^"]*"\s*\/>/i,
            () => `<meta name="description" content="${escapeHtmlAttr(meta.description)}" />`,
          )
          .replace(
            /<meta\s+name="keywords"[\s\S]*?content="[^"]*"\s*\/>/i,
            () => `<meta name="keywords" content="${escapeHtmlAttr(meta.keywords)}" />`,
          )
          .replace(
            /<link\s+rel="canonical"\s+href="[^"]*"\s*\/>/i,
            () => `<link rel="canonical" href="${canonicalUrl}" />`,
          )
          .replace(
            /<link\s+rel="alternate"\s+hreflang="en"\s+href="[^"]*"\s*\/>/i,
            () => `<link rel="alternate" hreflang="en" href="${enUrl}" />`,
          )
          .replace(
            /<link\s+rel="alternate"\s+hreflang="zh-CN"\s+href="[^"]*"\s*\/>/i,
            () => `<link rel="alternate" hreflang="zh-CN" href="${zhUrl}" />`,
          )
          .replace(
            /<link\s+rel="alternate"\s+hreflang="x-default"\s+href="[^"]*"\s*\/>/i,
            () => `<link rel="alternate" hreflang="x-default" href="${zhUrl}" />`,
          )
          .replace(
            /<meta\s+property="og:locale"\s+content="[^"]*"\s*\/>/i,
            () => `<meta property="og:locale" content="${ogLocale}" />`,
          )
          .replace(
            /<meta\s+property="og:locale:alternate"\s+content="[^"]*"\s*\/>/i,
            () => `<meta property="og:locale:alternate" content="${ogLocaleAlt}" />`,
          )
          .replace(
            /<meta\s+property="og:url"\s+content="[^"]*"\s*\/>/i,
            () => `<meta property="og:url" content="${canonicalUrl}" />`,
          )
          .replace(
            /<meta\s+property="og:title"\s+content="[^"]*"\s*\/>/i,
            () => `<meta property="og:title" content="${escapeHtmlAttr(meta.title)}" />`,
          )
          .replace(
            /<meta\s+property="og:description"[\s\S]*?content="[^"]*"\s*\/>/i,
            () => `<meta property="og:description" content="${escapeHtmlAttr(meta.description)}" />`,
          )
          .replace(
            /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/>/i,
            () => `<meta name="twitter:title" content="${escapeHtmlAttr(meta.title)}" />`,
          )
          .replace(
            /<meta\s+name="twitter:description"[\s\S]*?content="[^"]*"\s*\/>/i,
            () => `<meta name="twitter:description" content="${escapeHtmlAttr(meta.description)}" />`,
          )
          .replace(
            /<script\s+id="examslice-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
            () => `<script id="examslice-jsonld" type="application/ld+json">\n${jsonLd}\n    </script>`,
          )
          .replace(
            /<div\s+id="root">[\s\S]*?<\/div>/i,
            () => `<div id="root">${prerenderHtml}</div>`,
          );
      };

      for (const routeKey of seoRouteKeys) {
        const sub = routeKey === "/" ? "" : routeKey.replace(/^\/+/, () => "");
        const targets: Array<{ locale: "en" | "zh"; outFile: string }> = [
          {
            locale: "zh",
            outFile: sub ? path.join(distDir, sub, "index.html") : path.join(distDir, "index.html"),
          },
          {
            locale: "en",
            outFile: sub
              ? path.join(distDir, "en", sub, "index.html")
              : path.join(distDir, "en", "index.html"),
          },
          {
            locale: "zh",
            outFile: sub
              ? path.join(distDir, "zh-CN", sub, "index.html")
              : path.join(distDir, "zh-CN", "index.html"),
          },
        ];

        for (const t of targets) {
          fs.mkdirSync(path.dirname(t.outFile), { recursive: true });
          fs.writeFileSync(t.outFile, renderHtmlFor(routeKey, t.locale), "utf8");
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [
    {
      name: "examslice-html-graph",
      transformIndexHtml: (html) =>
        html.replace("__EXAMSLICE_GRAPH__", () => serializeJsonLd(buildSeoGraph("/", "zh", version))),
    },
    react(),
    tailwindcss(),
    serveLocalModelsPlugin(),
    stripBundledOrtWasmPlugin(),
    generateMultilingualSeoHtmlPlugin(),
  ],
  define: {
    __EXAMSLICE_VERSION__: JSON.stringify(version),
    __LOCAL_MODELS_AVAILABLE__: JSON.stringify(localModelsAvailable),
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
    rollupOptions: {
      // The SDK barrel also exports the inference runtime. Studio runs ONNX
      // exclusively in the separately bundled worker, never on the UI thread.
      treeshake: {
        moduleSideEffects: (id) => !id.includes("/onnxruntime-web/dist/"),
      },
    },
    outDir: "dist",
  },
});

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_MODELS_DIR = path.resolve(__dirname, "../../models");
const { version } = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "package.json"), "utf8"),
) as { version: string };
const manifest = JSON.parse(
  fs.readFileSync(path.join(LOCAL_MODELS_DIR, "manifest.json"), "utf8"),
) as { artifacts: { filename: string; required: boolean; sizeBytes: number }[] };
const localModelsAvailable = manifest.artifacts.every(({ filename, required, sizeBytes }) => {
  if (!required) return true;
  const stat = fs.statSync(path.join(LOCAL_MODELS_DIR, filename), { throwIfNoEntry: false });
  return stat?.isFile() && stat.size === sizeBytes;
});
const SITE_ORIGIN = "https://examslice.cc";
const ortPkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "node_modules/onnxruntime-web/package.json"), "utf8"),
) as { version: string };
const ORT_WASM_CDN_URL = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ortPkg.version}/dist/`;

interface RouteSeoEntry {
  title: string;
  description: string;
  keywords: string;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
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
      const routesMeta = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, "src/seo-routes.json"), "utf8"),
      ) as Record<string, { en: RouteSeoEntry; zh: RouteSeoEntry }>;

      const renderHtmlFor = (routeKey: string, locale: "en" | "zh"): string => {
        const meta = routesMeta[routeKey]?.[locale];
        if (!meta) return templateHtml;
        const cleanRoute = routeKey === "/" ? "/" : routeKey;
        const zhUrl = cleanRoute === "/" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${cleanRoute}`;
        const enUrl =
          cleanRoute === "/" ? `${SITE_ORIGIN}/en/` : `${SITE_ORIGIN}/en${cleanRoute}`;
        const canonicalUrl = locale === "en" ? enUrl : zhUrl;
        const htmlLang = locale === "zh" ? "zh-CN" : "en";
        const ogLocale = locale === "zh" ? "zh_CN" : "en_US";
        const ogLocaleAlt = locale === "zh" ? "en_US" : "zh_CN";

        const faqItems =
          locale === "zh"
            ? [
                {
                  q: "ExamSlice 可以在浏览器纯本地离线切分试卷而不上传服务器吗？",
                  a: "可以。ExamSlice 通过 WebGPU 与 CPU WebAssembly 在浏览器 Web Worker 内完成版面检测、题号 OCR 与 3.35 MB 纯 2D 版面图分组，权重经 SHA-256 校验后缓存在本地 OPFS，试卷图片与 PDF 零上传。",
                },
                {
                  q: "没有独立显卡或不支持 WebGPU 的电脑能运行 ExamSlice 吗？",
                  a: "可以。默认 preferredBackend: 'auto' 会在 WebGPU 不可用时自动无感降级至 CPU WebAssembly（WASM），配置 COOP/COEP 响应头后可开启多线程 SIMD 加速。",
                },
                {
                  q: "如何在 React 或 Vue 3 项目中集成 ExamSlice？",
                  a: "安装官方 @examslice/react（React 18/19）或 @examslice/vue（Vue 3），内置自动释放 ONNX/WebGPU 显存的 useExamSlicer()、直接解析 File/Blob/Canvas，以及零样式依赖的交互式切框组件 <ExamSliceCanvas />。",
                },
                {
                  q: "ExamSlice 与 PaddleOCR、MinerU、Docling 有什么区别？",
                  a: "PaddleOCR、MinerU、Docling 是 Python 服务端通用 OCR 与文档转 Markdown 工具；ExamSlice 是专为试卷打造的浏览器端原生引擎，直接输出大题 -> 主题 -> 小问 -> 附图多级嵌套树与跨栏多段框，并提供前端交互改框 SDK。",
                },
                {
                  q: "支持内网或自有 CDN 托管 ONNX 模型权重吗？",
                  a: "支持。将 models/ 权重托管到任意带 CORS 头的静态文件服务，并在 createExamSlicer() 或 useExamSlicer() 中传入 modelBaseUrl 即可。",
                },
                {
                  q: "ExamSlice 开源版和 Spilt 商用高精度版有什么区别？",
                  a: "开源版（Apache-2.0，零 VLM，88.2% F1@50）适合清晰单页扫描件与多页 PDF 的前端本地切题；Spilt 商用版（97.7% F1@50）提供超长图自动拆页、拍照展平、手写擦除、8B SoM VLM 复核、跨页续题拼接、Word/Typst 排版、OMR 阅卷及 K-12 私有化套件。",
                },
              ]
            : [
                {
                  q: "Can ExamSlice split exam papers offline in the browser without uploading images?",
                  a: "Yes. ExamSlice runs layout detection, cue OCR, and its 3.35 MB Pure-2D Layout-Graph grouper inside a browser Web Worker via WebGPU or CPU WebAssembly. Weights are SHA-256 verified and cached in local OPFS so exam images and PDFs never leave the device.",
                },
                {
                  q: "Does ExamSlice work on machines without a GPU or WebGPU?",
                  a: "Yes. With preferredBackend set to 'auto', ExamSlice automatically falls back to CPU WebAssembly (WASM) whenever WebGPU is unavailable, with optional multi-threaded WASM SIMD via COOP/COEP headers.",
                },
                {
                  q: "How do I integrate ExamSlice into a React or Vue 3 app?",
                  a: "Install @examslice/react for React 18/19 or @examslice/vue for Vue 3. Both provide useExamSlicer() with automatic ONNX/WebGPU disposal, direct File/Blob/Canvas decoding, and the zero-CSS interactive <ExamSliceCanvas /> editor.",
                },
                {
                  q: "How is ExamSlice different from PaddleOCR, MinerU, or Docling?",
                  a: "PaddleOCR, MinerU, and Docling are Python server-side general OCR and PDF-to-Markdown tools. ExamSlice is a browser-native TypeScript/ONNX engine built specifically for exam papers, outputting nested Section -> Material -> Question -> Sub-Question -> Linked Figure trees with cross-column bboxes and interactive React/Vue box editors.",
                },
                {
                  q: "Can I self-host the ONNX model weights on a private CDN or intranet?",
                  a: "Yes. Host the models/ directory on any static server with CORS enabled and pass modelBaseUrl to createExamSlicer() or useExamSlicer().",
                },
                {
                  q: "When should I choose ExamSlice Open Source vs. Spilt Commercial Pro?",
                  a: "Choose ExamSlice Open Source (Apache-2.0, 0 VLM, 88.2% F1@50) for zero-upload browser splitting of clean scans and PDFs; choose Spilt Commercial Pro (97.7% F1@50) for ultra-tall stitched screenshots, perspective deskew, handwriting erasure, 8B SoM VLM refinement, cross-page stitching, OMML Word/Typst export, and K-12 OMR grading.",
                },
              ];

        const jsonLd = JSON.stringify(
          {
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "SoftwareApplication",
                "@id": `${SITE_ORIGIN}/#software`,
                name: "ExamSlice",
                applicationCategory: "DeveloperApplication",
                operatingSystem: "Web Browser (WebGPU, WebAssembly CPU)",
                softwareVersion: version,
                license: "https://www.apache.org/licenses/LICENSE-2.0",
                url: canonicalUrl,
                codeRepository: "https://github.com/examslice/examslice",
                programmingLanguage: ["TypeScript", "JavaScript"],
                inLanguage: locale === "zh" ? ["zh-CN", "en"] : ["en", "zh-CN"],
                sameAs: [
                  "https://github.com/examslice/examslice",
                  "https://www.npmjs.com/package/examslice",
                  "https://www.npmjs.com/package/@examslice/react",
                  "https://www.npmjs.com/package/@examslice/vue",
                  "https://www.npmjs.com/package/@examslice/elements",
                  "https://huggingface.co/examslice/examslice-models",
                  "https://www.modelscope.cn/models/neatfold/examslice-models",
                ],
                featureList:
                  locale === "zh"
                    ? [
                        "浏览器本地 WebGPU 与纯 CPU (WASM) 零上传推理",
                        "3.35 MB 纯 2D 版面图网络与递归 XY-Cut 多栏切分",
                        "大题 -> 材料/主试题 -> 小问 -> 关联附图多级嵌套树",
                        "官方 TypeScript、React (@examslice/react) 与 Vue 3 (@examslice/vue) SDK",
                        "交互式切框画布与独立题图/附图 PNG 导出",
                      ]
                    : [
                        "100% in-browser WebGPU & CPU (WASM) inference with zero uploads",
                        "3.35 MB Pure-2D Layout-Graph Transformer + Recursive XY-Cut multi-column splitting",
                        "Nested Section -> Material/Question -> Sub-Question -> Linked Figure hierarchy",
                        "Official TypeScript, React (@examslice/react), and Vue 3 (@examslice/vue) SDKs",
                        "Interactive SVG bounding-box editor and standalone PNG/JSON export",
                      ],
                offers: {
                  "@type": "Offer",
                  price: "0",
                  priceCurrency: locale === "zh" ? "CNY" : "USD",
                },
                description: meta.description,
              },
              {
                "@type": "FAQPage",
                "@id": `${canonicalUrl}#faq`,
                inLanguage: htmlLang,
                mainEntity: faqItems.map((item) => ({
                  "@type": "Question",
                  name: item.q,
                  acceptedAnswer: {
                    "@type": "Answer",
                    text: item.a,
                  },
                })),
              },
            ],
          },
          null,
          2,
        );

        return templateHtml
          .replace(/<html\s+lang="[^"]*"/i, `<html lang="${htmlLang}"`)
          .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(meta.title)}</title>`)
          .replace(
            /<meta\s+name="description"[\s\S]*?content="[^"]*"\s*\/>/i,
            `<meta name="description" content="${escapeHtmlAttr(meta.description)}" />`,
          )
          .replace(
            /<meta\s+name="keywords"[\s\S]*?content="[^"]*"\s*\/>/i,
            `<meta name="keywords" content="${escapeHtmlAttr(meta.keywords)}" />`,
          )
          .replace(
            /<link\s+rel="canonical"\s+href="[^"]*"\s*\/>/i,
            `<link rel="canonical" href="${canonicalUrl}" />`,
          )
          .replace(
            /<link\s+rel="alternate"\s+hreflang="en"\s+href="[^"]*"\s*\/>/i,
            `<link rel="alternate" hreflang="en" href="${enUrl}" />`,
          )
          .replace(
            /<link\s+rel="alternate"\s+hreflang="zh-CN"\s+href="[^"]*"\s*\/>/i,
            `<link rel="alternate" hreflang="zh-CN" href="${zhUrl}" />`,
          )
          .replace(
            /<link\s+rel="alternate"\s+hreflang="x-default"\s+href="[^"]*"\s*\/>/i,
            `<link rel="alternate" hreflang="x-default" href="${zhUrl}" />`,
          )
          .replace(
            /<meta\s+property="og:locale"\s+content="[^"]*"\s*\/>/i,
            `<meta property="og:locale" content="${ogLocale}" />`,
          )
          .replace(
            /<meta\s+property="og:locale:alternate"\s+content="[^"]*"\s*\/>/i,
            `<meta property="og:locale:alternate" content="${ogLocaleAlt}" />`,
          )
          .replace(
            /<meta\s+property="og:url"\s+content="[^"]*"\s*\/>/i,
            `<meta property="og:url" content="${canonicalUrl}" />`,
          )
          .replace(
            /<meta\s+property="og:title"\s+content="[^"]*"\s*\/>/i,
            `<meta property="og:title" content="${escapeHtmlAttr(meta.title)}" />`,
          )
          .replace(
            /<meta\s+property="og:description"[\s\S]*?content="[^"]*"\s*\/>/i,
            `<meta property="og:description" content="${escapeHtmlAttr(meta.description)}" />`,
          )
          .replace(
            /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/>/i,
            `<meta name="twitter:title" content="${escapeHtmlAttr(meta.title)}" />`,
          )
          .replace(
            /<meta\s+name="twitter:description"[\s\S]*?content="[^"]*"\s*\/>/i,
            `<meta name="twitter:description" content="${escapeHtmlAttr(meta.description)}" />`,
          )
          .replace(
            /<script\s+id="examslice-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
            `<script id="examslice-jsonld" type="application/ld+json">\n${jsonLd}\n    </script>`,
          );
      };

      for (const routeKey of Object.keys(routesMeta)) {
        const sub = routeKey === "/" ? "" : routeKey.replace(/^\/+/, "");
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
      name: "examslice-html-version",
      transformIndexHtml: (html) => html.replaceAll("__EXAMSLICE_VERSION__", version),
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

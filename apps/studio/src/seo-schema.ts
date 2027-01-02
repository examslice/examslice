import type { Locale } from "./i18n.js";
import routes from "./seo-routes.json";

export const SITE_ORIGIN = "https://examslice.cc";

const faq = [
  {
    qZh: "ExamSlice 可以在浏览器纯本地离线切分试卷而不上传服务器吗？",
    qEn: "Can ExamSlice split exam papers offline in the browser without uploading?",
    aZh: "本地模式下试卷不会上传。Studio 使用 Web Worker，直接调用 SDK 则在调用线程运行。首次启动通常需联网下载 ORT WASM 和 ONNX 权重。浏览器允许时权重持久保存在 OPFS，存储被拒时只能依赖临时内存，刷新可能需要重新下载。",
    aEn: "Local mode keeps documents on the device. Studio uses a Web Worker. Direct SDK calls run on the calling thread. First use normally downloads ORT WASM and ONNX weights. OPFS can persist verified weights when permitted. If storage is denied, in-memory fallback is temporary and reloads may need the network.",
  },
  {
    qZh: "没有独立显卡或不支持 WebGPU 的电脑能运行吗？",
    qEn: "Does ExamSlice work on machines without a GPU or WebGPU?",
    aZh: '可以。默认 preferredBackend: "auto" 在 WebGPU 不可用或算子异常时会自动无感降级至 CPU WebAssembly（WASM），开启 COOP/COEP 响应头可启用多线程 SIMD 加速。Studio 使用 PDF.js 兼容版渲染 PDF。',
    aEn: 'Yes. With preferredBackend: "auto", ExamSlice falls back transparently to CPU WebAssembly (WASM) when WebGPU is unavailable, with optional multi-threaded SIMD via COOP/COEP headers. Studio uses the PDF.js legacy build for PDFs.',
  },
  {
    qZh: "如何在 React、Vue 3 或原生 HTML / 其他前端框架中快速集成？",
    qEn: "How do I integrate ExamSlice into React, Vue 3, or vanilla HTML / other frameworks?",
    aZh: "安装官方 @examslice/react（React 18/19）、@examslice/vue（Vue 3）或无框架 Web Component 包 @examslice/elements（原生 HTML、Svelte、Angular、Solid 与 CDN ESM），使用 useExamSlicer() 或 ExamSliceController 管理显存生命周期，并配合零样式依赖的 <ExamSliceCanvas /> / <exam-slice-canvas> 实现交互式改框与画框。",
    aEn: "Install @examslice/react (React 18/19), @examslice/vue (Vue 3), or the framework-agnostic Web Component package @examslice/elements (Vanilla HTML, Svelte, Angular, Solid, or CDN ESM). They ship useExamSlicer() / ExamSliceController with automatic ONNX/WebGPU disposal, direct File/Blob/Canvas decoding, and zero-CSS <ExamSliceCanvas /> / <exam-slice-canvas> interactive overlays.",
  },
  {
    qZh: "ExamSlice 与 PaddleOCR、MinerU、Docling 有什么区别？",
    qEn: "How is ExamSlice different from PaddleOCR, MinerU, or Docling?",
    aZh: "PaddleOCR、MinerU、Docling 是 Python 服务端通用 OCR 与 PDF 转 Markdown 工具；ExamSlice 是专为试卷打造的浏览器原生引擎，直接输出大题 -> 主题 -> 小问 -> 附图多级嵌套树、跨栏多段框与前端交互改框 SDK。",
    aEn: "PaddleOCR, MinerU, and Docling are Python server-side general OCR and PDF-to-Markdown tools. ExamSlice is a browser-native TypeScript/ONNX engine purpose-built for exam papers, outputting nested Section -> Material -> Question -> Sub-Question -> Linked Figure trees with cross-column bboxes.",
  },
  {
    qZh: "支持内网或自有 CDN 托管模型权重吗？",
    qEn: "Can I self-host model weights on a private CDN or intranet?",
    aZh: "隔离网络部署需在内网托管应用、models/ 全部文件及与 onnxruntime-web 版本匹配的 WASM 和模块文件。设置 modelBaseUrl 和 wasmPaths 指向对应目录，跨域时需配置 CORS。",
    aEn: "For an air-gapped deployment, serve the app, all models/ files and the matching onnxruntime-web WASM and module files internally. Set modelBaseUrl and wasmPaths to those directories and enable CORS for cross-origin resources.",
  },
  {
    qZh: "开源版和 Spilt 商用高精度版怎么选？",
    qEn: "When should I choose ExamSlice Open Source vs. Spilt Commercial Pro?",
    aZh: "开源版（Apache-2.0，零 VLM，88.2% F1@50）适合清晰单页扫描件与多页 PDF 的前端本地切题；若需 97.7% F1 精度、超长拼接长图拆页、拍照展平、手写擦除、跨页续题拼接、Word/Typst 排版与 OMR 阅卷，请选择 Spilt 商用高精度版。",
    aEn: "Choose ExamSlice Open Source (Apache-2.0, 0 VLM, 88.2% F1@50) for zero-upload browser splitting of clean scans and PDFs; choose Spilt Commercial Pro (97.7% F1@50) for ultra-tall screenshots, perspective deskew, handwriting erasure, cross-page stitching, OMML Word/Typst export, and OMR grading.",
  },
] as const;

export function getFaq(locale: Locale) {
  return faq.map((item) =>
    locale === "zh" ? { q: item.qZh, a: item.aZh } : { q: item.qEn, a: item.aEn },
  );
}

export const seoRouteKeys = Object.keys(routes);

export function getRouteSeo(route: string, locale: Locale) {
  const key = Object.hasOwn(routes, route) ? (route as keyof typeof routes) : "/";
  const zhUrl = SITE_ORIGIN + key;
  const enUrl = `${SITE_ORIGIN}/en${key}`;
  return {
    key,
    meta: routes[key][locale],
    zhUrl,
    enUrl,
    canonicalUrl: locale === "en" ? enUrl : zhUrl,
    htmlLang: locale === "zh" ? "zh-CN" : "en",
  };
}

export function buildSeoGraph(route: string, locale: Locale, version: string) {
  const { key, meta, canonicalUrl, htmlLang } = getRouteSeo(route, locale);
  const software = { "@id": `${SITE_ORIGIN}/#software` };
  const sourceId = `${SITE_ORIGIN}/#source-code`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        ...software,
        name: "ExamSlice",
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Web Browser (WebGPU, WebAssembly CPU)",
        softwareVersion: version,
        license: "https://www.apache.org/licenses/LICENSE-2.0",
        url: `${SITE_ORIGIN}/`,
        subjectOf: { "@id": sourceId },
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
                "官方 TypeScript、React (@examslice/react)、Vue 3 (@examslice/vue) 与 Web Component (@examslice/elements) SDK",
                "交互式切框画布与独立题图/附图 PNG 导出",
              ]
            : [
                "100% in-browser WebGPU & CPU (WASM) inference with zero uploads",
                "3.35 MB Pure-2D Layout-Graph Transformer + Recursive XY-Cut multi-column splitting",
                "Nested Section -> Material/Question -> Sub-Question -> Linked Figure hierarchy",
                "Official TypeScript, React (@examslice/react), Vue 3 (@examslice/vue), and Web Component (@examslice/elements) SDKs",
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
        "@type": "SoftwareSourceCode",
        "@id": sourceId,
        codeRepository: "https://github.com/examslice/examslice",
        programmingLanguage: ["TypeScript", "JavaScript"],
        targetProduct: software,
      },
      {
        "@type": "WebPage",
        "@id": `${canonicalUrl}#page`,
        url: canonicalUrl,
        name: meta.title,
        description: meta.description,
        inLanguage: htmlLang,
        about: software,
      },
      ...(key === "/docs"
        ? [
            {
              "@type": "FAQPage",
              "@id": `${canonicalUrl}#faq`,
              inLanguage: htmlLang,
              mainEntity: getFaq(locale).map(({ q, a }) => ({
                "@type": "Question",
                name: q,
                acceptedAnswer: { "@type": "Answer", text: a },
              })),
            },
          ]
        : []),
    ],
  };
}

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

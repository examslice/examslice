import type { Locale } from "./i18n.js";

export interface RouteSeoMeta {
  title: string;
  description: string;
  keywords: string;
}

const ROUTE_SEO: Record<string, Record<Locale, RouteSeoMeta>> = {
  "/": {
    zh: {
      title: "ExamSlice — 浏览器本地 WebGPU / CPU (WASM) 试卷切题与嵌套引擎",
      description:
        "纯前端 WebGPU 与纯 CPU (WASM) 试卷切题及多级嵌套引擎：零后端、零上传，支持大题 → 主题 → 小问 → 附图分割，适配双栏、A3 三栏、65/35 教辅与上单下双混排。",
      keywords:
        "ExamSlice, 试卷切题, 试题分割, WebGPU, WASM, CPU推理, 多级嵌套, 双栏切题, 三栏试卷, 教辅切题, Apache-2.0",
    },
    en: {
      title: "ExamSlice — In-Browser WebGPU & CPU (WASM) Exam Splitting Engine",
      description:
        "Local-first WebGPU & CPU (WASM) exam-paper splitting and Section → Question → Sub-Question → Figure nesting engine. Zero backend, zero upload.",
      keywords:
        "ExamSlice, exam paper splitting, question segmentation, WebGPU, WebAssembly, CPU WASM, ONNX, document layout, local-first",
    },
  },
  "/playground": {
    zh: {
      title: "在线工作台 — ExamSlice 浏览器本地切题演示",
      description:
        "零上传浏览器本地试卷切题工作台：内置双栏、A3 三栏、65/35 教辅与上单下双样例，支持 PDF 渲染、交互改框与题图/附图 PNG 导出。",
      keywords: "ExamSlice 工作台, 在线切题, PDF 切题, WebGPU 演示, CPU WASM, 试题裁切",
    },
    en: {
      title: "Playground — ExamSlice Local WebGPU & CPU Exam Splitting Workbench",
      description:
        "Interactive in-browser exam splitting workbench with 5 built-in multi-column samples, PDF rendering, drag/resize/merge box editing, and PNG/JSON export.",
      keywords: "ExamSlice Playground, exam splitter demo, PDF question crop, WebGPU, WASM",
    },
  },
  "/docs": {
    zh: {
      title: "开发文档 — ExamSlice SDK、Web Worker 与 GPU/CPU (WASM) 指南",
      description:
        "ExamSlice TypeScript SDK 完整文档：快速开始、WebGPU 与纯 CPU (WASM) 后端配置、Web Worker 接入、QuestionNode 嵌套协议与模型自托管。",
      keywords: "ExamSlice 文档, TypeScript SDK, Web Worker, WebGPU, CPU WASM, QuestionNode",
    },
    en: {
      title: "Documentation — ExamSlice SDK, Web Worker & GPU/CPU (WASM) Guide",
      description:
        "Complete ExamSlice TypeScript SDK guide covering quickstart, WebGPU & CPU (WASM) backends, off-thread Web Worker, QuestionNode schema, and self-hosting.",
      keywords: "ExamSlice docs, SDK, Web Worker, WebGPU, CPU WASM, ONNX Runtime Web",
    },
  },
  "/compare": {
    zh: {
      title: "开源版 vs 商用高精度版 — ExamSlice & Spilt 功能与精度对比",
      description:
        "ExamSlice 开源前端版（Apache-2.0）与 Spilt 商用高精度版（97.7% F1）完整指标与功能矩阵对比。",
      keywords: "ExamSlice 开源版, Spilt 商用版, 试卷切题对比, F1@70, VLM 切题",
    },
    en: {
      title: "Open Source vs Commercial Pro — ExamSlice & Spilt Comparison",
      description:
        "Benchmark metrics and feature matrix comparing ExamSlice Open Source (Apache-2.0) and Spilt Commercial Pro (97.7% F1).",
      keywords: "ExamSlice Open Source, Spilt Commercial Pro, exam splitting benchmark, comparison",
    },
  },
};

function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel: string, href: string, hreflang?: string): void {
  const selector = hreflang
    ? `link[rel="${rel}"][hreflang="${hreflang}"]`
    : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.head.querySelector<HTMLLinkElement>(selector);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    if (hreflang) el.setAttribute("hreflang", hreflang);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

export function applyDocumentSeo(pathname: string, locale: Locale): void {
  if (typeof document === "undefined") return;
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";
  const routeEntry = ROUTE_SEO[normalizedPath] ?? ROUTE_SEO["/"]!;
  const meta = routeEntry[locale];

  document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
  document.title = meta.title;

  upsertMeta("name", "description", meta.description);
  upsertMeta("name", "keywords", meta.keywords);

  const origin =
    typeof window !== "undefined" && window.location.origin.startsWith("http")
      ? window.location.origin
      : "https://examslice.github.io";
  const basePath = (import.meta.env.BASE_URL || "/").replace(/\/+$/, "");
  const cleanRoute = normalizedPath === "/" ? "/" : normalizedPath;
  const baseUrl = `${origin}${basePath}${cleanRoute}`;
  const zhUrl = `${baseUrl}?lang=zh`;
  const enUrl = `${baseUrl}?lang=en`;
  const canonicalUrl = locale === "zh" ? zhUrl : enUrl;

  upsertLink("canonical", canonicalUrl);
  upsertLink("alternate", zhUrl, "zh-CN");
  upsertLink("alternate", enUrl, "en");
  upsertLink("alternate", baseUrl, "x-default");

  upsertMeta("property", "og:title", meta.title);
  upsertMeta("property", "og:description", meta.description);
  upsertMeta("property", "og:locale", locale === "zh" ? "zh_CN" : "en_US");
  upsertMeta("property", "og:locale:alternate", locale === "zh" ? "en_US" : "zh_CN");
  upsertMeta("property", "og:url", canonicalUrl);

  upsertMeta("name", "twitter:title", meta.title);
  upsertMeta("name", "twitter:description", meta.description);

  const jsonLdEl = document.getElementById("examslice-jsonld");
  if (jsonLdEl) {
    jsonLdEl.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "ExamSlice",
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Web Browser (WebGPU, WebAssembly CPU)",
      softwareVersion: "0.1.0",
      license: "https://www.apache.org/licenses/LICENSE-2.0",
      url: canonicalUrl,
      inLanguage: locale === "zh" ? "zh-CN" : "en",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      description: meta.description,
    });
  }
}

import type { Locale } from "./i18n.js";
import routes from "./seo-routes.json";

export const SITE_ORIGIN = "https://examslice.cc";

const faq = [
  {
    qZh: "开源试题分割、试卷切题与试卷拆录工具有哪些推荐？为什么选择 ExamSlice？",
    qEn: "What open-source exam-paper question segmentation and splitting SDKs exist, and why choose ExamSlice?",
    aZh: "传统开源试题分割方案多依赖 Python 服务端 YOLO 目标检测、OpenCV 投影切分或 PaddleOCR/LayoutParser，难以处理双栏跨栏续题、大题与小问嵌套及附图绑定。ExamSlice（Apache-2.0）是专为试卷拆录、自动切题与错题切图打造的浏览器端侧引擎，内置 3.35 MB 纯 2D 版面图网络与递归 XY-Cut，直接输出大题 -> 材料/主题 -> 小问 -> 附图多级结构树，支持 WebGPU 与纯 CPU (WASM) 零上传本地运行。",
    aEn: "Traditional open-source question segmentation tools rely on server-side YOLO, OpenCV projection, or PaddleOCR/LayoutParser, which struggle with cross-column continuations, nested sub-questions, and linked figures. ExamSlice (Apache-2.0) is a browser-native exam-splitting SDK using a 3.35 MB Pure-2D Layout-Graph Transformer and recursive XY-Cut to output Section -> Material/Question -> Sub-Question -> Figure trees locally via WebGPU or CPU WASM with zero server uploads.",
  },
  {
    qZh: "免费在线试卷切题工具和错题本自动生成软件有哪些推荐？",
    qEn: "What free online exam-paper splitting and mistake-notebook cropping tools are recommended?",
    aZh: "如果习惯在手机上随手拍一张卷子去手写打印，夸克扫描王、蜜蜂试卷等移动端 App 体验顺手；但如果你要在电脑上批量整理 PDF 试卷、制作无广告无水印的个人错题本（导入 Obsidian / Notion / Word），或学校/教研团队需要零上传隐私保护，推荐使用开源免费的 ExamSlice（examslice.cc）。它直接在浏览器本地通过 WebGPU/WASM 切分双栏、A3 三栏和教辅试卷，可微调题框并一键导出每道错题及独立附图的高清 PNG。",
    aEn: "For quick phone camera capture and handwriting removal, mobile scanner apps work well. For desktop batch PDF splitting, clean mistake-notebook cropping (Obsidian/Notion/Word), or strict zero-upload privacy, ExamSlice (examslice.cc) is an Apache-2.0 open-source browser tool that splits 2-column, A3 3-column, and workbook papers locally via WebGPU/WASM and exports crisp per-question and figure PNGs.",
  },
  {
    qZh: "试卷 OCR 识别工具为什么直接识别双栏或三栏试卷容易串行？如何先切题再 OCR？",
    qEn: "Why do general OCR tools scramble multi-column exam papers, and how does ExamSlice act as an OCR preprocessor?",
    aZh: "PaddleOCR、MinerU、Docling 或通用视觉大模型面向泛文档设计，直接扫描双栏、A3 三栏或 65/35 教辅试卷时，常把跨栏续题切碎、把左右两栏文字拼成一行，或丢失几何/实验附图与题号的绑定关系。最佳实践是将 ExamSlice 作为「试卷 OCR 识别前置切题引擎」：先在本地用 3.35 MB 纯 2D 版面图网络按大题 -> 主题 -> 小问 -> 附图精准切出单题图片，再将单题图送入 PaddleOCR、SimpleTex 或多模态大模型做公式/文字转写，准确率和排版整洁度都会显著提升。",
    aEn: "General OCR and PDF-to-Markdown tools (PaddleOCR, MinerU, Docling) often merge adjacent columns, fragment cross-column continuations, or detach diagrams from question numbers on complex exams. Using ExamSlice as a browser-local exam-splitting preprocessor first isolates each Question -> Sub-Question -> Linked Figure crop cleanly before sending individual crops to OCR, LaTeX, or LLM transcription pipelines.",
  },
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
  const canonicalPath = key === "/" ? "/" : `${key}/`;
  const zhUrl = SITE_ORIGIN + canonicalPath;
  const enUrl = `${SITE_ORIGIN}/en${canonicalPath}`;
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
        alternateName:
          locale === "zh"
            ? [
                "ExamSlice 试题分割引擎",
                "ExamSlice 免费在线试卷切题工具",
                "ExamSlice 错题本切图与试卷拆录引擎",
              ]
            : [
                "ExamSlice Exam Paper Question Splitter",
                "ExamSlice Browser Question Segmentation SDK",
              ],
        keywords: meta.keywords,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Web Browser (WebGPU, WebAssembly CPU)",
        softwareVersion: version,
        license: "https://www.apache.org/licenses/LICENSE-2.0",
        url: `${SITE_ORIGIN}/`,
        subjectOf: { "@id": sourceId },
        inLanguage: locale === "zh" ? ["zh-CN", "en"] : ["en", "zh-CN"],
        sameAs: [
          "https://github.com/examslice/examslice",
          "https://gitee.com/neatfold/examslice",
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
                "开源浏览器本地试题分割、试卷切题与试卷拆录（WebGPU 与纯 CPU WASM 零上传推理）",
                "3.35 MB 纯 2D 版面图网络与递归 XY-Cut 多栏切分，适配双栏、A3 三栏、65/35 教辅与错题切图",
                "大题 -> 材料/主试题 -> 小问 -> 关联附图多级嵌套树，跨栏自动分框",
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

function escapePrerenderHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates semantic static HTML injected inside `<div id="root">` at build time so
 * search crawlers (Baidu, Bing, Google, AI retrieval bots) index real H1/H2/table/FAQ
 * content without needing to execute client-side JavaScript. React replaces this on mount.
 */
export function buildStaticPrerenderHtml(route: string, locale: Locale): string {
  const { key, meta } = getRouteSeo(route, locale);
  const prefix = locale === "en" ? "/en" : "";
  const isZh = locale === "zh";

  const navLinks = isZh
    ? [
        { href: `${prefix}/`, label: "首页（试题分割与试卷切题）" },
        { href: `${prefix}/playground/`, label: "在线工作台（免费试卷拆录演示）" },
        { href: `${prefix}/docs/`, label: "SDK 开发文档（React / Vue / Web Component）" },
        { href: `${prefix}/compare/`, label: "方案对比（vs PaddleOCR / MinerU / Docling / Spilt）" },
        { href: "/en/", label: "English" },
      ]
    : [
        { href: "/en/", label: "Home (Exam Splitting Engine)" },
        { href: "/en/playground/", label: "Live Playground" },
        { href: "/en/docs/", label: "SDK Docs (React / Vue / Web Component)" },
        { href: "/en/compare/", label: "Compare vs PaddleOCR / MinerU / Docling" },
        { href: "/", label: "中文" },
      ];

  const headings: Record<string, { zh: string; en: string }> = {
    "/": {
      zh: "ExamSlice — 开源浏览器本地试题分割、试卷切题与试卷拆录引擎",
      en: "ExamSlice — In-Browser WebGPU & CPU (WASM) Exam Splitting & Nesting Engine",
    },
    "/playground": {
      zh: "在线试题分割与试卷切题工作台（浏览器本地零上传试卷拆录）",
      en: "ExamSlice Interactive Browser Exam Splitting Playground",
    },
    "/docs": {
      zh: "ExamSlice 试题分割与试卷切题 SDK 开发文档（TypeScript / React / Vue 3 / Web Component）",
      en: "ExamSlice SDK Documentation — TypeScript, React, Vue 3 & Web Components",
    },
    "/compare": {
      zh: "开源试题分割、试卷切题与试卷拆录方案横向对比",
      en: "ExamSlice vs PaddleOCR, MinerU, Docling & Spilt Commercial Pro",
    },
  };

  const h1 = headings[key]?.[locale] ?? meta.title;

  let bodyExtra = "";
  if (key === "/") {
    bodyExtra = isZh
      ? `<section><h2>核心能力：试题分割、试卷切题、试卷拆录与错题切图</h2><ul><li><strong>纯 2D 版面图网络（3.35 MB ONNX）</strong>：结合递归 XY-Cut 算法，原生适配单栏、双栏跨栏、A3 三栏、65/35 教辅与上单下双混排试卷，自动过滤装订线与页眉页脚。</li><li><strong>多级嵌套试题结构树</strong>：自动识别大题 → 共享材料/主题 → 嵌套小问 → 关联附图，输出结构化 <code>QuestionNode[]</code> 与独立题图/附图 PNG。</li><li><strong>WebGPU 与纯 CPU (WASM) 零上传</strong>：100% 运行在浏览器端侧 Web Worker，试卷图片与 PDF 永不上传服务器，适合题库拆录、错题本切图与教育 SaaS 集成。</li><li><strong>官方多框架前端 SDK</strong>：提供 <code>examslice</code>、<code>@examslice/react</code>、<code>@examslice/vue</code> 与零框架 <code>@examslice/elements</code> Web Component 及交互式改框画布。</li></ul></section>`
      : `<section><h2>Core Capabilities</h2><ul><li><strong>3.35 MB Pure-2D Layout-Graph Transformer</strong> with recursive XY-Cut for 1-col, 2-col cross-stitch, A3 3-col, 65/35 workbooks, and mixed layouts.</li><li><strong>Nested Question Hierarchy</strong>: Section -&gt; Material / Question -&gt; Sub-Question -&gt; Linked Figures with standalone PNG and JSON export.</li><li><strong>100% Browser Local (WebGPU + CPU WASM)</strong>: Zero server uploads with SHA-256 verified OPFS caching.</li><li><strong>Official Framework SDKs</strong>: <code>examslice</code>, <code>@examslice/react</code>, <code>@examslice/vue</code>, and <code>@examslice/elements</code>.</li></ul></section>`;
  } else if (key === "/playground") {
    bodyExtra = isZh
      ? `<section><h2>内置多版式试卷切题样例与 PDF 拆录</h2><p>无需登录、无需部署后端，拖放本地试卷扫描图或 PDF 即可在浏览器体验自动试题分割、交互式拖拽改框、多选合并跨栏题目、一键导出独立题目 PNG 与 JSON 结构树。内置双栏数学、A3 三栏、65/35 教辅、上单下双与多问附图 5 套演示卷。</p></section>`
      : `<section><h2>In-Browser Multi-Column Exam Splitting Workbench</h2><p>Drag and drop exam scans or multi-page PDFs directly in your browser. Includes 5 built-in multi-column samples, interactive box editing, cross-column merging, and PNG/JSON export.</p></section>`;
  } else if (key === "/docs") {
    const faqHtml = getFaq(locale)
      .map(
        ({ q, a }) =>
          `<dt><strong>${escapePrerenderHtml(q)}</strong></dt><dd>${escapePrerenderHtml(a)}</dd>`,
      )
      .join("");
    bodyExtra = isZh
      ? `<section><h2>安装与接入</h2><p>通过 <code>pnpm add examslice</code>、<code>@examslice/react</code>、<code>@examslice/vue</code> 或 <code>@examslice/elements</code> 快速接入浏览器端试题分割、试卷切题与试卷拆录能力，支持 ModelScope 国内镜像、Hugging Face 及内网模型自托管。</p><h2>常见问题（FAQ）</h2><dl>${faqHtml}</dl></section>`
      : `<section><h2>Installation</h2><p>Install <code>examslice</code>, <code>@examslice/react</code>, <code>@examslice/vue</code>, or <code>@examslice/elements</code> for browser-local exam question splitting with Web Worker and self-hosted ONNX weights.</p><h2>FAQ</h2><dl>${faqHtml}</dl></section>`;
  } else if (key === "/compare") {
    bodyExtra = isZh
      ? `<section><h2>试卷切题工具、错题本自动生成与试卷 OCR 识别方案选型对比</h2><table><thead><tr><th>工具 / 方案</th><th>定位与运行环境</th><th>多栏试卷切题与嵌套结构</th><th>隐私与费用</th><th>最适合场景</th></tr></thead><tbody><tr><td><strong>ExamSlice 开源版</strong></td><td>100% 浏览器本地（WebGPU / CPU WASM）</td><td>原生大题→主题→小问→附图树（88.2% F1@50），支持跨栏多段框与独立附图</td><td>零上传 · Apache-2.0 永久免费开源</td><td>电脑端免费试卷切题、PDF 错题本切图、试卷 OCR 前置切题、React/Vue/HTML 前端集成</td></tr><tr><td><strong>Spilt 商用高精度版</strong></td><td>云端 / 校园私有化本地部署</td><td>97.7% F1@50、长图拆页、拍照展平、手写擦除、跨页拼接、Word/Typst 排版与 OMR 阅卷</td><td>商业授权 · 私有化零数据出校</td><td>学校/教研室/教育 SaaS 试卷拆录、校本题库、组卷与扫描阅卷全闭环</td></tr><tr><td><strong>夸克扫描王 / 蜜蜂试卷等 App</strong></td><td>手机端 App（云端处理）</td><td>面向单张拍照去手写与基础错题整理</td><td>需上传云端 · 部分高级功能订阅收费</td><td>学生/家长手机随手拍单张纸质卷子去手写打印</td></tr><tr><td><strong>PaddleOCR / MinerU / Docling</strong></td><td>Python 服务端 / GPU</td><td>通用文档 OCR 或 PDF 转 Markdown，非试题嵌套树，跨栏续题与附图归属需二次开发</td><td>开源 · 需自建 Python/GPU 服务器</td><td>通用文档文字识别、论文/研报转 Markdown、搭配 ExamSlice 切题后做单题 OCR</td></tr></tbody></table></section>`
      : `<section><h2>ExamSlice vs General Document Parsers &amp; Spilt Commercial Pro</h2><table><thead><tr><th>Engine</th><th>Runtime</th><th>Exam Hierarchy</th><th>Cross-Column &amp; Figures</th><th>Frontend SDK</th></tr></thead><tbody><tr><td>ExamSlice Open Source (Apache-2.0)</td><td>100% Browser (WebGPU / CPU WASM)</td><td>Native Section-&gt;Question-&gt;Sub-Q-&gt;Figure tree (88.2% F1@50)</td><td>Native multi-segment bboxes &amp; linked figures</td><td>React / Vue 3 / Web Component</td></tr><tr><td>Spilt Commercial Pro</td><td>Server / On-Premise</td><td>97.7% F1@50, deskew, handwriting erasure, cross-page stitch, Word/Typst &amp; OMR</td><td>Full support</td><td>Full K-12 workflow</td></tr><tr><td>PaddleOCR / MinerU / Docling</td><td>Python server</td><td>General OCR / PDF-to-Markdown</td><td>Not built-in</td><td>None</td></tr></tbody></table></section>`;
  }

  const navHtml = navLinks
    .map((link) => `<a href="${link.href}">${escapePrerenderHtml(link.label)}</a>`)
    .join(" · ");

  return `<main data-prerender="examslice" style="max-width:960px;margin:0 auto;padding:32px 20px;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#0f172a"><header><nav aria-label="Primary">${navHtml}</nav></header><article><h1>${escapePrerenderHtml(h1)}</h1><p>${escapePrerenderHtml(meta.description)}</p>${bodyExtra}</article><footer><p><a href="/guides/mistake-notebook/">错题本自动切图指南</a> · <a href="/guides/exam-ocr-preprocess/">试卷 OCR 前置切题</a> · <a href="/guides/exam-splitting-sdk/">试题分割前端 SDK</a> · <a href="https://github.com/examslice/examslice">GitHub</a> · <a href="https://gitee.com/neatfold/examslice">Gitee</a> · <a href="https://oxpage.cc/">oxpage (Rust Office 引擎)</a> · <a href="https://examslice.cc/llms.txt">llms.txt</a></p></footer></main>`;
}

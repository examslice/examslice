import { useState } from "react";
import {
  Check,
  Code2,
  Copy as CopyIcon,
  Cpu,
  GitBranch,
  Layers,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Copy, Locale } from "../i18n.js";

export const SDK_QUICKSTART_SNIPPET = `import { createExamSlicer } from "examslice";

// 1. Initialize client-side WebGPU / WASM engine (zero server upload)
const slicer = createExamSlicer({
  mode: "local",
  mirror: "modelscope", // or "huggingface" / custom modelBaseUrl
  preferredBackend: "auto",
});

// 2. Slice any RGBA ImageData (from <canvas>, uploaded image, or pdfjs-dist page)
const result = await slicer.sliceImage(imageData, {
  enableAntiMergeSplit: true,
  enableNeuralGrouper: true,
  onProgress: (ev) => console.log(ev.stage, ev.message),
});

// 3. Traverse Section -> Question -> Sub-Question -> Figure nesting
for (const node of result.nodes) {
  console.log(node.nodeType, node.label, {
    segments: node.bboxes,      // multi-segment bboxes for cross-column questions
    figures: node.figureBboxes, // linked geometry / chart figure crops
    children: node.children,    // nested sub-questions (1), (2), (3)...
  });
}`;

const WORKER_SNIPPET = `// slicer.worker.ts — run WebGPU/WASM inference off the main UI thread
import "examslice/worker";

// main.ts — communicate via typed WorkerRequest / WorkerResponse
import type { WorkerRequest, WorkerResponse } from "examslice/worker";

const worker = new Worker(new URL("./slicer.worker.ts", import.meta.url), {
  type: "module",
});

worker.postMessage({
  id: "init-1",
  type: "init",
  config: { mirror: "modelscope", preferredBackend: "auto" },
} satisfies WorkerRequest);`;

const SCHEMA_SNIPPET = `interface QuestionNode {
  id: string;                 // e.g. "sec_1", "q_3", "q_3_sub_1"
  nodeType: "section" | "material" | "question" | "sub_question";
  label: string;              // display label, e.g. "第3题", "(1)"
  bboxes: BBox[];             // [x1, y1, x2, y2][] — multiple entries when cross-column
  figureBboxes: BBox[];       // linked diagrams/charts for separate PNG export
  children: QuestionNode[];   // recursive nested sub-questions or section items
  blockIds: string[];         // source atomic layout block IDs
  sharedRefIds: string[];     // shared reading-passage / material references
}`;

interface CompareRow {
  dimensionZh: string;
  dimensionEn: string;
  ossZh: string;
  ossEn: string;
  proZh: string;
  proEn: string;
}

const COMPARE_ROWS: readonly CompareRow[] = [
  {
    dimensionZh: "运行架构与隐私边界",
    dimensionEn: "Runtime & Data Privacy",
    ossZh: "100% 浏览器 WebGPU / WASM 本地沙箱，原卷零上传、零服务端成本",
    ossEn: "100% in-browser WebGPU / WASM sandbox, zero upload & zero server cost",
    proZh: "云端弹性 API 或客户机房完全私有化 GPU 集群部署",
    proEn: "Managed Cloud API or air-gapped on-premise GPU cluster",
  },
  {
    dimensionZh: "核心版面与分组模型",
    dimensionEn: "Core Layout & Grouping Model",
    ossZh: "PP-DocLayout-Plus-L FP16 + 3.35 MB Pure-2D Layout-Graph Transformer",
    ossEn: "PP-DocLayout-Plus-L FP16 + 3.35 MB Pure-2D Layout-Graph Transformer",
    proZh: "自研微调 8B SoM LoRA VLM + 第三方强 VLM（如 Qwen-VL-Max）动态复核",
    proEn: "Finetuned 8B SoM LoRA VLM + cloud VLM Refiner routing",
  },
  {
    dimensionZh: "分割与多级嵌套能力",
    dimensionEn: "Splitting & Nesting Depth",
    ossZh: "单页内大题分节 → 主试题 → 小问 → 附图，支持跨栏多段 bboxes",
    ossEn: "Single-page Section → Question → Sub-Q → Figure + cross-column bboxes",
    proZh: "深度多级嵌套 + 整本 PDF 跨页续题拼接 + 材料题跨题共享引用",
    proEn: "Deep nesting + cross-page stitching + shared reading material binding",
  },
  {
    dimensionZh: "多栏与异形版面泛化",
    dimensionEn: "Multi-Column & Irregular Layouts",
    ossZh: "递归 XY-Cut + 置换不变 2D 拓扑排序，覆盖 1/2/3 栏与 65/35 教辅",
    ossEn: "Recursive XY-Cut + permutation-invariant 2D topo-sort (1/2/3-col & 65/35)",
    proZh: "任意 K 栏并行高清 VLM 裁切 + 异形/杂志卡片整页强模型兜底",
    proEn: "Parallel K-column HD VLM + full-page strong VLM fallback for irregular cards",
  },
  {
    dimensionZh: "12 页多学科真值实测（64 题）",
    dimensionEn: "Multi-Subject Benchmark (12 pages / 64 GT)",
    ossZh: "F1@50 88.2% · 严格 F1@70 77.9% · 召回 93.8% · mIoU 0.870（常规印刷卷表现稳健，语文长阅读较弱）",
    ossEn: "88.2% F1@50 · 77.9% F1@70 · 93.8% Recall · 0.870 mIoU (strong on printed STEM/English, weaker on long essays)",
    proZh: "F1@50 97.7% · 严格 F1@70 96.2% · 召回 100.0% · mIoU 0.930（全学科零漏题，几乎免人工修框）",
    proEn: "97.7% F1@50 · 96.2% F1@70 · 100.0% Recall · 0.930 mIoU (0% miss rate across all subjects)",
  },
  {
    dimensionZh: "手写去痕、公式与文档还原",
    dimensionEn: "Handwriting, LaTeX & Word Export",
    ossZh: "聚焦纯视觉切题与高清 PNG / 嵌套 JSON 裁剪（不含 OCR 排版还原）",
    ossEn: "Focused on visual splitting & PNG / JSON crops (no LaTeX/Word pipeline)",
    proZh: "重度手写笔迹擦除、双源高精度 LaTeX/表格转录、可编辑 OMML Word/Markdown",
    proEn: "Heavy handwriting erasure, dual-source LaTeX/table OCR, editable OMML Word",
  },
  {
    dimensionZh: "参考答案回填与题库工作流",
    dimensionEn: "Answer Matching & Question Bank",
    ossZh: "提供浏览器内拖拽微调、合并、删框与独立题图/附图导出",
    ossEn: "Interactive drag/resize/merge box editing & per-question/figure PNG export",
    proZh: "支持 200+ 页整本教辅断点续跑队列、尾页参考答案自动匹配回填、题库入库与批阅",
    proEn: "200+ page resumable PDF batch queue, auto answer-sheet backfill & question bank",
  },
  {
    dimensionZh: "授权协议与典型场景",
    dimensionEn: "License & Best Fit",
    ossZh: "Apache-2.0 免费开源 · 适合个人工具、前端插件、离线教学与轻量裁剪",
    ossEn: "Apache-2.0 Open Source · Ideal for web apps, local tools & interactive cropping",
    proZh: "商业授权 / API 计费 · 适合大型题库工厂、校本作业平台与高吞吐阅卷系统",
    proEn: "Commercial / API · Built for question-bank factories, schools & exam platforms",
  },
];

const BENCHMARK_METRICS = [
  { labelZh: "综合 F1@50", labelEn: "Overall F1@50", open: "88.2%", pro: "97.7%" },
  { labelZh: "严格框精度 F1@70", labelEn: "Strict F1@70", open: "77.9%", pro: "96.2%" },
  { labelZh: "召回率 Recall@50", labelEn: "Recall@50", open: "93.8%", pro: "100.0%" },
  { labelZh: "查准率 Precision@50", labelEn: "Precision@50", open: "83.3%", pro: "95.5%" },
  { labelZh: "边界贴合度 mIoU", labelEn: "Box mIoU", open: "0.870", pro: "0.930" },
  { labelZh: "漏题率 Miss Rate", labelEn: "Miss Rate", open: "6.2%", pro: "0.0%" },
] as const;

interface DocsAndComparisonProps {
  locale: Locale;
  copy: Copy;
}

export function DocsAndComparison({ locale, copy }: DocsAndComparisonProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <>
      {/* SECTION 1: DEVELOPER DOCUMENTATION HUB */}
      <section id="docs" className="scroll-mt-20 pt-20">
        <div className="mb-8 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="blue" className="font-mono text-[11px]">
              {copy.docsEyebrow}
            </Badge>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {copy.docsTitle}
          </h2>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            {copy.docsDesc}
          </p>
        </div>

        <Tabs defaultValue="quickstart" className="w-full">
          <TabsList className="mb-5 h-9 p-1">
            <TabsTrigger value="quickstart" className="px-3.5 text-xs sm:text-sm">
              <Terminal className="size-3.5" />
              {copy.docsTabQuickstart}
            </TabsTrigger>
            <TabsTrigger value="schema" className="px-3.5 text-xs sm:text-sm">
              <GitBranch className="size-3.5" />
              {copy.docsTabSchema}
            </TabsTrigger>
            <TabsTrigger value="arch" className="px-3.5 text-xs sm:text-sm">
              <Cpu className="size-3.5" />
              {copy.docsTabArch}
            </TabsTrigger>
          </TabsList>

          {/* DOCS TAB 1: QUICK START */}
          <TabsContent value="quickstart" className="space-y-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <Card className="lg:col-span-7 overflow-hidden">
                <CardHeader className="flex-row items-center justify-between border-b border-border bg-muted/40 py-3">
                  <div className="flex items-center gap-2">
                    <Code2 className="size-4 text-primary" />
                    <CardTitle className="text-sm">
                      {locale === "zh" ? "1. 安装并调用浏览器切题" : "1. Install & Slice Locally"}
                    </CardTitle>
                  </div>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => void handleCopy("quickstart", SDK_QUICKSTART_SNIPPET)}
                  >
                    {copiedKey === "quickstart" ? (
                      <>
                        <Check className="size-3 text-emerald-600" />
                        {copy.copied}
                      </>
                    ) : (
                      <>
                        <CopyIcon className="size-3" />
                        {copy.copyCode}
                      </>
                    )}
                  </Button>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="flex items-center justify-between border-b border-border/80 bg-slate-950 px-4 py-2.5 text-xs text-slate-200 font-mono">
                    <span>pnpm add examslice</span>
                    <button
                      type="button"
                      className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                      onClick={() => void handleCopy("install", "pnpm add examslice")}
                    >
                      {copiedKey === "install" ? copy.copied : copy.copyCode}
                    </button>
                  </div>
                  <pre className="overflow-x-auto bg-slate-900 p-4 text-xs leading-relaxed text-slate-100 font-mono">
                    <code>{SDK_QUICKSTART_SNIPPET}</code>
                  </pre>
                </CardContent>
              </Card>

              <div className="flex flex-col gap-4 lg:col-span-5">
                <Card className="overflow-hidden">
                  <CardHeader className="flex-row items-center justify-between border-b border-border bg-muted/40 py-3">
                    <CardTitle className="text-sm">
                      {locale === "zh" ? "2. Web Worker 非阻塞推理" : "2. Off-Thread Web Worker"}
                    </CardTitle>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => void handleCopy("worker", WORKER_SNIPPET)}
                    >
                      {copiedKey === "worker" ? copy.copied : copy.copyCode}
                    </Button>
                  </CardHeader>
                  <CardContent className="p-0">
                    <pre className="overflow-x-auto bg-slate-900 p-4 text-xs leading-relaxed text-slate-100 font-mono">
                      <code>{WORKER_SNIPPET}</code>
                    </pre>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">
                      {locale === "zh" ? "3. 生产环境部署要点" : "3. Production Checklist"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5 text-xs leading-relaxed text-muted-foreground">
                    <div className="flex items-start gap-2">
                      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span>
                        {locale === "zh"
                          ? "模型权重首次拉取后自动通过 SHA-256 校验并缓存至浏览器 OPFS，二次打开零流量。"
                          : "FP16 ONNX weights are SHA-256 verified and stored in browser OPFS for instant reloads."}
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <Layers className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span>
                        {locale === "zh"
                          ? "建议开启 COOP / COEP 响应头，以便无 WebGPU 设备启用多线程 WASM SIMD 加速；也可将 models/ 托管到自有 CDN 并传入 modelBaseUrl。"
                          : "Enable COOP/COEP headers for multi-threaded WASM fallback, or self-host models/ via modelBaseUrl."}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </TabsContent>

          {/* DOCS TAB 2: HIERARCHY SCHEMA */}
          <TabsContent value="schema">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <Card className="lg:col-span-6 overflow-hidden">
                <CardHeader className="border-b border-border bg-muted/40 py-3">
                  <CardTitle className="text-sm">QuestionNode TypeScript Protocol</CardTitle>
                  <CardDescription className="text-xs">
                    {locale === "zh"
                      ? "开源本地版与商用 Pro API 返回完全一致的嵌套节点结构"
                      : "Identical nested node contract across Local WebGPU and Commercial Pro"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  <pre className="overflow-x-auto bg-slate-900 p-4 text-xs leading-relaxed text-slate-100 font-mono">
                    <code>{SCHEMA_SNIPPET}</code>
                  </pre>
                </CardContent>
              </Card>

              <Card className="lg:col-span-6">
                <CardHeader className="border-b border-border bg-muted/40 py-3">
                  <CardTitle className="text-sm">
                    {locale === "zh" ? "四类核心层级节点说明" : "Four Structural Node Types"}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {locale === "zh"
                      ? "支持任意深度树嵌套，与画布彩色图层一一对应"
                      : "Supports arbitrary tree depth, color-synced with the interactive canvas"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="divide-y divide-border p-0">
                  {(
                    [
                      {
                        badge: "section",
                        variant: "violet" as const,
                        zh: "大题分节容器（如“一、选择题”“能力提升题”），下挂所属主试题列表。",
                        en: "Top-level exam section container grouping multiple parent questions.",
                      },
                      {
                        badge: "material",
                        variant: "amber" as const,
                        zh: "公共阅读材料 / 题组背景块，可被后续多道主试题通过 sharedRefIds 引用。",
                        en: "Shared passage or stimulus referenced by multiple questions via sharedRefIds.",
                      },
                      {
                        badge: "question",
                        variant: "blue" as const,
                        zh: "独立主试题，跨栏时 bboxes 包含按阅读顺序排列的多段坐标，并挂接 figureBboxes。",
                        en: "Standalone parent question with multi-segment cross-column bboxes and figureBboxes.",
                      },
                      {
                        badge: "sub_question",
                        variant: "teal" as const,
                        zh: "嵌套在主试题 children 下的小问节点（如 (1)、(2)、①），支持独立精修与裁剪。",
                        en: "Nested sub-question under parent children (e.g. (1), (2), ①) with independent boxes.",
                      },
                    ] as const
                  ).map((item) => (
                    <div key={item.badge} className="flex items-start gap-3 px-4 py-3.5">
                      <Badge variant={item.variant} className="mt-0.5 font-mono text-[11px]">
                        {item.badge}
                      </Badge>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {locale === "zh" ? item.zh : item.en}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* DOCS TAB 3: PURE-2D ARCHITECTURE */}
          <TabsContent value="arch">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  {
                    step: "01",
                    titleZh: "FP16 版面检测",
                    titleEn: "FP16 Layout Detection",
                    meta: "PP-DocLayout-Plus-L · 62.4 MB",
                    descZh:
                      "在 WebGPU 上定位文本、标题、公式、表格与几何插图等原子块，输出亚像素级边界框。",
                    descEn:
                      "Locates text, titles, formulas, tables, and diagrams on WebGPU with sub-pixel parity vs FP32.",
                  },
                  {
                    step: "02",
                    titleZh: "内部防黏连拆分",
                    titleEn: "Internal Anti-Merge",
                    meta: "Line-level Structural Cues",
                    descZh:
                      "在后台内部自动识别黏连大块中的题号起始行并拆分为独立原子块，界面保持纯分割视觉。",
                    descEn:
                      "Internally splits merged multi-question blocks using line-level numbering cues without UI clutter.",
                  },
                  {
                    step: "03",
                    titleZh: "纯 2D 版面图网络",
                    titleEn: "Pure-2D Layout-Graph NN",
                    meta: "examslice_grouper_fp16 · 3.35 MB",
                    descZh:
                      "零分栏预设、置换不变 Transformer（14 维两两 2D 空间边），联合预测节点角色、父子归属与 2D 阅读顺序。",
                    descEn:
                      "Permutation-invariant Transformer with 14-dim 2D pairwise spatial edges predicting roles, parent links & 2D order.",
                  },
                  {
                    step: "04",
                    titleZh: "递归 XY-Cut 与拓扑解码",
                    titleEn: "Recursive XY-Cut & Topo-Decode",
                    meta: "@examslice/core · <1 ms",
                    descZh:
                      "融合同栏纵向偏序与神经 2D 锦标赛排序，支持 1/2/3+ 栏、65/35 教辅与底图同栏亲和挂载。",
                    descEn:
                      "Fuses column vertical partial-order with neural 2D order logits for 1/2/3+ cols, 65/35 layouts & figure affinity.",
                  },
                ] as const
              ).map((card) => (
                <Card key={card.step} className="flex flex-col">
                  <CardHeader className="pb-2">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-primary">
                        STAGE {card.step}
                      </span>
                    </div>
                    <CardTitle className="text-sm">
                      {locale === "zh" ? card.titleZh : card.titleEn}
                    </CardTitle>
                    <CardDescription className="font-mono text-[11px]">{card.meta}</CardDescription>
                  </CardHeader>
                  <CardContent className="text-xs leading-relaxed text-muted-foreground">
                    {locale === "zh" ? card.descZh : card.descEn}
                  </CardContent>
                </Card>
              ))}
            </div>
          </TabsContent>
        </Tabs>
      </section>

      {/* SECTION 2: OPEN-SOURCE VS COMMERCIAL PRO COMPARISON */}
      <section id="enterprise" className="scroll-mt-20 pt-20">
        <div className="mb-8 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="font-mono text-[11px]">
              {copy.compareEyebrow}
            </Badge>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {copy.compareTitle}
          </h2>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            {copy.compareDesc}
          </p>
        </div>

        {/* Two-column Edition Positioning Cards */}
        <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card className="border-border">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-lg">{copy.ossColTitle}</CardTitle>
                <Badge variant="muted">{copy.ossColTag}</Badge>
              </div>
              <CardDescription className="pt-1 text-xs sm:text-sm">
                {locale === "zh"
                  ? "零后端部署、100% 浏览器端侧隐私切题，直接通过 npm 集成到 Web / Electron 教学产品。"
                  : "Zero-backend, 100% private client-side splitting ready to embed via npm into Web or Electron apps."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-foreground">88.2%</span>
                <span className="text-xs text-muted-foreground">
                  {locale === "zh"
                    ? "F1@50 · 严格 F1@70 77.9%（零 VLM · ~1.1–1.6s/页）"
                    : "F1@50 · 77.9% Strict F1@70 (0 VLM · ~1.1–1.6s/page)"}
                </span>
              </div>
              <ul className="space-y-1.5 text-xs text-muted-foreground">
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-emerald-600 shrink-0" />
                  {locale === "zh"
                    ? "常规数/物/英印刷卷开箱可用，原生支持双栏、三栏与 65/35 教辅"
                    : "Strong out-of-the-box on printed STEM/English + 2/3-col & 65/35 layouts"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-emerald-600 shrink-0" />
                  {locale === "zh"
                    ? "大题 → 主题 → 小问 → 附图可视化嵌套树与一键 PNG/JSON 导出"
                    : "Interactive Section → Question → Sub-Q → Figure tree & PNG/JSON export"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-emerald-600 shrink-0" />
                  {locale === "zh"
                    ? "开源 SDK 保留可选 BYOK VLM 钩子，可按需接入自有视觉模型"
                    : "SDK retains optional BYOK VLM hook for self-managed Ollama / OpenAI endpoints"}
                </li>
              </ul>
            </CardContent>
          </Card>

          <Card className="border-primary/40 bg-gradient-to-b from-blue-50/50 via-card to-card shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="size-4 text-primary" />
                  <CardTitle className="text-lg">{copy.proColTitle}</CardTitle>
                </div>
                <Badge variant="default">{copy.proColTag}</Badge>
              </div>
              <CardDescription className="pt-1 text-xs sm:text-sm">
                {locale === "zh"
                  ? "面向题库加工厂、教研出版与校本平台，8B SoM LoRA VLM + 强视觉模型动态路由兜底。"
                  : "Built for question-bank factories & schools: 8B SoM LoRA VLM + Cloud Refiner routing."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-primary">97.7%</span>
                <span className="text-xs text-muted-foreground">
                  {locale === "zh"
                    ? "F1@50 · 100.0% Recall（0% 漏题 · 96.2% F1@70）"
                    : "F1@50 · 100.0% Recall (0% miss rate · 96.2% F1@70)"}
                </span>
              </div>
              <ul className="space-y-1.5 text-xs text-muted-foreground">
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-primary shrink-0" />
                  {locale === "zh"
                    ? "并行 K 栏 VLM + 异形教辅整页复核，语文长阅读/异形卡片同样 96%+"
                    : "Parallel K-col VLM + full-page irregular refiner: 96%+ even on Chinese essays"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-primary shrink-0" />
                  {locale === "zh"
                    ? "整本 200+ 页 PDF 跨页续题拼接、重度手写去痕、双源 LaTeX 与 OMML Word 导出"
                    : "200+ page cross-page stitching, handwriting erase, LaTeX & editable OMML Word"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-primary shrink-0" />
                  {locale === "zh"
                    ? "尾页参考答案自动匹配回填、题库去重入库与 API / 私有化集群一行无缝切换"
                    : "Auto answer-sheet backfill, bank deduplication & 1-line SDK upgrade via mode: 'pro'"}
                </li>
              </ul>
            </CardContent>
          </Card>
        </div>

        {/* Ground-Truth Multi-Metric Benchmark Strip */}
        <Card className="mb-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-2.5">
            <span className="text-xs font-semibold text-foreground">
              {locale === "zh"
                ? "同集真值实测对比（12 页多学科 / 64 题 · ccace/chinese-exam-question-regions）"
                : "Ground-Truth Benchmark on Identical Validation Set (12 pages / 64 GT questions)"}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {locale === "zh" ? "开源版（零 VLM）vs 商用版" : "Open Source (0 VLM) vs Pro"}
            </span>
          </div>
          <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
            {BENCHMARK_METRICS.map((item) => (
              <div key={item.labelEn} className="p-3.5">
                <div className="text-[11px] font-medium text-muted-foreground">
                  {locale === "zh" ? item.labelZh : item.labelEn}
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-[10px] text-muted-foreground">
                      {locale === "zh" ? "开源版" : "Open Source"}
                    </div>
                    <div className="font-mono text-sm font-bold text-foreground">{item.open}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-primary">
                      {locale === "zh" ? "商用版" : "Pro"}
                    </div>
                    <div className="font-mono text-sm font-bold text-primary">{item.pro}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Full Capability Matrix Table */}
        <Card className="overflow-hidden">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[22%] text-foreground">
                  {locale === "zh" ? "核心对比维度" : "Capability Dimension"}
                </TableHead>
                <TableHead className="w-[39%]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {copy.ossColTitle}
                    </span>
                    <Badge variant="muted" className="text-[10px]">
                      Apache-2.0
                    </Badge>
                  </div>
                </TableHead>
                <TableHead className="w-[39%] bg-blue-50/50">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-primary">{copy.proColTitle}</span>
                    <Badge variant="blue" className="text-[10px]">
                      97.7% F1
                    </Badge>
                  </div>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {COMPARE_ROWS.map((row) => (
                <TableRow key={row.dimensionEn}>
                  <TableCell className="font-medium text-foreground">
                    {locale === "zh" ? row.dimensionZh : row.dimensionEn}
                  </TableCell>
                  <TableCell className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    {locale === "zh" ? row.ossZh : row.ossEn}
                  </TableCell>
                  <TableCell className="bg-blue-50/30 text-xs font-medium leading-relaxed text-slate-800 sm:text-sm">
                    {locale === "zh" ? row.proZh : row.proEn}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </section>
    </>
  );
}

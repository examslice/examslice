import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy as CopyIcon,
  Cpu,
  Edit3,
  GitBranch,
  HelpCircle,
  Layers,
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
import { cn } from "@/lib/utils";
import { useStudio } from "../context/StudioContext.js";

type DocSectionId = "quickstart" | "worker" | "schema" | "editing" | "architecture" | "faq";

const CODE_QUICKSTART = `import { createExamSlicer } from "examslice";

// 1. Initialize client-side WebGPU / WASM runtime (zero server upload)
const slicer = createExamSlicer({
  mode: "local",
  mirror: "modelscope",    // "modelscope" (CN) | "huggingface" (Global)
  preferredBackend: "auto", // auto-selects WebGPU, gracefully falls back to WASM
  verifySha256: true,
});

// 2. Slice any RGBA ImageData (from <canvas>, uploaded image, or pdfjs-dist page)
const result = await slicer.sliceImage(imageData, {
  enableAntiMergeSplit: true,
  enableNeuralGrouper: true,
  onProgress: (ev) => console.log(ev.stage, ev.message),
});

// 3. Consume Section -> Question -> Sub-Question -> Figure hierarchy
for (const node of result.nodes) {
  console.log(node.nodeType, node.label, {
    segments: node.bboxes,      // multi-segment bboxes for cross-column questions
    figures: node.figureBboxes, // linked diagrams / charts for standalone PNG crop
    children: node.children,    // nested (1), (2), (3) sub-questions
  });
}`;

const CODE_WORKER = `// slicer.worker.ts — runs ONNX WebGPU / WASM inference off the UI thread
import "examslice/worker";

// main.ts — communicate with typed WorkerRequest / WorkerResponse
import type { WorkerRequest, WorkerResponse } from "examslice/worker";

const worker = new Worker(new URL("./slicer.worker.ts", import.meta.url), {
  type: "module",
});

worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
  const msg = event.data;
  if (msg.type === "progress") console.log(msg.event.message);
  if (msg.type === "result") console.log(msg.result.nodes);
  if (msg.type === "error") console.error(msg.message);
});

// 1. Initialize ONNX sessions once (cached in OPFS)
worker.postMessage({
  id: "init-1",
  type: "init",
  config: { mirror: "modelscope", preferredBackend: "auto", verifySha256: true },
} satisfies WorkerRequest);

// 2. Zero-copy RGBA buffer transfer
const buffer = imageData.data.slice().buffer;
worker.postMessage(
  {
    id: "slice-1",
    type: "sliceImage",
    image: { width: imageData.width, height: imageData.height, buffer },
    options: { enableAntiMergeSplit: true, enableNeuralGrouper: true },
  } satisfies WorkerRequest,
  [buffer],
);`;

const CODE_SCHEMA = `export type BBox = readonly [x1: number, y1: number, x2: number, y2: number];
export type QuestionNodeType = "section" | "material" | "question" | "sub_question";

export interface QuestionNode {
  id: string;                 // e.g. "sec_1", "q_3", "q_3_sub_1"
  nodeType: QuestionNodeType; // section | material | question | sub_question
  label: string;              // display label, e.g. "第3题", "(1)"
  bboxes: BBox[];             // multiple entries when a question wraps across columns
  figureBboxes: BBox[];       // linked figures/charts for separate PNG cropping
  children: QuestionNode[];   // nested sub-questions or section items
  blockIds: string[];         // source atomic layout block IDs
  sharedRefIds: string[];     // shared reading-material references
}

export interface PageSliceResult {
  schemaVersion: "0.1.0";
  imageWidth: number;
  imageHeight: number;
  backendUsed: "webgpu" | "wasm";
  nodes: QuestionNode[];
  stageTimings: Array<{ stage: string; durationMs: number }>;
  warnings: string[];
}`;

const CODE_EDITING = `import {
  addManualQuestionNode,
  deleteQuestionNode,
  mergeQuestionNodes,
  updateNodeBbox,
} from "examslice";

// 1. Move or resize segment \`boxIndex\` of a question box
let next = updateNodeBbox(nodes, "q_3", [100, 200, 620, 480], pageW, pageH, 0);

// 2. Merge two or more selected nodes into one unified question
next = mergeQuestionNodes(next, ["q_3", "q_4"]);

// 3. Delete a node (recursively handles nested children)
next = deleteQuestionNode(next, "q_9");

// 4. Add a manual question box
next = addManualQuestionNode(next, [80, 120, 500, 320], pageW, pageH);`;

const CODE_SELFHOST = `// Self-host FP16 ONNX weights on your own static CDN or Nginx server
const slicer = createExamSlicer({
  modelBaseUrl: "https://cdn.example.com/examslice-models",
  verifySha256: true,
});

// Recommended HTTP headers for multi-threaded WASM SIMD fallback:
// Cross-Origin-Opener-Policy: same-origin
// Cross-Origin-Embedder-Policy: require-corp`;

const CODE_HOOKS = `// Optional programmatic extensions in the SDK (same PageSliceResult contract):

// A. Bring Your Own OpenAI-compatible VLM (e.g. local Ollama qwen2.5vl)
const byokSlicer = createExamSlicer({
  mode: "local",
  vlm: { baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5vl" },
});

// B. 1-line switch to Spilt Commercial Pro Cloud (97.7% F1)
const proSlicer = createExamSlicer({
  mode: "pro",
  pro: { endpointUrl: "https://api.examslice.dev", apiKey: "pk_live_..." },
});`;

const ARTIFACTS = [
  { id: "layout", file: "pp_doclayout_plus_l_fp16.onnx", size: "62.44 MB", roleZh: "FP16 版面检测模型", roleEn: "FP16 layout detector" },
  { id: "grouper", file: "examslice_grouper_fp16.onnx", size: "3.35 MB", roleZh: "纯 2D 置换不变版面图网络", roleEn: "Pure-2D Layout-Graph Transformer" },
  { id: "grouper-vocab", file: "grouper_vocab.json", size: "25 KB", roleZh: "结构符号词表", roleEn: "Structural token vocabulary" },
  { id: "ocr-det", file: "pp_ocr_v5_det_fp16.onnx", size: "42.13 MB", roleZh: "内部行级定位（防黏连拆分）", roleEn: "Internal line detector (anti-merge)" },
  { id: "ocr-rec", file: "pp_ocr_v5_rec_fp16.onnx", size: "40.39 MB", roleZh: "内部题号线索识别", roleEn: "Internal numbering cue recognizer" },
  { id: "ocr-dict", file: "pp_ocr_v5_dict.txt", size: "72 KB", roleZh: "字符字典", roleEn: "Character dictionary" },
] as const;

export function DocsPage() {
  const { locale, copy } = useStudio();
  const [activeId, setActiveId] = useState<DocSectionId>("quickstart");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const sections: ReadonlyArray<{
    id: DocSectionId;
    labelZh: string;
    labelEn: string;
    icon: typeof Terminal;
  }> = [
    { id: "quickstart", labelZh: "快速开始", labelEn: "Quick Start", icon: Terminal },
    { id: "worker", labelZh: "Web Worker 接入", labelEn: "Web Worker", icon: Layers },
    { id: "schema", labelZh: "嵌套数据结构", labelEn: "Hierarchy Schema", icon: GitBranch },
    { id: "editing", labelZh: "交互式改框 API", labelEn: "Interactive Editing", icon: Edit3 },
    { id: "architecture", labelZh: "纯 2D 架构与模型", labelEn: "Architecture & Models", icon: Cpu },
    { id: "faq", labelZh: "兼容性与 FAQ", labelEn: "Compatibility & FAQ", icon: HelpCircle },
  ];

  const activeIndex = sections.findIndex((s) => s.id === activeId);
  const prevSec = activeIndex > 0 ? sections[activeIndex - 1] : null;
  const nextSec = activeIndex < sections.length - 1 ? sections[activeIndex + 1] : null;

  const copyBlock = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // ignore
    }
  };

  const renderCodeBox = (key: string, title: string, code: string) => (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-border bg-muted/50 px-4 py-2 text-xs">
        <span className="font-mono font-medium text-foreground">{title}</span>
        <Button variant="outline" size="xs" onClick={() => void copyBlock(key, code)}>
          {copiedKey === key ? (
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
      </div>
      <pre className="overflow-x-auto bg-slate-950 p-4 text-xs leading-relaxed text-slate-100 font-mono">
        <code>{code}</code>
      </pre>
    </Card>
  );

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* Left Sticky Docs Sidebar */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="mb-3 px-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {locale === "zh" ? "文档目录" : "Documentation"}
          </div>
          <nav className="flex flex-wrap gap-1 lg:flex-col">
            {sections.map((sec) => {
              const Icon = sec.icon;
              const active = sec.id === activeId;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveId(sec.id)}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs sm:text-sm font-medium transition-colors cursor-pointer",
                    active
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon className="size-4 shrink-0" />
                  {locale === "zh" ? sec.labelZh : sec.labelEn}
                </button>
              );
            })}
          </nav>

          <Card className="mt-6 hidden lg:block bg-muted/35">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-xs">
                {locale === "zh" ? "需要生产级 97.7% 精度？" : "Need 97.7% Production F1?"}
              </CardTitle>
              <CardDescription className="text-[11.5px] leading-relaxed">
                {locale === "zh"
                  ? "查看开源版与商用高精度版（Spilt）的详细实测对比。"
                  : "Compare ExamSlice Open Source with Spilt Commercial Pro."}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-4 pt-2">
              <Button variant="outline" size="xs" asChild className="w-full">
                <Link to="/compare">
                  {copy.navCompare}
                  <ArrowRight className="size-3" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </aside>

        {/* Main Documentation Article Column */}
        <article className="min-w-0 max-w-3xl space-y-6">
          {activeId === "quickstart" ? (
            <>
              <div className="space-y-2">
                <Badge variant="blue" className="font-mono text-[11px]">
                  SDK v0.1
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  {locale === "zh" ? "快速开始（Quick Start）" : "Quick Start"}
                </h1>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {locale === "zh"
                    ? "通过 npm 安装 examslice，即可在浏览器中直接运行本地 WebGPU / WASM 试卷切题与多级嵌套引擎，无需搭建任何后端或 Python 环境。"
                    : "Install examslice via npm to run client-side WebGPU / WASM exam splitting and hierarchy nesting directly in the browser with zero backend setup."}
                </p>
              </div>

              {renderCodeBox("install", "Terminal", "pnpm add examslice\n# or: npm install examslice")}
              {renderCodeBox("qs", "slice-example.ts", CODE_QUICKSTART)}

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    {locale === "zh" ? "核心 Runtime 方法" : "Core Runtime Methods"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Method</TableHead>
                        <TableHead>{locale === "zh" ? "说明" : "Description"}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow>
                        <TableCell className="font-mono text-xs">probeCapability()</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh"
                            ? "检测当前浏览器 WebGPU 支持状态、GPU 适配器与推荐执行后端。"
                            : "Checks browser WebGPU availability, adapter name, and recommended backend."}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-mono text-xs">initModels(opts?)</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh"
                            ? "预热加载 FP16 ONNX 权重（首次经 SHA-256 校验后缓存至本地 OPFS）。"
                            : "Pre-warms and caches SHA-256 verified FP16 ONNX sessions in local OPFS."}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-mono text-xs">sliceImage(imageData, opts?)</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh"
                            ? "对 RGBA ImageData 执行端到端版面检测、2D 图分组与多级嵌套树解码。"
                            : "Runs end-to-end layout detection, Pure-2D graph grouping, and hierarchy decoding."}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-mono text-xs">dispose()</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh"
                            ? "释放 ONNX WebGPU / WASM 推理会话，回收显存与内存。"
                            : "Releases active ONNX sessions to free GPU/WASM memory."}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </>
          ) : null}

          {activeId === "worker" ? (
            <>
              <div className="space-y-2">
                <Badge variant="muted" className="font-mono text-[11px]">
                  examslice/worker
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  {locale === "zh" ? "Web Worker 非阻塞接入" : "Off-Thread Web Worker"}
                </h1>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {locale === "zh"
                    ? "强烈建议在生产前端将 ONNX 编译与推理放进独立 Web Worker，配合 ArrayBuffer 零拷贝传输（Transferable），确保画布缩放与拖拽始终 60 FPS。"
                    : "Run ONNX compilation and inference inside a module Web Worker with zero-copy ArrayBuffer transfer so your canvas stays at 60 FPS."}
                </p>
              </div>
              {renderCodeBox("worker", "slicer.worker.ts & main.ts", CODE_WORKER)}
            </>
          ) : null}

          {activeId === "schema" ? (
            <>
              <div className="space-y-2">
                <Badge variant="blue" className="font-mono text-[11px]">
                  QuestionNode[]
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  {locale === "zh" ? "多级嵌套数据结构协议" : "Hierarchy Data Schema"}
                </h1>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {locale === "zh"
                    ? "ExamSlice 开源本地版与 Spilt 商用版返回完全一致的嵌套结构，方便前端一次接入、无缝升级。"
                    : "ExamSlice Open Source and Spilt Commercial Pro share the exact same QuestionNode[] hierarchy contract."}
                </p>
              </div>

              {renderCodeBox("schema", "types.ts", CODE_SCHEMA)}

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    {locale === "zh" ? "四类节点语义" : "Four Structural Node Types"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="divide-y divide-border p-0">
                  {(
                    [
                      {
                        type: "section",
                        variant: "violet" as const,
                        zh: "大题分节容器（如“一、选择题”“能力提升题”），children 挂载下属主试题。",
                        en: "Top-level exam section container holding child questions.",
                      },
                      {
                        type: "material",
                        variant: "amber" as const,
                        zh: "共享阅读材料或题组背景，可被多道主试题通过 sharedRefIds 关联引用。",
                        en: "Shared passage/stimulus referenced by multiple questions via sharedRefIds.",
                      },
                      {
                        type: "question",
                        variant: "blue" as const,
                        zh: "独立主试题；若跨栏续接，bboxes 按阅读顺序拆分为多段单栏坐标，figureBboxes 存放关联插图。",
                        en: "Standalone question with per-column bboxes segments and linked figureBboxes.",
                      },
                      {
                        type: "sub_question",
                        variant: "teal" as const,
                        zh: "嵌套在主试题 children 下的小问（如 (1)、(2)、①），支持独立精修与裁图。",
                        en: "Nested sub-question under parent children with independent bounding boxes.",
                      },
                    ] as const
                  ).map((item) => (
                    <div key={item.type} className="flex items-start gap-3 px-4 py-3.5">
                      <Badge variant={item.variant} className="mt-0.5 font-mono text-[11px]">
                        {item.type}
                      </Badge>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {locale === "zh" ? item.zh : item.en}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </>
          ) : null}

          {activeId === "editing" ? (
            <>
              <div className="space-y-2">
                <Badge variant="muted" className="font-mono text-[11px]">
                  @examslice/core
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  {locale === "zh" ? "交互式改框与树编辑 API" : "Interactive Tree Editing APIs"}
                </h1>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {locale === "zh"
                    ? "@examslice/core 内置一组零依赖的不可变树编辑函数，可快速搭建类似 ExamSlice Playground 的人工微调画布。"
                    : "@examslice/core ships zero-dependency immutable tree helpers for building interactive box editors."}
                </p>
              </div>
              {renderCodeBox("editing", "editor-helpers.ts", CODE_EDITING)}
            </>
          ) : null}

          {activeId === "architecture" ? (
            <>
              <div className="space-y-2">
                <Badge variant="blue" className="font-mono text-[11px]">
                  Pure-2D Layout-Graph
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  {locale === "zh" ? "纯 2D 引擎架构与模型清单" : "Pure-2D Architecture & Model Manifest"}
                </h1>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {locale === "zh"
                    ? "核心分组模型采用 1.73M 参数置换不变 2D Layout-Graph Transformer（无 1D 位置编码与固定栏数输入），在完全打乱输入顺序下实测 2D 阅读顺序准确率 99.33%，未见过的合成三栏/非对称/混排版面达 98.88%。"
                    : "The 1.73M-parameter permutation-invariant Pure-2D Layout-Graph Transformer removes 1D pos_emb & columnIndex inputs, reaching 99.33% 2D reading-order accuracy on shuffled real pages and 98.88% on unseen synthetic 3-col/asymmetric/mixed layouts."}
                </p>
              </div>

              <Card className="overflow-hidden">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    {locale === "zh" ? "FP16 ONNX 权重清单（models/manifest.json）" : "FP16 ONNX Model Manifest"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Artifact ID</TableHead>
                        <TableHead>Filename</TableHead>
                        <TableHead>Size</TableHead>
                        <TableHead>{locale === "zh" ? "用途" : "Purpose"}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ARTIFACTS.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="font-mono text-xs">{a.id}</TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {a.file}
                          </TableCell>
                          <TableCell className="font-mono text-xs">{a.size}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {locale === "zh" ? a.roleZh : a.roleEn}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              {renderCodeBox("selfhost", "self-host-cdn.ts", CODE_SELFHOST)}
            </>
          ) : null}

          {activeId === "faq" ? (
            <>
              <div className="space-y-2">
                <Badge variant="muted" className="font-mono text-[11px]">
                  FAQ
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  {locale === "zh" ? "浏览器兼容性与常见问题" : "Browser Compatibility & FAQ"}
                </h1>
              </div>

              <div className="space-y-3">
                {(
                  [
                    {
                      qZh: "哪些浏览器支持 WebGPU？没有 WebGPU 怎么办？",
                      qEn: "Which browsers support WebGPU, and what if WebGPU is unavailable?",
                      aZh: "Chrome 113+、Edge 113+ 及最新版 Safari/Firefox（启用 WebGPU）均可获得 ~1.1–1.6s/页硬件加速；若设备不支持 WebGPU 或驱动编译算子异常，运行时会自动透明降级至多线程 WASM SIMD 沙箱，业务代码零改动。",
                      aEn: "Chrome 113+, Edge 113+, and modern WebGPU-enabled browsers run at ~1.1–1.6s/page. Unsupported devices automatically fall back to multi-threaded WASM SIMD with zero code changes.",
                    },
                    {
                      qZh: "为什么演示站不放 BYOK VLM 或 Pro Cloud 填 Key 表单？SDK 里还能用吗？",
                      qEn: "Why are BYOK VLM / Pro Cloud forms omitted from Playground? Are they still in the SDK?",
                      aZh: "在线工作台保持纯粹的 100% 本地零配置体验，避免访客误以为需要配 Key 才能试用；但 examslice SDK 中依然完整保留了可选 BYOK VLM（如本地 Ollama）和 Pro Cloud（mode: 'pro'）编程接口。",
                      aEn: "The Playground stays 100% zero-config local so visitors never feel forced to enter API keys. Both BYOK VLM and Pro Cloud remain first-class programmatic options in the SDK.",
                    },
                    {
                      qZh: "试卷图片和 PDF 会被上传到任何服务器吗？",
                      qEn: "Are uploaded images or PDFs ever sent to a server?",
                      aZh: "默认 mode: 'local' 模式下绝不会上传任何图片或 PDF 内容。浏览器只会在首次运行时拉取公开的 ONNX 权重文件，随后缓存在本机 OPFS 中。",
                      aEn: "Never in default local mode. The browser only fetches public ONNX weights once and caches them in local OPFS.",
                    },
                  ] as const
                ).map((item) => (
                  <Card key={item.qEn}>
                    <CardHeader className="pb-1.5">
                      <CardTitle className="text-sm">
                        {locale === "zh" ? item.qZh : item.qEn}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="text-xs leading-relaxed text-muted-foreground">
                      {locale === "zh" ? item.aZh : item.aEn}
                    </CardContent>
                  </Card>
                ))}
              </div>

              {renderCodeBox("hooks", "programmatic-extensions.ts", CODE_HOOKS)}
            </>
          ) : null}

          {/* Prev / Next Docs Footer Pagination */}
          <div className="flex items-center justify-between border-t border-border pt-6">
            {prevSec ? (
              <Button variant="outline" size="sm" onClick={() => setActiveId(prevSec.id)}>
                <ArrowLeft className="size-3.5" />
                {locale === "zh" ? prevSec.labelZh : prevSec.labelEn}
              </Button>
            ) : (
              <div />
            )}
            {nextSec ? (
              <Button variant="outline" size="sm" onClick={() => setActiveId(nextSec.id)}>
                {locale === "zh" ? nextSec.labelZh : nextSec.labelEn}
                <ArrowRight className="size-3.5" />
              </Button>
            ) : (
              <Button size="sm" asChild>
                <Link to="/playground">
                  {copy.heroCtaPrimary}
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}

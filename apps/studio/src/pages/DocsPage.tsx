import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Boxes,
  Cpu,
  Edit3,
  Gauge,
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
import { CodeBlock } from "../components/CodeBlock.js";
import { useStudio } from "../context/StudioContext.js";

type DocSectionId =
  | "quickstart"
  | "frameworks"
  | "runtime"
  | "worker"
  | "schema"
  | "editing"
  | "architecture"
  | "faq";

const CODE_RUNTIME = `import { createExamSlicer } from "examslice";

// 1. Default: auto-pick WebGPU, seamlessly fall back to CPU (WASM)
const autoSlicer = createExamSlicer({
  preferredBackend: "auto",
});

// 2. Force pure CPU (WASM) mode — works on machines without a GPU
const cpuSlicer = createExamSlicer({
  preferredBackend: "wasm",
  wasmNumThreads: 4,              // multi-threaded WASM SIMD (requires COOP/COEP)
  wasmPaths: "/ort-wasm/",        // optional self-hosted onnxruntime-web .wasm files
});

const cap = await autoSlicer.probeCapability();
console.log(cap.webgpuSupported, cap.recommendedBackend); // "webgpu" | "wasm"`;

const CODE_QUICKSTART = `import { createExamSlicer } from "examslice";

const slicer = createExamSlicer({
  mode: "local",
  mirror: "modelscope", // or "huggingface"
  preferredBackend: "auto",
});

const result = await slicer.sliceImage(imageData, {
  enableAntiMergeSplit: true,
  enableNeuralGrouper: true,
  onProgress: (ev) => console.log(ev.stage, ev.message),
});

console.log(result.nodes); // Section -> Question -> Sub-Question -> Figure`;

const CODE_REACT = `import { useState } from "react";
import { ExamSliceCanvas, useExamSlicer } from "@examslice/react";

export function ExamSplitter() {
  const { status, nodes, result, slice, updateNodeBox } = useExamSlicer({
    config: { mirror: "modelscope", preferredBackend: "auto" },
  });
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  async function onUpload(file: File) {
    setImageUrl(URL.createObjectURL(file));
    await slice(file); // accepts File, Blob, HTMLImageElement, Canvas, ImageData
  }

  return (
    <>
      <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && void onUpload(e.target.files[0])} />
      <p>Status: {status}</p>
      {imageUrl && result && (
        <ExamSliceCanvas
          imageSrc={imageUrl}
          imageWidth={result.imageWidth}
          imageHeight={result.imageHeight}
          nodes={nodes}
          selectedIds={selectedIds}
          editable
          onSelect={(id) => setSelectedIds([id])}
          onUpdateBbox={updateNodeBox}
        />
      )}
    </>
  );
}`;

const CODE_VUE = `<script setup lang="ts">
import { ref } from "vue";
import { ExamSliceCanvas, useExamSlicer } from "@examslice/vue";

const { status, nodes, result, slice, updateNodeBox } = useExamSlicer({
  config: { mirror: "modelscope", preferredBackend: "auto" },
});
const imageUrl = ref<string | null>(null);
const selectedIds = ref<string[]>([]);

async function onUpload(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  imageUrl.value = URL.createObjectURL(file);
  await slice(file);
}
</script>

<template>
  <input type="file" accept="image/*" @change="onUpload" />
  <p>Status: {{ status }}</p>
  <ExamSliceCanvas
    v-if="imageUrl && result"
    :image-src="imageUrl"
    :image-width="result.imageWidth"
    :image-height="result.imageHeight"
    :nodes="nodes"
    :selected-ids="selectedIds"
    editable
    @select="(id) => (selectedIds = [id])"
    @update:bbox="updateNodeBox"
  />
</template>`;

const CODE_ELEMENTS = `<!-- Zero-build HTML / Svelte / Angular / Solid -->
<exam-slice-canvas id="canvas" editable></exam-slice-canvas>

<script type="module">
  import "@examslice/elements/define";
  import { ExamSliceController } from "@examslice/elements";

  const slicer = new ExamSliceController({
    config: { mirror: "modelscope", preferredBackend: "auto" },
  });
  const canvas = document.getElementById("canvas");

  slicer.subscribe(({ result, nodes }) => {
    if (!result) return;
    canvas.imageWidth = result.imageWidth;
    canvas.imageHeight = result.imageHeight;
    canvas.nodes = nodes;
  });

  canvas.addEventListener("examslice-update-bbox", (e) => {
    slicer.updateNodeBox(e.detail.nodeId, e.detail.bbox, e.detail.boxIndex);
  });

  // Pass a File, Blob, HTMLImageElement, Canvas, or ImageData
  await slicer.slice(file);
</script>`;

const CODE_WORKER = `import "examslice/worker";`;

const CODE_MAIN = `import type { WorkerRequest, WorkerResponse } from "examslice/worker";

export async function slice(imageData: ImageData) {
  const worker = new Worker(new URL("./slicer.worker.ts", import.meta.url), {
    type: "module",
  });

  let crashed = false;
  // One request at a time in this example.
  function send(req: WorkerRequest, transfer: Transferable[] = []) {
    return new Promise<WorkerResponse>((resolve, reject) => {
      const fail = (message: string) => {
        crashed = true;
        reject(new Error(message));
      };
      worker.onerror = (event) => fail(event.message);
      worker.onmessageerror = () => fail("Invalid worker message");
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data.id !== req.id || data.type === "progress") return;
        if (data.type === "error") reject(new Error(data.message));
        else resolve(data);
      };
      worker.postMessage(req, transfer);
    });
  }

  try {
    const ready = await send({
      id: "init-1",
      type: "init",
      config: { mirror: "modelscope", preferredBackend: "auto" },
    });
    if (ready.type !== "ready") throw new Error("Worker did not initialize");

    const buffer = imageData.data.slice().buffer;
    const reply = await send({
      id: "slice-1",
      type: "sliceImage",
      image: { width: imageData.width, height: imageData.height, buffer },
    }, [buffer]);
    if (reply.type !== "result") throw new Error("Missing slice result");
    return reply.result;
  } catch (error) {
    console.error("Slice failed", error);
    throw error;
  } finally {
    try {
      if (!crashed) await send({ id: "dispose-1", type: "dispose" });
    } finally {
      worker.terminate();
    }
  }
}`;

const CODE_SCHEMA = `export type BBox = readonly [x1: number, y1: number, x2: number, y2: number];
export type QuestionNodeType = "section" | "material" | "question" | "sub_question";

export interface QuestionNode {
  id: string;
  nodeType: QuestionNodeType;
  label: string;
  bboxes: BBox[];        // per-column segments when cross-column
  figureBboxes: BBox[];  // linked figures for standalone PNG export
  children: QuestionNode[];
  blockIds: string[];
  sharedRefIds: string[];
  text: string;
}`;

const CODE_EDITING = `import {
  addManualQuestionNode,
  deleteQuestionNode,
  mergeQuestionNodes,
  updateNodeBbox,
} from "examslice";

let next = updateNodeBbox(nodes, "Q3", [100, 200, 620, 480], pageW, pageH, 0);
next = mergeQuestionNodes(next, ["Q3", "Q4"]);
next = deleteQuestionNode(next, "Q9");
next = addManualQuestionNode(next, [80, 120, 500, 320], pageW, pageH);`;

const CODE_SELFHOST = `const slicer = createExamSlicer({
  modelBaseUrl: "https://cdn.example.com/examslice-models",
  verifySha256: true,
});

// Optional headers for multi-threaded WASM SIMD fallback:
// Cross-Origin-Opener-Policy: same-origin
// Cross-Origin-Embedder-Policy: require-corp`;

const ARTIFACTS = [
  { id: "layout", file: "pp_doclayout_plus_l_fp16.onnx", size: "62.44 MB", roleZh: "版面检测", roleEn: "Layout detector" },
  { id: "grouper", file: "examslice_grouper_fp16.onnx", size: "3.35 MB", roleZh: "2D 版面图分组", roleEn: "Pure-2D grouper" },
  { id: "grouper-vocab", file: "grouper_vocab.json", size: "25 KB", roleZh: "结构词表", roleEn: "Token vocab" },
  { id: "ocr-det", file: "pp_ocr_v5_det_fp16.onnx", size: "42.13 MB", roleZh: "行级定位", roleEn: "Line detector" },
  { id: "ocr-rec", file: "pp_ocr_v5_rec_fp16.onnx", size: "40.39 MB", roleZh: "题号线索识别", roleEn: "Cue recognizer" },
  { id: "ocr-dict", file: "pp_ocr_v5_dict.txt", size: "72 KB", roleZh: "字符字典", roleEn: "Char dict" },
] as const;

export function DocsPage() {
  const { locale, copy, localizedPath } = useStudio();
  const [activeId, setActiveId] = useState<DocSectionId>("quickstart");

  const sections: ReadonlyArray<{
    id: DocSectionId;
    labelZh: string;
    labelEn: string;
    icon: typeof Terminal;
  }> = [
    { id: "quickstart", labelZh: "快速开始", labelEn: "Quick Start", icon: Terminal },
    { id: "frameworks", labelZh: "React / Vue / Web Component", labelEn: "React / Vue / Web Component", icon: Boxes },
    { id: "runtime", labelZh: "GPU 与 CPU (WASM)", labelEn: "GPU & CPU (WASM)", icon: Gauge },
    { id: "worker", labelZh: "Web Worker", labelEn: "Web Worker", icon: Layers },
    { id: "schema", labelZh: "数据结构", labelEn: "Schema", icon: GitBranch },
    { id: "editing", labelZh: "改框 API", labelEn: "Editing API", icon: Edit3 },
    { id: "architecture", labelZh: "模型与自托管", labelEn: "Models & CDN", icon: Cpu },
    { id: "faq", labelZh: "常见问题", labelEn: "FAQ", icon: HelpCircle },
  ];

  const activeIndex = sections.findIndex((s) => s.id === activeId);
  const prevSec = activeIndex > 0 ? sections[activeIndex - 1] : null;
  const nextSec = activeIndex < sections.length - 1 ? sections[activeIndex + 1] : null;

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 sm:py-10">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8">
        {/* Left Sidebar (horizontal scroll strip on mobile, sticky rail on desktop) */}
        <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <div className="mb-2 hidden px-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground lg:block">
            {locale === "zh" ? "文档" : "Docs"}
          </div>
          <nav className="no-scrollbar -mx-1 flex flex-nowrap gap-1.5 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0">
            {sections.map((sec) => {
              const Icon = sec.icon;
              const active = sec.id === activeId;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveId(sec.id)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer sm:text-sm lg:py-2",
                    active
                      ? "bg-primary/10 text-primary"
                      : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground lg:bg-transparent",
                  )}
                >
                  <Icon className="size-3.5 shrink-0 sm:size-4" />
                  {locale === "zh" ? sec.labelZh : sec.labelEn}
                </button>
              );
            })}
          </nav>

          <Card className="mt-6 hidden lg:block bg-muted/35">
            <CardHeader className="p-3.5 pb-2">
              <CardTitle className="text-xs">Spilt Commercial Pro</CardTitle>
              <CardDescription className="text-[11px]">
                {locale === "zh" ? "97.7% F1 · 手写擦除 · Word" : "97.7% F1 · Handwriting · Word"}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-3.5 pt-1">
              <Button variant="outline" size="xs" asChild className="w-full">
                <Link to={localizedPath("/compare")}>
                  {copy.navCompare}
                  <ArrowRight className="size-3" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </aside>

        {/* Article Column */}
        <article className="min-w-0 max-w-3xl space-y-5">
          {activeId === "quickstart" ? (
            <>
              <div className="space-y-1.5">
                <Badge variant="blue" className="font-mono text-[11px]">
                  SDK v0.1
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight">
                  {locale === "zh" ? "快速开始" : "Quick Start"}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {locale === "zh"
                    ? "安装 examslice，三行代码在浏览器本地运行切题与嵌套解析。"
                    : "Install examslice and run local browser splitting in three lines."}
                </p>
              </div>

              <CodeBlock
                code="pnpm add examslice"
                language="bash"
                filename="Terminal"
                showLineNumbers={false}
              />
              <CodeBlock code={CODE_QUICKSTART} language="typescript" filename="index.ts" />

              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Method</TableHead>
                        <TableHead>{locale === "zh" ? "作用" : "Purpose"}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow>
                        <TableCell className="font-mono text-xs">probeCapability()</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh" ? "检测 WebGPU / WASM 可用状态" : "Detect WebGPU / WASM support"}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-mono text-xs">initModels(opts?)</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh" ? "预加载并缓存权重至本地 OPFS" : "Preload & cache weights in OPFS"}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-mono text-xs">sliceImage(imageData, opts?)</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh" ? "执行端到端切题与嵌套树解码" : "Run end-to-end slicing & nesting"}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-mono text-xs">dispose()</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh" ? "释放 ONNX 推理会话内存" : "Release ONNX sessions"}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </>
          ) : null}

          {activeId === "frameworks" ? (
            <>
              <div className="space-y-1.5">
                <Badge variant="blue" className="font-mono text-[11px]">
                  @examslice/react · @examslice/vue · @examslice/elements
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight">
                  {locale === "zh"
                    ? "React、Vue 3 与 Web Component SDK"
                    : "React, Vue 3 & Web Component SDKs"}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {locale === "zh"
                    ? "自动管理 ONNX / WebGPU 会话生命周期与显存释放，直接支持 File / Blob / Canvas 输入，并提供 React、Vue 3 及零框架依赖的 <exam-slice-canvas> 交互式切框画布。"
                    : "Automatic ONNX/WebGPU lifecycle disposal, direct File/Blob/Canvas decoding, and zero-CSS interactive bounding-box editors for React, Vue 3, and any framework via <exam-slice-canvas>."}
                </p>
              </div>

              <CodeBlock
                code={`# React 18 / 19\npnpm add @examslice/react\n\n# Vue 3\npnpm add @examslice/vue\n\n# Web Component (Vanilla HTML / Svelte / Angular / Solid)\npnpm add @examslice/elements`}
                language="bash"
                filename="Terminal"
                showLineNumbers={false}
              />

              <CodeBlock code={CODE_REACT} language="tsx" filename="ExamSplitter.tsx" />
              <CodeBlock code={CODE_VUE} language="html" filename="ExamSplitter.vue" />
              <CodeBlock code={CODE_ELEMENTS} language="html" filename="index.html" />
            </>
          ) : null}

          {activeId === "runtime" ? (
            <>
              <div className="space-y-1.5">
                <Badge variant="blue" className="font-mono text-[11px]">
                  WebGPU · CPU WASM
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight">
                  {locale === "zh" ? "GPU（WebGPU）与纯 CPU（WASM）后端" : "GPU (WebGPU) & CPU (WASM) Backends"}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {locale === "zh"
                    ? "无显卡设备同样开箱即用：默认优先 WebGPU，不支持或算子异常时自动无感降级至 CPU WebAssembly。"
                    : "Works with or without a GPU: auto-selects WebGPU and transparently falls back to CPU WebAssembly."}
                </p>
              </div>

              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  <Table className="min-w-[540px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="whitespace-nowrap">{locale === "zh" ? "后端模式" : "Backend"}</TableHead>
                        <TableHead>{locale === "zh" ? "硬件要求" : "Hardware"}</TableHead>
                        <TableHead className="whitespace-nowrap">{locale === "zh" ? "参考耗时/页" : "Latency / Page"}</TableHead>
                        <TableHead className="whitespace-nowrap">{locale === "zh" ? "Pure-2D 分组" : "2D Grouper"}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow>
                        <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-primary">
                          webgpu
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh" ? "Chrome/Edge 113+ 集显或独显" : "WebGPU-capable iGPU / dGPU"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">~1.1 – 1.6 s</TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">~35 – 60 ms</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-foreground">
                          {locale === "zh" ? "wasm (多线程 CPU)" : "wasm (multi-threaded CPU)"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh" ? "任意现代 CPU（需开启 COOP/COEP）" : "Any CPU (COOP/COEP enabled)"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">~3 – 6 s</TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">~8.4 ms</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-foreground">
                          {locale === "zh" ? "wasm (单线程 CPU)" : "wasm (single-threaded CPU)"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh" ? "任意浏览器（零响应头要求）" : "Any browser (no headers needed)"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">~8 – 12 s</TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">~12 ms</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <CodeBlock code={CODE_RUNTIME} language="typescript" filename="backend-config.ts" />
              <CodeBlock
                code={`# ${locale === "zh" ? "多线程 CPU WASM SIMD 所需的 HTTP 响应头" : "Headers for multi-threaded CPU WASM SIMD"} (Vite / Nginx)\nCross-Origin-Opener-Policy: same-origin\nCross-Origin-Embedder-Policy: require-corp`}
                language="bash"
                filename="headers.conf"
                showLineNumbers={false}
              />
            </>
          ) : null}

          {activeId === "worker" ? (
            <>
              <div className="space-y-1.5">
                <Badge variant="muted" className="font-mono text-[11px]">
                  examslice/worker
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight">Web Worker</h1>
                <p className="text-sm text-muted-foreground">
                  {locale === "zh"
                    ? "将 ONNX 推理置于后台线程，零拷贝传输图像数据，避免阻塞主线程交互。"
                    : "Run ONNX inference off the main thread with zero-copy ArrayBuffer transfer."}
                </p>
              </div>
              <CodeBlock code={CODE_WORKER} language="typescript" filename="slicer.worker.ts" />
              <CodeBlock code={CODE_MAIN} language="typescript" filename="main.ts" />
            </>
          ) : null}

          {activeId === "schema" ? (
            <>
              <div className="space-y-1.5">
                <Badge variant="blue" className="font-mono text-[11px]">
                  QuestionNode[]
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight">
                  {locale === "zh" ? "嵌套数据结构" : "Hierarchy Schema"}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {locale === "zh"
                    ? "开源版与商用版共用同一套 QuestionNode 树结构。"
                    : "Shared QuestionNode tree schema across Open Source and Pro."}
                </p>
              </div>

              <CodeBlock code={CODE_SCHEMA} language="typescript" filename="types.ts" />

              <Card>
                <CardContent className="divide-y divide-border p-0">
                  {(
                    [
                      { type: "section", variant: "violet" as const, zh: "大题分节（如一、选择题）", en: "Exam section container" },
                      { type: "material", variant: "amber" as const, zh: "公共阅读材料 / 题组背景", en: "Shared passage / stimulus" },
                      { type: "question", variant: "blue" as const, zh: "主试题（含跨栏多段 bboxes 与 figureBboxes）", en: "Question (multi-segment bboxes + figures)" },
                      { type: "sub_question", variant: "teal" as const, zh: "嵌套小问（如 (1)、(2)、①）", en: "Nested sub-question" },
                    ] as const
                  ).map((item) => (
                    <div key={item.type} className="flex items-center gap-3 px-4 py-3">
                      <Badge variant={item.variant} className="font-mono text-[11px]">
                        {item.type}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {locale === "zh" ? item.zh : item.en}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </>
          ) : null}

          {activeId === "editing" ? (
            <>
              <div className="space-y-1.5">
                <Badge variant="muted" className="font-mono text-[11px]">
                  @examslice/core
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight">
                  {locale === "zh" ? "交互式改框 API" : "Interactive Editing API"}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {locale === "zh"
                    ? "零依赖不可变树操作函数，支持拖拽微调、合并、删除与新增题框。"
                    : "Zero-dependency immutable helpers for moving, merging, deleting, and adding boxes."}
                </p>
              </div>
              <CodeBlock code={CODE_EDITING} language="typescript" filename="editor.ts" />
            </>
          ) : null}

          {activeId === "architecture" ? (
            <>
              <div className="space-y-1.5">
                <Badge variant="blue" className="font-mono text-[11px]">
                  Pure-2D Layout-Graph
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight">
                  {locale === "zh" ? "模型清单与自托管" : "Models & Self-Hosting"}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {locale === "zh"
                    ? "所有权重均为 Apache-2.0 FP16 ONNX，下载时强制校验 SHA-256。"
                    : "Apache-2.0 FP16 ONNX weights verified via SHA-256 and cached in OPFS."}
                </p>
              </div>

              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  <Table className="min-w-[540px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="whitespace-nowrap">ID</TableHead>
                        <TableHead className="whitespace-nowrap">Filename</TableHead>
                        <TableHead className="whitespace-nowrap">Size</TableHead>
                        <TableHead className="whitespace-nowrap">{locale === "zh" ? "用途" : "Role"}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ARTIFACTS.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="whitespace-nowrap font-mono text-xs">{a.id}</TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                            {a.file}
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-xs">{a.size}</TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {locale === "zh" ? a.roleZh : a.roleEn}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <CodeBlock code={CODE_SELFHOST} language="typescript" filename="custom-cdn.ts" />
            </>
          ) : null}

          {activeId === "faq" ? (
            <>
              <div className="space-y-1.5">
                <Badge variant="muted" className="font-mono text-[11px]">
                  FAQ
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight">
                  {locale === "zh" ? "常见问题" : "FAQ"}
                </h1>
              </div>

              <div className="space-y-3">
                {(
                  [
                    {
                      qZh: "ExamSlice 可以在浏览器纯本地离线切分试卷而不上传服务器吗？",
                      qEn: "Can ExamSlice split exam papers offline in the browser without uploading?",
                      aZh: "可以。ExamSlice 通过 WebGPU 与 CPU WebAssembly 在浏览器 Web Worker 内完成版面检测、题号 OCR 与 3.35 MB 纯 2D 版面图分组，模型权重经 SHA-256 校验后缓存在本地 OPFS，试卷图片与 PDF 零上传。",
                      aEn: "Yes. Layout detection, cue OCR, and the 3.35 MB Pure-2D Layout-Graph grouper run inside a browser Web Worker via WebGPU or CPU WASM. Weights are SHA-256 verified and cached in local OPFS so exam files never leave the device.",
                    },
                    {
                      qZh: "没有独立显卡或不支持 WebGPU 的电脑能运行吗？",
                      qEn: "Does ExamSlice work on machines without a GPU or WebGPU?",
                      aZh: "可以。默认 preferredBackend: \"auto\" 在 WebGPU 不可用或算子异常时会自动无感降级至 CPU WebAssembly（WASM），开启 COOP/COEP 响应头可启用多线程 SIMD 加速；PDF 渲染需支持 Promise.withResolvers 的现代浏览器（Chrome / Edge 119+）。",
                      aEn: "Yes. With preferredBackend: \"auto\", ExamSlice falls back transparently to CPU WebAssembly (WASM) when WebGPU is unavailable, with optional multi-threaded SIMD via COOP/COEP headers. PDF rendering requires Chrome / Edge 119+ or a browser supporting Promise.withResolvers.",
                    },
                    {
                      qZh: "如何在 React 或 Vue 3 项目中快速集成？",
                      qEn: "How do I integrate ExamSlice into a React or Vue 3 app?",
                      aZh: "安装官方 @examslice/react（React 18/19）或 @examslice/vue（Vue 3），直接使用 useExamSlicer() 管理显存生命周期、直接传入 File/Blob/Canvas，并配合零样式依赖的 <ExamSliceCanvas /> 实现交互式改框与画框。",
                      aEn: "Install @examslice/react (React 18/19) or @examslice/vue (Vue 3). Both ship useExamSlicer() with automatic ONNX/WebGPU disposal, direct File/Blob/Canvas decoding, and the zero-CSS <ExamSliceCanvas /> interactive overlay.",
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
                      aZh: "支持。将 models/ 目录放置于任意开启 CORS 的静态文件服务，并在 createExamSlicer() 或 useExamSlicer() 初始化时传入 modelBaseUrl 即可。",
                      aEn: "Yes. Host models/ on any static HTTP server with CORS enabled and pass modelBaseUrl to createExamSlicer() or useExamSlicer().",
                    },
                    {
                      qZh: "开源版和 Spilt 商用高精度版怎么选？",
                      qEn: "When should I choose ExamSlice Open Source vs. Spilt Commercial Pro?",
                      aZh: "开源版（Apache-2.0，零 VLM，88.2% F1@50）适合清晰单页扫描件与多页 PDF 的前端本地切题；若需 97.7% F1 精度、超长拼接长图拆页、拍照展平、手写擦除、跨页续题拼接、Word/Typst 排版与 OMR 阅卷，请选择 Spilt 商用高精度版。",
                      aEn: "Choose ExamSlice Open Source (Apache-2.0, 0 VLM, 88.2% F1@50) for zero-upload browser splitting of clean scans and PDFs; choose Spilt Commercial Pro (97.7% F1@50) for ultra-tall screenshots, perspective deskew, handwriting erasure, cross-page stitching, OMML Word/Typst export, and OMR grading.",
                    },
                  ] as const
                ).map((item) => (
                  <Card key={item.qEn}>
                    <CardHeader className="pb-1.5">
                      <CardTitle className="text-sm">
                        {locale === "zh" ? item.qZh : item.qEn}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="text-xs text-muted-foreground">
                      {locale === "zh" ? item.aZh : item.aEn}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </>
          ) : null}

          {/* Prev / Next Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-5">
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
                <Link to={localizedPath("/playground")}>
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

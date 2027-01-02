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
import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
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
import { getFaq } from "../seo-schema.js";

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

export async function run(image: ImageData, cpuOnly = false) {
  const slicer = createExamSlicer({
    preferredBackend: cpuOnly ? "wasm" : "auto",
    wasmNumThreads: crossOriginIsolated ? 4 : 1,
  });
  try {
    console.log(await slicer.probeCapability());
    return await slicer.sliceImage(image);
  } finally {
    await slicer.dispose();
  }
}`;

const CODE_QUICKSTART = `import { createExamSlicer } from "examslice";

export async function splitPage(imageData: ImageData) {
  const slicer = createExamSlicer({
    mode: "local",
    mirror: "huggingface", // or "modelscope"
    preferredBackend: "auto",
  });
  try {
    return await slicer.sliceImage(imageData, {
      enableAntiMergeSplit: true,
      enableNeuralGrouper: true,
      onProgress: (ev) => console.log(ev.stage, ev.message),
    });
  } finally {
    await slicer.dispose();
  }
}`;

const CODE_REACT = `import { useEffect, useRef, useState } from "react";
import { ExamSliceCanvas, useExamSlicer } from "@examslice/react";

export function ExamSplitter() {
  const { status, nodes, result, slice, updateNodeBox } = useExamSlicer({
    config: { mirror: "modelscope", preferredBackend: "auto" },
  });
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const generation = useRef(0);
  const url = useRef<string | null>(null);
  useEffect(() => () => {
    ++generation.current;
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  }, []);

  async function onUpload(file: File) {
    const id = ++generation.current;
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    setImageUrl(null);
    setSelectedIds([]);
    try {
      await slice(file);
      if (id !== generation.current) return;
      url.current = URL.createObjectURL(file);
      setImageUrl(url.current);
    } catch (error) {
      if (id === generation.current && !(error instanceof Error && error.name === "AbortError")) {
        console.error(error);
      }
    }
  }

  return (
    <>
      <input type="file" accept="image/*" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void onUpload(file);
      }} />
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
import { onScopeDispose, ref } from "vue";
import { ExamSliceCanvas, useExamSlicer } from "@examslice/vue";

const { status, nodes, result, slice, updateNodeBox } = useExamSlicer({
  config: { mirror: "modelscope", preferredBackend: "auto" },
});
const imageUrl = ref<string | null>(null);
const selectedIds = ref<string[]>([]);

let generation = 0;
function clear() {
  ++generation;
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
  imageUrl.value = null;
  selectedIds.value = [];
}
onScopeDispose(clear);

async function onUpload(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  input.value = "";
  clear();
  const id = generation;
  try {
    await slice(file);
    if (id === generation) imageUrl.value = URL.createObjectURL(file);
  } catch (error) {
    if (id === generation && !(error instanceof Error && error.name === "AbortError")) {
      console.error(error);
    }
  }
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

const CODE_ELEMENTS = `<!doctype html>
<meta charset="utf-8">
<title>ExamSlice</title>
<input id="file" type="file" accept="image/*">
<output id="status"></output>
<exam-slice-canvas id="canvas" editable></exam-slice-canvas>

<script type="module">
  import "https://esm.sh/@examslice/elements@0.2.1/define";
  import { ExamSliceController } from "https://esm.sh/@examslice/elements@0.2.1";

  const slicer = new ExamSliceController({
    config: { mirror: "huggingface", preferredBackend: "auto" },
  });
  const canvas = document.getElementById("canvas");
  const picker = document.getElementById("file");
  const status = document.getElementById("status");
  let generation = 0;
  let url = "";

  function clear() {
    canvas.nodes = [];
    canvas.selectedIds = [];
    canvas.imageSrc = "";
    if (url) URL.revokeObjectURL(url);
    url = "";
  }

  const unsubscribe = slicer.subscribe(({ nodes }) => {
    if (url) canvas.nodes = nodes;
  });
  canvas.addEventListener("examslice-update-bbox", ({ detail }) => {
    slicer.updateNodeBox(detail.nodeId, detail.bbox, detail.boxIndex);
  });
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    picker.value = "";
    const id = ++generation;
    clear();
    status.textContent = "Processing…";
    try {
      const result = await slicer.slice(file);
      if (id !== generation) return;
      url = URL.createObjectURL(file);
      canvas.imageWidth = result.imageWidth;
      canvas.imageHeight = result.imageHeight;
      canvas.imageSrc = url;
      canvas.nodes = result.nodes;
      status.textContent = "Ready";
    } catch (error) {
      if (id !== generation) return;
      clear();
      status.textContent = error.name === "AbortError" ? "Cancelled" : String(error);
    }
  };

  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    ++generation;
    picker.onchange = null;
    unsubscribe();
    clear();
    slicer.dispose().catch(console.error);
  });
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
  type QuestionNode,
} from "examslice";

// Q3 and Q4 are sibling questions on this page.
export function edit(nodes: QuestionNode[], pageW: number, pageH: number) {
  let next = updateNodeBbox(nodes, "Q3", [100, 200, 620, 480], pageW, pageH, 0);
  next = mergeQuestionNodes(next, ["Q3", "Q4"]);
  next = deleteQuestionNode(next, "Q9");
  return addManualQuestionNode(next, [80, 120, 500, 320], pageW, pageH);
}`;

const CODE_SELFHOST = `import { createExamSlicer } from "examslice";

export async function splitLocal(imageData: ImageData) {
  const slicer = createExamSlicer({
    modelBaseUrl: "/models",
    wasmPaths: "/ort-wasm/", // matching onnxruntime-web/dist/ .wasm and .mjs
    verifySha256: true,
  });
  try {
    return await slicer.sliceImage(imageData);
  } finally {
    await slicer.dispose();
  }
}

// Optional headers for multi-threaded WASM SIMD fallback:
// Cross-Origin-Opener-Policy: same-origin
// Cross-Origin-Embedder-Policy: require-corp`;

const ARTIFACTS = [
  {
    id: "layout",
    file: "pp_doclayout_plus_l_fp16.onnx",
    size: "62.44 MB",
    roleZh: "版面检测",
    roleEn: "Layout detector",
  },
  {
    id: "grouper",
    file: "examslice_grouper_fp16.onnx",
    size: "3.35 MB",
    roleZh: "2D 版面图分组",
    roleEn: "Pure-2D grouper",
  },
  {
    id: "grouper-vocab",
    file: "grouper_vocab.json",
    size: "25 KB",
    roleZh: "结构词表",
    roleEn: "Token vocab",
  },
  {
    id: "ocr-det",
    file: "pp_ocr_v5_det_fp16.onnx",
    size: "42.13 MB",
    roleZh: "行级定位",
    roleEn: "Line detector",
  },
  {
    id: "ocr-rec",
    file: "pp_ocr_v5_rec_fp16.onnx",
    size: "40.39 MB",
    roleZh: "题号线索识别",
    roleEn: "Cue recognizer",
  },
  {
    id: "ocr-dict",
    file: "pp_ocr_v5_dict.txt",
    size: "72 KB",
    roleZh: "字符字典",
    roleEn: "Char dict",
  },
] as const;

export function DocsPage() {
  const { locale, copy, localizedPath } = useStudio();
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  function setActiveId(id: DocSectionId) {
    navigate({ search, hash: `#${id}` });
  }

  const sections: ReadonlyArray<{
    id: DocSectionId;
    labelZh: string;
    labelEn: string;
    icon: typeof Terminal;
  }> = [
    { id: "quickstart", labelZh: "快速开始", labelEn: "Quick Start", icon: Terminal },
    {
      id: "frameworks",
      labelZh: "React / Vue / Elements",
      labelEn: "React / Vue / Elements",
      icon: Boxes,
    },
    { id: "runtime", labelZh: "GPU 与 CPU (WASM)", labelEn: "GPU & CPU (WASM)", icon: Gauge },
    { id: "worker", labelZh: "Web Worker", labelEn: "Web Worker", icon: Layers },
    { id: "schema", labelZh: "数据结构", labelEn: "Schema", icon: GitBranch },
    { id: "editing", labelZh: "改框 API", labelEn: "Editing API", icon: Edit3 },
    { id: "architecture", labelZh: "模型与自托管", labelEn: "Models & CDN", icon: Cpu },
    { id: "faq", labelZh: "常见问题", labelEn: "FAQ", icon: HelpCircle },
  ];

  const activeId = sections.find((s) => s.id === hash.slice(1))?.id ?? "quickstart";
  useEffect(() => {
    if (!hash) return;
    const article = document.getElementById(activeId);
    article?.focus({ preventScroll: true });
    article?.scrollIntoView({ block: "start" });
  }, [activeId, hash]);
  const activeIndex = sections.findIndex((s) => s.id === activeId);
  const prevSec = activeIndex > 0 ? sections[activeIndex - 1] : null;
  const nextSec = activeIndex < sections.length - 1 ? sections[activeIndex + 1] : null;

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 sm:py-10">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[244px_minmax(0,1fr)] lg:gap-8">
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
                  aria-current={active ? "page" : undefined}
                  type="button"
                  onClick={() => setActiveId(sec.id)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer sm:text-sm lg:w-full lg:whitespace-normal lg:py-2",
                    active
                      ? "bg-primary/10 text-primary"
                      : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground lg:bg-transparent",
                  )}
                >
                  <Icon className="size-3.5 shrink-0 sm:size-4" />
                  <span className="min-w-0 leading-snug">
                    {locale === "zh" ? sec.labelZh : sec.labelEn}
                  </span>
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
        <article
          id={activeId}
          tabIndex={-1}
          className="scroll-mt-20 [overflow-wrap:anywhere] min-w-0 max-w-3xl space-y-5"
        >
          {activeId === "quickstart" ? (
            <>
              <div className="space-y-1.5">
                <Badge variant="blue" className="font-mono text-[11px]">
                  SDK v{__EXAMSLICE_VERSION__}
                </Badge>
                <h1 className="text-2xl font-bold tracking-tight">
                  {locale === "zh" ? "快速开始" : "Quick Start"}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {locale === "zh"
                    ? "本例在主线程运行。首次使用通常需联网下载 ORT WASM 和 ONNX 权重。如需后台处理，请使用 Web Worker 示例。"
                    : "This example runs on the main thread. First use normally downloads ORT WASM and ONNX weights. Use the Web Worker example for background processing."}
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
                          {locale === "zh"
                            ? "检测 WebGPU / WASM 可用状态"
                            : "Detect WebGPU / WASM support"}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-mono text-xs">initModels(opts?)</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh"
                            ? "预加载权重，允许时存入 OPFS"
                            : "Preload weights and cache in OPFS when permitted"}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-mono text-xs">
                          sliceImage(imageData, opts?)
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh"
                            ? "执行端到端切题与嵌套树解码"
                            : "Run end-to-end slicing & nesting"}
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
                <Badge
                  variant="blue"
                  className="font-mono text-[11px] whitespace-normal break-words max-w-full"
                >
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
                code={`# React 18 / 19\npnpm add @examslice/react\n\n# Vue 3\npnpm add @examslice/vue\n\n# Web Component (bundler only, skip for index.html below)\npnpm add @examslice/elements`}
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
                  {locale === "zh"
                    ? "GPU（WebGPU）与纯 CPU（WASM）后端"
                    : "GPU (WebGPU) & CPU (WASM) Backends"}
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
                        <TableHead className="whitespace-nowrap">
                          {locale === "zh" ? "后端模式" : "Backend"}
                        </TableHead>
                        <TableHead>{locale === "zh" ? "硬件要求" : "Hardware"}</TableHead>
                        <TableHead className="whitespace-nowrap">
                          {locale === "zh" ? "参考耗时/页" : "Latency / Page"}
                        </TableHead>
                        <TableHead className="whitespace-nowrap">
                          {locale === "zh" ? "Pure-2D 分组" : "2D Grouper"}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow>
                        <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-primary">
                          webgpu
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh"
                            ? "支持 WebGPU 的集显或独显"
                            : "WebGPU-capable iGPU / dGPU"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          ~1.1 – 1.6 s
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          ~35 – 60 ms
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-foreground">
                          {locale === "zh" ? "wasm (多线程 CPU)" : "wasm (multi-threaded CPU)"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh"
                            ? "任意现代 CPU（需开启 COOP/COEP）"
                            : "Any CPU (COOP/COEP enabled)"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          ~3 – 6 s
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          ~8.4 ms
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-foreground">
                          {locale === "zh" ? "wasm (单线程 CPU)" : "wasm (single-threaded CPU)"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {locale === "zh"
                            ? "支持 WASM SIMD 的现代浏览器"
                            : "Modern browser with WASM SIMD"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          ~8 – 12 s
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          ~12 ms
                        </TableCell>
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
                      {
                        type: "section",
                        variant: "violet" as const,
                        zh: "大题分节（如一、选择题）",
                        en: "Exam section container",
                      },
                      {
                        type: "material",
                        variant: "amber" as const,
                        zh: "公共阅读材料 / 题组背景",
                        en: "Shared passage / stimulus",
                      },
                      {
                        type: "question",
                        variant: "blue" as const,
                        zh: "主试题（含跨栏多段 bboxes 与 figureBboxes）",
                        en: "Question (multi-segment bboxes + figures)",
                      },
                      {
                        type: "sub_question",
                        variant: "teal" as const,
                        zh: "嵌套小问（如 (1)、(2)、①）",
                        en: "Nested sub-question",
                      },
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
                    ? "权重经 SHA-256 校验后优先存入 OPFS，存储受限时使用临时内存。隔离网络需自托管应用、模型及匹配版本的 ORT WASM 和模块文件。"
                    : "Weights are SHA-256 verified. OPFS persists them when permitted, with temporary in-memory fallback. For air-gapped use, serve the app, models and matching ORT WASM and module files internally."}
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
                        <TableHead className="whitespace-nowrap">
                          {locale === "zh" ? "用途" : "Role"}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ARTIFACTS.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="whitespace-nowrap font-mono text-xs">
                            {a.id}
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                            {a.file}
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-xs">
                            {a.size}
                          </TableCell>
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
                {getFaq(locale).map((item) => (
                  <Card key={item.q}>
                    <CardHeader className="pb-1.5">
                      <CardTitle className="text-sm">{item.q}</CardTitle>
                    </CardHeader>
                    <CardContent className="text-xs text-muted-foreground">{item.a}</CardContent>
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

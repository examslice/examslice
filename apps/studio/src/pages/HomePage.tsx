import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy as CopyIcon,
  Cpu,
  GitBranch,
  Layers,
  Lock,
  Sparkles,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useStudio } from "../context/StudioContext.js";

const MINI_SNIPPET = `import { createExamSlicer } from "examslice";

const slicer = createExamSlicer({
  mode: "local",
  mirror: "modelscope", // or "huggingface"
});

const result = await slicer.sliceImage(imageData);
console.log(result.nodes); // Section -> Question -> Sub-Question -> Figure`;

export function HomePage() {
  const { locale, copy } = useStudio();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(MINI_SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const pillars = [
    {
      icon: Cpu,
      titleZh: "纯 2D 版面图神经网络（3.35 MB）",
      titleEn: "Pure-2D Layout-Graph NN (3.35 MB)",
      descZh:
        "彻底告别固定 1/2 栏硬编码。基于 14 维两两 2D 空间边与无参递归 XY-Cut，置换不变地泛化双栏、三栏、65/35 非对称教辅与混排版面。",
      descEn:
        "Zero fixed 1/2-column heuristics. Permutation-invariant 2D pairwise spatial edges + Recursive XY-Cut generalize across 1/2/3+ columns and 65/35 workbooks.",
    },
    {
      icon: GitBranch,
      titleZh: "大题 → 主题 → 小问 → 附图多级嵌套",
      titleEn: "Multi-Level Section / Sub-Q / Figure Nesting",
      descZh:
        "直接还原标准化 QuestionNode 树，跨栏续接题目自动拆分为多段精准 bboxes，关联几何/实验附图自动归属并支持独立高清 PNG 裁图。",
      descEn:
        "Outputs structured QuestionNode trees with multi-segment cross-column bboxes, nested sub-questions, and linked figure crops ready for PNG export.",
    },
    {
      icon: Lock,
      titleZh: "100% 浏览器本地 WebGPU / WASM",
      titleEn: "100% Local Browser WebGPU / WASM",
      descZh:
        "在 Web Worker 中离线推理，零服务器成本、零试卷上传。FP16 ONNX 权重经 SHA-256 校验后持久化缓存在浏览器 OPFS，二次打开零流量。",
      descEn:
        "Runs offline inside a Web Worker with zero server bills or uploads. FP16 ONNX weights are SHA-256 verified and cached locally in OPFS.",
    },
  ] as const;

  const pipelineStages = [
    {
      step: "01",
      titleZh: "FP16 版面检测",
      titleEn: "FP16 Layout Detect",
      meta: "PP-DocLayout-Plus-L",
    },
    {
      step: "02",
      titleZh: "内部防黏连拆分",
      titleEn: "Anti-Merge Split",
      meta: "Line Structural Cues",
    },
    {
      step: "03",
      titleZh: "纯 2D 图关系预测",
      titleEn: "Pure-2D Graph NN",
      meta: "3.35 MB FP16 ONNX",
    },
    {
      step: "04",
      titleZh: "XY-Cut 拓扑树解码",
      titleEn: "XY-Cut Tree Decode",
      meta: "QuestionNode[] JSON",
    },
  ] as const;

  return (
    <div className="bg-background">
      {/* Clean, Airy Hero */}
      <section className="relative overflow-hidden border-b border-border/70 bg-gradient-to-b from-blue-50/65 via-background to-background">
        <div className="mx-auto max-w-[1120px] px-4 py-16 text-center sm:px-6 sm:py-24">
          <div className="inline-flex justify-center">
            <Badge variant="blue" className="gap-1.5 px-3 py-1 text-xs">
              <Zap className="size-3.5" />
              {copy.heroBadge}
            </Badge>
          </div>

          <h1 className="mx-auto mt-6 max-w-3xl text-3xl font-bold tracking-tight text-foreground sm:text-5xl sm:leading-[1.14]">
            {copy.heroTitle}
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            {copy.heroSubtitle}
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button size="lg" asChild>
              <Link to="/playground">
                <Layers className="size-4" />
                {copy.heroCtaPrimary}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link to="/docs">
                <BookOpen className="size-4" />
                {copy.heroCtaDocs}
              </Link>
            </Button>
          </div>

          {/* Crisp Key Metrics Strip */}
          <div className="mx-auto mt-12 grid max-w-3xl grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                { value: "3.35 MB", labelZh: "Pure-2D 分组权重", labelEn: "Pure-2D Grouper" },
                { value: "~1.2 s", labelZh: "WebGPU 热启动/页", labelEn: "Warm WebGPU / Page" },
                { value: "0 Upload", labelZh: "原卷不出浏览器", labelEn: "Zero Server Upload" },
                { value: "Apache-2.0", labelZh: "商用友好开源协议", labelEn: "Permissive License" },
              ] as const
            ).map((stat) => (
              <div
                key={stat.value}
                className="rounded-xl border border-border/80 bg-background/85 px-3 py-3 shadow-2xs"
              >
                <div className="font-mono text-base font-bold text-foreground sm:text-lg">
                  {stat.value}
                </div>
                <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                  {locale === "zh" ? stat.labelZh : stat.labelEn}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3 Core Architectural Pillars */}
      <section className="mx-auto max-w-[1120px] px-4 py-16 sm:px-6">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {pillars.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.titleEn} className="transition-shadow hover:shadow-md">
                <CardHeader className="pb-2.5">
                  <div className="mb-2 inline-flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="size-4.5" />
                  </div>
                  <CardTitle className="text-base">
                    {locale === "zh" ? item.titleZh : item.titleEn}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  {locale === "zh" ? item.descZh : item.descEn}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* 4-Stage Pipeline + Minimal SDK Preview */}
      <section className="border-y border-border/70 bg-muted/30">
        <div className="mx-auto max-w-[1120px] px-4 py-16 sm:px-6">
          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
            {/* Left: Pipeline Flow */}
            <div className="space-y-4 lg:col-span-5">
              <Badge variant="muted" className="font-mono text-[11px]">
                Architecture
              </Badge>
              <h2 className="text-2xl font-bold tracking-tight text-foreground">
                {locale === "zh" ? "四阶段端侧推理流水线" : "4-Stage On-Device Pipeline"}
              </h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {locale === "zh"
                  ? "从原始试卷像素到多级嵌套结构树，全链路运行于 Web Worker 线程，界面始终保持 60 FPS 流畅交互。"
                  : "From raw page pixels to nested QuestionNode[] trees entirely off the main thread in a browser Web Worker."}
              </p>

              <div className="space-y-2.5 pt-2">
                {pipelineStages.map((s) => (
                  <div
                    key={s.step}
                    className="flex items-center justify-between rounded-lg border border-border bg-background px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs font-bold text-primary">{s.step}</span>
                      <span className="text-sm font-medium text-foreground">
                        {locale === "zh" ? s.titleZh : s.titleEn}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground">{s.meta}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Right: 3-Line SDK Card */}
            <div className="lg:col-span-7">
              <Card className="overflow-hidden shadow-sm">
                <CardHeader className="flex-row items-center justify-between border-b border-border bg-muted/50 py-3">
                  <div>
                    <CardTitle className="text-sm">
                      {locale === "zh" ? "三行代码接入 TypeScript SDK" : "Integrate in 3 Lines of TS"}
                    </CardTitle>
                    <CardDescription className="font-mono text-[11px]">
                      pnpm add examslice
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="xs" onClick={() => void handleCopy()}>
                      {copied ? (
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
                    <Button variant="ghost" size="xs" asChild>
                      <Link to="/docs">
                        {locale === "zh" ? "完整文档" : "Full Docs"}
                        <ArrowRight className="size-3" />
                      </Link>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <pre className="overflow-x-auto bg-slate-950 p-5 text-xs leading-relaxed text-slate-100 font-mono">
                    <code>{MINI_SNIPPET}</code>
                  </pre>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </section>

      {/* Open-Core Teaser Banner */}
      <section className="mx-auto max-w-[1120px] px-4 py-16 sm:px-6">
        <Card className="border-primary/25 bg-gradient-to-r from-blue-50/60 via-background to-background">
          <div className="flex flex-col items-start justify-between gap-6 p-6 sm:flex-row sm:items-center sm:p-8">
            <div className="max-w-xl space-y-2">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" />
                <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                  {locale === "zh" ? "Open-Core 清晰分层" : "Open-Core Editions"}
                </span>
              </div>
              <h3 className="text-xl font-bold tracking-tight text-foreground">
                {locale === "zh"
                  ? "需要 97.7% 生产级精度、LaTeX 转录或整本教辅批处理？"
                  : "Need 97.7% production F1, LaTeX/Word export, or 200-page PDF queues?"}
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {locale === "zh"
                  ? "开源版聚焦浏览器本地切题与嵌套裁剪；商用高精度版（Spilt）支持 8B SoM LoRA VLM、并行 K 栏推理、跨页拼接与答案自动回填，且与开源 SDK 返回完全一致的协议。"
                  : "ExamSlice Open Source focuses on zero-cost local browser splitting. Spilt Commercial Pro adds VLM-grade 97.7% F1, cross-page stitching, handwriting removal, and OMML Word export with a 1-line SDK switch."}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2.5">
              <Button variant="outline" asChild>
                <Link to="/compare">
                  {locale === "zh" ? "查看开源版 vs 商用版对比" : "Compare Editions"}
                  <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button asChild>
                <Link to="/playground">{copy.heroCtaPrimary}</Link>
              </Button>
            </div>
          </div>
        </Card>
      </section>
    </div>
  );
}

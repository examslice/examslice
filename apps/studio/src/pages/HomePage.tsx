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

const slicer = createExamSlicer({ mode: "local", mirror: "modelscope" });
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
      titleZh: "纯 2D 版面图网络",
      titleEn: "Pure-2D Layout-Graph NN",
      descZh: "3.35 MB 端侧权重 + 递归 XY-Cut，原生适配双栏、三栏与 65/35 教辅。",
      descEn: "3.35 MB model + Recursive XY-Cut for 2/3-col & 65/35 layouts.",
    },
    {
      icon: GitBranch,
      titleZh: "多级嵌套结构树",
      titleEn: "Multi-Level Nesting",
      descZh: "直接输出大题 → 主题 → 小问 → 附图树，跨栏自动分框、附图一键裁切。",
      descEn: "Section → Question → Sub-Q → Figure tree with per-column crops.",
    },
    {
      icon: Lock,
      titleZh: "浏览器本地零上传",
      titleEn: "100% Local & Private",
      descZh: "WebGPU 硬件加速 + WASM 降级，OPFS 本地缓存权重，原卷不出设备。",
      descEn: "WebGPU + WASM fallback with OPFS caching and zero server upload.",
    },
  ] as const;

  const pipelineStages = [
    { step: "01", titleZh: "FP16 版面检测", titleEn: "FP16 Layout Detect", meta: "PP-DocLayout" },
    { step: "02", titleZh: "防黏连拆分", titleEn: "Anti-Merge Split", meta: "Line Cues" },
    { step: "03", titleZh: "纯 2D 图关系", titleEn: "Pure-2D Graph NN", meta: "3.35 MB ONNX" },
    { step: "04", titleZh: "嵌套树解码", titleEn: "Tree Decode", meta: "QuestionNode[]" },
  ] as const;

  return (
    <div className="bg-background">
      {/* Crisp Hero */}
      <section className="border-b border-border/70 bg-gradient-to-b from-blue-50/60 via-background to-background">
        <div className="mx-auto max-w-[1040px] px-4 py-14 text-center sm:px-6 sm:py-20">
          <Badge variant="blue" className="gap-1.5 px-3 py-1 text-xs">
            <Zap className="size-3.5" />
            {copy.heroBadge}
          </Badge>

          <h1 className="mx-auto mt-5 max-w-2xl text-3xl font-bold tracking-tight text-foreground sm:text-5xl sm:leading-[1.15]">
            {copy.heroTitle}
          </h1>

          <p className="mx-auto mt-4 max-w-xl text-sm text-muted-foreground sm:text-base">
            {copy.heroSubtitle}
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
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

          <div className="mx-auto mt-10 grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                { value: "3.35 MB", labelZh: "Pure-2D 权重", labelEn: "Pure-2D Model" },
                { value: "~1.2 s", labelZh: "WebGPU / 页", labelEn: "WebGPU / Page" },
                { value: "0 Upload", labelZh: "本地离线推理", labelEn: "Zero Upload" },
                { value: "Apache-2.0", labelZh: "开源协议", labelEn: "License" },
              ] as const
            ).map((stat) => (
              <div
                key={stat.value}
                className="rounded-xl border border-border/80 bg-background/85 px-3 py-2.5 shadow-2xs"
              >
                <div className="font-mono text-base font-bold text-foreground">{stat.value}</div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  {locale === "zh" ? stat.labelZh : stat.labelEn}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3 Core Pillars */}
      <section className="mx-auto max-w-[1040px] px-4 py-12 sm:px-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {pillars.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.titleEn} className="transition-shadow hover:shadow-md">
                <CardHeader className="pb-2">
                  <div className="mb-1.5 inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="size-4" />
                  </div>
                  <CardTitle className="text-sm font-semibold">
                    {locale === "zh" ? item.titleZh : item.titleEn}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs leading-relaxed text-muted-foreground">
                  {locale === "zh" ? item.descZh : item.descEn}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Compact Pipeline + 3-Line SDK */}
      <section className="border-y border-border/70 bg-muted/30">
        <div className="mx-auto max-w-[1040px] px-4 py-12 sm:px-6">
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
            <div className="space-y-2.5 lg:col-span-5">
              <h2 className="text-lg font-bold tracking-tight text-foreground">
                {locale === "zh" ? "四阶段端侧推理" : "4-Stage On-Device Pipeline"}
              </h2>
              {pipelineStages.map((s) => (
                <div
                  key={s.step}
                  className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-xs font-bold text-primary">{s.step}</span>
                    <span className="text-xs font-medium text-foreground">
                      {locale === "zh" ? s.titleZh : s.titleEn}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">{s.meta}</span>
                </div>
              ))}
            </div>

            <div className="lg:col-span-7">
              <Card className="overflow-hidden shadow-xs">
                <CardHeader className="flex-row items-center justify-between border-b border-border bg-muted/50 py-2.5">
                  <div>
                    <CardTitle className="text-xs font-semibold">
                      {locale === "zh" ? "三行代码集成" : "Integrate in 3 Lines"}
                    </CardTitle>
                    <CardDescription className="font-mono text-[11px]">
                      pnpm add examslice
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1.5">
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
                        {locale === "zh" ? "文档" : "Docs"}
                        <ArrowRight className="size-3" />
                      </Link>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <pre className="overflow-x-auto bg-slate-950 p-4 text-xs leading-relaxed text-slate-100 font-mono">
                    <code>{MINI_SNIPPET}</code>
                  </pre>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </section>

      {/* Compact Editions Teaser */}
      <section className="mx-auto max-w-[1040px] px-4 py-12 sm:px-6">
        <Card className="border-primary/25 bg-gradient-to-r from-blue-50/55 via-background to-background">
          <div className="flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                <Sparkles className="size-3.5" />
                Spilt Commercial Pro
              </div>
              <h3 className="text-base font-bold text-foreground sm:text-lg">
                {locale === "zh"
                  ? "需要 97.7% 生产级精度、手写擦除与 LaTeX / Word 导出？"
                  : "Need 97.7% F1, handwriting erasure & LaTeX / Word export?"}
              </h3>
            </div>

            <div className="flex shrink-0 gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/compare">
                  {locale === "zh" ? "查看功能对比" : "Compare Editions"}
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
              <Button size="sm" asChild>
                <Link to="/playground">{copy.heroCtaPrimary}</Link>
              </Button>
            </div>
          </div>
        </Card>
      </section>
    </div>
  );
}

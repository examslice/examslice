import { ArrowRight, BookOpen, Cpu, GitBranch, Layers, Lock, Sparkles, Zap } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HeroSliceShowcase } from "../components/HeroSliceShowcase.js";
import { useStudio } from "../context/StudioContext.js";

const CodeBlock = lazy(async () => ({
  default: (await import("../components/CodeBlock.js")).CodeBlock,
}));

const MINI_SNIPPET = `import { createExamSlicer } from "examslice";

const slicer = createExamSlicer({
  mode: "local",
  mirror: "modelscope", // or "huggingface"
});

const result = await slicer.sliceImage(imageData);
console.log(result.nodes); // Section -> Question -> Sub-Question -> Figure`;

export function HomePage() {
  const { locale, copy, localizedPath } = useStudio();

  const snippetRef = useRef<HTMLDivElement>(null);
  const [showCode, setShowCode] = useState(false);
  useEffect(() => {
    const element = snippetRef.current;
    if (!element || !("IntersectionObserver" in window)) {
      setShowCode(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setShowCode(true);
      observer.disconnect();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const plainCode = (
    <pre className="overflow-x-auto rounded-xl bg-[#0b1120] px-4 py-9 font-mono text-xs leading-[1.65] text-slate-100">
      {MINI_SNIPPET}
    </pre>
  );

  const pillars = [
    {
      icon: Cpu,
      titleZh: "纯 2D 版面图网络",
      titleEn: "Pure-2D Layout-Graph",
      descZh: "3.35 MB ONNX + 递归 XY-Cut，支持双栏、三栏与 65/35 教辅。",
      descEn: "3.35 MB ONNX + recursive XY-Cut for 2/3-col & 65/35 layouts.",
    },
    {
      icon: GitBranch,
      titleZh: "多级嵌套结构树",
      titleEn: "Multi-Level Nesting",
      descZh: "大题 → 主题 → 小问 → 附图，跨栏自动分框、一键裁切 PNG。",
      descEn: "Section → Question → Sub-Q → Figure with per-column PNG crops.",
    },
    {
      icon: Lock,
      titleZh: "WebGPU + 纯 CPU (WASM)",
      titleEn: "WebGPU & Pure CPU (WASM)",
      descZh: "有 GPU 走 WebGPU，无 GPU 自动降级多线程 CPU，全程零上传。",
      descEn: "WebGPU accelerated with automatic multi-threaded CPU fallback.",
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
      {/* Hero + Live Animated Visual Showcase */}
      <section className="border-b border-border/70 bg-gradient-to-b from-blue-50/65 via-background to-background">
        <div className="mx-auto max-w-[1080px] px-4 pt-9 pb-12 text-center sm:px-6 sm:pt-16 sm:pb-20">
          <Badge variant="blue" className="gap-1.5 px-3 py-1 text-xs">
            <Zap className="size-3.5" />
            {copy.heroBadge}
          </Badge>

          <h1 className="mx-auto mt-5 max-w-2xl text-3xl font-bold tracking-tight text-foreground sm:text-5xl sm:leading-[1.15]">
            {copy.heroTitle}
          </h1>

          <p className="mx-auto mt-3.5 max-w-xl text-sm text-muted-foreground sm:text-base">
            {copy.heroSubtitle}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button size="lg" asChild>
              <Link to={localizedPath("/playground")}>
                <Layers className="size-4" />
                {copy.heroCtaPrimary}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link to={localizedPath("/docs")}>
                <BookOpen className="size-4" />
                {copy.heroCtaDocs}
              </Link>
            </Button>
          </div>

          {/* Animated Interactive Exam Splitting Visual */}
          <HeroSliceShowcase locale={locale} />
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

      {/* Compact Pipeline + Syntax-Highlighted SDK CodeBlock */}
      <section className="border-y border-border/70 bg-muted/30">
        <div className="mx-auto max-w-[1040px] px-4 py-12 sm:px-6">
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
            <div className="min-w-0 space-y-2.5 lg:col-span-5">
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

            <div ref={snippetRef} className="min-w-0 lg:col-span-7">
              {showCode ? (
                <Suspense fallback={plainCode}>
                  <CodeBlock
                    code={MINI_SNIPPET}
                    language="typescript"
                    filename="slice.ts"
                    headerRight={
                      <Button
                        variant="ghost"
                        size="xs"
                        asChild
                        className="h-6 px-2 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white"
                      >
                        <Link to={localizedPath("/docs")}>
                          {locale === "zh" ? "文档" : "Docs"}
                          <ArrowRight className="size-3" />
                        </Link>
                      </Button>
                    }
                  />
                </Suspense>
              ) : (
                plainCode
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Compact Editions Teaser */}
      <section className="mx-auto max-w-[1040px] px-4 py-12 sm:px-6">
        <Card className="border-primary/25 bg-gradient-to-r from-blue-50/55 via-background to-background">
          <div className="flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                <Sparkles className="size-3.5" />
                Spilt Commercial Pro
              </div>
              <h3 className="text-base font-bold text-foreground sm:text-lg">
                {locale === "zh"
                  ? "需要 97.7% 生产级精度、手写擦除与 Word / LaTeX？"
                  : "Need 97.7% F1, handwriting removal & Word / LaTeX?"}
              </h3>
            </div>

            <div className="flex flex-wrap shrink-0 gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to={localizedPath("/compare")}>
                  {locale === "zh" ? "功能对比" : "Compare"}
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
              <Button size="sm" asChild>
                <Link to={localizedPath("/playground")}>{copy.heroCtaPrimary}</Link>
              </Button>
            </div>
          </div>
        </Card>
      </section>
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Locale } from "../i18n.js";

type ShowcasePreset = "two-col" | "asymmetric";
type HighlightNode = "section" | "q1" | "fig1" | "sub1" | "sub2" | "q2";

const CYCLE_ORDER: readonly HighlightNode[] = ["section", "q1", "fig1", "sub1", "sub2", "q2"];

interface HeroSliceShowcaseProps {
  locale: Locale;
}

export function HeroSliceShowcase({ locale }: HeroSliceShowcaseProps) {
  const [preset, setPreset] = useState<ShowcasePreset>("two-col");
  const [activeNode, setActiveNode] = useState<HighlightNode>("q1");
  const [isPaused, setIsPaused] = useState(false);

  // Smooth auto-cycle spotlight across hierarchy nodes when user is not hovering
  useEffect(() => {
    if (isPaused) return;
    const timer = window.setInterval(() => {
      setActiveNode((prev) => {
        const idx = CYCLE_ORDER.indexOf(prev);
        return CYCLE_ORDER[(idx + 1) % CYCLE_ORDER.length] ?? "q1";
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [isPaused]);

  const isHi = (id: HighlightNode) => activeNode === id;

  return (
    <div
      className="mx-auto mt-10 max-w-[980px] overflow-hidden rounded-2xl border border-border/90 bg-background text-left shadow-[0_20px_60px_-24px_rgba(39,79,238,0.22)]"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* Sleek Studio Window Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/50 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-rose-400/80" />
            <span className="size-2.5 rounded-full bg-amber-400/80" />
            <span className="size-2.5 rounded-full bg-emerald-400/80" />
          </div>

          <div className="inline-flex rounded-lg bg-muted p-0.5 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setPreset("two-col")}
              className={cn(
                "rounded-md px-2.5 py-1 transition-all cursor-pointer",
                preset === "two-col"
                  ? "bg-background text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {locale === "zh" ? "双栏跨栏嵌套" : "2-Col Cross-Stitch"}
            </button>
            <button
              type="button"
              onClick={() => setPreset("asymmetric")}
              className={cn(
                "rounded-md px-2.5 py-1 transition-all cursor-pointer",
                preset === "asymmetric"
                  ? "bg-background text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {locale === "zh" ? "65/35 非对称教辅" : "65/35 Workbook"}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-emerald-700">
            <span className="relative flex size-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
            WebGPU · Pure-2D
          </span>
          <Link
            to="/playground"
            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-primary hover:underline"
          >
            {locale === "zh" ? "亲自体验" : "Try live"}
            <ArrowUpRight className="size-3.5" />
          </Link>
        </div>
      </div>

      {/* Interactive Split Visual: Animated Exam Sheet (Left) + Live Synced Tree (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.42fr)_330px]">
        {/* Left: Animated Miniature Exam Paper on Dot-Grid */}
        <div className="canvas-dot-grid relative flex items-center justify-center p-4 sm:p-6">
          <div className="relative w-full max-w-[540px] aspect-[16/10.6] overflow-hidden rounded-lg border border-slate-200/90 bg-white shadow-md">
            {/* Subtle Continuous Scanline Beam */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 z-20 h-14 animate-es-scanline bg-gradient-to-b from-transparent via-primary/14 to-transparent"
              aria-hidden="true"
            >
              <div className="mt-7 h-[1.5px] w-full bg-gradient-to-r from-transparent via-primary/70 to-transparent" />
            </div>

            {preset === "two-col" ? (
              /* PRESET A: 2-Column Nested Exam with Cross-Column Stitch & Geometry Figure */
              <div className="relative grid h-full grid-cols-2 gap-3 p-3.5 sm:p-4 text-[10px] text-slate-700 select-none">
                {/* Center XY-Cut Gutter Indicator */}
                <div
                  className="pointer-events-none absolute inset-y-3 left-1/2 -translate-x-1/2 border-l border-dashed border-slate-300/80"
                  aria-hidden="true"
                />

                {/* Animated Cross-Column Flow Connector SVG */}
                <svg
                  className="pointer-events-none absolute inset-0 z-10 h-full w-full"
                  viewBox="0 0 540 356"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M 248 258 C 272 258, 268 62, 290 62"
                    stroke="#274fee"
                    strokeWidth="1.8"
                    className="animate-es-flow"
                    opacity={isHi("q1") ? 0.95 : 0.45}
                  />
                  <circle cx="248" cy="258" r="3" fill="#274fee" />
                  <circle cx="290" cy="62" r="3" fill="#274fee" />
                </svg>

                {/* LEFT COLUMN */}
                <div className="flex flex-col gap-2">
                  {/* Section Box */}
                  <div
                    onMouseEnter={() => setActiveNode("section")}
                    className={cn(
                      "relative rounded border-[1.5px] border-dashed border-violet-500 bg-violet-500/[0.05] px-2 pt-3.5 pb-1.5 transition-all duration-300 cursor-pointer",
                      isHi("section") && "bg-violet-500/[0.13] ring-2 ring-violet-500/35",
                    )}
                  >
                    <span className="absolute -top-px -left-px rounded-tl rounded-br bg-violet-600 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                      {locale === "zh" ? "大题" : "Section"}
                    </span>
                    <div className="font-semibold text-slate-800">
                      {locale === "zh" ? "一、几何综合解答题（共24分）" : "I. Geometry Problems (24 pts)"}
                    </div>
                  </div>

                  {/* Q1 Segment 1/2 + Linked Figure */}
                  <div
                    onMouseEnter={() => setActiveNode("q1")}
                    className={cn(
                      "relative flex-1 rounded border-2 border-primary bg-primary/[0.04] px-2.5 pt-4 pb-2 transition-all duration-300 cursor-pointer flex flex-col justify-between",
                      isHi("q1") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-px -left-px rounded-tl-xs rounded-br bg-primary px-1.5 py-0.5 text-[9px] font-semibold text-white">
                      {locale === "zh" ? "第1题 (1/2)" : "Q1 (1/2)"}
                    </span>

                    <div className="space-y-1 text-[9.5px] leading-snug text-slate-700">
                      <p className="font-medium text-slate-900">
                        {locale === "zh"
                          ? "1. 如图，在 △ABC 中，AB = AC，∠BAC = 120°，D 为 BC 中点，DE ⊥ AB 于 E。"
                          : "1. In △ABC, AB = AC, ∠BAC = 120°, D is midpoint of BC, DE ⊥ AB."}
                      </p>
                      <div className="h-1.5 w-4/5 rounded-full bg-slate-200/90" />
                    </div>

                    {/* Linked Geometry Figure Box */}
                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("fig1");
                      }}
                      className={cn(
                        "relative mt-2 flex items-center justify-center rounded border-[1.5px] border-dashed border-rose-500 bg-rose-500/[0.05] py-2.5 transition-all duration-300",
                        isHi("fig1") && "bg-rose-500/[0.14] ring-2 ring-rose-500/35",
                      )}
                    >
                      <svg width="136" height="68" viewBox="0 0 136 68" fill="none">
                        <polygon
                          points="68,10 18,56 118,56"
                          stroke="#1e293b"
                          strokeWidth="1.5"
                          fill="#f8fafc"
                        />
                        <line
                          x1="68"
                          y1="10"
                          x2="68"
                          y2="56"
                          stroke="#274fee"
                          strokeWidth="1.2"
                          strokeDasharray="3 2"
                        />
                        <line x1="68" y1="56" x2="46" y2="30" stroke="#e11d48" strokeWidth="1.2" />
                        <text x="64" y="8" fontSize="8" fill="#0f172a" fontWeight="600">A</text>
                        <text x="10" y="60" fontSize="8" fill="#0f172a" fontWeight="600">B</text>
                        <text x="121" y="60" fontSize="8" fill="#0f172a" fontWeight="600">C</text>
                        <text x="65" y="65" fontSize="8" fill="#274fee" fontWeight="600">D</text>
                        <text x="37" y="29" fontSize="8" fill="#e11d48" fontWeight="600">E</text>
                      </svg>
                      <span className="absolute -right-px -bottom-px rounded-tl rounded-br-xs bg-rose-600 px-1.5 py-0.5 text-[8.5px] font-semibold text-white">
                        {locale === "zh" ? "第1题·图1" : "Q1·Fig1"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* RIGHT COLUMN */}
                <div className="flex flex-col gap-2">
                  {/* Q1 Segment 2/2 with Nested Sub-Questions */}
                  <div
                    onMouseEnter={() => setActiveNode("q1")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.04] px-2 pt-4 pb-2 transition-all duration-300 cursor-pointer space-y-1.5",
                      isHi("q1") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-px -left-px rounded-tl-xs rounded-br bg-primary px-1.5 py-0.5 text-[9px] font-semibold text-white">
                      {locale === "zh" ? "第1题 (2/2)" : "Q1 (2/2)"}
                    </span>

                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("sub1");
                      }}
                      className={cn(
                        "relative rounded border-[1.5px] border-dashed border-teal-600 bg-teal-500/[0.06] px-2 pt-3 pb-1.5 transition-all duration-300",
                        isHi("sub1") && "bg-teal-500/[0.16] ring-2 ring-teal-500/35",
                      )}
                    >
                      <span className="absolute -top-px -left-px rounded-br bg-teal-600 px-1 text-[8.5px] font-semibold text-white">
                        (1)
                      </span>
                      <div className="text-[9px] text-slate-700">
                        {locale === "zh" ? "求证：AE = 3BE；" : "Prove that AE = 3BE;"}
                      </div>
                    </div>

                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("sub2");
                      }}
                      className={cn(
                        "relative rounded border-[1.5px] border-dashed border-teal-600 bg-teal-500/[0.06] px-2 pt-3 pb-1.5 transition-all duration-300",
                        isHi("sub2") && "bg-teal-500/[0.16] ring-2 ring-teal-500/35",
                      )}
                    >
                      <span className="absolute -top-px -left-px rounded-br bg-teal-600 px-1 text-[8.5px] font-semibold text-white">
                        (2)
                      </span>
                      <div className="text-[9px] text-slate-700">
                        {locale === "zh" ? "若 BC = 8，求 △ADE 面积。" : "If BC = 8, find Area(△ADE)."}
                      </div>
                    </div>
                  </div>

                  {/* Q2 Standalone */}
                  <div
                    onMouseEnter={() => setActiveNode("q2")}
                    className={cn(
                      "relative flex-1 rounded border-2 border-primary bg-primary/[0.04] px-2.5 pt-4 pb-2 transition-all duration-300 cursor-pointer space-y-1.5",
                      isHi("q2") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-px -left-px rounded-tl-xs rounded-br bg-primary px-1.5 py-0.5 text-[9px] font-semibold text-white">
                      {locale === "zh" ? "第2题" : "Q2"}
                    </span>
                    <p className="text-[9.5px] font-medium leading-snug text-slate-800">
                      {locale === "zh"
                        ? "2. 已知抛物线 y = x² - 2x - 3 与 x 轴交于 A、B 两点，求顶点坐标。"
                        : "2. Find the vertex of parabola y = x² - 2x - 3."}
                    </p>
                    <div className="space-y-1 pt-0.5">
                      <div className="h-1.5 w-11/12 rounded-full bg-slate-200/85" />
                      <div className="h-1.5 w-2/3 rounded-full bg-slate-200/75" />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* PRESET B: Asymmetric 65/35 Workbook Layout */
              <div className="relative grid h-full grid-cols-[1.75fr_1fr] gap-3 p-3.5 sm:p-4 text-[10px] text-slate-700 select-none">
                {/* Asymmetric XY-Cut x=64% Divider */}
                <div
                  className="pointer-events-none absolute inset-y-3 left-[63.5%] border-l border-dashed border-amber-500/75"
                  aria-hidden="true"
                >
                  <span className="absolute -top-1 -translate-x-1/2 rounded bg-amber-100 px-1 py-0.5 font-mono text-[8px] font-semibold text-amber-800">
                    x≈64%
                  </span>
                </div>

                {/* Wide 65% Main Column */}
                <div className="flex flex-col gap-2">
                  <div
                    onMouseEnter={() => setActiveNode("section")}
                    className={cn(
                      "relative rounded border-[1.5px] border-dashed border-violet-500 bg-violet-500/[0.05] px-2 pt-3.5 pb-1.5 transition-all cursor-pointer",
                      isHi("section") && "bg-violet-500/[0.13] ring-2 ring-violet-500/35",
                    )}
                  >
                    <span className="absolute -top-px -left-px rounded-tl rounded-br bg-violet-600 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                      {locale === "zh" ? "知识点" : "Section"}
                    </span>
                    <div className="font-semibold text-slate-800">
                      {locale === "zh" ? "【典例精讲】一次函数图像与性质" : "Core Example · Linear Functions"}
                    </div>
                  </div>

                  <div
                    onMouseEnter={() => setActiveNode("q1")}
                    className={cn(
                      "relative flex-1 rounded border-2 border-primary bg-primary/[0.04] px-2.5 pt-4 pb-2 transition-all cursor-pointer flex flex-col justify-between",
                      isHi("q1") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-px -left-px rounded-tl-xs rounded-br bg-primary px-1.5 py-0.5 text-[9px] font-semibold text-white">
                      {locale === "zh" ? "例3（主栏 65%）" : "Ex.3 (65% Col)"}
                    </span>
                    <p className="text-[9.5px] font-medium text-slate-800">
                      {locale === "zh"
                        ? "【例3】直线 y = kx + b 经过点 A(0, 2) 与 B(4, 0)，求解析式并分析单调性。"
                        : "Ex.3 Line y = kx + b passes through A(0,2) and B(4,0)."}
                    </p>
                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("fig1");
                      }}
                      className={cn(
                        "relative mt-1.5 flex items-center justify-center rounded border-[1.5px] border-dashed border-rose-500 bg-rose-500/[0.05] py-2 transition-all",
                        isHi("fig1") && "bg-rose-500/[0.14] ring-2 ring-rose-500/35",
                      )}
                    >
                      <svg width="144" height="60" viewBox="0 0 144 60" fill="none">
                        <line x1="16" y1="48" x2="132" y2="48" stroke="#64748b" strokeWidth="1" />
                        <line x1="36" y1="8" x2="36" y2="54" stroke="#64748b" strokeWidth="1" />
                        <line x1="22" y1="14" x2="122" y2="54" stroke="#274fee" strokeWidth="1.7" />
                        <circle cx="36" cy="20" r="2.5" fill="#e11d48" />
                        <circle cx="107" cy="48" r="2.5" fill="#e11d48" />
                      </svg>
                      <span className="absolute -right-px -bottom-px rounded-tl bg-rose-600 px-1.5 py-0.5 text-[8.5px] font-semibold text-white">
                        {locale === "zh" ? "例3·图1" : "Ex3·Fig1"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Narrow 35% Side Drill Column */}
                <div
                  onMouseEnter={() => setActiveNode("q2")}
                  className={cn(
                    "relative rounded border-2 border-primary bg-primary/[0.04] px-2 pt-4 pb-2 transition-all cursor-pointer flex flex-col gap-1.5",
                    isHi("q2") && "bg-primary/[0.11] ring-2 ring-primary/35",
                  )}
                >
                  <span className="absolute -top-px -left-px rounded-tl-xs rounded-br bg-primary px-1.5 py-0.5 text-[9px] font-semibold text-white">
                    {locale === "zh" ? "变式3（35%）" : "Drill 3 (35%)"}
                  </span>
                  <div className="text-[9px] font-medium text-slate-800">
                    {locale === "zh" ? "3. 已知直线过 (1,3)：" : "3. Line via (1,3):"}
                  </div>
                  <div
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      setActiveNode("sub1");
                    }}
                    className={cn(
                      "rounded border-[1.5px] border-dashed border-teal-600 bg-teal-500/[0.06] p-1.5 text-[8.5px] transition-all",
                      isHi("sub1") && "bg-teal-500/[0.16] ring-2 ring-teal-500/35",
                    )}
                  >
                    (1) {locale === "zh" ? "求斜率 k" : "Find slope k"}
                  </div>
                  <div
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      setActiveNode("sub2");
                    }}
                    className={cn(
                      "rounded border-[1.5px] border-dashed border-teal-600 bg-teal-500/[0.06] p-1.5 text-[8.5px] transition-all",
                      isHi("sub2") && "bg-teal-500/[0.16] ring-2 ring-teal-500/35",
                    )}
                  >
                    (2) {locale === "zh" ? "求交点坐标" : "Find intercept"}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Synchronized Miniature Nested Hierarchy Tree */}
        <div className="flex flex-col border-t border-border bg-background lg:border-t-0 lg:border-l">
          <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
            <span className="text-xs font-semibold text-foreground">
              {locale === "zh" ? "嵌套结构树" : "Hierarchy Tree"}
            </span>
            <span className="font-mono text-[10.5px] text-muted-foreground">QuestionNode[]</span>
          </div>

          <div className="flex-1 space-y-2 p-3 text-xs">
            {/* Section Node */}
            <div
              onMouseEnter={() => setActiveNode("section")}
              className={cn(
                "rounded-lg border border-border border-l-[3px] border-l-violet-500 bg-violet-50/35 px-2.5 py-2 transition-all cursor-pointer",
                isHi("section") && "ring-2 ring-violet-500/35 border-violet-400 bg-violet-50/80",
              )}
            >
              <div className="flex items-center gap-1.5">
                <ChevronDown className="size-3.5 text-muted-foreground" />
                <Badge variant="violet" className="px-1.5 py-0 text-[10px]">
                  {locale === "zh" ? "大题" : "Section"}
                </Badge>
                <span className="truncate font-semibold text-foreground">
                  {preset === "two-col"
                    ? locale === "zh"
                      ? "一、几何综合解答题"
                      : "I. Geometry"
                    : locale === "zh"
                      ? "典例精讲 · 一次函数"
                      : "Core Example"}
                </span>
              </div>
            </div>

            {/* Indented Children under Section */}
            <div className="ml-3 space-y-2 border-l border-border pl-2.5">
              {/* Parent Q1 */}
              <div
                onMouseEnter={() => setActiveNode("q1")}
                className={cn(
                  "rounded-lg border border-border border-l-[3px] border-l-primary bg-card px-2.5 py-2 transition-all cursor-pointer",
                  isHi("q1") && "ring-2 ring-primary/35 border-primary/50 bg-blue-50/60",
                )}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                  <Badge variant="blue" className="px-1.5 py-0 text-[10px]">
                    {locale === "zh" ? "主题" : "Question"}
                  </Badge>
                  <span className="font-semibold text-foreground">
                    {preset === "two-col"
                      ? locale === "zh"
                        ? "第 1 题"
                        : "Question 1"
                      : locale === "zh"
                        ? "例 3"
                        : "Example 3"}
                  </span>
                  {preset === "two-col" ? (
                    <Badge variant="amber" className="px-1.5 py-0 text-[9.5px]">
                      {locale === "zh" ? "跨栏 2段" : "2-seg"}
                    </Badge>
                  ) : null}
                  <Badge
                    variant="rose"
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      setActiveNode("fig1");
                    }}
                    className={cn(
                      "px-1.5 py-0 text-[9.5px] transition-all",
                      isHi("fig1") && "ring-2 ring-rose-500/45 bg-rose-100",
                    )}
                  >
                    {locale === "zh" ? "1 附图" : "1 fig"}
                  </Badge>
                </div>

                {/* Nested Sub-Questions */}
                <div className="mt-2 ml-2.5 space-y-1.5 border-l border-border/90 pl-2.5">
                  <div
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      setActiveNode("sub1");
                    }}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md border border-border/80 border-l-2 border-l-teal-500 bg-background px-2 py-1 transition-all",
                      isHi("sub1") && "ring-2 ring-teal-500/35 bg-teal-50/70",
                    )}
                  >
                    <Badge variant="teal" className="px-1 py-0 text-[9.5px]">
                      {locale === "zh" ? "小问" : "Sub"}
                    </Badge>
                    <span className="font-medium text-foreground">(1)</span>
                    <span className="truncate text-[10.5px] text-muted-foreground">
                      {preset === "two-col"
                        ? locale === "zh"
                          ? "求证 AE = 3BE"
                          : "Prove AE = 3BE"
                        : locale === "zh"
                          ? "求斜率 k"
                          : "Find slope"}
                    </span>
                  </div>

                  <div
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      setActiveNode("sub2");
                    }}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md border border-border/80 border-l-2 border-l-teal-500 bg-background px-2 py-1 transition-all",
                      isHi("sub2") && "ring-2 ring-teal-500/35 bg-teal-50/70",
                    )}
                  >
                    <Badge variant="teal" className="px-1 py-0 text-[9.5px]">
                      {locale === "zh" ? "小问" : "Sub"}
                    </Badge>
                    <span className="font-medium text-foreground">(2)</span>
                    <span className="truncate text-[10.5px] text-muted-foreground">
                      {preset === "two-col"
                        ? locale === "zh"
                          ? "求 △ADE 面积"
                          : "Find Area"
                        : locale === "zh"
                          ? "求交点坐标"
                          : "Find intercept"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Q2 */}
              <div
                onMouseEnter={() => setActiveNode("q2")}
                className={cn(
                  "rounded-lg border border-border border-l-[3px] border-l-primary bg-card px-2.5 py-2 transition-all cursor-pointer",
                  isHi("q2") && "ring-2 ring-primary/35 border-primary/50 bg-blue-50/60",
                )}
              >
                <div className="flex items-center gap-1.5">
                  <span className="size-1.5 rounded-full bg-primary" />
                  <Badge variant="blue" className="px-1.5 py-0 text-[10px]">
                    {locale === "zh" ? "主题" : "Question"}
                  </Badge>
                  <span className="font-semibold text-foreground">
                    {preset === "two-col"
                      ? locale === "zh"
                        ? "第 2 题"
                        : "Question 2"
                      : locale === "zh"
                        ? "变式 3"
                        : "Drill 3"}
                  </span>
                  <span className="ml-auto font-mono text-[10px] text-muted-foreground">PNG</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

import { ArrowUpRight, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useStudio } from "../context/StudioContext.js";
import type { DemoSampleId } from "../demoSamples.js";
import type { Locale } from "../i18n.js";

type ShowcasePreset = "two-col" | "three-col" | "asymmetric" | "mixed";
type HighlightNode = "s1" | "m1" | "q1" | "q2" | "q3" | "q4" | "fig1" | "sub1" | "sub2";

interface PresetMeta {
  id: ShowcasePreset;
  sampleId: DemoSampleId;
  tabZh: string;
  tabEn: string;
  tagZh: string;
  tagEn: string;
  cycle: readonly HighlightNode[];
  stats: { sections: number; questions: number; subQuestions: number; figures: number };
}

const PRESETS: readonly PresetMeta[] = [
  {
    id: "two-col",
    sampleId: "math-2col",
    tabZh: "双栏跨栏卷",
    tabEn: "2-Col Stitch",
    tagZh: "50/50 双栏 · 跨栏续接",
    tagEn: "50/50 Dual · Cross-Col",
    cycle: ["s1", "q1", "q2", "fig1", "sub1", "sub2", "q3"],
    stats: { sections: 1, questions: 3, subQuestions: 2, figures: 2 },
  },
  {
    id: "three-col",
    sampleId: "a3-three-col",
    tabZh: "A3 三栏卷",
    tabEn: "A3 3-Column",
    tagZh: "A3 三栏 · 递归 XY-Cut",
    tagEn: "A3 3-Col · XY-Cut",
    cycle: ["s1", "q1", "q2", "q3", "fig1", "sub1", "sub2", "q4"],
    stats: { sections: 1, questions: 4, subQuestions: 2, figures: 1 },
  },
  {
    id: "asymmetric",
    sampleId: "asymmetric-65-35",
    tabZh: "65/35 教辅",
    tabEn: "65/35 Workbook",
    tagZh: "x≈64% 非对称分栏",
    tagEn: "x≈64% Asymmetric",
    cycle: ["s1", "q1", "fig1", "q2", "sub1", "sub2", "q3"],
    stats: { sections: 2, questions: 3, subQuestions: 2, figures: 1 },
  },
  {
    id: "mixed",
    sampleId: "mixed-1plus2",
    tabZh: "上单下双混排",
    tabEn: "1+2 Mixed",
    tagZh: "通栏材料 + 下双栏引用",
    tagEn: "Full-Band + Dual Col",
    cycle: ["s1", "m1", "q1", "q2", "sub1", "sub2", "q3", "fig1"],
    stats: { sections: 1, questions: 3, subQuestions: 2, figures: 1 },
  },
];

interface HeroSliceShowcaseProps {
  locale: Locale;
}

export function HeroSliceShowcase({ locale }: HeroSliceShowcaseProps) {
  const { localizedPath } = useStudio();
  const [presetId, setPresetId] = useState<ShowcasePreset>("two-col");
  const [activeNode, setActiveNode] = useState<HighlightNode>("q2");
  const [isPaused, setIsPaused] = useState(false);

  const meta = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0]!;

  useEffect(() => {
    setActiveNode(meta.cycle[1] ?? "q1");
  }, [meta]);

  useEffect(() => {
    if (isPaused) return;
    const timer = window.setInterval(() => {
      setActiveNode((prev) => {
        const idx = meta.cycle.indexOf(prev);
        return meta.cycle[(idx + 1) % meta.cycle.length] ?? meta.cycle[0]!;
      });
    }, 1900);
    return () => window.clearInterval(timer);
  }, [isPaused, meta]);

  const nestedQuestion = presetId === "three-col" ? "q3" : "q2";
  const finalQuestion = presetId === "three-col" ? "q4" : "q3";
  const isHi = (id: HighlightNode) => activeNode === id;

  return (
    <div
      className="mx-auto mt-9 max-w-[1040px] overflow-hidden rounded-2xl border border-border/90 bg-background text-left shadow-[0_20px_56px_-24px_rgba(39,79,238,0.22)]"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* Window Header + 4 Multi-Layout Preset Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/50 px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 max-w-full flex-1 items-center gap-2.5 sm:flex-initial">
          <div className="hidden sm:flex shrink-0 items-center gap-1.5" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-rose-400/80" />
            <span className="size-2.5 rounded-full bg-amber-400/80" />
            <span className="size-2.5 rounded-full bg-emerald-400/80" />
          </div>

          <div className="no-scrollbar inline-flex max-w-full flex-nowrap overflow-x-auto rounded-lg bg-muted p-0.5 text-[11px] font-medium">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPresetId(p.id)}
                className={cn(
                  "shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 transition-all cursor-pointer",
                  presetId === p.id
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {locale === "zh" ? p.tabZh : p.tabEn}
              </button>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-emerald-700">
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
            </span>
            {locale === "zh" ? meta.tagZh : meta.tagEn}
          </span>
          <Link
            to={localizedPath(`/playground?sample=${meta.sampleId}`)}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-primary/10 px-2.5 py-1 text-[11.5px] font-semibold text-primary transition-colors hover:bg-primary/15"
          >
            {locale === "zh" ? "在工作台实测" : "Run in Playground"}
            <ArrowUpRight className="size-3.5" />
          </Link>
        </div>
      </div>

      {/* Main Balanced Split: Left Tightly-Proportioned Sheet + Right Synced Tree */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.55fr)_330px]">
        {/* LEFT: Exam Paper Canvas */}
        <div className="canvas-dot-grid overflow-x-auto p-3 sm:p-5">
          <div className="relative mx-auto min-w-[460px] w-full overflow-hidden rounded-lg border border-slate-200/90 bg-white p-3.5 sm:min-w-0 sm:p-4 shadow-md select-none">
            {/* Subtle Continuous Scanline Beam */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 z-20 h-12 animate-es-scanline bg-gradient-to-b from-transparent via-primary/12 to-transparent"
              aria-hidden="true"
            >
              <div className="mt-6 h-[1.5px] w-full bg-gradient-to-r from-transparent via-primary/65 to-transparent" />
            </div>

            {/* PRESET 1: 2-Column Cross-Column Exam (Tight realistic density) */}
            {presetId === "two-col" ? (
              <div className="relative grid grid-cols-2 gap-3.5 text-[10px] leading-snug text-slate-700">
                <div
                  className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 border-l border-dashed border-slate-300"
                  aria-hidden="true"
                />

                {/* Col 1 */}
                <div className="space-y-3 pt-1">
                  {/* Section */}
                  <div
                    onMouseEnter={() => setActiveNode("s1")}
                    className={cn(
                      "relative rounded border-[1.5px] border-dashed border-violet-500 bg-violet-500/[0.04] px-2.5 pt-2.5 pb-1.5 transition-all cursor-pointer",
                      isHi("s1") && "bg-violet-500/[0.13] ring-2 ring-violet-500/35",
                    )}
                  >
                    <span className="absolute -top-2 left-2 rounded bg-violet-600 px-1.5 py-px text-[8.5px] font-semibold text-white">
                      {locale === "zh" ? "大题" : "Section"}
                    </span>
                    <div className="font-semibold text-slate-900">
                      {locale === "zh" ? "一、数学综合题（共 30 分）" : "I. Math Problems (30 pts)"}
                    </div>
                  </div>

                  {/* Q1 Choice */}
                  <div
                    onMouseEnter={() => setActiveNode("q1")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2.5 pt-3 pb-2 transition-all cursor-pointer space-y-1",
                      isHi("q1") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-2 rounded bg-primary px-1.5 py-px text-[8.5px] font-semibold text-white">
                      {locale === "zh" ? "第 1 题" : "Q1"}
                    </span>
                    <p className="font-medium text-slate-900">
                      {locale === "zh"
                        ? "1. 已知二次函数 y = x² - 4x + 3，其顶点坐标为（  ）"
                        : "1. Find the vertex of y = x² - 4x + 3:"}
                    </p>
                    <div className="grid grid-cols-2 gap-x-2 text-[9px] text-slate-600">
                      <span>A. (2, -1)</span>
                      <span>B. (2, 1)</span>
                      <span>C. (-2, -1)</span>
                      <span>D. (1, 0)</span>
                    </div>
                  </div>

                  {/* Q2 Segment 1/2 + Geometry Figure */}
                  <div
                    onMouseEnter={() => setActiveNode("q2")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2.5 pt-3 pb-2 transition-all cursor-pointer space-y-2",
                      isHi("q2") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-2 rounded bg-primary px-1.5 py-px text-[8.5px] font-semibold text-white">
                      {locale === "zh" ? "第 2 题 · 跨栏 1/2" : "Q2 · Seg 1/2"}
                    </span>
                    <p className="font-medium text-slate-900">
                      {locale === "zh"
                        ? "2. 如图，在 △ABC 中，AB = AC，∠BAC = 120°，D 为 BC 中点，DE ⊥ AB 于 E。"
                        : "2. In △ABC, AB = AC, ∠BAC = 120°, D is midpoint of BC."}
                    </p>
                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("fig1");
                      }}
                      className={cn(
                        "relative flex items-center justify-center rounded border-[1.5px] border-dashed border-rose-500 bg-rose-500/[0.04] py-2 transition-all",
                        isHi("fig1") && "bg-rose-500/[0.14] ring-2 ring-rose-500/35",
                      )}
                    >
                      <svg width="142" height="64" viewBox="0 0 142 64" fill="none">
                        <polygon
                          points="71,8 20,54 122,54"
                          stroke="#0f172a"
                          strokeWidth="1.5"
                          fill="#f8fafc"
                        />
                        <line
                          x1="71"
                          y1="8"
                          x2="71"
                          y2="54"
                          stroke="#274fee"
                          strokeWidth="1.2"
                          strokeDasharray="3 2"
                        />
                        <line x1="71" y1="54" x2="48" y2="29" stroke="#e11d48" strokeWidth="1.3" />
                        <text x="67" y="7" fontSize="8" fill="#0f172a" fontWeight="600">
                          A
                        </text>
                        <text x="11" y="57" fontSize="8" fill="#0f172a" fontWeight="600">
                          B
                        </text>
                        <text x="125" y="57" fontSize="8" fill="#0f172a" fontWeight="600">
                          C
                        </text>
                        <text x="68" y="63" fontSize="8" fill="#274fee" fontWeight="600">
                          D
                        </text>
                        <text x="39" y="28" fontSize="8" fill="#e11d48" fontWeight="600">
                          E
                        </text>
                      </svg>
                      <span className="absolute -right-px -bottom-px rounded-tl bg-rose-600 px-1.5 py-px text-[8px] font-semibold text-white">
                        {locale === "zh" ? "第2题·图1" : "Q2·Fig1"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Col 2 */}
                <div className="space-y-3 pt-1">
                  {/* Q2 Segment 2/2 + Nested Sub-Questions */}
                  <div
                    onMouseEnter={() => setActiveNode("q2")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2.5 pt-3.5 pb-2.5 transition-all cursor-pointer space-y-2",
                      isHi("q2") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-2 rounded bg-primary px-1.5 py-px text-[8.5px] font-semibold text-white">
                      {locale === "zh" ? "第 2 题 · 跨栏 2/2" : "Q2 · Seg 2/2"}
                    </span>
                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("sub1");
                      }}
                      className={cn(
                        "relative rounded border-[1.5px] border-dashed border-teal-600 bg-teal-500/[0.05] px-2 pt-2.5 pb-1.5 transition-all",
                        isHi("sub1") && "bg-teal-500/[0.16] ring-2 ring-teal-500/35",
                      )}
                    >
                      <span className="absolute -top-2 left-1.5 rounded bg-teal-600 px-1 text-[8px] font-semibold text-white">
                        (1)
                      </span>
                      <span>{locale === "zh" ? "求证：AE = 3BE；" : "Prove that AE = 3BE;"}</span>
                    </div>
                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("sub2");
                      }}
                      className={cn(
                        "relative rounded border-[1.5px] border-dashed border-teal-600 bg-teal-500/[0.05] px-2 pt-2.5 pb-1.5 transition-all",
                        isHi("sub2") && "bg-teal-500/[0.16] ring-2 ring-teal-500/35",
                      )}
                    >
                      <span className="absolute -top-2 left-1.5 rounded bg-teal-600 px-1 text-[8px] font-semibold text-white">
                        (2)
                      </span>
                      <span>
                        {locale === "zh"
                          ? "若 BC = 8，求 △ADE 面积。"
                          : "If BC = 8, find Area(△ADE)."}
                      </span>
                    </div>
                  </div>

                  {/* Q3 with Mini Graph */}
                  <div
                    onMouseEnter={() => setActiveNode("q3")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2.5 pt-3 pb-2 transition-all cursor-pointer space-y-2",
                      isHi("q3") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-2 rounded bg-primary px-1.5 py-px text-[8.5px] font-semibold text-white">
                      {locale === "zh" ? "第 3 题" : "Q3"}
                    </span>
                    <p className="font-medium text-slate-900">
                      {locale === "zh"
                        ? "3. 如图，反比例函数 y = k/x 与直线 y = x + 1 交于点 P(2, m)，求 k 值及 △OPQ 面积。"
                        : "3. Hyperbola y = k/x meets y = x + 1 at P(2, m). Find k."}
                    </p>
                    <div className="relative flex items-center justify-center rounded border border-dashed border-rose-400/90 bg-rose-500/[0.03] py-1.5">
                      <svg width="136" height="52" viewBox="0 0 136 52" fill="none">
                        <line x1="14" y1="42" x2="124" y2="42" stroke="#94a3b8" strokeWidth="1" />
                        <line x1="36" y1="6" x2="36" y2="48" stroke="#94a3b8" strokeWidth="1" />
                        <path
                          d="M44 10 Q56 34 118 39"
                          stroke="#274fee"
                          strokeWidth="1.5"
                          fill="none"
                        />
                        <line x1="22" y1="46" x2="112" y2="10" stroke="#0d9488" strokeWidth="1.3" />
                        <circle cx="65" cy="29" r="2.3" fill="#e11d48" />
                      </svg>
                      <span className="absolute -right-px -bottom-px rounded-tl bg-rose-600 px-1.5 py-px text-[8px] font-semibold text-white">
                        {locale === "zh" ? "第3题·图1" : "Q3·Fig1"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {/* PRESET 2: A3 3-Column Exam (3 Equal Columns + 2 XY-Cut Gutters) */}
            {presetId === "three-col" ? (
              <div className="relative grid grid-cols-3 gap-2.5 text-[9.5px] leading-snug text-slate-700 pt-1">
                <div
                  className="pointer-events-none absolute inset-y-0 left-1/3 border-l border-dashed border-amber-400/80"
                  aria-hidden="true"
                />
                <div
                  className="pointer-events-none absolute inset-y-0 left-2/3 border-l border-dashed border-amber-400/80"
                  aria-hidden="true"
                />

                {/* Col 1 */}
                <div className="space-y-2.5">
                  <div
                    onMouseEnter={() => setActiveNode("s1")}
                    className={cn(
                      "relative rounded border-[1.5px] border-dashed border-violet-500 bg-violet-500/[0.04] px-2 pt-2.5 pb-1.5 cursor-pointer transition-all",
                      isHi("s1") && "bg-violet-500/[0.13] ring-2 ring-violet-500/35",
                    )}
                  >
                    <span className="absolute -top-2 left-1.5 rounded bg-violet-600 px-1 py-px text-[8px] font-semibold text-white">
                      {locale === "zh" ? "一、选择" : "Sec I"}
                    </span>
                    <div className="font-semibold text-slate-900">
                      {locale === "zh" ? "一、物理选择题" : "I. Physics MCQ"}
                    </div>
                  </div>

                  <div
                    onMouseEnter={() => setActiveNode("q1")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2 pt-3 pb-1.5 cursor-pointer transition-all space-y-1",
                      isHi("q1") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-1.5 rounded bg-primary px-1 py-px text-[8px] font-semibold text-white">
                      {locale === "zh" ? "第1题" : "Q1"}
                    </span>
                    <p className="font-medium text-slate-900">
                      {locale === "zh"
                        ? "1. 匀加速初速 2 m/s，a = 3 m/s²，4 s 末速度："
                        : "1. v0=2, a=3, find v at t=4s:"}
                    </p>
                    <div className="text-[8.5px] text-slate-600">A.10 B.12 C.14 D.16</div>
                  </div>

                  <div
                    onMouseEnter={() => setActiveNode("q2")}
                    className={cn(
                      "relative rounded border-2 border-primary/80 bg-primary/[0.02] px-2 pt-3 pb-1.5 space-y-1 cursor-pointer",
                      isHi("q2") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-1.5 rounded bg-primary px-1 py-px text-[8px] font-semibold text-white">
                      {locale === "zh" ? "第2题" : "Q2"}
                    </span>
                    <p className="font-medium text-slate-900">
                      {locale === "zh"
                        ? "2. 关于惯性与牛顿第一定律，正确的是（  ）"
                        : "2. Which statement about inertia is true?"}
                    </p>
                    <div className="text-[8.5px] text-slate-600">
                      {locale === "zh"
                        ? "A. 力维持运动  B. 惯性仅与质量有关"
                        : "A. Force keeps motion · B. Mass only"}
                    </div>
                  </div>
                </div>

                {/* Col 2 */}
                <div className="space-y-2.5">
                  <div
                    onMouseEnter={() => setActiveNode("q3")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2 pt-3 pb-2 cursor-pointer transition-all space-y-1.5",
                      isHi("q3") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-1.5 rounded bg-primary px-1 py-px text-[8px] font-semibold text-white">
                      {locale === "zh" ? "第3题 · 跨栏 1/2" : "Q3 · 1/2"}
                    </span>
                    <p className="font-medium text-slate-900">
                      {locale === "zh"
                        ? "3. 斜面倾角 30°，长 4 m，滑块由静止下滑："
                        : "3. Block slides down 30° smooth slope (L=4m):"}
                    </p>
                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("fig1");
                      }}
                      className={cn(
                        "relative flex items-center justify-center rounded border border-dashed border-rose-500 bg-rose-500/[0.04] py-2 transition-all",
                        isHi("fig1") && "bg-rose-500/[0.14] ring-2 ring-rose-500/35",
                      )}
                    >
                      <svg width="110" height="50" viewBox="0 0 110 50" fill="none">
                        <polygon
                          points="14,42 96,42 96,12"
                          stroke="#0f172a"
                          strokeWidth="1.4"
                          fill="#f8fafc"
                        />
                        <rect
                          x="64"
                          y="12"
                          width="14"
                          height="10"
                          transform="rotate(-20 64 12)"
                          fill="#274fee"
                          fillOpacity="0.25"
                          stroke="#274fee"
                          strokeWidth="1.2"
                        />
                        <text x="27" y="39" fontSize="8" fill="#475569">
                          30°
                        </text>
                      </svg>
                      <span className="absolute -right-px -bottom-px rounded-tl bg-rose-600 px-1 py-px text-[7.5px] font-semibold text-white">
                        {locale === "zh" ? "图1" : "Fig1"}
                      </span>
                    </div>
                  </div>

                  <div className="rounded border border-dashed border-slate-300 bg-slate-50/70 px-2 py-1.5 text-[8.5px] text-slate-500">
                    {locale === "zh"
                      ? "XY-Cut 自动识别 3 栏无丢栏"
                      : "XY-Cut 3-col · zero dropped col"}
                  </div>
                </div>

                {/* Col 3 */}
                <div className="space-y-2.5">
                  <div
                    onMouseEnter={() => setActiveNode("q3")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2 pt-3 pb-2 cursor-pointer transition-all space-y-1.5",
                      isHi("q3") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-1.5 rounded bg-primary px-1 py-px text-[8px] font-semibold text-white">
                      {locale === "zh" ? "第3题 · 跨栏 2/2" : "Q3 · 2/2"}
                    </span>
                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("sub1");
                      }}
                      className={cn(
                        "rounded border border-dashed border-teal-600 bg-teal-500/[0.06] px-1.5 py-1 transition-all",
                        isHi("sub1") && "bg-teal-500/[0.16] ring-2 ring-teal-500/35",
                      )}
                    >
                      (1) {locale === "zh" ? "求下滑加速度 a" : "Find acceleration a"}
                    </div>
                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("sub2");
                      }}
                      className={cn(
                        "rounded border border-dashed border-teal-600 bg-teal-500/[0.06] px-1.5 py-1 transition-all",
                        isHi("sub2") && "bg-teal-500/[0.16] ring-2 ring-teal-500/35",
                      )}
                    >
                      (2) {locale === "zh" ? "求底端速度 v" : "Find bottom speed v"}
                    </div>
                  </div>

                  <div
                    onMouseEnter={() => setActiveNode("q4")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2 pt-3 pb-2 cursor-pointer transition-all",
                      isHi("q4") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-1.5 rounded bg-primary px-1 py-px text-[8px] font-semibold text-white">
                      {locale === "zh" ? "第4题（第3栏）" : "Q4 (Col 3)"}
                    </span>
                    <p className="font-medium text-slate-900">
                      {locale === "zh"
                        ? "4. 小球从 H = 45 m 处水平抛出，v0 = 20 m/s，求落地水平位移。"
                        : "4. Projectile from H=45m, v0=20m/s, find range x."}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            {/* PRESET 3: Asymmetric 65/35 Workbook */}
            {presetId === "asymmetric" ? (
              <div className="relative grid grid-cols-[1.78fr_1fr] gap-3.5 text-[10px] leading-snug text-slate-700 pt-1">
                <div
                  className="pointer-events-none absolute inset-y-0 left-[63.5%] border-l border-dashed border-amber-500/80"
                  aria-hidden="true"
                >
                  <span className="absolute -top-2 -translate-x-1/2 rounded bg-amber-100 px-1 py-px font-mono text-[8px] font-semibold text-amber-800">
                    x≈64%
                  </span>
                </div>

                {/* Left 65% Main Column */}
                <div className="space-y-3">
                  <div
                    onMouseEnter={() => setActiveNode("s1")}
                    className={cn(
                      "relative rounded border-[1.5px] border-dashed border-violet-500 bg-violet-500/[0.04] px-2.5 pt-2.5 pb-1.5 cursor-pointer transition-all",
                      isHi("s1") && "bg-violet-500/[0.13] ring-2 ring-violet-500/35",
                    )}
                  >
                    <span className="absolute -top-2 left-2 rounded bg-violet-600 px-1.5 py-px text-[8.5px] font-semibold text-white">
                      {locale === "zh" ? "知识点" : "Section"}
                    </span>
                    <div className="font-semibold text-slate-900">
                      {locale === "zh"
                        ? "知识点一 · 一次函数图像与单调性"
                        : "Topic 1 · Linear Function Graphs"}
                    </div>
                  </div>

                  <div
                    onMouseEnter={() => setActiveNode("q1")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2.5 pt-3 pb-2.5 cursor-pointer transition-all space-y-2",
                      isHi("q1") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-2 rounded bg-primary px-1.5 py-px text-[8.5px] font-semibold text-white">
                      {locale === "zh" ? "例 3（主栏 65%）" : "Ex.3 (65% Main)"}
                    </span>
                    <p className="font-medium text-slate-900">
                      {locale === "zh"
                        ? "【例3】直线 y = kx + b 经过点 A(0, 2) 与 B(4, 0)，求解析式并判断 y 随 x 的增减性。"
                        : "Ex.3 Line y = kx + b passes through A(0,2) and B(4,0)."}
                    </p>
                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("fig1");
                      }}
                      className={cn(
                        "relative flex items-center justify-center rounded border-[1.5px] border-dashed border-rose-500 bg-rose-500/[0.04] py-2 transition-all",
                        isHi("fig1") && "bg-rose-500/[0.14] ring-2 ring-rose-500/35",
                      )}
                    >
                      <svg width="160" height="58" viewBox="0 0 160 58" fill="none">
                        <line x1="16" y1="46" x2="144" y2="46" stroke="#64748b" strokeWidth="1" />
                        <line x1="42" y1="6" x2="42" y2="54" stroke="#64748b" strokeWidth="1" />
                        <line x1="24" y1="12" x2="134" y2="52" stroke="#274fee" strokeWidth="1.7" />
                        <circle cx="42" cy="18.5" r="2.5" fill="#e11d48" />
                        <circle cx="117" cy="46" r="2.5" fill="#e11d48" />
                        <text x="47" y="18" fontSize="8" fill="#0f172a">
                          A(0,2)
                        </text>
                        <text x="108" y="40" fontSize="8" fill="#0f172a">
                          B(4,0)
                        </text>
                      </svg>
                      <span className="absolute -right-px -bottom-px rounded-tl bg-rose-600 px-1.5 py-px text-[8px] font-semibold text-white">
                        {locale === "zh" ? "例3·图1" : "Ex3·Fig1"}
                      </span>
                    </div>
                    <p className="rounded bg-slate-50 px-2 py-1 text-[9px] text-slate-600">
                      {locale === "zh"
                        ? "【解】代入得 b = 2，k = -1/2，故 y = -0.5x + 2。"
                        : "Sol: b = 2, k = -0.5, so y = -0.5x + 2."}
                    </p>
                  </div>
                </div>

                {/* Right 35% Side Drill Column */}
                <div className="space-y-2.5">
                  <div className="rounded border-[1.5px] border-dashed border-violet-400 bg-violet-500/[0.03] px-2 py-1 text-[9px] font-semibold text-violet-700">
                    {locale === "zh" ? "侧栏变式训练（35%）" : "Side Drills (35%)"}
                  </div>

                  <div
                    onMouseEnter={() => setActiveNode("q2")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2 pt-3 pb-2 cursor-pointer transition-all space-y-1.5",
                      isHi("q2") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-1.5 rounded bg-primary px-1.5 py-px text-[8px] font-semibold text-white">
                      {locale === "zh" ? "变式 1" : "Drill 1"}
                    </span>
                    <div className="font-medium text-slate-900">
                      {locale === "zh"
                        ? "1. 直线过 (1,3) 与 (3,7)："
                        : "1. Line via (1,3) & (3,7):"}
                    </div>
                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("sub1");
                      }}
                      className={cn(
                        "rounded border border-dashed border-teal-600 bg-teal-500/[0.06] px-1.5 py-1 text-[9px] transition-all",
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
                        "rounded border border-dashed border-teal-600 bg-teal-500/[0.06] px-1.5 py-1 text-[9px] transition-all",
                        isHi("sub2") && "bg-teal-500/[0.16] ring-2 ring-teal-500/35",
                      )}
                    >
                      (2) {locale === "zh" ? "求与 y 轴交点" : "Find y-intercept"}
                    </div>
                  </div>

                  <div
                    onMouseEnter={() => setActiveNode("q3")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2 pt-3 pb-2 cursor-pointer transition-all",
                      isHi("q3") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-1.5 rounded bg-primary px-1.5 py-px text-[8px] font-semibold text-white">
                      {locale === "zh" ? "变式 2" : "Drill 2"}
                    </span>
                    <div className="text-[9px] text-slate-800">
                      {locale === "zh"
                        ? "2. 点 P(-2, 5) 向右平移 4 格坐标为____。"
                        : "2. Shift P(-2,5) right by 4."}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {/* PRESET 4: Top-Single Material + Bottom-Dual Mixed Layout */}
            {presetId === "mixed" ? (
              <div className="space-y-3 pt-1 text-[10px] leading-snug text-slate-700">
                {/* Top Full-Width Single Band */}
                <div
                  onMouseEnter={() => setActiveNode("s1")}
                  className={cn(
                    "relative rounded border-[1.5px] border-dashed border-violet-500 bg-violet-500/[0.04] px-2.5 pt-2.5 pb-1.5 cursor-pointer transition-all",
                    isHi("s1") && "bg-violet-500/[0.13] ring-2 ring-violet-500/35",
                  )}
                >
                  <span className="absolute -top-2 left-2 rounded bg-violet-600 px-1.5 py-px text-[8.5px] font-semibold text-white">
                    {locale === "zh" ? "通栏大题" : "Full-Width Section"}
                  </span>
                  <div className="font-semibold text-slate-900">
                    {locale === "zh"
                      ? "二、材料分析题（阅读下列材料，回答第 1~3 题）"
                      : "II. Reading Passage (Answer Questions 1–3)"}
                  </div>
                </div>

                <div
                  onMouseEnter={() => setActiveNode("m1")}
                  className={cn(
                    "relative rounded border-[1.5px] border-dashed border-amber-500 bg-amber-500/[0.06] px-2.5 pt-3 pb-2 cursor-pointer transition-all",
                    isHi("m1") && "bg-amber-500/[0.15] ring-2 ring-amber-500/35",
                  )}
                >
                  <span className="absolute -top-2 left-2 rounded bg-amber-600 px-1.5 py-px text-[8.5px] font-semibold text-white">
                    {locale === "zh" ? "共享阅读材料 · 通栏" : "Shared Material"}
                  </span>
                  <p className="text-[9.5px] text-slate-800">
                    {locale === "zh"
                      ? "【材料】某生物小组在 25℃ 与 35℃ 密闭容器中测定菠菜叶片在不同光照强度下的氧气释放速率，发现超过光饱和点后主要限制因素转为 CO₂ 浓度。"
                      : "Passage: Spinach leaf O₂ release rates were measured at 25°C and 35°C under varying light intensity."}
                  </p>
                </div>

                {/* Horizontal XY-Cut Divider */}
                <div className="relative flex items-center">
                  <div className="w-full border-t border-dashed border-amber-400" />
                  <span className="shrink-0 rounded bg-amber-100 px-1.5 py-px font-mono text-[8px] font-semibold text-amber-800">
                    XY-Cut (1+2)
                  </span>
                  <div className="w-full border-t border-dashed border-amber-400" />
                </div>

                {/* Bottom 2-Column Questions */}
                <div className="relative grid grid-cols-2 gap-3.5 pt-1">
                  <div
                    className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 border-l border-dashed border-slate-300"
                    aria-hidden="true"
                  />

                  <div className="space-y-2.5">
                    <div
                      onMouseEnter={() => setActiveNode("q1")}
                      className={cn(
                        "relative rounded border-2 border-primary bg-primary/[0.03] px-2 pt-3 pb-1.5 cursor-pointer transition-all space-y-1",
                        isHi("q1") && "bg-primary/[0.11] ring-2 ring-primary/35",
                      )}
                    >
                      <span className="absolute -top-2 left-1.5 rounded bg-primary px-1.5 py-px text-[8px] font-semibold text-white">
                        {locale === "zh" ? "第 1 题" : "Q1"}
                      </span>
                      <p className="font-medium text-slate-900">
                        {locale === "zh"
                          ? "1. 光补偿点时叶肉细胞（  ）"
                          : "1. At compensation point:"}
                      </p>
                      <div className="text-[8.5px] text-slate-600">
                        {locale === "zh"
                          ? "A. 光合=呼吸  B. 停止呼吸"
                          : "A. Photo = Resp  B. No resp"}
                      </div>
                    </div>

                    <div
                      onMouseEnter={() => setActiveNode("q2")}
                      className={cn(
                        "relative rounded border-2 border-primary bg-primary/[0.03] px-2 pt-3 pb-1.5 cursor-pointer transition-all space-y-1",
                        isHi("q2") && "bg-primary/[0.11] ring-2 ring-primary/35",
                      )}
                    >
                      <span className="absolute -top-2 left-1.5 rounded bg-primary px-1.5 py-px text-[8px] font-semibold text-white">
                        {locale === "zh" ? "第 2 题" : "Q2"}
                      </span>
                      <div
                        onMouseEnter={(e) => {
                          e.stopPropagation();
                          setActiveNode("sub1");
                        }}
                        className={cn(
                          "rounded border border-dashed border-teal-600 bg-teal-500/[0.06] px-1.5 py-0.5 text-[8.5px] transition-all",
                          isHi("sub1") && "bg-teal-500/[0.16] ring-2 ring-teal-500/35",
                        )}
                      >
                        (1) {locale === "zh" ? "指出饱和后限制因子" : "Limiting factor"}
                      </div>
                      <div
                        onMouseEnter={(e) => {
                          e.stopPropagation();
                          setActiveNode("sub2");
                        }}
                        className={cn(
                          "rounded border border-dashed border-teal-600 bg-teal-500/[0.06] px-1.5 py-0.5 text-[8.5px] transition-all",
                          isHi("sub2") && "bg-teal-500/[0.16] ring-2 ring-teal-500/35",
                        )}
                      >
                        (2) {locale === "zh" ? "说明温度影响酶活性" : "Enzyme activity"}
                      </div>
                    </div>
                  </div>

                  <div
                    onMouseEnter={() => setActiveNode("q3")}
                    className={cn(
                      "relative rounded border-2 border-primary bg-primary/[0.03] px-2 pt-3 pb-2 cursor-pointer transition-all space-y-1.5",
                      isHi("q3") && "bg-primary/[0.11] ring-2 ring-primary/35",
                    )}
                  >
                    <span className="absolute -top-2 left-1.5 rounded bg-primary px-1.5 py-px text-[8px] font-semibold text-white">
                      {locale === "zh" ? "第 3 题" : "Q3"}
                    </span>
                    <p className="font-medium text-slate-900">
                      {locale === "zh"
                        ? "3. 结合实验曲线分析光补偿点变化："
                        : "3. Analyze O₂ rate curve:"}
                    </p>
                    <div
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("fig1");
                      }}
                      className={cn(
                        "relative flex items-center justify-center rounded border border-dashed border-rose-500 bg-rose-500/[0.04] py-2 transition-all",
                        isHi("fig1") && "bg-rose-500/[0.14] ring-2 ring-rose-500/35",
                      )}
                    >
                      <svg width="132" height="52" viewBox="0 0 132 52" fill="none">
                        <line x1="16" y1="36" x2="122" y2="36" stroke="#64748b" strokeWidth="1" />
                        <line x1="28" y1="6" x2="28" y2="48" stroke="#64748b" strokeWidth="1" />
                        <path
                          d="M28 44 C52 38, 66 14, 118 14"
                          stroke="#0d9488"
                          strokeWidth="1.6"
                          fill="none"
                        />
                        <path
                          d="M28 46 C58 40, 74 22, 118 22"
                          stroke="#274fee"
                          strokeWidth="1.4"
                          strokeDasharray="3 2"
                          fill="none"
                        />
                      </svg>
                      <span className="absolute -right-px -bottom-px rounded-tl bg-rose-600 px-1 py-px text-[7.5px] font-semibold text-white">
                        {locale === "zh" ? "第3题·图1" : "Q3·Fig1"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* RIGHT: Synchronized Dynamic Hierarchy Tree */}
        <div className="flex flex-col border-t border-border bg-background lg:border-t-0 lg:border-l">
          <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
            <span className="text-xs font-semibold text-foreground">
              {locale === "zh" ? "嵌套结构树" : "Hierarchy Tree"}
            </span>
            <span className="font-mono text-[10.5px] text-muted-foreground">QuestionNode[]</span>
          </div>

          <div className="flex-1 space-y-2 p-3 text-xs">
            {/* Section */}
            <div
              onMouseEnter={() => setActiveNode("s1")}
              className={cn(
                "rounded-lg border border-border border-l-[3px] border-l-violet-500 bg-violet-50/35 px-2.5 py-1.5 transition-all cursor-pointer",
                isHi("s1") && "ring-2 ring-violet-500/35 border-violet-400 bg-violet-50/80",
              )}
            >
              <div className="flex items-center gap-1.5">
                <ChevronDown className="size-3.5 text-muted-foreground" />
                <Badge variant="violet" className="px-1.5 py-0 text-[10px]">
                  {locale === "zh" ? "大题" : "Sec"}
                </Badge>
                <span className="truncate font-semibold text-foreground">
                  {presetId === "two-col"
                    ? locale === "zh"
                      ? "一、数学综合题"
                      : "I. Math Problems"
                    : presetId === "three-col"
                      ? locale === "zh"
                        ? "A3 三栏物理卷"
                        : "A3 Physics Exam"
                      : presetId === "asymmetric"
                        ? locale === "zh"
                          ? "知识点一 · 一次函数"
                          : "Topic 1 · Linear"
                        : locale === "zh"
                          ? "二、材料分析题"
                          : "II. Reading Passage"}
                </span>
              </div>
            </div>

            <div className="ml-3 space-y-1.5 border-l border-border pl-2.5">
              {/* Shared Material Node (for mixed preset) */}
              {presetId === "mixed" ? (
                <div
                  onMouseEnter={() => setActiveNode("m1")}
                  className={cn(
                    "rounded-lg border border-border border-l-[3px] border-l-amber-500 bg-amber-50/35 px-2.5 py-1.5 transition-all cursor-pointer",
                    isHi("m1") && "ring-2 ring-amber-500/35 border-amber-400 bg-amber-50/80",
                  )}
                >
                  <div className="flex items-center gap-1.5">
                    <Badge variant="amber" className="px-1.5 py-0 text-[10px]">
                      {locale === "zh" ? "材料" : "Mat"}
                    </Badge>
                    <span className="truncate font-semibold text-foreground">
                      {locale === "zh" ? "共享阅读材料" : "Shared Passage"}
                    </span>
                    <span className="ml-auto font-mono text-[9.5px] text-amber-700">ref×3</span>
                  </div>
                </div>
              ) : null}

              {/* Q1 */}
              <div
                onMouseEnter={() => setActiveNode("q1")}
                className={cn(
                  "rounded-lg border border-border border-l-[3px] border-l-primary bg-card px-2.5 py-1.5 transition-all cursor-pointer",
                  isHi("q1") && "ring-2 ring-primary/35 border-primary/50 bg-blue-50/60",
                )}
              >
                <div className="flex items-center gap-1.5">
                  <span className="size-1.5 rounded-full bg-primary" />
                  <Badge variant="blue" className="px-1.5 py-0 text-[10px]">
                    {locale === "zh" ? "主题" : "Q"}
                  </Badge>
                  <span className="font-semibold text-foreground">
                    {presetId === "asymmetric"
                      ? locale === "zh"
                        ? "例 3（65%主栏）"
                        : "Ex.3 (65%)"
                      : locale === "zh"
                        ? "第 1 题"
                        : "Question 1"}
                  </span>
                  {presetId === "asymmetric" ? (
                    <Badge
                      variant="rose"
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("fig1");
                      }}
                      className={cn(
                        "ml-auto px-1.5 py-0 text-[9.5px]",
                        isHi("fig1") && "ring-2 ring-rose-500/45 bg-rose-100",
                      )}
                    >
                      {locale === "zh" ? "1 附图" : "1 fig"}
                    </Badge>
                  ) : null}
                </div>
              </div>

              {presetId === "three-col" ? (
                <div
                  onMouseEnter={() => setActiveNode("q2")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg border border-border border-l-[3px] border-l-primary bg-card px-2.5 py-1.5 cursor-pointer",
                    isHi("q2") && "ring-2 ring-primary/35 border-primary/50 bg-blue-50/60",
                  )}
                >
                  <span className="size-1.5 rounded-full bg-primary" />
                  <Badge variant="blue" className="px-1.5 py-0 text-[10px]">
                    {locale === "zh" ? "主题" : "Q"}
                  </Badge>
                  <span className="font-semibold">
                    {locale === "zh" ? "第 2 题" : "Question 2"}
                  </span>
                </div>
              ) : null}

              {/* Question (with nested sub-questions + cross-col / figure badge) */}
              <div
                onMouseEnter={() => setActiveNode(nestedQuestion)}
                className={cn(
                  "rounded-lg border border-border border-l-[3px] border-l-primary bg-card px-2.5 py-2 transition-all cursor-pointer",
                  isHi(nestedQuestion) && "ring-2 ring-primary/35 border-primary/50 bg-blue-50/60",
                )}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                  <Badge variant="blue" className="px-1.5 py-0 text-[10px]">
                    {locale === "zh" ? "主题" : "Q"}
                  </Badge>
                  <span className="font-semibold text-foreground">
                    {presetId === "asymmetric"
                      ? locale === "zh"
                        ? "变式 1"
                        : "Drill 1"
                      : presetId === "three-col"
                        ? locale === "zh"
                          ? "第 3 题"
                          : "Question 3"
                        : locale === "zh"
                          ? "第 2 题"
                          : "Question 2"}
                  </span>
                  {presetId === "two-col" || presetId === "three-col" ? (
                    <Badge variant="amber" className="px-1.5 py-0 text-[9.5px]">
                      {locale === "zh" ? "跨栏 2段" : "2-seg"}
                    </Badge>
                  ) : null}
                  {presetId === "two-col" || presetId === "three-col" ? (
                    <Badge
                      variant="rose"
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("fig1");
                      }}
                      className={cn(
                        "px-1.5 py-0 text-[9.5px]",
                        isHi("fig1") && "ring-2 ring-rose-500/45 bg-rose-100",
                      )}
                    >
                      {locale === "zh" ? "1 附图" : "1 fig"}
                    </Badge>
                  ) : null}
                </div>

                <div className="mt-1.5 ml-2.5 space-y-1 border-l border-border/90 pl-2">
                  <div
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      setActiveNode("sub1");
                    }}
                    className={cn(
                      "flex items-center gap-1.5 rounded border border-border/80 border-l-2 border-l-teal-500 bg-background px-1.5 py-0.5 transition-all",
                      isHi("sub1") && "ring-2 ring-teal-500/35 bg-teal-50/70",
                    )}
                  >
                    <Badge variant="teal" className="px-1 py-0 text-[9px]">
                      {locale === "zh" ? "小问" : "Sub"}
                    </Badge>
                    <span className="font-medium">(1)</span>
                  </div>
                  <div
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      setActiveNode("sub2");
                    }}
                    className={cn(
                      "flex items-center gap-1.5 rounded border border-border/80 border-l-2 border-l-teal-500 bg-background px-1.5 py-0.5 transition-all",
                      isHi("sub2") && "ring-2 ring-teal-500/35 bg-teal-50/70",
                    )}
                  >
                    <Badge variant="teal" className="px-1 py-0 text-[9px]">
                      {locale === "zh" ? "小问" : "Sub"}
                    </Badge>
                    <span className="font-medium">(2)</span>
                  </div>
                </div>
              </div>

              {/* Last question */}
              <div
                onMouseEnter={() => setActiveNode(finalQuestion)}
                className={cn(
                  "rounded-lg border border-border border-l-[3px] border-l-primary bg-card px-2.5 py-1.5 transition-all cursor-pointer",
                  isHi(finalQuestion) && "ring-2 ring-primary/35 border-primary/50 bg-blue-50/60",
                )}
              >
                <div className="flex items-center gap-1.5">
                  <span className="size-1.5 rounded-full bg-primary" />
                  <Badge variant="blue" className="px-1.5 py-0 text-[10px]">
                    {locale === "zh" ? "主题" : "Q"}
                  </Badge>
                  <span className="font-semibold text-foreground">
                    {presetId === "asymmetric"
                      ? locale === "zh"
                        ? "变式 2"
                        : "Drill 2"
                      : presetId === "three-col"
                        ? locale === "zh"
                          ? "第 4 题（第3栏）"
                          : "Q4 (Col 3)"
                        : locale === "zh"
                          ? "第 3 题"
                          : "Question 3"}
                  </span>
                  {presetId === "mixed" ? (
                    <Badge
                      variant="rose"
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setActiveNode("fig1");
                      }}
                      className={cn(
                        "ml-auto px-1.5 py-0 text-[9.5px]",
                        isHi("fig1") && "ring-2 ring-rose-500/45 bg-rose-100",
                      )}
                    >
                      {locale === "zh" ? "1 附图" : "1 fig"}
                    </Badge>
                  ) : (
                    <span className="ml-auto font-mono text-[10px] text-muted-foreground">PNG</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Compact Live Stats Bar */}
          <div className="grid grid-cols-4 divide-x divide-border border-t border-border bg-muted/30 text-center">
            <div className="py-2">
              <div className="font-mono text-xs font-bold text-violet-600">
                {meta.stats.sections}
              </div>
              <div className="text-[10px] text-muted-foreground">
                {locale === "zh" ? "大题" : "Sec"}
              </div>
            </div>
            <div className="py-2">
              <div className="font-mono text-xs font-bold text-primary">{meta.stats.questions}</div>
              <div className="text-[10px] text-muted-foreground">
                {locale === "zh" ? "主题" : "Q"}
              </div>
            </div>
            <div className="py-2">
              <div className="font-mono text-xs font-bold text-teal-600">
                {meta.stats.subQuestions}
              </div>
              <div className="text-[10px] text-muted-foreground">
                {locale === "zh" ? "小问" : "Sub"}
              </div>
            </div>
            <div className="py-2">
              <div className="font-mono text-xs font-bold text-rose-600">{meta.stats.figures}</div>
              <div className="text-[10px] text-muted-foreground">
                {locale === "zh" ? "附图" : "Fig"}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Mail,
  MessageCircle,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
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
import { useStudio } from "../context/StudioContext.js";
import { useClipboard } from "../useClipboard.js";

type CellValue = boolean | { zh: string; en: string };

interface MatrixRow {
  labelZh: string;
  labelEn: string;
  open: CellValue;
  pro: CellValue;
}

const BENCHMARK_METRICS = [
  { labelZh: "综合 F1@50", labelEn: "F1@50", open: "88.2%", pro: "97.7%" },
  { labelZh: "严格 F1@70", labelEn: "Strict F1@70", open: "77.9%", pro: "96.2%" },
  { labelZh: "召回率 R@50", labelEn: "Recall@50", open: "93.8%", pro: "100.0%" },
  { labelZh: "查准率 P@50", labelEn: "Precision@50", open: "83.3%", pro: "95.5%" },
  { labelZh: "边界 mIoU", labelEn: "mIoU", open: "0.870", pro: "0.930" },
  { labelZh: "漏题率", labelEn: "Miss Rate", open: "6.2%", pro: "0.0%" },
] as const;

const PRO_SCALE_METRICS = [
  {
    labelZh: "校本题库全文检索",
    labelEn: "School Question Bank",
    valueZh: "毫秒级检索",
    valueEn: "Millisecond Search",
    subZh: "多学科考点与题干全文检索 · 全离线高并发",
    subEn: "Full-text & taxonomy search · offline campus scale",
  },
  {
    labelZh: "多页扫码 OMR 阅卷",
    labelEn: "OMR & Subjective Loop",
    valueZh: "高精度阅卷",
    valueEn: "Resilient OMR",
    subZh: "抗折痕、阴影与擦除识别 · 客观主观阅卷闭环",
    subEn: "Skew, shadow & erasure resilient · unified grading",
  },
  {
    labelZh: "理化手写难卷切分",
    labelEn: "Hard STEM & Handwriting",
    valueZh: "视觉大模型复核",
    valueEn: "VLM-Verified Split",
    subZh: "复杂图文挂载、手写擦除与跨页续题拼接",
    subEn: "Figure linking, handwriting erasure & cross-page stitch",
  },
  {
    labelZh: "排版导出与互动课堂",
    labelEn: "Publishing & Live Class",
    valueZh: "秒级转白板",
    valueEn: "Print & 2K Board",
    subZh: "Typst 试卷/督导与错题本 PDF · OMML Word · 兼容 PPTX/WPS",
    subEn: "Typst exams & reports · OMML Word · PPTX/WPS to 2K board",
  },
] as const;

const MATRIX_ROWS: readonly MatrixRow[] = [
  {
    labelZh: "浏览器本地 WebGPU / WASM（零上传）",
    labelEn: "In-browser WebGPU / WASM (zero upload)",
    open: true,
    pro: { zh: "云端 / 私有化", en: "Cloud / On-Prem" },
  },
  {
    labelZh: "大题 → 主题 → 小问 → 附图多级嵌套",
    labelEn: "Section → Question → Sub-Q → Figure nesting",
    open: true,
    pro: true,
  },
  {
    labelZh: "双栏 / 三栏 / 65-35 非对称教辅",
    labelEn: "2/3-column & 65/35 asymmetric workbooks",
    open: true,
    pro: true,
  },
  {
    labelZh: "跨栏多段 bboxes 与独立附图裁切",
    labelEn: "Cross-column bboxes & standalone figure crops",
    open: true,
    pro: true,
  },
  {
    labelZh: "交互式改框与 PNG / JSON 导出",
    labelEn: "Interactive box editing & PNG / JSON export",
    open: true,
    pro: true,
  },
  {
    labelZh: "超长拼接长图自动空白带拆页（微信/手机多页长图）",
    labelEn: "Ultra-tall stitched screenshot auto-slicing",
    open: false,
    pro: true,
  },
  {
    labelZh: "拍照纸张裁切、透视展平、倾斜矫正与光照增强",
    labelEn: "Paper crop, perspective deskew & lighting enhance",
    open: false,
    pro: true,
  },
  {
    labelZh: "8B SoM LoRA VLM + 强视觉模型复核（理化手写/异形卷）",
    labelEn: "8B SoM LoRA VLM + strong VLM Refiner (handwritten & STEM)",
    open: false,
    pro: true,
  },
  {
    labelZh: "整本 PDF 跨页续题拼接 & 尾页答案回填",
    labelEn: "Cross-page PDF stitching & answer-sheet backfill",
    open: false,
    pro: true,
  },
  {
    labelZh: "重度手写笔迹擦除 & 错题 AI 批量批改",
    labelEn: "Heavy handwriting erasure & AI batch grading",
    open: false,
    pro: true,
  },
  {
    labelZh: "Typst A3 密封线试卷 / 原生 OMML Word / 督导与错题本 PDF",
    labelEn: "Typst A3 sealed PDF, native OMML Word & report PDFs",
    open: false,
    pro: true,
  },
  {
    labelZh: "高精度多页扫码 OMR 阅卷（抗折痕、阴影与擦除，客观主观闭环）",
    labelEn: "High-precision multi-page PDF OMR grading (crease & erasure resilient)",
    open: false,
    pro: true,
  },
  {
    labelZh: "校本题库与考点毫秒级全文检索（大并发全离线私有化）",
    labelEn: "Millisecond-level school question bank & full-text search",
    open: false,
    pro: true,
  },
  {
    labelZh: "课件秒级转 2K 互动白板（兼容 PPTX / WPS）+ 2D/3D STEM 同屏",
    labelEn: "Second-level PPTX/WPS-to-whiteboard handoff + live 2D/3D STEM",
    open: false,
    pro: true,
  },
  {
    labelZh: "K-12 全角色私有化工作台（教师/教研/校管/学生/家长 H5）",
    labelEn: "Full K-12 multi-role suite (Teacher, Admin, Student, Parent H5)",
    open: false,
    pro: true,
  },
  {
    labelZh: "授权方式",
    labelEn: "License",
    open: { zh: "Apache-2.0 免费", en: "Apache-2.0 Free" },
    pro: { zh: "商业授权 / API", en: "Commercial / API" },
  },
];

const OSS_LIMITATIONS = [
  {
    titleZh: "不支持超长拼接长图",
    titleEn: "No ultra-tall stitched screenshots",
    descZh:
      "单页端侧模型会将输入缩放到 800–960px，多页微信/手机长截图会严重压扁失真。需先按页裁剪或转 PDF，或使用商用版空白带自动拆页。",
    descEn:
      "Single-page on-device models resize inputs to 800–960px, crushing multi-page stitched screenshots. Split pages first or use Commercial Pro auto-slicing.",
  },
  {
    titleZh: "无拍照展平与手写擦除",
    titleEn: "No perspective deskew or handwriting erasure",
    descZh:
      "适合清晰 PDF 渲染页与平拍扫描卷；重度倾斜、纸张褶皱、阴影反光及大面积手写/红批会干扰框精度，需商用版预处理与 AI 去手写。",
    descEn:
      "Built for clean PDFs and flat scans. Heavy skew, shadows, crumpled paper, and dense handwriting require Commercial Pro preprocessing & erasure.",
  },
  {
    titleZh: "零 VLM 语义理解上限",
    titleEn: "Geometry-first (0 VLM) semantic ceiling",
    descZh:
      "3.35 MB 纯 2D 图网络依赖版面排布与常见题号，遇到复杂语文/英语长阅读材料归属、无题号段落或异形杂志卡片时需人工微调或商用 VLM 复核。",
    descEn:
      "The 3.35 MB Pure-2D grouper relies on geometry & standard numbering; complex reading passages, unnumbered blocks & magazine layouts need Pro VLM.",
  },
  {
    titleZh: "仅逐页输出框坐标与切图",
    titleEn: "Per-page boxes & crops only",
    descZh:
      "不做整卷跨页续题自动拼接、LaTeX 公式/表格结构化、可编辑 Word (OMML) 导出、尾页答案回填与 200+ 页并发断点续跑队列。",
    descEn:
      "Each page is sliced independently without cross-page question stitching, LaTeX/Word (OMML) transcription, answer-sheet backfill, or batch queues.",
  },
] as const;

const PARSER_COMPARISON_ROWS = [
  {
    dimZh: "运行环境",
    dimEn: "Runtime",
    examsliceZh: "100% 浏览器本地（WebGPU / CPU WASM）",
    examsliceEn: "100% In-Browser (WebGPU / CPU WASM)",
    paddleZh: "Python / C++ 服务端",
    paddleEn: "Python / C++ Server",
    mineruZh: "Python + GPU 服务端",
    mineruEn: "Python + GPU Server",
    doclingZh: "Python 服务端",
    doclingEn: "Python Server",
  },
  {
    dimZh: "核心输出结构",
    dimEn: "Primary Output",
    examsliceZh: "大题 → 主题 → 小问 → 附图嵌套树",
    examsliceEn: "Section → Question → Sub-Q → Figure tree",
    paddleZh: "扁平 OCR 行 / 版面区域",
    paddleEn: "Flat OCR lines / layout regions",
    mineruZh: "通用文档 Markdown / JSON",
    mineruEn: "Generic PDF-to-Markdown / JSON",
    doclingZh: "通用文档结构化 JSON / Markdown",
    doclingEn: "Generic PDF/Office JSON / Markdown",
  },
  {
    dimZh: "跨栏试题分框",
    dimEn: "Cross-Column Question BBoxes",
    examsliceZh: "原生多段 bboxes 归并",
    examsliceEn: "Native multi-segment bboxes",
    paddleZh: "不支持",
    paddleEn: "Not built-in",
    mineruZh: "仅阅读顺序拼接",
    mineruEn: "Reading order only",
    doclingZh: "仅阅读顺序拼接",
    doclingEn: "Reading order only",
  },
  {
    dimZh: "试题与附图关联",
    dimEn: "Question-to-Figure Linking",
    examsliceZh: "原生 figureBboxes 绑定到具体题号",
    examsliceEn: "Native figureBboxes linked per question",
    paddleZh: "独立图片框，不归属题号",
    paddleEn: "Standalone figures (unlinked)",
    mineruZh: "独立插图引用",
    mineruEn: "Standalone images",
    doclingZh: "独立插图元素",
    doclingEn: "Standalone images",
  },
  {
    dimZh: "前端框架 SDK 与改框",
    dimEn: "Frontend SDK & Box Editor",
    examsliceZh: "官方 @examslice/react、@examslice/vue 与 @examslice/elements + 交互画布",
    examsliceEn: "Official @examslice/react, @examslice/vue & @examslice/elements + SVG editor",
    paddleZh: "无",
    paddleEn: "None",
    mineruZh: "无",
    mineruEn: "None",
    doclingZh: "无",
    doclingEn: "None",
  },
  {
    dimZh: "最适合场景",
    dimEn: "Best Fit",
    examsliceZh: "试卷切题、教研题库前端、零上传隐私场景",
    examsliceEn: "Exam splitting, EdTech web apps, zero-upload privacy",
    paddleZh: "通用图文 OCR 与表格提取",
    paddleEn: "General OCR & table extraction",
    mineruZh: "论文 / 财报等通用 PDF 转 Markdown",
    mineruEn: "Papers / reports PDF-to-Markdown",
    doclingZh: "企业文档入库与 RAG 预处理",
    doclingEn: "Enterprise document ingestion & RAG",
  },
] as const;

function MatrixCell({
  value,
  locale,
  accent = false,
}: {
  value: CellValue;
  locale: "zh" | "en";
  accent?: boolean;
}) {
  if (typeof value === "boolean") {
    return value ? (
      <span
        role="img"
        className={
          accent
            ? "inline-flex size-6 items-center justify-center rounded-full bg-primary/12 text-primary"
            : "inline-flex size-6 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600"
        }
        aria-label={locale === "zh" ? "支持" : "Supported"}
      >
        <Check className="size-3.5 stroke-[2.5]" />
      </span>
    ) : (
      <span
        role="img"
        className="inline-flex size-6 items-center justify-center rounded-full bg-muted text-muted-foreground/55"
        aria-label={locale === "zh" ? "不包含" : "Not included"}
      >
        <X className="size-3.5 stroke-[2.2]" />
      </span>
    );
  }
  return (
    <span
      className={
        accent ? "text-xs font-semibold text-primary" : "text-xs font-medium text-foreground"
      }
    >
      {locale === "zh" ? value.zh : value.en}
    </span>
  );
}

export function ComparePage() {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash !== "#contact" && hash !== "#parsers") return;
    const section = document.getElementById(hash.slice(1));
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "start" });
  }, [hash]);
  const { locale, copy, localizedPath } = useStudio();
  const clipboard = useClipboard();

  return (
    <div className="mx-auto max-w-[1040px] px-4 py-10 sm:px-6 space-y-8">
      {/* Compact Header */}
      <div className="space-y-2 text-center">
        <Badge variant="secondary" className="font-mono text-[11px]">
          Open-Core
        </Badge>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {locale === "zh" ? "开源版 vs. 商用高精度版" : "Open Source vs. Commercial Pro"}
        </h1>
        <p className="mx-auto max-w-xl text-sm text-muted-foreground">
          {locale === "zh"
            ? "同一套嵌套树协议，按场景自由选择浏览器本地推理或云端高精度引擎。"
            : "One unified hierarchy schema — choose zero-cost browser inference or 97.7% F1 Pro."}
        </p>
      </div>

      {/* Two Crisp Edition Summary Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card className="flex flex-col">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">{copy.ossColTitle}</CardTitle>
              <Badge variant="muted" className="text-[11px]">
                Apache-2.0
              </Badge>
            </div>
            <CardDescription className="text-xs">
              {locale === "zh" ? "浏览器本地切题与嵌套裁剪" : "Zero-backend browser splitting"}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold">88.2%</span>
                <span className="text-xs text-muted-foreground">F1@50 · 3.35 MB</span>
              </div>
              <ul className="space-y-1.5 text-xs text-muted-foreground">
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-emerald-600" />
                  {locale === "zh" ? "100% 本地 WebGPU / WASM，零上传" : "100% local WebGPU / WASM"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-emerald-600" />
                  {locale === "zh" ? "支持双栏、三栏与 65/35 教辅" : "2/3-col & 65/35 workbooks"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-emerald-600" />
                  {locale === "zh"
                    ? "交互改框 + 题图/附图 PNG 导出"
                    : "Interactive editor & PNG export"}
                </li>
              </ul>
            </div>
            <Button variant="outline" size="sm" asChild className="w-full">
              <Link to={localizedPath("/playground")}>
                {copy.heroCtaPrimary}
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card className="flex flex-col border-primary/40 bg-gradient-to-b from-blue-50/45 via-card to-card">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Sparkles className="size-4 text-primary" />
                <CardTitle className="text-base">{copy.proColTitle}</CardTitle>
              </div>
              <Badge variant="default" className="text-[11px]">
                97.7% F1
              </Badge>
            </div>
            <CardDescription className="text-xs">
              {locale === "zh" ? "题库生产、教研与私有化集群" : "Production VLM API & On-Prem"}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold text-primary">97.7%</span>
                <span className="text-xs text-muted-foreground">F1@50 · 0% Miss</span>
              </div>
              <ul className="space-y-1.5 text-xs text-muted-foreground">
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-primary" />
                  {locale === "zh" ? "8B LoRA VLM + 强视觉模型兜底" : "8B LoRA VLM + Cloud Refiner"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-primary" />
                  {locale === "zh"
                    ? "Typst A3 密封线 PDF、原生 OMML Word 与错题本"
                    : "Typst A3 PDF, native OMML Word & wrong-book"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-primary" />
                  {locale === "zh"
                    ? "原生 PDFium 多页 OMR 阅卷、2 万题 FTS5 题库与 3D 实时白板"
                    : "100% OMR PDF grading, 20k FTS5 bank & live 3D board"}
                </li>
              </ul>
            </div>
            <Button size="sm" asChild className="w-full">
              <a href="#contact">
                {locale === "zh" ? "获取商用评估包" : "Request Pro Evaluation"}
                <ArrowRight className="size-3.5" />
              </a>
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Compact 6-Metric Benchmark Bar */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-2 text-xs">
          <span className="font-semibold text-foreground">
            {locale === "zh"
              ? "真值集实测（12 页 / 64 题）"
              : "Ground-Truth Benchmark (12 pages / 64 GT)"}
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">
            {locale === "zh" ? "开源版 vs 商用版" : "Open Source vs Pro"}
          </span>
        </div>
        <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
          {BENCHMARK_METRICS.map((item) => (
            <div key={item.labelEn} className="px-3.5 py-3">
              <div className="text-[11px] text-muted-foreground">
                {locale === "zh" ? item.labelZh : item.labelEn}
              </div>
              <div className="mt-1.5 flex items-baseline justify-between gap-2 font-mono text-sm font-bold">
                <span className="text-foreground">{item.open}</span>
                <span className="text-primary">{item.pro}</span>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Commercial Pro Production Capabilities */}
      <Card className="overflow-hidden border-primary/25">
        <div className="flex items-center justify-between border-b border-border bg-blue-50/45 px-4 py-2 text-xs">
          <span className="font-semibold text-foreground">
            {locale === "zh"
              ? "Spilt 商用版核心能力（私有化单机 / 校级离线部署）"
              : "Spilt Commercial Pro Capabilities (Private / Campus Deployment)"}
          </span>
          <span className="text-[11px] font-medium text-primary">
            {locale === "zh" ? "等保 2.0 · 校级数据隔离" : "On-Prem · Campus Isolation"}
          </span>
        </div>
        <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-x lg:grid-cols-4 lg:divide-y-0">
          {PRO_SCALE_METRICS.map((item) => (
            <div key={item.labelEn} className="space-y-1 px-4 py-3.5">
              <div className="text-[11px] text-muted-foreground">
                {locale === "zh" ? item.labelZh : item.labelEn}
              </div>
              <div className="text-lg font-bold tracking-tight text-primary">
                {locale === "zh" ? item.valueZh : item.valueEn}
              </div>
              <div className="text-[11px] leading-snug text-muted-foreground">
                {locale === "zh" ? item.subZh : item.subEn}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Open-Source Scope & Limitations */}
      <Card className="overflow-hidden border-amber-500/25 bg-amber-50/30 dark:bg-amber-950/10">
        <div className="flex items-center justify-between border-b border-amber-500/20 bg-amber-500/8 px-4 py-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="size-3.5 text-amber-600" />
            {locale === "zh"
              ? "开源版适用边界（以下场景建议升级商用版）"
              : "Open-Source Scope & Limitations (When to Upgrade to Pro)"}
          </span>
          <span className="hidden font-mono text-[11px] text-amber-700/80 sm:inline">
            {locale === "zh"
              ? "标准单页 PDF / 清晰扫描件优先"
              : "Best for clean single-page scans & PDFs"}
          </span>
        </div>
        <div className="grid grid-cols-1 divide-y divide-amber-500/15 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          {OSS_LIMITATIONS.map((item, idx) => (
            <div
              key={item.titleEn}
              className={
                idx >= 2 ? "space-y-1 p-4 sm:border-t sm:border-amber-500/15" : "space-y-1 p-4"
              }
            >
              <div className="text-xs font-semibold text-foreground">
                {locale === "zh" ? item.titleZh : item.titleEn}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {locale === "zh" ? item.descZh : item.descEn}
              </p>
            </div>
          ))}
        </div>
      </Card>

      {/* Clean ✓ / ✕ Feature Comparison Matrix */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <Table className="min-w-[340px]">
            <TableHeader className="bg-muted/50">
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[54%] text-foreground">
                  {locale === "zh" ? "功能对比" : "Feature"}
                </TableHead>
                <TableHead className="w-[23%] text-center text-foreground">
                  {locale === "zh" ? "开源版" : "Open Source"}
                </TableHead>
                <TableHead className="w-[23%] bg-blue-50/50 text-center text-primary">
                  {locale === "zh" ? "商用版" : "Commercial Pro"}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {MATRIX_ROWS.map((row) => (
                <TableRow key={row.labelEn}>
                  <TableCell className="py-3 text-xs font-medium text-foreground sm:text-sm">
                    {locale === "zh" ? row.labelZh : row.labelEn}
                  </TableCell>
                  <TableCell className="py-3 text-center">
                    <MatrixCell value={row.open} locale={locale} />
                  </TableCell>
                  <TableCell className="bg-blue-50/25 py-3 text-center">
                    <MatrixCell value={row.pro} locale={locale} accent />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Tool Selection Comparison: ExamSlice vs General Document Parsers */}
      <Card tabIndex={-1} id="parsers" className="scroll-mt-20 overflow-hidden">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base sm:text-lg">
                {locale === "zh"
                  ? "技术选型：ExamSlice vs. 通用文档解析库"
                  : "Tool Comparison: ExamSlice vs. General Document Parsers"}
              </CardTitle>
              <CardDescription className="mt-1 text-xs">
                {locale === "zh"
                  ? "PaddleOCR、MinerU、Docling 擅长服务端通用文档解析；ExamSlice 专为浏览器端零上传「试卷切题与多级嵌套」设计。"
                  : "PaddleOCR, MinerU, and Docling excel at server-side general documents; ExamSlice is purpose-built for zero-upload in-browser exam question trees."}
              </CardDescription>
            </div>
            <Badge variant="secondary" className="font-mono text-[11px]">
              PaddleOCR · MinerU · Docling
            </Badge>
          </div>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table className="min-w-[680px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[150px] whitespace-nowrap">
                  {locale === "zh" ? "对比维度" : "Dimension"}
                </TableHead>
                <TableHead className="bg-primary/[0.04] font-semibold text-primary">
                  ExamSlice (OSS)
                </TableHead>
                <TableHead>PaddleOCR / PP-Structure</TableHead>
                <TableHead>MinerU</TableHead>
                <TableHead>Docling</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {PARSER_COMPARISON_ROWS.map((row) => (
                <TableRow key={row.dimEn}>
                  <TableCell className="whitespace-nowrap text-xs font-medium text-foreground">
                    {locale === "zh" ? row.dimZh : row.dimEn}
                  </TableCell>
                  <TableCell className="bg-primary/[0.03] text-xs font-medium text-foreground">
                    {locale === "zh" ? row.examsliceZh : row.examsliceEn}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {locale === "zh" ? row.paddleZh : row.paddleEn}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {locale === "zh" ? row.mineruZh : row.mineruEn}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {locale === "zh" ? row.doclingZh : row.doclingEn}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Scenario Selection Guide: Exam Splitter, Mistake Notebook & OCR Preprocessor */}
      <Card tabIndex={-1} id="scenarios" className="scroll-mt-20 overflow-hidden">
        <CardHeader className="border-b border-border/70 pb-4">
          <CardTitle className="text-base sm:text-lg">
            {locale === "zh"
              ? "场景选型速查：试卷切题工具 / 错题本切图 / 试卷 OCR 识别怎么选？"
              : "Scenario Guide: Exam Splitting, Mistake Notebooks & OCR Preprocessing"}
          </CardTitle>
          <CardDescription className="mt-1 text-xs">
            {locale === "zh"
              ? "不同工具各有所长：手机拍照去手写看扫码 App，电脑端免费零上传多栏切题、错题切图与试卷 OCR 前置切分优先选 ExamSlice。"
              : "Pick the right tool by workflow: mobile apps for quick phone capture, ExamSlice for zero-upload browser splitting, mistake-book crops, and OCR preprocessing."}
          </CardDescription>
        </CardHeader>
        <div className="grid grid-cols-1 divide-y divide-border md:grid-cols-3 md:divide-x md:divide-y-0">
          <div className="space-y-1.5 p-4">
            <div className="text-xs font-semibold text-primary">
              {locale === "zh"
                ? "1. 免费在线试卷切题 / 错题本切图"
                : "1. Free Online Exam Splitting & Mistake Crops"}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {locale === "zh"
                ? "拖入 PDF 或高清扫描试卷即可在浏览器本地自动切出每道题与独立附图 PNG，零上传、无水印，适合整理错题本进 Obsidian / Notion / Word；手机随手拍去手写则可搭配夸克/蜜蜂试卷。"
                : "Drop PDFs or clean scans into ExamSlice Studio to export standalone per-question and figure PNGs locally with zero uploads or watermarks—ideal for Obsidian, Notion, or Word mistake notebooks."}
            </p>
          </div>
          <div className="space-y-1.5 p-4">
            <div className="text-xs font-semibold text-primary">
              {locale === "zh"
                ? "2. 试卷 OCR 识别前置切题引擎"
                : "2. Preprocessor for Exam OCR & LLM Pipelines"}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {locale === "zh"
                ? "通用 OCR（PaddleOCR / MinerU / 视觉大模型）直接扫双栏、A3 三栏卷容易跨栏错乱。先用 ExamSlice 拆出单题与附图，再逐题 OCR/转 LaTeX，准确率大幅提升。"
                : "General OCR and PDF-to-Markdown engines scramble 2/3-column exams. Split each question and linked figure with ExamSlice first, then feed clean single-question crops to PaddleOCR, SimpleTex, or VLMs."}
            </p>
          </div>
          <div className="space-y-1.5 p-4">
            <div className="text-xs font-semibold text-primary">
              {locale === "zh"
                ? "3. 前端 SDK 集成 & 校级试卷拆录闭环"
                : "3. Frontend SDK & School-Scale Digitization"}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {locale === "zh"
                ? "教育 SaaS 与前端团队可直接接入 @examslice/react / @examslice/vue / @examslice/elements；需要 97.7% F1、手写擦除、跨页拼接、Word/Typst 组卷与 OMR 阅卷时可选 Spilt 商用版。"
                : "Embed @examslice/react, @examslice/vue, or @examslice/elements in web apps; upgrade to Spilt Commercial Pro for 97.7% F1, handwriting erasure, cross-page stitching, Word/Typst export, and OMR grading."}
            </p>
          </div>
        </div>
      </Card>

      {/* Contact & Commercial Deployment Card (exact oxpage.cc layout + WeChat QR) */}
      <Card
        tabIndex={-1}
        id="contact"
        className="scroll-mt-20 rounded-2xl border-primary/20 bg-gradient-to-r from-blue-50/55 via-slate-50/45 to-blue-50/35 shadow-xs"
      >
        <div className="flex flex-col items-stretch justify-between gap-6 p-6 sm:p-8 md:flex-row md:items-center">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                {locale === "zh"
                  ? "商用高精度评估与私有化实测"
                  : "Commercial Pro & On-Prem Evaluation"}
              </h2>
              <p className="max-w-xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {locale === "zh"
                  ? "支持真实试卷高精度切分与手写擦除实测，提供云端 API 或私有化 GPU Docker 评估镜像。"
                  : "Evaluate 97.7% F1 splitting, handwriting erasure & Word/LaTeX export via Pro API or private GPU Docker."}
              </p>
            </div>

            <div className="flex w-full flex-col gap-3 rounded-xl border border-border/80 bg-background px-3.5 py-3 shadow-2xs sm:inline-flex sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:py-2.5">
              <div className="flex items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Mail className="size-4" />
                </div>
                <div className="min-w-0 pr-1">
                  <div className="text-[11px] text-muted-foreground">
                    {locale === "zh" ? "研发对接邮箱" : "Engineering Email"}
                  </div>
                  <a
                    href="mailto:ooxpage@gmail.com"
                    className="block truncate font-mono text-sm font-semibold text-foreground hover:text-primary"
                  >
                    ooxpage@gmail.com
                  </a>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button size="xs" asChild className="h-7 flex-1 rounded-full px-3 sm:flex-initial">
                  <a href="mailto:ooxpage@gmail.com?subject=ExamSlice%20Pro%20Inquiry">
                    <Mail className="size-3" />
                    {locale === "zh" ? "发邮件" : "Email"}
                  </a>
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void clipboard.write("ooxpage@gmail.com")}
                  className="h-7 flex-1 rounded-full px-3 sm:flex-initial"
                >
                  {clipboard.status === "copied" ? (
                    <>
                      <Check className="size-3 text-emerald-600" />
                      {copy.copied}
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      {clipboard.status === "failed" ? copy.copyFailed : copy.copyCode}
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>

          {/* Right WeChat QR Card */}
          <div className="mx-auto flex w-full max-w-[220px] shrink-0 flex-col items-center rounded-2xl border border-border/80 bg-background px-5 py-4 text-center shadow-xs md:mx-0 md:w-auto">
            <div className="mb-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <MessageCircle className="size-3.5 fill-emerald-500/15 text-emerald-600" />
              {locale === "zh" ? "微信技术对接" : "WeChat Tech Support"}
            </div>
            <img
              src="/wechat-qr.png"
              alt={locale === "zh" ? "ExamSlice 微信技术对接二维码" : "ExamSlice WeChat QR Code"}
              className="size-32 rounded-lg border border-border/60 bg-white p-1"
              loading="lazy"
            />
            <p className="mt-2 text-[11px] text-muted-foreground">
              {locale === "zh" ? "扫码备注「ExamSlice」" : 'Scan & note "ExamSlice"'}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}

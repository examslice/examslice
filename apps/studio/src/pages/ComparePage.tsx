import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Copy as CopyIcon, Sparkles, X } from "lucide-react";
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
    labelZh: "8B SoM LoRA VLM + 强视觉模型复核",
    labelEn: "8B SoM LoRA VLM + strong VLM Refiner",
    open: false,
    pro: true,
  },
  {
    labelZh: "异形杂志卡片 & 语文长阅读高精切分",
    labelEn: "Irregular magazine cards & long Chinese passages",
    open: false,
    pro: true,
  },
  {
    labelZh: "整本 PDF 跨页续题拼接",
    labelEn: "Cross-page PDF question stitching",
    open: false,
    pro: true,
  },
  {
    labelZh: "重度手写笔迹擦除",
    labelEn: "Heavy handwriting erasure",
    open: false,
    pro: true,
  },
  {
    labelZh: "LaTeX 公式 / 表格 / 可编辑 Word (OMML)",
    labelEn: "LaTeX formulas, tables & editable Word (OMML)",
    open: false,
    pro: true,
  },
  {
    labelZh: "200+ 页断点续跑队列 & 尾页答案回填",
    labelEn: "200+ page batch queue & answer-sheet backfill",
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

const UPGRADE_SNIPPET = `import { createExamSlicer } from "examslice";

const proSlicer = createExamSlicer({
  mode: "pro",
  pro: { endpointUrl: "https://api.examslice.dev", apiKey: "pk_live_..." },
});`;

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
        className={
          accent
            ? "inline-flex size-6 items-center justify-center rounded-full bg-primary/12 text-primary"
            : "inline-flex size-6 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600"
        }
        aria-label="Supported"
      >
        <Check className="size-3.5 stroke-[2.5]" />
      </span>
    ) : (
      <span
        className="inline-flex size-6 items-center justify-center rounded-full bg-muted text-muted-foreground/55"
        aria-label="Not included"
      >
        <X className="size-3.5 stroke-[2.2]" />
      </span>
    );
  }
  return (
    <span className={accent ? "text-xs font-semibold text-primary" : "text-xs font-medium text-foreground"}>
      {locale === "zh" ? value.zh : value.en}
    </span>
  );
}

export function ComparePage() {
  const { locale, copy } = useStudio();
  const [copied, setCopied] = useState(false);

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
                  {locale === "zh" ? "交互改框 + 题图/附图 PNG 导出" : "Interactive editor & PNG export"}
                </li>
              </ul>
            </div>
            <Button variant="outline" size="sm" asChild className="w-full">
              <Link to="/playground">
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
                  {locale === "zh" ? "手写擦除、LaTeX 与 Word (OMML)" : "Handwriting erase, LaTeX & Word"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 text-primary" />
                  {locale === "zh" ? "跨页续题、批处理队列与答案回填" : "Cross-page stitch & answer backfill"}
                </li>
              </ul>
            </div>
            <Button size="sm" asChild className="w-full">
              <a href="https://github.com/examslice/examslice" target="_blank" rel="noreferrer">
                {locale === "zh" ? "获取商用 API / 私有化" : "Get Pro / On-Prem"}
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
            {locale === "zh" ? "真值集实测（12 页 / 64 题）" : "Ground-Truth Benchmark (12 pages / 64 GT)"}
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

      {/* Clean ✓ / ✕ Feature Comparison Matrix */}
      <Card className="overflow-hidden">
        <Table>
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
      </Card>

      {/* Minimal 1-Line Upgrade Snippet */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-2 text-xs">
          <span className="font-medium text-foreground">
            {locale === "zh" ? "一行代码切换商用高精度版" : "1-line switch to Commercial Pro"}
          </span>
          <Button
            variant="outline"
            size="xs"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(UPGRADE_SNIPPET);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              } catch {
                // ignore
              }
            }}
          >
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
        </div>
        <pre className="overflow-x-auto bg-slate-950 p-4 text-xs leading-relaxed text-slate-100 font-mono">
          <code>{UPGRADE_SNIPPET}</code>
        </pre>
      </Card>
    </div>
  );
}

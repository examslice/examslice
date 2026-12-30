import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Copy as CopyIcon, Info, Sparkles } from "lucide-react";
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

interface CompareRow {
  dimensionZh: string;
  dimensionEn: string;
  openZh: string;
  openEn: string;
  proZh: string;
  proEn: string;
}

const BENCHMARK_METRICS = [
  { labelZh: "综合 F1@50", labelEn: "Overall F1@50", open: "88.2%", pro: "97.7%" },
  { labelZh: "严格框精度 F1@70", labelEn: "Strict F1@70", open: "77.9%", pro: "96.2%" },
  { labelZh: "召回率 Recall@50", labelEn: "Recall@50", open: "93.8%", pro: "100.0%" },
  { labelZh: "查准率 Precision@50", labelEn: "Precision@50", open: "83.3%", pro: "95.5%" },
  { labelZh: "边界贴合度 mIoU", labelEn: "Box mIoU", open: "0.870", pro: "0.930" },
  { labelZh: "漏题率 Miss Rate", labelEn: "Miss Rate", open: "6.2%", pro: "0.0%" },
] as const;

const COMPARE_ROWS: readonly CompareRow[] = [
  {
    dimensionZh: "运行架构与隐私边界",
    dimensionEn: "Runtime & Data Privacy",
    openZh: "100% 浏览器 WebGPU / WASM 本地沙箱，原卷零上传、零服务端成本",
    openEn: "100% in-browser WebGPU / WASM sandbox, zero upload & zero server cost",
    proZh: "云端弹性 API 或客户机房完全私有化 GPU 集群部署",
    proEn: "Managed Cloud API or air-gapped on-premise GPU cluster",
  },
  {
    dimensionZh: "核心版面与分组模型",
    dimensionEn: "Core Layout & Grouping Model",
    openZh: "PP-DocLayout-Plus-L FP16 + 3.35 MB Pure-2D Layout-Graph Transformer",
    openEn: "PP-DocLayout-Plus-L FP16 + 3.35 MB Pure-2D Layout-Graph Transformer",
    proZh: "自研微调 8B SoM LoRA VLM + 强视觉大模型动态复核路由",
    proEn: "Finetuned 8B SoM LoRA VLM + cloud strong VLM Refiner routing",
  },
  {
    dimensionZh: "分割与多级嵌套能力",
    dimensionEn: "Splitting & Nesting Depth",
    openZh: "单页内大题分节 → 主试题 → 小问 → 附图，支持跨栏多段 bboxes",
    openEn: "Single-page Section → Question → Sub-Q → Figure + cross-column bboxes",
    proZh: "深度多级嵌套 + 整本 PDF 跨页续题拼接 + 材料题跨题共享引用",
    proEn: "Deep nesting + cross-page stitching + shared reading material binding",
  },
  {
    dimensionZh: "多栏与异形版面泛化",
    dimensionEn: "Multi-Column & Irregular Layouts",
    openZh: "递归 XY-Cut + 置换不变 2D 拓扑排序，覆盖 1/2/3 栏与 65/35 教辅",
    openEn: "Recursive XY-Cut + permutation-invariant 2D topo-sort (1/2/3-col & 65/35)",
    proZh: "任意 K 栏并行高清 VLM 裁切 + 异形/杂志卡片整页强模型兜底",
    proEn: "Parallel K-column HD VLM + full-page strong VLM fallback for irregular cards",
  },
  {
    dimensionZh: "12 页多学科真值实测（64 题）",
    dimensionEn: "Ground-Truth Benchmark (12 pages / 64 GT)",
    openZh: "F1@50 88.2% · 严格 F1@70 77.9% · 召回 93.8% · mIoU 0.870（常规印刷卷表现稳健，语文长阅读较弱）",
    openEn: "88.2% F1@50 · 77.9% F1@70 · 93.8% Recall · 0.870 mIoU (strong on printed STEM/English, weaker on long essays)",
    proZh: "F1@50 97.7% · 严格 F1@70 96.2% · 召回 100.0% · mIoU 0.930（全学科零漏题，几乎免人工修框）",
    proEn: "97.7% F1@50 · 96.2% F1@70 · 100.0% Recall · 0.930 mIoU (0% miss rate across all subjects)",
  },
  {
    dimensionZh: "手写去痕、公式与文档还原",
    dimensionEn: "Handwriting, LaTeX & Word Export",
    openZh: "聚焦纯视觉切题与高清 PNG / 嵌套 JSON 裁剪（不含 OCR 排版还原）",
    openEn: "Focused on visual splitting & PNG / JSON crops (no LaTeX/Word pipeline)",
    proZh: "重度手写笔迹擦除、双源高精度 LaTeX/表格转录、可编辑 OMML Word/Markdown",
    proEn: "Heavy handwriting erasure, dual-source LaTeX/table OCR, editable OMML Word",
  },
  {
    dimensionZh: "参考答案回填与题库工作流",
    dimensionEn: "Answer Matching & Question Bank",
    openZh: "提供浏览器内拖拽微调、合并、删框与独立题图/附图导出",
    openEn: "Interactive drag/resize/merge box editing & per-question/figure PNG export",
    proZh: "200+ 页整本教辅断点续跑队列、尾页参考答案自动匹配回填、题库入库与批阅",
    proEn: "200+ page resumable PDF batch queue, auto answer-sheet backfill & question bank",
  },
  {
    dimensionZh: "授权协议与典型场景",
    dimensionEn: "License & Best Fit",
    openZh: "Apache-2.0 免费开源 · 适合个人工具、前端插件、离线教学与轻量裁剪",
    openEn: "Apache-2.0 Open Source · Ideal for web apps, local tools & interactive cropping",
    proZh: "商业授权 / API 计费 · 适合大型题库工厂、校本作业平台与高吞吐阅卷系统",
    proEn: "Commercial / API · Built for question-bank factories, schools & exam platforms",
  },
];

const UPGRADE_SNIPPET = `import { createExamSlicer } from "examslice";

// Same QuestionNode[] protocol — switch from local WebGPU to Spilt Commercial Pro in 1 line
const proSlicer = createExamSlicer({
  mode: "pro",
  pro: {
    endpointUrl: "https://api.examslice.dev",
    apiKey: "pk_live_...",
  },
});`;

export function ComparePage() {
  const { locale, copy } = useStudio();
  const [copied, setCopied] = useState(false);

  return (
    <div className="mx-auto max-w-[1160px] px-4 py-12 sm:px-6 space-y-10">
      {/* Header */}
      <div className="max-w-3xl space-y-2.5">
        <Badge variant="secondary" className="font-mono text-[11px]">
          Open-Core Editions
        </Badge>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-4xl">
          {locale === "zh"
            ? "ExamSlice 开源版 vs. Spilt 商用高精度版"
            : "ExamSlice Open Source vs. Spilt Commercial Pro"}
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
          {locale === "zh"
            ? "开源版以零服务器成本满足前端切题、嵌套预览与交互精修；商用版面向题库工厂、教研出版与校本平台，提供 97.7% F1 视觉大模型精度、LaTeX/Word 转录与批量生产能力。"
            : "ExamSlice Open Source provides a zero-cost, privacy-first browser splitting engine. Spilt Commercial Pro powers question banks and schools with 97.7% F1 VLM accuracy, LaTeX/OMML Word transcription, and resumable batch PDF queues."}
        </p>
      </div>

      {/* Two-column Edition Positioning Cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Card className="flex flex-col border-border">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-lg">{copy.ossColTitle}</CardTitle>
              <Badge variant="muted">{copy.ossColTag}</Badge>
            </div>
            <CardDescription className="pt-1 text-xs sm:text-sm">
              {locale === "zh"
                ? "零后端部署、100% 浏览器端侧隐私切题，直接通过 npm 集成到 Web / Electron 教学产品。"
                : "Zero-backend, 100% private client-side splitting ready to embed via npm into Web or Electron apps."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold tracking-tight text-foreground">88.2%</span>
                <span className="text-xs text-muted-foreground">
                  {locale === "zh"
                    ? "F1@50 · 严格 F1@70 77.9%（零 VLM · ~1.2s/页）"
                    : "F1@50 · 77.9% Strict F1@70 (0 VLM · ~1.2s/page)"}
                </span>
              </div>
              <ul className="space-y-2 text-xs text-muted-foreground">
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 shrink-0 text-emerald-600" />
                  {locale === "zh"
                    ? "常规数/物/英印刷卷开箱可用，原生支持双栏、三栏与 65/35 教辅"
                    : "Strong out-of-the-box on printed STEM/English + 2/3-col & 65/35 layouts"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 shrink-0 text-emerald-600" />
                  {locale === "zh"
                    ? "大题 → 主题 → 小问 → 附图可视化嵌套树与一键 PNG/JSON 导出"
                    : "Interactive Section → Question → Sub-Q → Figure tree & PNG/JSON export"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 shrink-0 text-emerald-600" />
                  {locale === "zh"
                    ? "Apache-2.0 协议，SDK 保留可选 BYOK VLM 编程钩子"
                    : "Apache-2.0 license with optional programmatic BYOK VLM hook"}
                </li>
              </ul>
            </div>

            <Button variant="outline" asChild className="w-full">
              <Link to="/playground">
                {copy.heroCtaPrimary}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card className="flex flex-col border-primary/40 bg-gradient-to-b from-blue-50/50 via-card to-card shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" />
                <CardTitle className="text-lg">{copy.proColTitle}</CardTitle>
              </div>
              <Badge variant="default">{copy.proColTag}</Badge>
            </div>
            <CardDescription className="pt-1 text-xs sm:text-sm">
              {locale === "zh"
                ? "面向题库加工厂、教研出版与校本平台，8B SoM LoRA VLM + 强视觉模型动态路由兜底。"
                : "Built for question-bank factories & schools: 8B SoM LoRA VLM + Cloud Refiner routing."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold tracking-tight text-primary">97.7%</span>
                <span className="text-xs text-muted-foreground">
                  {locale === "zh"
                    ? "F1@50 · 严格 F1@70 96.2%（0% 漏题 · mIoU 0.930）"
                    : "F1@50 · 96.2% Strict F1@70 (0% miss rate · 0.930 mIoU)"}
                </span>
              </div>
              <ul className="space-y-2 text-xs text-muted-foreground">
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 shrink-0 text-primary" />
                  {locale === "zh"
                    ? "并行 K 栏 VLM + 异形教辅整页复核，语文长阅读与彩色卡片同样高精"
                    : "Parallel K-col VLM + full-page irregular refiner for essays & card workbooks"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 shrink-0 text-primary" />
                  {locale === "zh"
                    ? "200+ 页整本教辅跨页续题拼接、重度手写擦除、双源 LaTeX 与 OMML Word"
                    : "200+ page cross-page stitching, handwriting erase, LaTeX & editable OMML Word"}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-3.5 shrink-0 text-primary" />
                  {locale === "zh"
                    ? "尾页参考答案自动匹配回填、私有化 GPU 集群与一行代码无缝切换"
                    : "Auto answer-sheet backfill, on-prem GPU cluster & 1-line SDK switch"}
                </li>
              </ul>
            </div>

            <Button asChild className="w-full">
              <a href="https://github.com/examslice/examslice" target="_blank" rel="noreferrer">
                {locale === "zh" ? "了解商用 API / 私有化部署" : "Contact for Pro / On-Prem"}
                <ArrowRight className="size-4" />
              </a>
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Honest 6-Metric Ground-Truth Benchmark Strip */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-3">
          <span className="text-xs font-semibold text-foreground">
            {locale === "zh"
              ? "同集真值实测对比（12 页多学科 / 64 题 · ccace/chinese-exam-question-regions）"
              : "Ground-Truth Benchmark on Identical Validation Set (12 pages / 64 GT questions)"}
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">
            {locale === "zh" ? "开源版（零 VLM）vs 商用版" : "Open Source (0 VLM) vs Pro"}
          </span>
        </div>

        <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
          {BENCHMARK_METRICS.map((item) => (
            <div key={item.labelEn} className="p-4">
              <div className="text-[11px] font-medium text-muted-foreground">
                {locale === "zh" ? item.labelZh : item.labelEn}
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <div>
                  <div className="text-[10px] text-muted-foreground">
                    {locale === "zh" ? "开源版" : "Open Source"}
                  </div>
                  <div className="font-mono text-sm font-bold text-foreground">{item.open}</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-primary">
                    {locale === "zh" ? "商用版" : "Pro"}
                  </div>
                  <div className="font-mono text-sm font-bold text-primary">{item.pro}</div>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-start gap-2 border-t border-border bg-muted/20 px-4 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0 text-primary" />
          <span>
            {locale === "zh"
              ? "为什么采用全量 6 维指标而非单科小样本得分：12 页验证集拆到单科仅含 1–3 页，宽松阈值 F1@50 易产生小样本偏差；严格边界贴合度 F1@70（77.9% vs 96.2%）、mIoU（0.870 vs 0.930）与漏题率（6.2% vs 0.0%）更能客观反映实际生产差距。"
              : "Why aggregated multi-metric scores: Single-subject slices in a 12-page set contain only 1–3 pages where loose IoU≥0.50 can skew results. Strict F1@70 (77.9% vs 96.2%), mIoU (0.870 vs 0.930), and Miss Rate (6.2% vs 0.0%) reflect true production quality."}
          </span>
        </div>
      </Card>

      {/* Full 8-Dimension Capability Matrix */}
      <Card className="overflow-hidden">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[22%] text-foreground">
                {locale === "zh" ? "核心对比维度" : "Capability Dimension"}
              </TableHead>
              <TableHead className="w-[39%]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">{copy.ossColTitle}</span>
                  <Badge variant="muted" className="text-[10px]">
                    Apache-2.0
                  </Badge>
                </div>
              </TableHead>
              <TableHead className="w-[39%] bg-blue-50/50">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-primary">{copy.proColTitle}</span>
                  <Badge variant="blue" className="text-[10px]">
                    97.7% F1
                  </Badge>
                </div>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {COMPARE_ROWS.map((row) => (
              <TableRow key={row.dimensionEn}>
                <TableCell className="font-medium text-foreground">
                  {locale === "zh" ? row.dimensionZh : row.dimensionEn}
                </TableCell>
                <TableCell className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  {locale === "zh" ? row.openZh : row.openEn}
                </TableCell>
                <TableCell className="bg-blue-50/30 text-xs font-medium leading-relaxed text-slate-800 sm:text-sm">
                  {locale === "zh" ? row.proZh : row.proEn}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {/* 1-Line SDK Upgrade Card */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-2.5 text-xs">
          <span className="font-semibold text-foreground">
            {locale === "zh"
              ? "协议完全一致：一行配置从开源版平滑升级至商用版"
              : "Identical Schema: 1-Line Upgrade from Local to Commercial Pro"}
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

export type Locale = "zh" | "en";

export interface Copy {
  brandTag: string;
  navDemo: string;
  navDocs: string;
  navEnterprise: string;
  webgpuReady: string;
  wasmReady: string;
  probingGpu: string;
  heroBadge: string;
  heroTitle: string;
  heroSubtitle: string;
  pillArch: string;
  pillLayouts: string;
  pillWeight: string;
  openLocalFile: string;
  sliceCurrent: string;
  slicing: string;
  sliceAll: string;
  tabLive: string;
  tabJson: string;
  tabCode: string;
  localRuntime: string;
  runtimeTitle: string;
  runtimeDesc: string;
  mirrorLabel: string;
  backendLabel: string;
  backendAuto: string;
  samplesLabel: string;
  sampleMath2Col: string;
  sampleAsymmetric: string;
  sampleComprehensive: string;
  layerSections: string;
  layerQuestions: string;
  layerSubQuestions: string;
  layerFigures: string;
  addBox: string;
  mergeSelected: string;
  deleteSelected: string;
  exportJson: string;
  editHint: string;
  dropPrompt: string;
  dropHint: string;
  dropActive: string;
  hierarchyTitle: string;
  expandAll: string;
  collapseAll: string;
  showCrops: string;
  statSections: string;
  statQuestions: string;
  statSubQuestions: string;
  statFigures: string;
  emptyTreeTitle: string;
  emptyTreeHint: string;
  badgeSection: string;
  badgeMaterial: string;
  badgeQuestion: string;
  badgeSubQuestion: string;
  badgeFigure: string;
  badgeCrossCol: (n: number) => string;
  badgeChildren: (n: number) => string;
  badgeFigCount: (n: number) => string;
  exportPng: string;
  exportFigPng: (idx: number) => string;
  copyCode: string;
  copied: string;
  docsEyebrow: string;
  docsTitle: string;
  docsDesc: string;
  docsTabQuickstart: string;
  docsTabSchema: string;
  docsTabArch: string;
  compareEyebrow: string;
  compareTitle: string;
  compareDesc: string;
  ossColTitle: string;
  proColTitle: string;
  ossColTag: string;
  proColTag: string;
  footerNote: string;
}

export const COPY: Record<Locale, Copy> = {
  zh: {
    brandTag: "v0.1 · Apache-2.0",
    navDemo: "在线演示",
    navDocs: "开发文档",
    navEnterprise: "开源 vs 商用",
    webgpuReady: "WebGPU 就绪",
    wasmReady: "WASM 沙箱就绪",
    probingGpu: "检测算力...",
    heroBadge: "100% 浏览器本地 WebGPU / WASM · 零后端 · 零上传",
    heroTitle: "试卷智能切题与多级嵌套引擎",
    heroSubtitle:
      "聚焦试题版面分割与多级层级嵌套（大题分节 → 主试题 → 嵌套小问 → 关联附图）。基于纯 2D 版面图网络与递归 XY-Cut，原生适配双栏、三栏与 65/35 非对称教辅，试卷全程停留在本地浏览器。",
    pillArch: "Pure-2D 版面图神经网络",
    pillLayouts: "大题 / 小问 / 附图多级嵌套",
    pillWeight: "3.35 MB FP16 端侧权重",
    openLocalFile: "打开图片 / PDF",
    sliceCurrent: "开始切题",
    slicing: "本地推理中...",
    sliceAll: "切分全部页",
    tabLive: "切题与嵌套预览",
    tabJson: "嵌套树 JSON",
    tabCode: "SDK 示例",
    localRuntime: "本地模型源",
    runtimeTitle: "浏览器本地推理配置",
    runtimeDesc: "模型权重经 SHA-256 校验并持久化缓存于 OPFS，所有试卷均在本地离线推理。",
    mirrorLabel: "权重下载源",
    backendLabel: "计算后端",
    backendAuto: "自动（优先 WebGPU）",
    samplesLabel: "内置演示卷：",
    sampleMath2Col: "双栏数学嵌套卷",
    sampleAsymmetric: "65/35 非对称教辅",
    sampleComprehensive: "综合大题多问附图",
    layerSections: "大题分节",
    layerQuestions: "主试题",
    layerSubQuestions: "嵌套小问",
    layerFigures: "关联附图",
    addBox: "手动框",
    mergeSelected: "合并",
    deleteSelected: "删除",
    exportJson: "导出 JSON",
    editHint: "拖拽移动或右下角缩放 · Shift + 点击多选合并",
    dropPrompt: "拖放试卷图片（PNG / JPG / WebP）或整本 PDF 到此处",
    dropHint: "全部推理在浏览器 WebGPU / WASM 沙箱内离线完成，零文件上传",
    dropActive: "松开即可在本地打开试卷",
    hierarchyTitle: "分割嵌套结构树",
    expandAll: "展开全部",
    collapseAll: "收起子问",
    showCrops: "切图预览",
    statSections: "大题",
    statQuestions: "主试题",
    statSubQuestions: "小问",
    statFigures: "附图",
    emptyTreeTitle: "等待切分当前试卷页",
    emptyTreeHint:
      "点击上方「开始切题」或切换内置演示卷，即可查看大题 → 主题 → 小问 → 附图的嵌套分割树与切图预览。",
    badgeSection: "大题",
    badgeMaterial: "材料",
    badgeQuestion: "主题",
    badgeSubQuestion: "小问",
    badgeFigure: "附图",
    badgeCrossCol: (n) => `跨栏 ${n}段`,
    badgeChildren: (n) => `${n} 小问`,
    badgeFigCount: (n) => `${n} 附图`,
    exportPng: "题图 PNG",
    exportFigPng: (idx) => `图${idx}`,
    copyCode: "复制",
    copied: "已复制",
    docsEyebrow: "Developer Documentation",
    docsTitle: "开箱即用的 SDK 与嵌套协议文档",
    docsDesc:
      "无需 Python 环境或 GPU 服务器。几行 TypeScript 即可在浏览器 Web Worker 中完成切题、获取多级嵌套树与高清裁剪框。",
    docsTabQuickstart: "快速集成",
    docsTabSchema: "嵌套数据结构",
    docsTabArch: "纯 2D 引擎架构",
    compareEyebrow: "Open-Core Editions",
    compareTitle: "开源前端版（ExamSlice）vs. 商用高精度版（Spilt）",
    compareDesc:
      "开源版以零服务器成本满足前端切题、嵌套预览与交互精修；商用版面向题库工厂、校本作业与教研机构，提供 97.7% F1 视觉大模型精度、LaTeX/Word 转录与批量生产能力。",
    ossColTitle: "ExamSlice 开源版",
    proColTitle: "Spilt 商用高精度版",
    ossColTag: "Apache-2.0 · 纯浏览器本地",
    proColTag: "云端 API / 私有化 · 97.7% F1",
    footerNote: "ExamSlice · Local-First WebGPU Exam Splitting & Hierarchy Engine · Apache-2.0",
  },
  en: {
    brandTag: "v0.1 · Apache-2.0",
    navDemo: "Live Demo",
    navDocs: "Docs",
    navEnterprise: "Open Source vs Pro",
    webgpuReady: "WebGPU Ready",
    wasmReady: "WASM Ready",
    probingGpu: "Probing GPU...",
    heroBadge: "100% Client-Side WebGPU / WASM · Zero Backend · Zero Upload",
    heroTitle: "Exam Splitting & Multi-Level Nesting Engine",
    heroSubtitle:
      "Purpose-built for visual question segmentation and hierarchy nesting (Section → Question → Sub-Question → Figure). Powered by a Pure-2D Layout-Graph Transformer and Recursive XY-Cut supporting 2/3-col and 65/35 workbooks locally in your browser.",
    pillArch: "Pure-2D Layout-Graph NN",
    pillLayouts: "Section / Sub-Q / Figure Nesting",
    pillWeight: "3.35 MB FP16 Weights",
    openLocalFile: "Open Image / PDF",
    sliceCurrent: "Slice Page",
    slicing: "Slicing locally...",
    sliceAll: "Slice All",
    tabLive: "Split & Nesting",
    tabJson: "Hierarchy JSON",
    tabCode: "SDK Code",
    localRuntime: "Local Model",
    runtimeTitle: "Local Browser Runtime",
    runtimeDesc:
      "ONNX weights are SHA-256 verified and cached in local OPFS. Exam pages never leave your browser.",
    mirrorLabel: "Model Mirror",
    backendLabel: "Compute Backend",
    backendAuto: "Auto (WebGPU → WASM)",
    samplesLabel: "Built-in samples:",
    sampleMath2Col: "2-Col Nested Math",
    sampleAsymmetric: "65/35 Workbook",
    sampleComprehensive: "Multi-Part + Figures",
    layerSections: "Sections",
    layerQuestions: "Questions",
    layerSubQuestions: "Sub-Q",
    layerFigures: "Figures",
    addBox: "Add Box",
    mergeSelected: "Merge",
    deleteSelected: "Delete",
    exportJson: "Export JSON",
    editHint: "Drag to move or resize SE corner · Shift+Click to multi-select & merge",
    dropPrompt: "Drop an exam image (PNG / JPG / WebP) or multi-page PDF here",
    dropHint: "Runs 100% offline in your browser WebGPU / WASM sandbox — zero upload",
    dropActive: "Drop to open exam locally",
    hierarchyTitle: "Nesting Hierarchy Tree",
    expandAll: "Expand",
    collapseAll: "Collapse",
    showCrops: "Crops",
    statSections: "Sections",
    statQuestions: "Questions",
    statSubQuestions: "Sub-Q",
    statFigures: "Figures",
    emptyTreeTitle: "Ready to split this page",
    emptyTreeHint:
      "Click 'Slice Page' above or pick a built-in sample to inspect the nested Section → Question → Sub-Question → Figure tree.",
    badgeSection: "Section",
    badgeMaterial: "Material",
    badgeQuestion: "Question",
    badgeSubQuestion: "Sub-Q",
    badgeFigure: "Figure",
    badgeCrossCol: (n) => `${n}-seg Stitch`,
    badgeChildren: (n) => `${n} sub`,
    badgeFigCount: (n) => `${n} fig`,
    exportPng: "PNG",
    exportFigPng: (idx) => `Fig ${idx}`,
    copyCode: "Copy",
    copied: "Copied",
    docsEyebrow: "Developer Documentation",
    docsTitle: "SDK Quickstart & Hierarchy Protocol",
    docsDesc:
      "Zero Python services or GPU bills. Integrate local Web Worker slicing, nested QuestionNode[] trees, and crisp PNG cropping in minutes.",
    docsTabQuickstart: "Quick Start",
    docsTabSchema: "Hierarchy Schema",
    docsTabArch: "Pure-2D Architecture",
    compareEyebrow: "Open-Core Editions",
    compareTitle: "ExamSlice Open Source vs. Spilt Commercial Pro",
    compareDesc:
      "ExamSlice Open Source gives developers a zero-cost, privacy-first browser splitting engine. Spilt Commercial powers question banks and schools with 97.7% F1 VLM accuracy, LaTeX/OMML Word transcription, and batch PDF production.",
    ossColTitle: "ExamSlice Open Source",
    proColTitle: "Spilt Commercial Pro",
    ossColTag: "Apache-2.0 · In-Browser",
    proColTag: "Cloud / On-Prem · 97.7% F1",
    footerNote: "ExamSlice · Local-First WebGPU Exam Splitting & Hierarchy Engine · Apache-2.0",
  },
};

export function detectDefaultLocale(): Locale {
  if (typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("en")) {
    return "en";
  }
  return "zh";
}

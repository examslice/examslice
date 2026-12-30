export type Locale = "zh" | "en";

export interface Copy {
  brandTag: string;
  navHome: string;
  navPlayground: string;
  navDocs: string;
  navCompare: string;
  webgpuReady: string;
  wasmReady: string;
  probingGpu: string;
  // Home
  heroBadge: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCtaPrimary: string;
  heroCtaDocs: string;
  pillArch: string;
  pillLayouts: string;
  pillWeight: string;
  // Playground
  openLocalFile: string;
  sliceCurrent: string;
  slicing: string;
  sliceAll: string;
  tabLive: string;
  tabJson: string;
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
  // Compare
  ossColTitle: string;
  proColTitle: string;
  ossColTag: string;
  proColTag: string;
  footerNote: string;
}

export const COPY: Record<Locale, Copy> = {
  zh: {
    brandTag: "v0.1 · Apache-2.0",
    navHome: "首页",
    navPlayground: "在线工作台",
    navDocs: "开发文档",
    navCompare: "开源 vs 商用",
    webgpuReady: "WebGPU 就绪",
    wasmReady: "WASM 沙箱就绪",
    probingGpu: "检测算力...",
    heroBadge: "100% 浏览器本地 WebGPU / WASM · 零后端 · 零上传",
    heroTitle: "面向浏览器的试卷切题与多级嵌套引擎",
    heroSubtitle:
      "专注试题版面分割与多级层级嵌套（大题分节 → 主试题 → 嵌套小问 → 关联附图）。基于 3.35 MB 纯 2D 版面图网络与递归 XY-Cut，原生支持双栏、三栏与 65/35 非对称教辅，试卷全程离线停留在浏览器本地。",
    heroCtaPrimary: "打开在线工作台",
    heroCtaDocs: "阅读开发文档",
    pillArch: "Pure-2D 版面图神经网络",
    pillLayouts: "大题 / 小问 / 附图多级嵌套",
    pillWeight: "3.35 MB FP16 端侧权重",
    openLocalFile: "打开图片 / PDF",
    sliceCurrent: "开始切题",
    slicing: "本地推理中...",
    sliceAll: "切分全部页",
    tabLive: "可视化画布",
    tabJson: "嵌套树 JSON",
    localRuntime: "模型源",
    runtimeTitle: "浏览器本地推理配置",
    runtimeDesc: "模型权重经 SHA-256 校验并持久化缓存于 OPFS，所有试卷均在本地离线推理。",
    mirrorLabel: "权重下载源",
    backendLabel: "计算后端",
    backendAuto: "自动（优先 WebGPU）",
    samplesLabel: "样例：",
    sampleMath2Col: "双栏数学卷",
    sampleAsymmetric: "65/35 教辅",
    sampleComprehensive: "综合大题多问",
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
      "点击上方「开始切题」或切换内置样例，即可查看大题 → 主题 → 小问 → 附图的嵌套分割树与实时切图预览。",
    badgeSection: "大题",
    badgeMaterial: "材料",
    badgeQuestion: "主题",
    badgeSubQuestion: "小问",
    badgeFigure: "附图",
    badgeCrossCol: (n) => `跨栏 ${n}段`,
    badgeChildren: (n) => `${n} 小问`,
    badgeFigCount: (n) => `${n} 附图`,
    exportPng: "题图",
    exportFigPng: (idx) => `图${idx}`,
    copyCode: "复制",
    copied: "已复制",
    ossColTitle: "ExamSlice 开源版",
    proColTitle: "Spilt 商用高精度版",
    ossColTag: "Apache-2.0 · 纯浏览器本地",
    proColTag: "云端 API / 私有化 · 97.7% F1",
    footerNote: "ExamSlice · Local-First WebGPU Exam Splitting & Hierarchy Engine · Apache-2.0",
  },
  en: {
    brandTag: "v0.1 · Apache-2.0",
    navHome: "Overview",
    navPlayground: "Playground",
    navDocs: "Docs",
    navCompare: "Open Source vs Pro",
    webgpuReady: "WebGPU Ready",
    wasmReady: "WASM Ready",
    probingGpu: "Probing GPU...",
    heroBadge: "100% Client-Side WebGPU / WASM · Zero Backend · Zero Upload",
    heroTitle: "Exam Splitting & Multi-Level Nesting Engine for the Browser",
    heroSubtitle:
      "Purpose-built for visual question segmentation and hierarchy nesting (Section → Question → Sub-Question → Figure). Powered by a 3.35 MB Pure-2D Layout-Graph Transformer and Recursive XY-Cut supporting 2/3-col and 65/35 workbooks locally.",
    heroCtaPrimary: "Launch Playground",
    heroCtaDocs: "Read Docs",
    pillArch: "Pure-2D Layout-Graph NN",
    pillLayouts: "Section / Sub-Q / Figure Nesting",
    pillWeight: "3.35 MB FP16 Weights",
    openLocalFile: "Open Image / PDF",
    sliceCurrent: "Slice Page",
    slicing: "Slicing locally...",
    sliceAll: "Slice All",
    tabLive: "Visual Canvas",
    tabJson: "Hierarchy JSON",
    localRuntime: "Model",
    runtimeTitle: "Local Browser Runtime",
    runtimeDesc:
      "ONNX weights are SHA-256 verified and cached in local OPFS. Exam pages never leave your browser.",
    mirrorLabel: "Model Mirror",
    backendLabel: "Compute Backend",
    backendAuto: "Auto (WebGPU → WASM)",
    samplesLabel: "Samples:",
    sampleMath2Col: "2-Col Math",
    sampleAsymmetric: "65/35 Workbook",
    sampleComprehensive: "Multi-Part + Fig",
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

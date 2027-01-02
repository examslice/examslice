export type Locale = "zh" | "en";

export interface Copy {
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
  // Playground
  openLocalFile: string;
  sliceCurrent: string;
  slicing: string;
  cancel: string;
  sliceAll: string;
  tabLive: string;
  tabJson: string;
  localRuntime: string;
  runtimeTitle: string;
  runtimeDesc: string;
  mirrorLabel: string;
  firstDownloadHint: string;
  copyFailed: string;
  backendLabel: string;
  backendAuto: string;
  samplesLabel: string;
  sampleMath2Col: string;
  sampleThreeCol: string;
  sampleAsymmetric: string;
  sampleMixed: string;
  sampleComprehensive: string;
  layerSections: string;
  layerQuestions: string;
  layerSubQuestions: string;
  layerFigures: string;
  multiSelect: string;
  undo: string;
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
    navHome: "首页",
    navPlayground: "工作台",
    navDocs: "文档",
    navCompare: "开源 vs 商用",
    webgpuReady: "WebGPU",
    wasmReady: "CPU (WASM)",
    probingGpu: "检测中",
    heroBadge: "WebGPU + CPU (WASM) · 零上传",
    heroTitle: "浏览器本地试题分割与试卷切题引擎",
    heroSubtitle:
      "面向试卷拆录、自动切题与错题切图，输出大题 → 主题 → 小问 → 附图多级嵌套，适配双栏、A3 三栏与 65/35 教辅。",
    heroCtaPrimary: "打开工作台",
    heroCtaDocs: "开发文档",
    openLocalFile: "打开文件",
    sliceCurrent: "开始切题",
    slicing: "切题中...",
    cancel: "停止",
    sliceAll: "切全部页",
    tabLive: "画布",
    tabJson: "JSON",
    localRuntime: "引擎",
    runtimeTitle: "推理引擎",
    runtimeDesc: "权重经 SHA-256 校验，存储允许时缓存于本地 OPFS。",
    mirrorLabel: "权重下载源",
    firstDownloadHint: "首次下载约 145 MB 模型。存储允许时可缓存权重供后续使用。",
    copyFailed: "复制失败",
    backendLabel: "计算后端",
    backendAuto: "自动（WebGPU → CPU）",
    samplesLabel: "样例：",
    sampleMath2Col: "双栏数学",
    sampleThreeCol: "A3 三栏",
    sampleAsymmetric: "65/35 教辅",
    sampleMixed: "上单下双",
    sampleComprehensive: "多问附图",
    layerSections: "大题",
    layerQuestions: "主题与材料",
    layerSubQuestions: "小问",
    layerFigures: "附图",
    multiSelect: "多选",
    undo: "撤销",
    addBox: "加框",
    mergeSelected: "合并",
    deleteSelected: "删除",
    exportJson: "导出 JSON",
    editHint: "拖拽改框 · Shift 多选合并",
    dropPrompt: "拖放图片或 PDF",
    dropHint: "纯本地推理，零上传",
    dropActive: "松开打开",
    hierarchyTitle: "嵌套树",
    expandAll: "展开",
    collapseAll: "收起",
    showCrops: "切图",
    statSections: "大题",
    statQuestions: "主题",
    statSubQuestions: "小问",
    statFigures: "附图",
    emptyTreeTitle: "等待切题",
    emptyTreeHint: "点击「开始切题」查看嵌套结构。",
    badgeSection: "大题",
    badgeMaterial: "材料",
    badgeQuestion: "主题",
    badgeSubQuestion: "小问",
    badgeFigure: "附图",
    badgeCrossCol: (n) => `跨栏 ${n}段`,
    badgeChildren: (n) => `${n} 个子节点`,
    badgeFigCount: (n) => `${n} 附图`,
    exportPng: "题图",
    exportFigPng: (idx) => `图${idx}`,
    copyCode: "复制",
    copied: "已复制",
    ossColTitle: "ExamSlice 开源版",
    proColTitle: "Spilt 商用版",
    ossColTag: "Apache-2.0 · 浏览器本地",
    proColTag: "云端 / 私有化 · 97.7% F1",
    footerNote: "ExamSlice · Apache-2.0",
  },
  en: {
    navHome: "Overview",
    navPlayground: "Playground",
    navDocs: "Docs",
    navCompare: "Compare",
    webgpuReady: "WebGPU",
    wasmReady: "CPU (WASM)",
    probingGpu: "Probing",
    heroBadge: "WebGPU + CPU (WASM) · Zero Upload",
    heroTitle: "In-Browser Exam Splitting & Nesting Engine",
    heroSubtitle: "Section → Question → Sub-Question → Figure across 2-col, 3-col & 65/35 layouts.",
    heroCtaPrimary: "Playground",
    heroCtaDocs: "Docs",
    openLocalFile: "Open File",
    sliceCurrent: "Slice",
    slicing: "Slicing...",
    cancel: "Cancel",
    sliceAll: "Slice All",
    tabLive: "Canvas",
    tabJson: "JSON",
    localRuntime: "Engine",
    runtimeTitle: "Local Runtime",
    runtimeDesc: "SHA-256 verified weights are cached in OPFS when permitted.",
    mirrorLabel: "Model Mirror",
    firstDownloadHint:
      "The first download is about 145 MB. OPFS can cache the models for future visits when permitted.",
    copyFailed: "Copy failed",
    backendLabel: "Compute Backend",
    backendAuto: "Auto (WebGPU → CPU)",
    samplesLabel: "Samples:",
    sampleMath2Col: "2-Col Math",
    sampleThreeCol: "A3 3-Col",
    sampleAsymmetric: "65/35 Book",
    sampleMixed: "1+2 Mixed",
    sampleComprehensive: "Multi-Part",
    layerSections: "Sections",
    layerQuestions: "Questions & materials",
    layerSubQuestions: "Sub-Q",
    layerFigures: "Figures",
    multiSelect: "Multi-select",
    undo: "Undo",
    addBox: "Add",
    mergeSelected: "Merge",
    deleteSelected: "Delete",
    exportJson: "Export JSON",
    editHint: "Drag/resize · Shift+Click to merge",
    dropPrompt: "Drop an image or PDF",
    dropHint: "100% local, zero upload",
    dropActive: "Drop to open",
    hierarchyTitle: "Hierarchy",
    expandAll: "Expand",
    collapseAll: "Collapse",
    showCrops: "Crops",
    statSections: "Sec",
    statQuestions: "Q",
    statSubQuestions: "Sub",
    statFigures: "Fig",
    emptyTreeTitle: "Ready",
    emptyTreeHint: "Click Slice to extract the hierarchy.",
    badgeSection: "Section",
    badgeMaterial: "Material",
    badgeQuestion: "Question",
    badgeSubQuestion: "Sub-Q",
    badgeFigure: "Figure",
    badgeCrossCol: (n) => `${n}-seg`,
    badgeChildren: (n) => `${n} child${n === 1 ? "" : "ren"}`,
    badgeFigCount: (n) => `${n} fig`,
    exportPng: "PNG",
    exportFigPng: (idx) => `Fig ${idx}`,
    copyCode: "Copy",
    copied: "Copied",
    ossColTitle: "ExamSlice Open Source",
    proColTitle: "Spilt Commercial Pro",
    ossColTag: "Apache-2.0 · In-Browser",
    proColTag: "Cloud / On-Prem · 97.7% F1",
    footerNote: "ExamSlice · Apache-2.0",
  },
};

export function detectDefaultLocale(): Locale {
  if (typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("zh")) {
    return "zh";
  }
  return "en";
}

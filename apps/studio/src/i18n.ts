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
  sampleThreeCol: string;
  sampleAsymmetric: string;
  sampleMixed: string;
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
    wasmReady: "CPU (WASM) 就绪",
    probingGpu: "检测算力...",
    heroBadge: "WebGPU 加速 · 纯 CPU (WASM) 可用 · 零上传",
    heroTitle: "浏览器本地试卷切题与嵌套引擎",
    heroSubtitle:
      "支持 WebGPU 与纯 CPU (WASM) 离线推理，实现大题 → 主题 → 小问 → 附图多级分割。",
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
    runtimeTitle: "本地推理配置",
    runtimeDesc: "权重经 SHA-256 校验并缓存至本地 OPFS。",
    mirrorLabel: "权重下载源",
    backendLabel: "计算后端",
    backendAuto: "自动（WebGPU → CPU WASM）",
    samplesLabel: "样例：",
    sampleMath2Col: "双栏数学卷",
    sampleThreeCol: "A3 三栏卷",
    sampleAsymmetric: "65/35 教辅",
    sampleMixed: "上单下双卷",
    sampleComprehensive: "多问综合卷",
    layerSections: "大题分节",
    layerQuestions: "主试题",
    layerSubQuestions: "嵌套小问",
    layerFigures: "关联附图",
    addBox: "手动框",
    mergeSelected: "合并",
    deleteSelected: "删除",
    exportJson: "导出 JSON",
    editHint: "拖拽移动/缩放 · Shift 多选合并",
    dropPrompt: "拖放试卷图片或 PDF 到此处",
    dropHint: "本地离线处理，零上传",
    dropActive: "松开打开试卷",
    hierarchyTitle: "嵌套结构树",
    expandAll: "展开",
    collapseAll: "收起",
    showCrops: "切图预览",
    statSections: "大题",
    statQuestions: "主试题",
    statSubQuestions: "小问",
    statFigures: "附图",
    emptyTreeTitle: "等待切题",
    emptyTreeHint: "点击「开始切题」或切换样例查看嵌套结构。",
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
    wasmReady: "CPU (WASM) Ready",
    probingGpu: "Probing GPU...",
    heroBadge: "WebGPU Accelerated · Pure CPU (WASM) Ready · Zero Upload",
    heroTitle: "In-Browser Exam Splitting & Nesting Engine",
    heroSubtitle:
      "Runs on WebGPU or standard CPU (WASM) for Section → Question → Sub-Question → Figure splitting.",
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
    runtimeTitle: "Local Runtime",
    runtimeDesc: "SHA-256 verified weights cached in local OPFS.",
    mirrorLabel: "Model Mirror",
    backendLabel: "Compute Backend",
    backendAuto: "Auto (WebGPU → CPU WASM)",
    samplesLabel: "Samples:",
    sampleMath2Col: "2-Col Math",
    sampleThreeCol: "A3 3-Column",
    sampleAsymmetric: "65/35 Workbook",
    sampleMixed: "1+2 Mixed",
    sampleComprehensive: "Multi-Part + Fig",
    layerSections: "Sections",
    layerQuestions: "Questions",
    layerSubQuestions: "Sub-Q",
    layerFigures: "Figures",
    addBox: "Add Box",
    mergeSelected: "Merge",
    deleteSelected: "Delete",
    exportJson: "Export JSON",
    editHint: "Drag/resize · Shift+Click to merge",
    dropPrompt: "Drop an exam image or PDF here",
    dropHint: "Processed locally, zero upload",
    dropActive: "Drop to open",
    hierarchyTitle: "Hierarchy Tree",
    expandAll: "Expand",
    collapseAll: "Collapse",
    showCrops: "Crops",
    statSections: "Sections",
    statQuestions: "Questions",
    statSubQuestions: "Sub-Q",
    statFigures: "Figures",
    emptyTreeTitle: "Ready to slice",
    emptyTreeHint: "Click 'Slice Page' or pick a sample to inspect the nested tree.",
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

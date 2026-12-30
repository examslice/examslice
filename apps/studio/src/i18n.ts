export type Locale = "zh" | "en";

export interface Copy {
  brandTag: string;
  navDemo: string;
  navSdk: string;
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
  engineSettings: string;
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
  dropPrompt: string;
  dropHint: string;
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
  sdkSectionTitle: string;
  sdkSectionDesc: string;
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
    brandTag: "WebGPU · Apache-2.0",
    navDemo: "在线演示",
    navSdk: "SDK 集成",
    navEnterprise: "商用高精度版",
    webgpuReady: "WebGPU 硬件加速就绪",
    wasmReady: "WASM 本地沙箱就绪",
    probingGpu: "正在检测算力...",
    heroBadge: "100% 浏览器本地 WebGPU / WASM · 零后端 · 零上传",
    heroTitle: "试卷智能切题与嵌套结构引擎",
    heroSubtitle:
      "专注试题版面分割与多级嵌套（大题分节 → 主试题 → 嵌套小问 → 关联附图），基于纯 2D 版面图网络支持双栏、三栏、65/35 非对称教辅与跨栏续接，原卷全程不离开浏览器。",
    pillArch: "Pure-2D 版面图神经网络",
    pillLayouts: "大题 / 小问 / 附图多级嵌套",
    pillWeight: "3.35 MB FP16 端侧权重",
    openLocalFile: "打开本地试卷 / PDF",
    sliceCurrent: "开始切题",
    slicing: "本地推理中...",
    sliceAll: "切分全部页",
    tabLive: "切题与嵌套预览",
    tabJson: "嵌套树 JSON",
    tabCode: "集成代码",
    engineSettings: "引擎配置",
    samplesLabel: "内置样例（点击即切）：",
    sampleMath2Col: "双栏数学嵌套卷",
    sampleAsymmetric: "65/35 非对称教辅",
    sampleComprehensive: "综合大题多问附图",
    layerSections: "大题分节",
    layerQuestions: "主试题",
    layerSubQuestions: "嵌套小问",
    layerFigures: "关联附图",
    addBox: "+ 手动框",
    mergeSelected: "合并",
    deleteSelected: "删除",
    exportJson: "导出 JSON",
    dropPrompt: "拖放试卷图片（PNG / JPG / WebP）或整本 PDF 到此处",
    dropHint: "全部推理在浏览器 WebGPU / WASM 沙箱内离线完成，不会上传任何文件",
    hierarchyTitle: "分割嵌套结构树",
    expandAll: "展开全部",
    collapseAll: "收起子问",
    showCrops: "切图预览",
    statSections: "大题",
    statQuestions: "主试题",
    statSubQuestions: "小问",
    statFigures: "附图",
    emptyTreeTitle: "等待切分当前试卷页",
    emptyTreeHint: "点击上方「开始切题」或选择一个内置样例，即可查看大题 → 主题 → 小问 → 附图的嵌套分割树与切图预览。",
    badgeSection: "大题",
    badgeQuestion: "主题",
    badgeSubQuestion: "小问",
    badgeFigure: "附图",
    badgeCrossCol: (n) => `跨栏 ${n}段`,
    badgeChildren: (n) => `${n} 小问`,
    badgeFigCount: (n) => `${n} 附图`,
    exportPng: "导出题图",
    exportFigPng: (idx) => `图${idx} PNG`,
    copyCode: "复制代码",
    copied: "已复制",
    sdkSectionTitle: "三行代码集成到你的前端应用",
    sdkSectionDesc:
      "零后端依赖，直接通过 npm 引入。返回标准化的多级嵌套树（QuestionNode[]），含归一化坐标、跨栏多框与附图裁剪区域。",
    compareTitle: "开源前端版 vs. 商用高精度版（Spilt）",
    compareDesc:
      "ExamSlice 开源版聚焦纯浏览器本地切题与嵌套结构，零服务器成本即可嵌入教学工具；商用高精度版面向题库工厂、阅卷与教研机构，提供 VLM 级极致精度与私有化高并发集群。",
    ossColTitle: "ExamSlice 开源版",
    proColTitle: "Spilt 商用高精度版",
    ossColTag: "Apache-2.0 · 浏览器本地",
    proColTag: "云端 / 私有化 · 97%+ F1",
    footerNote: "ExamSlice · Local-First WebGPU Exam Splitting & Hierarchy Engine · Apache-2.0 License",
  },
  en: {
    brandTag: "WebGPU · Apache-2.0",
    navDemo: "Live Demo",
    navSdk: "SDK",
    navEnterprise: "Pro / Enterprise",
    webgpuReady: "WebGPU Ready",
    wasmReady: "WASM Sandbox Ready",
    probingGpu: "Probing GPU...",
    heroBadge: "100% Client-Side WebGPU / WASM · Zero Backend · Zero Upload",
    heroTitle: "Exam Question Splitting & Hierarchy Engine",
    heroSubtitle:
      "Built for visual question segmentation and multi-level nesting (Section → Question → Sub-Question → Figure). Powered by a Pure-2D Layout-Graph Transformer supporting 2/3-column, asymmetric 65/35 workbooks, and cross-column stitching locally in your browser.",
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
    engineSettings: "Engine",
    samplesLabel: "Built-in samples:",
    sampleMath2Col: "2-Col Nested Math",
    sampleAsymmetric: "65/35 Workbook",
    sampleComprehensive: "Multi-Part + Figures",
    layerSections: "Sections",
    layerQuestions: "Questions",
    layerSubQuestions: "Sub-Q",
    layerFigures: "Figures",
    addBox: "+ Box",
    mergeSelected: "Merge",
    deleteSelected: "Delete",
    exportJson: "Export JSON",
    dropPrompt: "Drop an exam image (PNG / JPG / WebP) or multi-page PDF here",
    dropHint: "Runs 100% offline in your browser WebGPU / WASM sandbox — zero server upload",
    hierarchyTitle: "Nesting Hierarchy Tree",
    expandAll: "Expand",
    collapseAll: "Collapse",
    showCrops: "Crop Previews",
    statSections: "Sections",
    statQuestions: "Questions",
    statSubQuestions: "Sub-Q",
    statFigures: "Figures",
    emptyTreeTitle: "Ready to split this page",
    emptyTreeHint:
      "Click 'Slice Page' above or pick a built-in sample to inspect the nested Section → Question → Sub-Question → Figure tree.",
    badgeSection: "Section",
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
    sdkSectionTitle: "Integrate in 3 lines of TypeScript",
    sdkSectionDesc:
      "Zero server setup. Install via npm and receive structured nested QuestionNode[] trees with normalized bboxes, cross-column segments, and linked figure crops.",
    compareTitle: "Open-Source Browser Engine vs. Commercial Pro (Spilt)",
    compareDesc:
      "ExamSlice OSS gives developers a zero-cost, privacy-first local splitter & nesting engine. Spilt Commercial adds VLM-grade 97%+ F1 accuracy, cross-page stitching, handwriting removal, and private high-throughput APIs.",
    ossColTitle: "ExamSlice Open Source",
    proColTitle: "Spilt Commercial Pro",
    ossColTag: "Apache-2.0 · In-Browser",
    proColTag: "Cloud / On-Prem · 97%+ F1",
    footerNote: "ExamSlice · Local-First WebGPU Exam Splitting & Hierarchy Engine · Apache-2.0 License",
  },
};

export function detectDefaultLocale(): Locale {
  if (typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("en")) {
    return "en";
  }
  return "zh";
}

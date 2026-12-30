import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  addManualQuestionNode,
  countQuestions,
  createExamSlicer,
  deleteQuestionNode,
  flattenNodes,
  mergeQuestionNodes,
  updateNodeBbox,
  type BBox,
  type ByokVlmConfig,
  type ModelMirror,
  type PageSliceResult,
  type QuestionNode,
  type SliceProgressEvent,
  type WebGpuCapability,
} from "examslice";
import { downloadBlob, exportQuestionCropPng } from "./cropUtils.js";
import { buildDemoSamplePage, type DemoSampleId } from "./demoSamples.js";
import { HierarchyTree } from "./HierarchyTree.js";
import { COPY, detectDefaultLocale, type Locale } from "./i18n.js";
import { renderPdfFileToPages, type RenderedPageAsset } from "./pdfRenderer.js";
import { StudioWorkerClient } from "./slicerWorkerClient.js";

type ModelSource = "local" | ModelMirror;
type EngineMode = "local" | "byok" | "pro";
type SandboxTab = "live" | "json" | "code";

interface PageSlot {
  asset: RenderedPageAsset;
  result: PageSliceResult | null;
  nodes: QuestionNode[];
}

interface HierarchyJsonNode {
  id: string;
  nodeType: QuestionNode["nodeType"];
  label: string;
  bboxes: BBox[];
  bboxesNorm: BBox[];
  figureBboxes: BBox[];
  children: HierarchyJsonNode[];
}

function normalizeBox(box: BBox, width: number, height: number): BBox {
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  return [
    Number((box[0] / w).toFixed(4)),
    Number((box[1] / h).toFixed(4)),
    Number((box[2] / w).toFixed(4)),
    Number((box[3] / h).toFixed(4)),
  ];
}

function toStructureOnlyJson(
  nodes: QuestionNode[],
  width: number,
  height: number,
): HierarchyJsonNode[] {
  return nodes.map((n) => ({
    id: n.id,
    nodeType: n.nodeType,
    label: n.label,
    bboxes: n.bboxes,
    bboxesNorm: n.bboxes.map((b) => normalizeBox(b, width, height)),
    figureBboxes: n.figureBboxes,
    children: toStructureOnlyJson(n.children, width, height),
  }));
}

async function decodeImageFile(file: File): Promise<RenderedPageAsset> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Failed to decode image file"));
  });

  const maxSide = 1800;
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.88);
  URL.revokeObjectURL(url);

  return {
    pageIndex: 0,
    label: file.name,
    previewUrl: jpegDataUrl,
    jpegDataUrl,
    imageData,
    width,
    height,
  };
}

const SDK_SNIPPET = `import { createExamSlicer } from "examslice";

// 1. Initialize client-side WebGPU / WASM engine (zero server upload)
const slicer = createExamSlicer({
  mirror: "modelscope", // or "huggingface"
  preferredBackend: "auto",
});

// 2. Slice any exam image or PDF page canvas into a nested hierarchy tree
const result = await slicer.slice(imageFileOrCanvas);

// 3. Traverse Section -> Question -> Sub-Question -> Figure nesting
for (const node of result.nodes) {
  console.log(node.nodeType, node.label, {
    segments: node.bboxes,        // multi-segment bboxes for cross-column questions
    figures: node.figureBboxes,   // linked geometry / chart figure crops
    children: node.children,      // nested sub-questions (1), (2), (3)...
  });
}`;

const COMPARE_ROWS: ReadonlyArray<{
  featureZh: string;
  featureEn: string;
  ossZh: string;
  ossEn: string;
  proZh: string;
  proEn: string;
}> = [
  {
    featureZh: "运行架构与数据隐私",
    featureEn: "Runtime & Privacy",
    ossZh: "100% 浏览器 WebGPU / WASM，原卷零上传",
    ossEn: "100% In-Browser WebGPU / WASM, zero upload",
    proZh: "云端 API / 私有化 GPU 集群部署",
    proEn: "Cloud API / Air-gapped On-Prem GPU cluster",
  },
  {
    featureZh: "切题与多级嵌套结构",
    featureEn: "Splitting & Nesting Hierarchy",
    ossZh: "大题 → 主题 → 小问 → 附图（Pure-2D 图网络）",
    ossEn: "Section → Question → Sub-Q → Figure (Pure-2D NN)",
    proZh: "多级嵌套 + 复杂跨页续接 + 材料共享引用",
    proEn: "Deep nesting + Cross-page stitch + Shared materials",
  },
  {
    featureZh: "多栏与异形版面适应",
    featureEn: "Multi-Column & Irregular Layouts",
    ossZh: "双栏、三栏、65/35 非对称教辅（Recursive XY-Cut）",
    ossEn: "2/3-column & 65/35 workbooks (Recursive XY-Cut)",
    proZh: "并行 K 栏 VLM + 异形整页强模型复核兜底",
    proEn: "Parallel K-col VLM + Full-page Refiner fallback",
  },
  {
    featureZh: "复杂真卷切题精度（F1@50）",
    featureEn: "Complex Exam F1@50",
    ossZh: "~88%（含浏览器内拖拽/合并人工精修）",
    ossEn: "~88% (+ interactive browser box editing)",
    proZh: "97%+（商业级 VLM 归属 + 规则护栏）",
    proEn: "97%+ (Commercial VLM attribution + guardrails)",
  },
  {
    featureZh: "进阶能力（去手写 / 公式 / 题库）",
    featureEn: "Advanced (Handwriting / LaTeX / Bank)",
    ossZh: "聚焦纯视觉切题与嵌套裁剪（Apache-2.0）",
    ossEn: "Focused on visual splitting & cropping (Apache-2.0)",
    proZh: "手写去痕、LaTeX 结构化、自动配答案、批阅闭环",
    proEn: "Handwriting erase, LaTeX, answer matching, grading",
  },
];

export function App() {
  const probeSlicer = useMemo(() => createExamSlicer(), []);
  const workerRef = useRef<StudioWorkerClient | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [locale, setLocale] = useState<Locale>(() => detectDefaultLocale());
  const copy = COPY[locale];

  const [capability, setCapability] = useState<WebGpuCapability | null>(null);
  const [sandboxTab, setSandboxTab] = useState<SandboxTab>("live");
  const [showEngineDrawer, setShowEngineDrawer] = useState<boolean>(false);

  const [modelSource, setModelSource] = useState<ModelSource>("local");
  const [engineMode, setEngineMode] = useState<EngineMode>("local");
  const [byokBaseUrl, setByokBaseUrl] = useState<string>("http://127.0.0.1:11434/v1");
  const [byokModel, setByokModel] = useState<string>("qwen2.5vl");
  const [byokApiKey, setByokApiKey] = useState<string>("");
  const [proEndpoint, setProEndpoint] = useState<string>("https://api.examslice.dev");
  const [proApiKey, setProApiKey] = useState<string>("");

  // Splitting & Nesting visibility layers
  const [showSections, setShowSections] = useState<boolean>(true);
  const [showQuestions, setShowQuestions] = useState<boolean>(true);
  const [showSubBoxes, setShowSubBoxes] = useState<boolean>(true);
  const [showFigures, setShowFigures] = useState<boolean>(true);
  const [showCrops, setShowCrops] = useState<boolean>(true);

  const [activeSample, setActiveSample] = useState<DemoSampleId | null>(null);
  const [docName, setDocName] = useState<string>("");
  const [pages, setPages] = useState<PageSlot[]>([]);
  const [activePageIdx, setActivePageIdx] = useState<number>(0);

  const [running, setRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<SliceProgressEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  const [dragState, setDragState] = useState<{
    nodeId: string;
    boxIndex: number;
    mode: "move" | "se";
    startX: number;
    startY: number;
    origBox: BBox;
  } | null>(null);

  const activeSlot = pages[activePageIdx] ?? null;

  useEffect(() => {
    let active = true;
    void probeSlicer.probeCapability().then((cap) => {
      if (active) setCapability(cap);
    });
    return () => {
      active = false;
      workerRef.current?.dispose();
    };
  }, [probeSlicer]);

  const updateActiveNodes = (updater: (prev: QuestionNode[]) => QuestionNode[]) => {
    setPages((prevPages) =>
      prevPages.map((slot, idx) =>
        idx === activePageIdx ? { ...slot, nodes: updater(slot.nodes) } : slot,
      ),
    );
  };

  const runSliceOnSlots = async (targetSlots: PageSlot[], indices: number[]) => {
    if (indices.length === 0) return;
    setRunning(true);
    setErrorMsg(null);
    setSandboxTab("live");

    try {
      if (!workerRef.current) {
        workerRef.current = new StudioWorkerClient();
      }
      const client = workerRef.current;

      const vlmCfg: ByokVlmConfig | undefined =
        engineMode === "byok" && byokBaseUrl.trim() && byokModel.trim()
          ? {
              baseUrl: byokBaseUrl.trim(),
              model: byokModel.trim(),
              apiKey: byokApiKey.trim() || undefined,
            }
          : undefined;

      await client.init(
        {
          mode: engineMode === "pro" ? "pro" : "local",
          pro:
            engineMode === "pro"
              ? { endpointUrl: proEndpoint.trim(), apiKey: proApiKey.trim() }
              : undefined,
          modelBaseUrl: modelSource === "local" ? "/models" : undefined,
          mirror: modelSource === "local" ? "huggingface" : modelSource,
          preferredBackend: "auto",
          verifySha256: true,
          vlm: vlmCfg,
        },
        (ev) => setProgress(ev),
      );

      for (let i = 0; i < indices.length; i += 1) {
        const pageIdx = indices[i];
        if (pageIdx === undefined) continue;
        const slot = targetSlots[pageIdx];
        if (!slot) continue;

        const prefix = indices.length > 1 ? `[${pageIdx + 1}/${targetSlots.length}] ` : "";
        const res = await client.sliceImageData(
          slot.asset.imageData,
          {
            // Structural numbering cues stay internal; UI stays purely focused on splitting & nesting
            enableOcr: true,
            enableAntiMergeSplit: true,
            enableNeuralGrouper: true,
            imageDataUrl: slot.asset.jpegDataUrl,
            vlm: vlmCfg,
          },
          (ev) => setProgress({ ...ev, message: `${prefix}${ev.message}` }),
        );

        setPages((prev) =>
          prev.map((item, idx) =>
            idx === pageIdx ? { ...item, result: res, nodes: res.nodes } : item,
          ),
        );
        setActivePageIdx(pageIdx);
      }
      setSelectedIds([]);
      setCollapsedIds(new Set());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const loadSample = (sampleId: DemoSampleId, autoSlice = true) => {
    if (running) return;
    setErrorMsg(null);
    setSelectedIds([]);
    setCollapsedIds(new Set());
    setActiveSample(sampleId);
    const { docName: name, asset } = buildDemoSamplePage(sampleId);
    const nextSlots: PageSlot[] = [{ asset, result: null, nodes: [] }];
    setDocName(name);
    setPages(nextSlots);
    setActivePageIdx(0);
    if (autoSlice) {
      void runSliceOnSlots(nextSlots, [0]);
    }
  };

  // Preload first built-in sample canvas on initial mount (zero blank screen, oxpage feel)
  useEffect(() => {
    const { docName: name, asset } = buildDemoSamplePage("math-2col");
    setActiveSample("math-2col");
    setDocName(name);
    setPages([{ asset, result: null, nodes: [] }]);
    setActivePageIdx(0);
  }, []);

  const loadSelectedFile = async (file: File) => {
    if (running) return;
    try {
      setErrorMsg(null);
      setSelectedIds([]);
      setCollapsedIds(new Set());
      setActiveSample(null);
      setDocName(file.name);
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (isPdf) {
        setRunning(true);
        setProgress({ stage: "load_models", message: `Rendering PDF pages (${file.name})...` });
        const rendered = await renderPdfFileToPages(file);
        const nextSlots = rendered.map((asset) => ({ asset, result: null, nodes: [] }));
        setPages(nextSlots);
        setActivePageIdx(0);
        setRunning(false);
        setProgress(null);
      } else {
        const asset = await decodeImageFile(file);
        const nextSlots: PageSlot[] = [{ asset, result: null, nodes: [] }];
        setPages(nextSlots);
        setActivePageIdx(0);
        void runSliceOnSlots(nextSlots, [0]);
      }
    } catch (err) {
      setRunning(false);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void loadSelectedFile(file);
    event.target.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void loadSelectedFile(file);
  };

  const handleBoxMouseDown = (
    event: ReactMouseEvent,
    node: QuestionNode,
    boxIndex: number,
    mode: "move" | "se",
  ) => {
    event.stopPropagation();
    const box = node.bboxes[boxIndex];
    if (!box) return;
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      setSelectedIds((prev) =>
        prev.includes(node.id) ? prev.filter((id) => id !== node.id) : [...prev, node.id],
      );
    } else {
      setSelectedIds([node.id]);
    }
    setDragState({
      nodeId: node.id,
      boxIndex,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      origBox: box,
    });
  };

  const handleOverlayMouseMove = (event: ReactMouseEvent) => {
    if (!dragState || !overlayRef.current || !activeSlot) return;
    const rect = overlayRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = ((event.clientX - dragState.startX) / rect.width) * activeSlot.asset.width;
    const dy = ((event.clientY - dragState.startY) / rect.height) * activeSlot.asset.height;
    const [x1, y1, x2, y2] = dragState.origBox;

    const nextBox: BBox =
      dragState.mode === "move"
        ? [x1 + dx, y1 + dy, x2 + dx, y2 + dy]
        : [x1, y1, Math.max(x1 + 24, x2 + dx), Math.max(y1 + 24, y2 + dy)];

    updateActiveNodes((prev) =>
      updateNodeBbox(
        prev,
        dragState.nodeId,
        nextBox,
        activeSlot.asset.width,
        activeSlot.asset.height,
        dragState.boxIndex,
      ),
    );
  };

  const handleOverlayMouseUp = () => {
    if (dragState) setDragState(null);
  };

  const handleMergeSelected = () => {
    if (selectedIds.length < 2) return;
    updateActiveNodes((prev) => mergeQuestionNodes(prev, selectedIds));
    setSelectedIds([]);
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    updateActiveNodes((prev) => {
      let next = prev;
      for (const id of selectedIds) {
        next = deleteQuestionNode(next, id);
      }
      return next;
    });
    setSelectedIds([]);
  };

  const handleAddManualBox = () => {
    if (!activeSlot) return;
    const box: BBox = [
      activeSlot.asset.width * 0.1,
      activeSlot.asset.height * 0.1,
      activeSlot.asset.width * 0.55,
      activeSlot.asset.height * 0.28,
    ];
    updateActiveNodes((prev) =>
      addManualQuestionNode(prev, box, activeSlot.asset.width, activeSlot.asset.height),
    );
  };

  const handleExportJson = () => {
    if (pages.length === 0) return;
    const baseName = (docName || "exam").replace(/\.[^.]+$/, "");
    if (pages.length === 1 && activeSlot) {
      const payload = {
        schemaVersion: "0.2.0",
        width: activeSlot.asset.width,
        height: activeSlot.asset.height,
        backendUsed: activeSlot.result?.backendUsed ?? "webgpu",
        nodes: toStructureOnlyJson(
          activeSlot.nodes,
          activeSlot.asset.width,
          activeSlot.asset.height,
        ),
      };
      downloadBlob(
        new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
        `${baseName}.examslice.json`,
      );
      return;
    }
    const multiPayload = {
      schemaVersion: "0.2.0",
      documentName: docName,
      pageCount: pages.length,
      pages: pages.map((slot) => ({
        pageIndex: slot.asset.pageIndex,
        width: slot.asset.width,
        height: slot.asset.height,
        nodes: toStructureOnlyJson(slot.nodes, slot.asset.width, slot.asset.height),
      })),
    };
    downloadBlob(
      new Blob([JSON.stringify(multiPayload, null, 2)], { type: "application/json" }),
      `${baseName}.multipage.examslice.json`,
    );
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(SDK_SNIPPET);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard unavailable in insecure context
    }
  };

  const activeNodes = activeSlot?.nodes ?? [];
  const activeResult = activeSlot?.result ?? null;
  const flatActiveNodes = useMemo(() => flattenNodes(activeNodes), [activeNodes]);

  const stats = useMemo(() => {
    let sections = 0;
    let questions = 0;
    let subQuestions = 0;
    let figures = 0;
    for (const node of flatActiveNodes) {
      if (node.nodeType === "section") sections += 1;
      else if (node.nodeType === "sub_question") subQuestions += 1;
      else questions += 1;
      if (node.nodeType !== "sub_question") {
        figures += node.figureBboxes.length;
      }
    }
    return { sections, questions, subQuestions, figures };
  }, [flatActiveNodes]);

  const totalLatencyMs = useMemo(() => {
    if (!activeResult) return null;
    const sum = activeResult.stageTimings.reduce((acc, item) => acc + item.durationMs, 0);
    return Math.round(sum);
  }, [activeResult]);

  const structureJsonString = useMemo(
    () =>
      JSON.stringify(
        {
          schemaVersion: "0.2.0",
          document: docName,
          page: activePageIdx + 1,
          width: activeSlot?.asset.width ?? 0,
          height: activeSlot?.asset.height ?? 0,
          nodes: toStructureOnlyJson(
            activeNodes,
            activeSlot?.asset.width ?? 1,
            activeSlot?.asset.height ?? 1,
          ),
        },
        null,
        2,
      ),
    [activeNodes, activePageIdx, activeSlot, docName],
  );

  const collapsibleNodeIds = useMemo(
    () => flatActiveNodes.filter((n) => n.children.length > 0).map((n) => n.id),
    [flatActiveNodes],
  );

  return (
    <div className="ox-app">
      {/* Sticky Minimal Navbar (oxpage style) */}
      <header className="ox-nav">
        <div className="ox-container ox-nav-inner">
          <div className="ox-brand-group">
            <a className="ox-brand" href="#demo">
              <span className="ox-logo" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                  <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="#274fee" />
                  <path
                    d="M7 7.5H17M7 12H12.5M7 16.5H14.5M15 11.5L17.5 14L15 16.5"
                    stroke="#ffffff"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <span className="ox-brand-name">ExamSlice</span>
              <span className="ox-brand-tag">{copy.brandTag}</span>
            </a>
            <nav className="ox-nav-links" aria-label="Primary">
              <a href="#demo">{copy.navDemo}</a>
              <a href="#sdk">{copy.navSdk}</a>
              <a href="#enterprise">{copy.navEnterprise}</a>
            </nav>
          </div>

          <div className="ox-nav-actions">
            <span
              className={`ox-status-pill ${
                capability?.webgpuSupported ? "ox-status-ok" : "ox-status-warn"
              }`}
              title={capability?.adapterName ?? ""}
            >
              <span className="ox-status-dot" />
              {capability
                ? capability.webgpuSupported
                  ? copy.webgpuReady
                  : copy.wasmReady
                : copy.probingGpu}
            </span>
            <button
              type="button"
              className="ox-btn-ghost ox-btn-sm"
              onClick={() => setLocale((prev) => (prev === "zh" ? "en" : "zh"))}
            >
              {locale === "zh" ? "EN" : "中文"}
            </button>
            <a
              className="ox-btn-ghost ox-btn-sm"
              href="https://github.com/examslice/examslice"
              target="_blank"
              rel="noreferrer"
            >
              GitHub
            </a>
          </div>
        </div>
      </header>

      {/* Compact Hero */}
      <section className="ox-hero">
        <div className="ox-container ox-hero-inner">
          <span className="ox-eyebrow">{copy.heroBadge}</span>
          <h1 className="ox-hero-title">{copy.heroTitle}</h1>
          <p className="ox-hero-sub">{copy.heroSubtitle}</p>
          <div className="ox-hero-pills">
            <span>{copy.pillArch}</span>
            <span>{copy.pillLayouts}</span>
            <span>{copy.pillWeight}</span>
          </div>
        </div>
      </section>

      {/* Main Interactive Splitting & Nesting Sandbox */}
      <main id="demo" className="ox-container ox-main">
        {/* Sample Strip + Local File Trigger (oxpage-style instant template switcher) */}
        <div className="ox-sample-bar">
          <div className="ox-sample-group">
            <span className="ox-sample-label">{copy.samplesLabel}</span>
            {(
              [
                ["math-2col", copy.sampleMath2Col],
                ["asymmetric-65-35", copy.sampleAsymmetric],
                ["comprehensive-nested", copy.sampleComprehensive],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                disabled={running}
                className={`ox-sample-chip ${activeSample === id ? "ox-sample-chip-active" : ""}`}
                onClick={() => loadSample(id, true)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="ox-sample-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf,.pdf"
              hidden
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="ox-btn-secondary ox-btn-sm"
              disabled={running}
              onClick={() => fileInputRef.current?.click()}
            >
              {copy.openLocalFile}
            </button>
          </div>
        </div>

        {/* Bordered Sandbox Window */}
        <section
          className={`ox-sandbox ${isDraggingFile ? "ox-sandbox-dragging" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDrop}
        >
          {/* Sandbox Top Header Bar */}
          <div className="ox-sandbox-bar">
            <div className="ox-segmented">
              <button
                type="button"
                className={sandboxTab === "live" ? "active" : ""}
                onClick={() => setSandboxTab("live")}
              >
                {copy.tabLive}
              </button>
              <button
                type="button"
                className={sandboxTab === "json" ? "active" : ""}
                onClick={() => setSandboxTab("json")}
              >
                {copy.tabJson}
              </button>
              <button
                type="button"
                className={sandboxTab === "code" ? "active" : ""}
                onClick={() => setSandboxTab("code")}
              >
                {copy.tabCode}
              </button>
            </div>

            <div className="ox-sandbox-center">
              {activeSlot ? (
                <span className="ox-file-meta">
                  {docName} · {activeSlot.asset.width}×{activeSlot.asset.height}
                </span>
              ) : null}
              {pages.length > 1 ? (
                <div className="ox-pager">
                  <button
                    type="button"
                    className="ox-btn-ghost ox-btn-xs"
                    disabled={activePageIdx <= 0}
                    onClick={() => {
                      setActivePageIdx((p) => Math.max(0, p - 1));
                      setSelectedIds([]);
                    }}
                  >
                    ‹
                  </button>
                  <select
                    className="ox-select-inline"
                    value={activePageIdx}
                    onChange={(e) => {
                      setActivePageIdx(Number(e.target.value));
                      setSelectedIds([]);
                    }}
                  >
                    {pages.map((slot, idx) => (
                      <option key={slot.asset.pageIndex} value={idx}>
                        {slot.asset.label}
                        {slot.result ? ` (${countQuestions(slot.nodes)} Q)` : ""}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="ox-btn-ghost ox-btn-xs"
                    disabled={activePageIdx >= pages.length - 1}
                    onClick={() => {
                      setActivePageIdx((p) => Math.min(pages.length - 1, p + 1));
                      setSelectedIds([]);
                    }}
                  >
                    ›
                  </button>
                </div>
              ) : null}
            </div>

            <div className="ox-sandbox-cta">
              <button
                type="button"
                className={`ox-btn-ghost ox-btn-sm ${showEngineDrawer ? "ox-btn-active" : ""}`}
                onClick={() => setShowEngineDrawer((prev) => !prev)}
              >
                {copy.engineSettings}
              </button>
              {pages.length > 1 ? (
                <button
                  type="button"
                  className="ox-btn-secondary ox-btn-sm"
                  disabled={running}
                  onClick={() =>
                    void runSliceOnSlots(
                      pages,
                      pages.map((_, idx) => idx),
                    )
                  }
                >
                  {copy.sliceAll} ({pages.length})
                </button>
              ) : null}
              <button
                type="button"
                className="ox-btn-primary ox-btn-sm"
                disabled={!activeSlot || running}
                onClick={() => void runSliceOnSlots(pages, [activePageIdx])}
              >
                {running ? copy.slicing : copy.sliceCurrent}
              </button>
            </div>
          </div>

          {/* Optional Advanced Engine Drawer (cleanly hidden by default) */}
          {showEngineDrawer ? (
            <div className="ox-engine-drawer">
              <div className="ox-drawer-row">
                <div className="ox-drawer-group">
                  <span className="ox-drawer-label">Model Mirror</span>
                  <select
                    className="ox-select"
                    value={modelSource}
                    onChange={(e) => setModelSource(e.target.value as ModelSource)}
                  >
                    <option value="local">Local Dev (/models)</option>
                    <option value="huggingface">Hugging Face</option>
                    <option value="modelscope">ModelScope (CN)</option>
                  </select>
                </div>
                <div className="ox-drawer-group">
                  <span className="ox-drawer-label">Mode</span>
                  <div className="ox-segmented ox-segmented-sm">
                    <button
                      type="button"
                      className={engineMode === "local" ? "active" : ""}
                      onClick={() => setEngineMode("local")}
                    >
                      Local WebGPU
                    </button>
                    <button
                      type="button"
                      className={engineMode === "byok" ? "active" : ""}
                      onClick={() => setEngineMode("byok")}
                    >
                      BYOK VLM
                    </button>
                    <button
                      type="button"
                      className={engineMode === "pro" ? "active" : ""}
                      onClick={() => setEngineMode("pro")}
                    >
                      Pro Cloud
                    </button>
                  </div>
                </div>
              </div>

              {engineMode === "byok" ? (
                <div className="ox-drawer-fields">
                  <label>
                    <span>OpenAI-Compatible Base URL</span>
                    <input
                      className="ox-input"
                      value={byokBaseUrl}
                      onChange={(e) => setByokBaseUrl(e.target.value)}
                      placeholder="http://127.0.0.1:11434/v1"
                    />
                  </label>
                  <label>
                    <span>Model</span>
                    <input
                      className="ox-input"
                      value={byokModel}
                      onChange={(e) => setByokModel(e.target.value)}
                      placeholder="qwen2.5vl"
                    />
                  </label>
                  <label>
                    <span>API Key</span>
                    <input
                      className="ox-input"
                      type="password"
                      value={byokApiKey}
                      onChange={(e) => setByokApiKey(e.target.value)}
                      placeholder="sk-..."
                    />
                  </label>
                </div>
              ) : null}

              {engineMode === "pro" ? (
                <div className="ox-drawer-fields">
                  <label>
                    <span>Pro Cloud Endpoint</span>
                    <input
                      className="ox-input"
                      value={proEndpoint}
                      onChange={(e) => setProEndpoint(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Pro API Key</span>
                    <input
                      className="ox-input"
                      type="password"
                      value={proApiKey}
                      onChange={(e) => setProApiKey(e.target.value)}
                      placeholder="pk_live_..."
                    />
                  </label>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Progress & Error Banners */}
          {progress && running ? (
            <div className="ox-progress-bar">
              <div className="ox-progress-text">
                <span className="ox-spinner" />
                <span>{progress.message}</span>
              </div>
              {typeof progress.progress === "number" ? (
                <div className="ox-progress-track">
                  <div
                    className="ox-progress-fill"
                    style={{ width: `${Math.round(progress.progress * 100)}%` }}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {errorMsg ? <div className="ox-error-bar">{errorMsg}</div> : null}

          {/* TAB 1: LIVE SPLITTING & NESTING WORKSPACE */}
          {sandboxTab === "live" ? (
            <>
              {/* Splitting & Nesting Layer Sub-Toolbar */}
              <div className="ox-subbar">
                <div className="ox-layer-toggles">
                  <label className="ox-toggle ox-toggle-violet">
                    <input
                      type="checkbox"
                      checked={showSections}
                      onChange={(e) => setShowSections(e.target.checked)}
                    />
                    <span className="ox-swatch" />
                    {copy.layerSections}
                  </label>
                  <label className="ox-toggle ox-toggle-blue">
                    <input
                      type="checkbox"
                      checked={showQuestions}
                      onChange={(e) => setShowQuestions(e.target.checked)}
                    />
                    <span className="ox-swatch" />
                    {copy.layerQuestions}
                  </label>
                  <label className="ox-toggle ox-toggle-teal">
                    <input
                      type="checkbox"
                      checked={showSubBoxes}
                      onChange={(e) => setShowSubBoxes(e.target.checked)}
                    />
                    <span className="ox-swatch" />
                    {copy.layerSubQuestions}
                  </label>
                  <label className="ox-toggle ox-toggle-rose">
                    <input
                      type="checkbox"
                      checked={showFigures}
                      onChange={(e) => setShowFigures(e.target.checked)}
                    />
                    <span className="ox-swatch" />
                    {copy.layerFigures}
                  </label>
                </div>

                <div className="ox-edit-tools">
                  <button
                    type="button"
                    className="ox-btn-ghost ox-btn-xs"
                    disabled={!activeSlot}
                    onClick={handleAddManualBox}
                  >
                    {copy.addBox}
                  </button>
                  <button
                    type="button"
                    className="ox-btn-ghost ox-btn-xs"
                    disabled={selectedIds.length < 2}
                    onClick={handleMergeSelected}
                  >
                    {copy.mergeSelected} ({selectedIds.length})
                  </button>
                  <button
                    type="button"
                    className="ox-btn-ghost ox-btn-xs ox-btn-danger-text"
                    disabled={selectedIds.length === 0}
                    onClick={handleDeleteSelected}
                  >
                    {copy.deleteSelected}
                  </button>
                  <button
                    type="button"
                    className="ox-btn-ghost ox-btn-xs"
                    disabled={activeNodes.length === 0}
                    onClick={handleExportJson}
                  >
                    {copy.exportJson}
                  </button>
                </div>
              </div>

              <div className="ox-workspace-grid">
                {/* Left: Interactive Splitting Canvas */}
                <div className="ox-canvas-pane">
                  {activeSlot ? (
                    <div
                      ref={overlayRef}
                      className="ox-paper-stage"
                      onMouseMove={handleOverlayMouseMove}
                      onMouseUp={handleOverlayMouseUp}
                      onMouseLeave={handleOverlayMouseUp}
                      onClick={() => setSelectedIds([])}
                    >
                      <img
                        className="ox-paper-img"
                        src={activeSlot.asset.previewUrl}
                        alt={docName}
                        draggable={false}
                      />

                      {flatActiveNodes.map((node) => {
                        if (node.nodeType === "section" && !showSections) return null;
                        if (node.nodeType === "question" && !showQuestions) return null;
                        if (node.nodeType === "sub_question" && !showSubBoxes) return null;

                        const selected = selectedIds.includes(node.id);
                        const hovered = hoveredId === node.id;
                        return node.bboxes.map((box, bIdx) => {
                          const left = `${(box[0] / activeSlot.asset.width) * 100}%`;
                          const top = `${(box[1] / activeSlot.asset.height) * 100}%`;
                          const width = `${((box[2] - box[0]) / activeSlot.asset.width) * 100}%`;
                          const height = `${((box[3] - box[1]) / activeSlot.asset.height) * 100}%`;
                          const tag =
                            node.bboxes.length > 1
                              ? `${node.label} (${bIdx + 1}/${node.bboxes.length})`
                              : node.label;
                          return (
                            <div
                              key={`${node.id}_${bIdx}`}
                              className={[
                                "ox-box",
                                `ox-box-${node.nodeType}`,
                                selected ? "ox-box-selected" : "",
                                hovered ? "ox-box-hovered" : "",
                              ]
                                .filter(Boolean)
                                .join(" ")}
                              style={{ left, top, width, height }}
                              onMouseEnter={() => setHoveredId(node.id)}
                              onMouseLeave={() => setHoveredId(null)}
                              onMouseDown={(e) => handleBoxMouseDown(e, node, bIdx, "move")}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span className="ox-box-tag">{tag}</span>
                              <span
                                className="ox-box-handle"
                                onMouseDown={(e) => handleBoxMouseDown(e, node, bIdx, "se")}
                              />
                            </div>
                          );
                        });
                      })}

                      {showFigures
                        ? flatActiveNodes
                            .filter((node) => node.nodeType !== "sub_question")
                            .flatMap((node) =>
                              node.figureBboxes.map((figBox, fIdx) => {
                                const left = `${(figBox[0] / activeSlot.asset.width) * 100}%`;
                                const top = `${(figBox[1] / activeSlot.asset.height) * 100}%`;
                                const width = `${((figBox[2] - figBox[0]) / activeSlot.asset.width) * 100}%`;
                                const height = `${((figBox[3] - figBox[1]) / activeSlot.asset.height) * 100}%`;
                                return (
                                  <div
                                    key={`${node.id}_fig_${fIdx}`}
                                    className={`ox-box-figure ${
                                      hoveredId === node.id ? "ox-box-figure-hi" : ""
                                    }`}
                                    style={{ left, top, width, height }}
                                  >
                                    <button
                                      type="button"
                                      className="ox-box-figure-tag"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void exportQuestionCropPng(
                                          activeSlot.asset.imageData,
                                          [figBox],
                                          `p${activeSlot.asset.pageIndex + 1}_${node.id}_fig${fIdx + 1}.png`,
                                        );
                                      }}
                                    >
                                      {node.label}·{copy.badgeFigure}
                                      {fIdx + 1}
                                    </button>
                                  </div>
                                );
                              }),
                            )
                        : null}
                    </div>
                  ) : (
                    <div
                      className="ox-drop-empty"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <strong>{copy.dropPrompt}</strong>
                      <span>{copy.dropHint}</span>
                    </div>
                  )}
                </div>

                {/* Right: Visual Splitting & Nesting Hierarchy Inspector (No OCR dump) */}
                <aside className="ox-tree-pane">
                  <div className="ox-tree-header">
                    <div>
                      <h2>{copy.hierarchyTitle}</h2>
                      {activeResult ? (
                        <span className="ox-tree-meta">
                          {activeResult.backendUsed.toUpperCase()}
                          {totalLatencyMs !== null ? ` · ${totalLatencyMs} ms` : ""}
                        </span>
                      ) : null}
                    </div>
                    <div className="ox-tree-controls">
                      <label className="ox-mini-check">
                        <input
                          type="checkbox"
                          checked={showCrops}
                          onChange={(e) => setShowCrops(e.target.checked)}
                        />
                        {copy.showCrops}
                      </label>
                      {collapsibleNodeIds.length > 0 ? (
                        <button
                          type="button"
                          className="ox-btn-ghost ox-btn-xs"
                          onClick={() =>
                            setCollapsedIds((prev) =>
                              prev.size > 0 ? new Set() : new Set(collapsibleNodeIds),
                            )
                          }
                        >
                          {collapsedIds.size > 0 ? copy.expandAll : copy.collapseAll}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {/* Nesting Summary Strip */}
                  <div className="ox-stat-grid">
                    <div className="ox-stat-cell">
                      <strong>{stats.sections}</strong>
                      <span>{copy.statSections}</span>
                    </div>
                    <div className="ox-stat-cell">
                      <strong>{stats.questions}</strong>
                      <span>{copy.statQuestions}</span>
                    </div>
                    <div className="ox-stat-cell">
                      <strong>{stats.subQuestions}</strong>
                      <span>{copy.statSubQuestions}</span>
                    </div>
                    <div className="ox-stat-cell">
                      <strong>{stats.figures}</strong>
                      <span>{copy.statFigures}</span>
                    </div>
                  </div>

                  <div className="ox-tree-scroll">
                    {activeNodes.length > 0 ? (
                      <HierarchyTree
                        nodes={activeNodes}
                        imageData={activeSlot?.asset.imageData ?? null}
                        pageIndex={activeSlot?.asset.pageIndex ?? 0}
                        selectedIds={selectedIds}
                        hoveredId={hoveredId}
                        collapsedIds={collapsedIds}
                        showCrops={showCrops}
                        copy={copy}
                        onSelect={(id, multi) => {
                          if (multi) {
                            setSelectedIds((prev) =>
                              prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                            );
                          } else {
                            setSelectedIds([id]);
                          }
                        }}
                        onHover={setHoveredId}
                        onToggleCollapse={(id) => {
                          setCollapsedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(id)) next.delete(id);
                            else next.add(id);
                            return next;
                          });
                        }}
                      />
                    ) : (
                      <div className="ox-tree-empty">
                        <div className="ox-tree-empty-icon" aria-hidden="true">
                          ⊞
                        </div>
                        <strong>{copy.emptyTreeTitle}</strong>
                        <p>{copy.emptyTreeHint}</p>
                        {activeSlot ? (
                          <button
                            type="button"
                            className="ox-btn-primary ox-btn-sm"
                            disabled={running}
                            onClick={() => void runSliceOnSlots(pages, [activePageIdx])}
                          >
                            {running ? copy.slicing : copy.sliceCurrent}
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                </aside>
              </div>
            </>
          ) : null}

          {/* TAB 2: NESTED HIERARCHY JSON */}
          {sandboxTab === "json" ? (
            <div className="ox-code-pane">
              <div className="ox-code-head">
                <span>
                  {docName} · {stats.questions} Questions / {stats.subQuestions} Sub-Q /{" "}
                  {stats.figures} Figures
                </span>
                <button
                  type="button"
                  className="ox-btn-secondary ox-btn-xs"
                  disabled={activeNodes.length === 0}
                  onClick={handleExportJson}
                >
                  {copy.exportJson}
                </button>
              </div>
              <pre className="ox-pre">
                <code>{structureJsonString}</code>
              </pre>
            </div>
          ) : null}

          {/* TAB 3: SDK CODE */}
          {sandboxTab === "code" ? (
            <div className="ox-code-pane">
              <div className="ox-code-head">
                <code>npm install examslice</code>
                <button
                  type="button"
                  className="ox-btn-secondary ox-btn-xs"
                  onClick={() => void handleCopyCode()}
                >
                  {copiedCode ? copy.copied : copy.copyCode}
                </button>
              </div>
              <pre className="ox-pre">
                <code>{SDK_SNIPPET}</code>
              </pre>
            </div>
          ) : null}
        </section>

        {/* SDK Quick Integration Section */}
        <section id="sdk" className="ox-section">
          <div className="ox-section-head">
            <h2>{copy.sdkSectionTitle}</h2>
            <p>{copy.sdkSectionDesc}</p>
          </div>
          <div className="ox-sdk-card">
            <div className="ox-sdk-install">
              <code>pnpm add examslice</code>
              <button
                type="button"
                className="ox-btn-ghost ox-btn-xs"
                onClick={() => void handleCopyCode()}
              >
                {copiedCode ? copy.copied : copy.copyCode}
              </button>
            </div>
            <pre className="ox-pre ox-pre-compact">
              <code>{SDK_SNIPPET}</code>
            </pre>
          </div>
        </section>

        {/* Open-Source vs Commercial Enterprise Comparison (oxpage-style conversion table) */}
        <section id="enterprise" className="ox-section">
          <div className="ox-section-head">
            <h2>{copy.compareTitle}</h2>
            <p>{copy.compareDesc}</p>
          </div>

          <div className="ox-compare-table-wrap">
            <table className="ox-compare-table">
              <thead>
                <tr>
                  <th>{locale === "zh" ? "核心维度" : "Capability"}</th>
                  <th>
                    <div className="ox-col-title">{copy.ossColTitle}</div>
                    <span className="ox-col-tag">{copy.ossColTag}</span>
                  </th>
                  <th className="ox-col-pro">
                    <div className="ox-col-title">{copy.proColTitle}</div>
                    <span className="ox-col-tag ox-col-tag-pro">{copy.proColTag}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {COMPARE_ROWS.map((row) => (
                  <tr key={row.featureEn}>
                    <td className="ox-col-feat">
                      {locale === "zh" ? row.featureZh : row.featureEn}
                    </td>
                    <td>{locale === "zh" ? row.ossZh : row.ossEn}</td>
                    <td className="ox-col-pro-cell">
                      {locale === "zh" ? row.proZh : row.proEn}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <footer className="ox-footer">
        <div className="ox-container ox-footer-inner">
          <span>{copy.footerNote}</span>
          <a href="https://github.com/examslice/examslice" target="_blank" rel="noreferrer">
            github.com/examslice/examslice
          </a>
        </div>
      </footer>
    </div>
  );
}

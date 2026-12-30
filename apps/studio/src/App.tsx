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
  type ExecutionBackend,
  type ModelMirror,
  type PageSliceResult,
  type QuestionNode,
  type SliceProgressEvent,
  type WebGpuCapability,
} from "examslice";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy as CopyIcon,
  Download,
  FileJson,
  FileUp,
  FolderOpen,
  GitMerge,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { DocsAndComparison, SDK_QUICKSTART_SNIPPET } from "./components/DocsAndComparison.js";
import { downloadBlob, exportQuestionCropPng } from "./cropUtils.js";
import { buildDemoSamplePage, type DemoSampleId } from "./demoSamples.js";
import { HierarchyTree } from "./HierarchyTree.js";
import { COPY, detectDefaultLocale, type Locale } from "./i18n.js";
import { renderPdfFileToPages, type RenderedPageAsset } from "./pdfRenderer.js";
import { StudioWorkerClient } from "./slicerWorkerClient.js";

type ModelSource = "local" | ModelMirror;
type PreferredBackend = "auto" | ExecutionBackend;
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

export function App() {
  const probeSlicer = useMemo(() => createExamSlicer(), []);
  const workerRef = useRef<StudioWorkerClient | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [locale, setLocale] = useState<Locale>(() => detectDefaultLocale());
  const copy = COPY[locale];

  const [capability, setCapability] = useState<WebGpuCapability | null>(null);
  const [sandboxTab, setSandboxTab] = useState<SandboxTab>("live");

  // Streamlined local-only runtime controls (no BYOK/Pro form clutter in demo UI)
  const [modelSource, setModelSource] = useState<ModelSource>("local");
  const [preferredBackend, setPreferredBackend] = useState<PreferredBackend>("auto");

  // Visual splitting & nesting layer filters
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
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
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

      await client.init(
        {
          mode: "local",
          modelBaseUrl: modelSource === "local" ? "/models" : undefined,
          mirror: modelSource === "local" ? "huggingface" : modelSource,
          preferredBackend,
          verifySha256: true,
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
            // Internal numbering cues remain invisible; UI focuses purely on splitting & nesting
            enableOcr: true,
            enableAntiMergeSplit: true,
            enableNeuralGrouper: true,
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

  // Preload first built-in sample canvas on mount for instant non-empty preview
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

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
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

  const layerItems = [
    {
      key: "sections",
      label: copy.layerSections,
      active: showSections,
      toggle: () => setShowSections((v) => !v),
      dot: "bg-violet-500",
      activeClass: "border-violet-200 bg-violet-50 text-violet-700",
    },
    {
      key: "questions",
      label: copy.layerQuestions,
      active: showQuestions,
      toggle: () => setShowQuestions((v) => !v),
      dot: "bg-primary",
      activeClass: "border-blue-200 bg-blue-50 text-blue-700",
    },
    {
      key: "sub",
      label: copy.layerSubQuestions,
      active: showSubBoxes,
      toggle: () => setShowSubBoxes((v) => !v),
      dot: "bg-teal-500",
      activeClass: "border-teal-200 bg-teal-50 text-teal-700",
    },
    {
      key: "figures",
      label: copy.layerFigures,
      active: showFigures,
      toggle: () => setShowFigures((v) => !v),
      dot: "bg-rose-500",
      activeClass: "border-rose-200 bg-rose-50 text-rose-700",
    },
  ] as const;

  return (
    <TooltipProvider delayDuration={250}>
      <div className="min-h-screen bg-background text-foreground">
        {/* Sticky Minimal Header */}
        <header className="sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-[1380px] items-center justify-between gap-4 px-4 sm:px-6">
            <div className="flex items-center gap-6">
              <a href="#demo" className="flex items-center gap-2.5">
                <span className="inline-flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M5 7H19M5 12H12M5 17H14M15.5 11.5L18.5 14.5L15.5 17.5"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className="text-[15px] font-bold tracking-tight">ExamSlice</span>
                <Badge variant="muted" className="hidden sm:inline-flex font-mono text-[10.5px]">
                  {copy.brandTag}
                </Badge>
              </a>

              <nav className="hidden md:flex items-center gap-1" aria-label="Primary">
                <a
                  href="#demo"
                  className="rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {copy.navDemo}
                </a>
                <a
                  href="#docs"
                  className="rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {copy.navDocs}
                </a>
                <a
                  href="#enterprise"
                  className="rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {copy.navEnterprise}
                </a>
              </nav>
            </div>

            <div className="flex items-center gap-2">
              <Badge
                variant={capability?.webgpuSupported ? "emerald" : "amber"}
                className="hidden sm:inline-flex gap-1.5 px-2.5 py-1 text-[11px]"
                title={capability?.adapterName ?? ""}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    capability?.webgpuSupported ? "bg-emerald-500" : "bg-amber-500",
                  )}
                />
                {capability
                  ? capability.webgpuSupported
                    ? copy.webgpuReady
                    : copy.wasmReady
                  : copy.probingGpu}
              </Badge>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => setLocale((prev) => (prev === "zh" ? "en" : "zh"))}
              >
                {locale === "zh" ? "EN" : "中文"}
              </Button>

              <Button variant="outline" size="sm" asChild>
                <a
                  href="https://github.com/examslice/examslice"
                  target="_blank"
                  rel="noreferrer"
                >
                  GitHub
                </a>
              </Button>
            </div>
          </div>
        </header>

        {/* Compact Hero */}
        <section className="relative overflow-hidden border-b border-border/60 bg-gradient-to-b from-blue-50/55 via-background to-background">
          <div className="mx-auto max-w-[1380px] px-4 pt-8 pb-7 sm:px-6">
            <div className="flex flex-col items-start gap-3">
              <Badge variant="blue" className="gap-1.5 px-3 py-0.5 text-[11.5px]">
                <ShieldCheck className="size-3.5" />
                {copy.heroBadge}
              </Badge>

              <div className="flex w-full flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div className="max-w-3xl space-y-2">
                  <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl lg:text-[34px] lg:leading-tight">
                    {copy.heroTitle}
                  </h1>
                  <p className="text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                    {copy.heroSubtitle}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline" className="bg-background/90 py-1 font-normal">
                    {copy.pillArch}
                  </Badge>
                  <Badge variant="outline" className="bg-background/90 py-1 font-normal">
                    {copy.pillLayouts}
                  </Badge>
                  <Badge variant="outline" className="bg-background/90 py-1 font-mono text-[11px]">
                    {copy.pillWeight}
                  </Badge>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Main Content Container */}
        <main id="demo" className="mx-auto max-w-[1380px] scroll-mt-16 px-4 pt-6 pb-20 sm:px-6">
          {/* Sample Switcher & Local File Bar */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-muted-foreground">
                {copy.samplesLabel}
              </span>
              {(
                [
                  ["math-2col", copy.sampleMath2Col],
                  ["asymmetric-65-35", copy.sampleAsymmetric],
                  ["comprehensive-nested", copy.sampleComprehensive],
                ] as const
              ).map(([id, label]) => (
                <Button
                  key={id}
                  type="button"
                  size="xs"
                  variant={activeSample === id ? "default" : "outline"}
                  disabled={running}
                  onClick={() => loadSample(id, true)}
                  className={cn(
                    "rounded-full",
                    activeSample !== id && "bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf,.pdf"
                hidden
                onChange={handleFileChange}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={running}
                onClick={() => fileInputRef.current?.click()}
              >
                <FolderOpen className="size-3.5" />
                {copy.openLocalFile}
              </Button>
            </div>
          </div>

          {/* Main Interactive Splitting & Nesting Workbench */}
          <Card
            className={cn(
              "relative overflow-hidden rounded-2xl border-border shadow-sm transition-shadow",
              isDraggingFile && "ring-2 ring-primary ring-offset-2",
            )}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setIsDraggingFile(false);
            }}
            onDrop={handleDrop}
          >
            {isDraggingFile ? (
              <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-primary/8 backdrop-blur-[2px]">
                <div className="rounded-xl border border-primary/40 bg-background/95 px-5 py-3 shadow-lg flex items-center gap-2.5 text-sm font-semibold text-primary">
                  <FileUp className="size-4" />
                  {copy.dropActive}
                </div>
              </div>
            ) : null}

            <Tabs
              value={sandboxTab}
              onValueChange={(v) => setSandboxTab(v as SandboxTab)}
              className="w-full"
            >
              {/* Workbench Top Header Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/45 px-4 py-2.5">
                <TabsList>
                  <TabsTrigger value="live">
                    <Layers className="size-3.5" />
                    {copy.tabLive}
                  </TabsTrigger>
                  <TabsTrigger value="json">
                    <FileJson className="size-3.5" />
                    {copy.tabJson}
                  </TabsTrigger>
                  <TabsTrigger value="code">
                    <Code2 className="size-3.5" />
                    {copy.tabCode}
                  </TabsTrigger>
                </TabsList>

                {/* Center: Document info & Multi-page PDF pager */}
                <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
                  {activeSlot ? (
                    <span className="hidden md:inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-background px-2.5 py-1 font-mono text-[11px] text-foreground">
                      <span className="max-w-[210px] truncate">{docName}</span>
                      <span className="text-muted-foreground">
                        {activeSlot.asset.width}×{activeSlot.asset.height}
                      </span>
                    </span>
                  ) : null}

                  {pages.length > 1 ? (
                    <div className="inline-flex items-center gap-1 rounded-md border border-border bg-background p-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        disabled={activePageIdx <= 0}
                        onClick={() => {
                          setActivePageIdx((p) => Math.max(0, p - 1));
                          setSelectedIds([]);
                        }}
                      >
                        <ChevronLeft className="size-3.5" />
                      </Button>
                      <select
                        className="h-6 bg-transparent px-1.5 text-xs font-medium text-foreground outline-none cursor-pointer"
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
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        disabled={activePageIdx >= pages.length - 1}
                        onClick={() => {
                          setActivePageIdx((p) => Math.min(pages.length - 1, p + 1));
                          setSelectedIds([]);
                        }}
                      >
                        <ChevronRight className="size-3.5" />
                      </Button>
                    </div>
                  ) : null}
                </div>

                {/* Right: Minimal Local Model Popover + Primary Slice Action */}
                <div className="flex items-center gap-2">
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" size="sm" className="bg-background">
                        <SlidersHorizontal className="size-3.5" />
                        <span className="hidden sm:inline">{copy.localRuntime}</span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-76 space-y-3.5">
                      <div className="space-y-1">
                        <h4 className="text-sm font-semibold text-foreground">
                          {copy.runtimeTitle}
                        </h4>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {copy.runtimeDesc}
                        </p>
                      </div>
                      <Separator />
                      <div className="space-y-3">
                        <label className="block space-y-1.5">
                          <span className="text-xs font-medium text-foreground">
                            {copy.mirrorLabel}
                          </span>
                          <select
                            className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring/40"
                            value={modelSource}
                            onChange={(e) => setModelSource(e.target.value as ModelSource)}
                          >
                            <option value="local">Local Dev (/models)</option>
                            <option value="modelscope">ModelScope (CN Mirror)</option>
                            <option value="huggingface">Hugging Face</option>
                          </select>
                        </label>

                        <label className="block space-y-1.5">
                          <span className="text-xs font-medium text-foreground">
                            {copy.backendLabel}
                          </span>
                          <select
                            className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring/40"
                            value={preferredBackend}
                            onChange={(e) =>
                              setPreferredBackend(e.target.value as PreferredBackend)
                            }
                          >
                            <option value="auto">{copy.backendAuto}</option>
                            <option value="webgpu">WebGPU</option>
                            <option value="wasm">WASM (CPU)</option>
                          </select>
                        </label>
                      </div>
                    </PopoverContent>
                  </Popover>

                  {pages.length > 1 ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={running}
                      onClick={() =>
                        void runSliceOnSlots(
                          pages,
                          pages.map((_, idx) => idx),
                        )
                      }
                    >
                      {copy.sliceAll} ({pages.length})
                    </Button>
                  ) : null}

                  <Button
                    type="button"
                    size="sm"
                    disabled={!activeSlot || running}
                    onClick={() => void runSliceOnSlots(pages, [activePageIdx])}
                  >
                    {running ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        {copy.slicing}
                      </>
                    ) : (
                      <>
                        <Play className="size-3.5 fill-current" />
                        {copy.sliceCurrent}
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {/* Progress & Error Strips */}
              {progress && running ? (
                <div className="flex items-center justify-between gap-4 border-b border-blue-200/70 bg-blue-50/70 px-4 py-2 text-xs text-blue-800">
                  <div className="flex items-center gap-2 font-medium">
                    <Loader2 className="size-3.5 animate-spin text-primary" />
                    <span>{progress.message}</span>
                  </div>
                  {typeof progress.progress === "number" ? (
                    <div className="h-1.5 w-36 overflow-hidden rounded-full bg-blue-200/80">
                      <div
                        className="h-full rounded-full bg-primary transition-all duration-150"
                        style={{ width: `${Math.round(progress.progress * 100)}%` }}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              {errorMsg ? (
                <div className="border-b border-destructive/20 bg-destructive/10 px-4 py-2 text-xs font-medium text-destructive">
                  {errorMsg}
                </div>
              ) : null}

              {/* TAB 1: LIVE SPLITTING & NESTING */}
              <TabsContent value="live" className="m-0">
                {/* Layer Filters & Box Editing Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-4 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {layerItems.map((layer) => (
                      <button
                        key={layer.key}
                        type="button"
                        onClick={layer.toggle}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-all cursor-pointer",
                          layer.active
                            ? layer.activeClass
                            : "border-border bg-background text-muted-foreground opacity-60 hover:opacity-100",
                        )}
                      >
                        <span
                          className={cn(
                            "size-2 rounded-full",
                            layer.active ? layer.dot : "bg-muted-foreground/40",
                          )}
                        />
                        {layer.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 hidden xl:inline text-[11px] text-muted-foreground">
                      {copy.editHint}
                    </span>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={!activeSlot}
                          onClick={handleAddManualBox}
                        >
                          <Plus className="size-3.5" />
                          {copy.addBox}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{copy.editHint}</TooltipContent>
                    </Tooltip>

                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={selectedIds.length < 2}
                      onClick={handleMergeSelected}
                    >
                      <GitMerge className="size-3.5" />
                      {copy.mergeSelected}
                      {selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={selectedIds.length === 0}
                      onClick={handleDeleteSelected}
                    >
                      <Trash2 className="size-3.5" />
                      {copy.deleteSelected}
                    </Button>

                    <Separator orientation="vertical" className="mx-0.5 h-4" />

                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={activeNodes.length === 0}
                      onClick={handleExportJson}
                    >
                      <Download className="size-3.5" />
                      {copy.exportJson}
                    </Button>
                  </div>
                </div>

                {/* Balanced Split Grid (fixed ergonomic height on desktop) */}
                <div className="grid grid-cols-1 lg:h-[760px] lg:grid-cols-[minmax(0,1fr)_420px] xl:grid-cols-[minmax(0,1fr)_450px]">
                  {/* Left: Interactive Splitting Canvas */}
                  <div className="canvas-dot-grid flex items-start justify-center overflow-auto p-4 sm:p-6">
                    {activeSlot ? (
                      <div
                        ref={overlayRef}
                        className="relative inline-block max-w-full select-none rounded-sm bg-white shadow-md ring-1 ring-slate-900/10"
                        onMouseMove={handleOverlayMouseMove}
                        onMouseUp={handleOverlayMouseUp}
                        onMouseLeave={handleOverlayMouseUp}
                        onClick={() => setSelectedIds([])}
                      >
                        <img
                          className="block max-h-[700px] w-auto max-w-full"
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
                                className={cn(
                                  "slice-box",
                                  `slice-box-${node.nodeType}`,
                                  selected && "slice-box-selected",
                                  hovered && "slice-box-hovered",
                                )}
                                style={{ left, top, width, height }}
                                onMouseEnter={() => setHoveredId(node.id)}
                                onMouseLeave={() => setHoveredId(null)}
                                onMouseDown={(e) => handleBoxMouseDown(e, node, bIdx, "move")}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <span className="slice-box-tag">{tag}</span>
                                <span
                                  className="slice-box-handle"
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
                                      className={cn(
                                        "slice-box-figure",
                                        hoveredId === node.id && "slice-box-figure-hi",
                                      )}
                                      style={{ left, top, width, height }}
                                    >
                                      <button
                                        type="button"
                                        className="slice-box-figure-tag"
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
                      <button
                        type="button"
                        className="my-auto flex max-w-md flex-col items-center gap-2 rounded-xl border-2 border-dashed border-border bg-background/80 p-10 text-center transition-colors hover:border-primary/50 cursor-pointer"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <FileUp className="size-8 text-muted-foreground" />
                        <strong className="text-sm font-semibold text-foreground">
                          {copy.dropPrompt}
                        </strong>
                        <span className="text-xs text-muted-foreground">{copy.dropHint}</span>
                      </button>
                    )}
                  </div>

                  {/* Right: Splitting & Nesting Hierarchy Inspector */}
                  <aside className="flex min-h-[420px] flex-col border-t border-border bg-background lg:min-h-0 lg:border-t-0 lg:border-l">
                    {/* Inspector Header */}
                    <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-semibold text-foreground">
                          {copy.hierarchyTitle}
                        </h2>
                        {activeResult ? (
                          <Badge variant="muted" className="font-mono text-[10px]">
                            {activeResult.backendUsed.toUpperCase()}
                            {totalLatencyMs !== null ? ` · ${totalLatencyMs}ms` : ""}
                          </Badge>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2.5">
                        <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                          <Switch checked={showCrops} onCheckedChange={setShowCrops} />
                          <span>{copy.showCrops}</span>
                        </label>
                        {collapsibleNodeIds.length > 0 ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="h-6 px-1.5 text-[11px]"
                            onClick={() =>
                              setCollapsedIds((prev) =>
                                prev.size > 0 ? new Set() : new Set(collapsibleNodeIds),
                              )
                            }
                          >
                            {collapsedIds.size > 0 ? (
                              <>
                                <Maximize2 className="size-3" />
                                {copy.expandAll}
                              </>
                            ) : (
                              <>
                                <Minimize2 className="size-3" />
                                {copy.collapseAll}
                              </>
                            )}
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {/* 4-Column Nesting KPI Strip */}
                    <div className="grid grid-cols-4 divide-x divide-border border-b border-border bg-muted/30">
                      <div className="px-2 py-2.5 text-center">
                        <div className="font-mono text-base font-bold text-violet-600">
                          {stats.sections}
                        </div>
                        <div className="text-[11px] text-muted-foreground">{copy.statSections}</div>
                      </div>
                      <div className="px-2 py-2.5 text-center">
                        <div className="font-mono text-base font-bold text-primary">
                          {stats.questions}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {copy.statQuestions}
                        </div>
                      </div>
                      <div className="px-2 py-2.5 text-center">
                        <div className="font-mono text-base font-bold text-teal-600">
                          {stats.subQuestions}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {copy.statSubQuestions}
                        </div>
                      </div>
                      <div className="px-2 py-2.5 text-center">
                        <div className="font-mono text-base font-bold text-rose-600">
                          {stats.figures}
                        </div>
                        <div className="text-[11px] text-muted-foreground">{copy.statFigures}</div>
                      </div>
                    </div>

                    {/* Scrollable Hierarchy Tree */}
                    <div className="flex-1 overflow-y-auto p-3.5">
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
                        <div className="flex h-full min-h-[280px] flex-col items-center justify-center gap-3 px-6 text-center">
                          <div className="flex size-11 items-center justify-center rounded-xl border border-border bg-muted/60 text-muted-foreground">
                            <Layers className="size-5" />
                          </div>
                          <div className="space-y-1">
                            <h3 className="text-sm font-semibold text-foreground">
                              {copy.emptyTreeTitle}
                            </h3>
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              {copy.emptyTreeHint}
                            </p>
                          </div>
                          {activeSlot ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={running}
                              onClick={() => void runSliceOnSlots(pages, [activePageIdx])}
                            >
                              {running ? (
                                <>
                                  <Loader2 className="size-3.5 animate-spin" />
                                  {copy.slicing}
                                </>
                              ) : (
                                <>
                                  <Play className="size-3.5 fill-current" />
                                  {copy.sliceCurrent}
                                </>
                              )}
                            </Button>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </aside>
                </div>
              </TabsContent>

              {/* TAB 2: NESTED HIERARCHY JSON */}
              <TabsContent value="json" className="m-0">
                <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
                  <span className="font-mono">
                    {docName} · {stats.questions} Questions / {stats.subQuestions} Sub-Q /{" "}
                    {stats.figures} Figures
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void handleCopyText("json", structureJsonString)}
                    >
                      {copiedKey === "json" ? (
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
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={activeNodes.length === 0}
                      onClick={handleExportJson}
                    >
                      <Download className="size-3" />
                      {copy.exportJson}
                    </Button>
                  </div>
                </div>
                <pre className="max-h-[680px] overflow-auto bg-slate-950 p-5 text-xs leading-relaxed text-slate-100 font-mono">
                  <code>{structureJsonString}</code>
                </pre>
              </TabsContent>

              {/* TAB 3: SDK CODE */}
              <TabsContent value="code" className="m-0">
                <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2.5 text-xs">
                  <code className="font-mono text-foreground">pnpm add examslice</code>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void handleCopyText("tabcode", SDK_QUICKSTART_SNIPPET)}
                  >
                    {copiedKey === "tabcode" ? (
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
                <pre className="max-h-[680px] overflow-auto bg-slate-950 p-5 text-xs leading-relaxed text-slate-100 font-mono">
                  <code>{SDK_QUICKSTART_SNIPPET}</code>
                </pre>
              </TabsContent>
            </Tabs>
          </Card>

          {/* Documentation Hub & Open-Source vs Commercial Comparison */}
          <DocsAndComparison locale={locale} copy={copy} />
        </main>

        {/* Minimal Footer */}
        <footer className="border-t border-border bg-muted/30 py-8">
          <div className="mx-auto flex max-w-[1380px] flex-col items-center justify-between gap-3 px-4 text-xs text-muted-foreground sm:flex-row sm:px-6">
            <span>{copy.footerNote}</span>
            <div className="flex items-center gap-4">
              <a href="#demo" className="hover:text-foreground">
                {copy.navDemo}
              </a>
              <a href="#docs" className="hover:text-foreground">
                {copy.navDocs}
              </a>
              <a href="#enterprise" className="hover:text-foreground">
                {copy.navEnterprise}
              </a>
            </div>
          </div>
        </footer>
      </div>
    </TooltipProvider>
  );
}

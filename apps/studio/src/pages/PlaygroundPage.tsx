import {
  addManualQuestionNode,
  type BBox,
  canMergeNodes,
  countQuestions,
  deleteQuestionNode,
  detectWebGpuCapability,
  type ExecutionBackend,
  flattenNodes,
  type ModelMirror,
  mergeQuestionNodes,
  type PageSliceResult,
  type QuestionNode,
  type SliceProgressEvent,
  updateNodeBbox,
} from "examslice";
import {
  AlertTriangle,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Cpu,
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
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
  Zap,
} from "lucide-react";
import {
  type ChangeEvent,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { CodeBlock } from "../components/CodeBlock.js";
import { useStudio } from "../context/StudioContext.js";
import { downloadBlob, exportQuestionCropPng } from "../cropUtils.js";
import { buildDemoSamplePage, type DemoSampleId } from "../demoSamples.js";
import { HierarchyTree } from "../HierarchyTree.js";
import type { RenderedPageAsset } from "../pdfRenderer.js";
import { StudioWorkerClient } from "../slicerWorkerClient.js";

type ModelSource = "local" | ModelMirror;
type PreferredBackend = "auto" | ExecutionBackend;
type ViewMode = "live" | "json";

const MAX_UNDO_HISTORY = 20;

interface PageSlot {
  asset: RenderedPageAsset;
  result: PageSliceResult | null;
  nodes: QuestionNode[];
  history: QuestionNode[][];
  selectedIds: string[];
  collapsedIds: Set<string>;
  hoveredId: string | null;
}

function emptySelection() {
  return { selectedIds: [] as string[], collapsedIds: new Set<string>(), hoveredId: null };
}

function pushHistory(history: QuestionNode[][], snapshot: QuestionNode[]): QuestionNode[][] {
  return [...history.slice(-(MAX_UNDO_HISTORY - 1)), snapshot];
}

export function nextManualBox(nodes: readonly QuestionNode[], width: number, height: number): BBox {
  const boxW = width * 0.45;
  const boxH = height * 0.18;
  const maxSteps = 15;
  const manualCount = flattenNodes(nodes).filter((n) => n.id.startsWith("Q_manual_")).length;
  const tolX = Math.max(1, width * 0.01);
  const tolY = Math.max(1, height * 0.01);
  let step = manualCount % maxSteps;
  for (let attempt = 0; attempt < maxSteps; attempt++) {
    const candidate = (manualCount + attempt) % maxSteps;
    const x1 = width * (0.1 + candidate * 0.025);
    const y1 = height * (0.1 + candidate * 0.025);
    const overlaps = nodes.some((n) =>
      n.bboxes.some((b) => Math.abs(b[0] - x1) < tolX && Math.abs(b[1] - y1) < tolY),
    );
    if (!overlaps) {
      step = candidate;
      break;
    }
  }
  const x1 = width * (0.1 + step * 0.025);
  const y1 = height * (0.1 + step * 0.025);
  return [x1, y1, Math.min(width, x1 + boxW), Math.min(height, y1 + boxH)];
}

export function localizePlaygroundError(err: unknown, locale: "zh" | "en"): string {
  const raw = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : "";
  if (/Failed to decode image file/i.test(raw)) {
    return locale === "zh" ? "图片解码失败，请确认文件未损坏" : "Failed to decode image file";
  }
  if (name === "InvalidPDFException" || /Invalid PDF structure|No PDF header found/i.test(raw)) {
    return locale === "zh" ? "PDF 文件结构无效或已损坏" : "Invalid PDF structure.";
  }
  if (name === "PasswordException" || /password required|encrypted pdf/i.test(raw)) {
    return locale === "zh"
      ? "暂不支持加密的 PDF 文件，请先解密后再上传"
      : "Password-protected PDF files are not supported.";
  }
  if (/Canvas 2D context unavailable/i.test(raw)) {
    return locale === "zh" ? "浏览器 Canvas 2D 上下文不可用" : raw;
  }
  return raw;
}

interface StudioDocument {
  docName: string;
  activeSample: DemoSampleId | null;
  pages: PageSlot[];
  totalPdfPages?: number;
  ultraTallWarning?: { width: number; height: number };
}

interface HierarchyJsonNode {
  id: string;
  nodeType: QuestionNode["nodeType"];
  label: string;
  sharedRefIds: string[];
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
    sharedRefIds: n.sharedRefIds,
    bboxes: n.bboxes,
    bboxesNorm: n.bboxes.map((b) => normalizeBox(b, width, height)),
    figureBboxes: n.figureBboxes,
    children: toStructureOnlyJson(n.children, width, height),
  }));
}

function warningLabel(warning: string, locale: "zh" | "en") {
  if (warning.startsWith("neural_grouper_fallback:"))
    return locale === "zh"
      ? "神经网络分组失败，已使用备用分组方式。"
      : "Neural grouping failed. A fallback grouping method was used.";
  if (warning.startsWith("webgpu_runtime_fallback_"))
    return locale === "zh" ? "部分步骤已改用 CPU (WASM)。" : "Some stages fell back to CPU (WASM).";
  if (warning === "complex_multi_figure_page")
    return locale === "zh"
      ? "本页含多张附图，请核对题框。"
      : "This page has multiple figures. Check the detected boxes.";
  return warning;
}

function serializePage({ asset, result, nodes }: PageSlot) {
  return {
    pageIndex: asset.pageIndex,
    width: asset.width,
    height: asset.height,
    backendUsed: result?.backendUsed ?? (nodes.length ? "manual" : null),
    warnings: result?.warnings ?? [],
    status: result ? "sliced" : nodes.length ? "manual" : "unprocessed",
    nodes: toStructureOnlyJson(nodes, asset.width, asset.height),
  };
}

export function canMergeSelectedNodes(
  nodes: readonly QuestionNode[],
  selectedIds: readonly string[],
): boolean {
  return canMergeNodes(nodes, selectedIds).ok;
}

export function translateBox(
  [x1, y1, x2, y2]: BBox,
  dx: number,
  dy: number,
  width: number,
  height: number,
): BBox {
  const x = Math.max(-x1, Math.min(dx, width - x2));
  const y = Math.max(-y1, Math.min(dy, height - y2));
  return [x1 + x, y1 + y, x2 + x, y2 + y];
}

export async function decodeImageFile(
  file: File,
  signal: AbortSignal,
): Promise<{ asset: RenderedPageAsset; naturalWidth: number; naturalHeight: number }> {
  signal.throwIfAborted();
  let canvas: HTMLCanvasElement | undefined;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      const clear = () => {
        img.removeEventListener("load", loaded);
        img.removeEventListener("error", failed);
        signal.removeEventListener("abort", aborted);
      };
      const loaded = () => {
        clear();
        resolve();
      };
      const failed = () => {
        clear();
        reject(new Error("Failed to decode image file"));
      };
      const aborted = () => {
        clear();
        img.src = "";
        reject(signal.reason);
      };
      img.addEventListener("load", loaded);
      img.addEventListener("error", failed);
      signal.addEventListener("abort", aborted, { once: true });
      img.src = url;
    });
    signal.throwIfAborted();
    const naturalWidth = img.naturalWidth;
    const naturalHeight = img.naturalHeight;
    const maxSide = 1800;
    const scale = Math.min(1, maxSide / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable");
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.88);

    return {
      asset: {
        pageIndex: 0,
        label: file.name,
        previewUrl: jpegDataUrl,
        jpegDataUrl,
        imageData,
        width,
        height,
      },
      naturalWidth,
      naturalHeight,
    };
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    URL.revokeObjectURL(url);
  }
}

function isUltraTallScreenshot(width: number, height: number): boolean {
  return width > 0 && height >= 3000 && height / width >= 2.6;
}

const VALID_SAMPLES: readonly DemoSampleId[] = [
  "math-2col",
  "a3-three-col",
  "asymmetric-65-35",
  "mixed-1plus2",
  "comprehensive-nested",
];

export function PlaygroundPage() {
  const { locale, copy, localizedPath } = useStudio();
  const [webgpuSupported, setWebgpuSupported] = useState(false);
  const docGenRef = useRef(0);
  const pageRevRef = useRef<number[]>([]);
  const loadRef = useRef<AbortController | null>(null);
  const slicingRef = useRef(false);
  const [searchParams] = useSearchParams();
  const workerRef = useRef<StudioWorkerClient | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>("live");
  const [manualSource, setManualSource] = useState<ModelSource | null>(null);
  const [preferredBackend, setPreferredBackend] = useState<PreferredBackend>("auto");
  const pendingSource =
    manualSource ??
    (import.meta.env.DEV && __LOCAL_MODELS_AVAILABLE__
      ? "local"
      : locale === "zh"
        ? "modelscope"
        : "huggingface");
  // Decoding may finish after a locale change. Read the last committed defaults
  // at admission, then keep the selector on that snapshot for the whole batch.
  const settingsRef = useRef({ modelSource: pendingSource, preferredBackend });
  useLayoutEffect(() => {
    settingsRef.current = { modelSource: pendingSource, preferredBackend };
  }, [pendingSource, preferredBackend]);
  const [job, setJob] = useState<typeof settingsRef.current | null>(null);
  const [initializedBackend, setInitializedBackend] = useState<ExecutionBackend | null>(null);

  const handleModelSourceChange = (next: ModelSource) => {
    setManualSource(next);
    setInitializedBackend(null);
    workerRef.current?.dispose();
    workerRef.current = null;
  };

  const handleBackendChange = (next: PreferredBackend) => {
    setPreferredBackend(next);
    setInitializedBackend(null);
    workerRef.current?.dispose();
    workerRef.current = null;
  };

  const [showSections, setShowSections] = useState<boolean>(true);
  const [showQuestions, setShowQuestions] = useState<boolean>(true);
  const [showSubBoxes, setShowSubBoxes] = useState<boolean>(true);
  const [showFigures, setShowFigures] = useState<boolean>(true);
  const [showCrops, setShowCrops] = useState<boolean>(true);
  const [multiSelectMode, setMultiSelectMode] = useState<boolean>(false);

  const [{ docName, pages, activeSample, totalPdfPages, ultraTallWarning }, setDocument] =
    useState<StudioDocument>({ docName: "", pages: [], activeSample: null });
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<SliceProgressEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  const [dragState, setDragState] = useState<{
    pageIndex: number;
    previewNodes: QuestionNode[];
    pointerId: number;
    nodeId: string;
    boxIndex: number;
    mode: "move" | "se";
    startX: number;
    startY: number;
    origBox: BBox;
    moved: boolean;
  } | null>(null);

  const activeSlot = pages[activePageIdx] ?? null;

  const { selectedIds, collapsedIds, hoveredId } = activeSlot ?? emptySelection();

  function updateActiveSlot(update: (slot: PageSlot) => PageSlot) {
    setDocument((doc) => ({
      ...doc,
      pages: doc.pages.map((slot, idx) =>
        idx === activePageIdx && slot.asset === activeSlot?.asset ? update(slot) : slot,
      ),
    }));
  }

  function setSelectedIds(value: string[] | ((prev: string[]) => string[])) {
    updateActiveSlot((slot) => ({
      ...slot,
      selectedIds: typeof value === "function" ? value(slot.selectedIds) : value,
    }));
  }

  function setCollapsedIds(update: (prev: Set<string>) => Set<string>) {
    updateActiveSlot((slot) => ({ ...slot, collapsedIds: update(slot.collapsedIds) }));
  }

  function setHoveredId(hoveredId: string | null) {
    updateActiveSlot((slot) => ({ ...slot, hoveredId }));
  }

  function changePage(index: number) {
    setDragState(null);
    setHoveredId(null);
    setActivePageIdx(index);
  }

  function updateActiveNodes(
    updater: (prev: QuestionNode[]) => QuestionNode[],
    recordHistory = false,
  ) {
    pageRevRef.current[activePageIdx] = (pageRevRef.current[activePageIdx] ?? 0) + 1;
    updateActiveSlot((slot) => ({
      ...slot,
      history: recordHistory ? pushHistory(slot.history, slot.nodes) : slot.history,
      nodes: updater(slot.nodes),
    }));
  }

  const canUndo = (activeSlot?.history.length ?? 0) > 0;

  const handleUndo = () => {
    if (!activeSlot || activeSlot.history.length === 0) return;
    setDragState(null);
    pageRevRef.current[activePageIdx] = (pageRevRef.current[activePageIdx] ?? 0) + 1;
    updateActiveSlot((slot) => {
      if (slot.history.length === 0) return slot;
      const previousNodes = slot.history[slot.history.length - 1]!;
      const validIds = new Set(flattenNodes(previousNodes).map((n) => n.id));
      return {
        ...slot,
        nodes: previousNodes,
        history: slot.history.slice(0, -1),
        selectedIds: slot.selectedIds.filter((id) => validIds.has(id)),
      };
    });
  };

  const handleUndoShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      !(event.ctrlKey || event.metaKey) ||
      event.shiftKey ||
      event.altKey ||
      event.key.toLowerCase() !== "z"
    ) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
    ) {
      return;
    }
    if (canUndo) {
      event.preventDefault();
      handleUndo();
    }
  });

  useEffect(() => {
    window.addEventListener("keydown", handleUndoShortcut);
    return () => window.removeEventListener("keydown", handleUndoShortcut);
  }, []);

  useEffect(() => {
    let active = true;
    void detectWebGpuCapability().then((cap) => {
      if (active) setWebgpuSupported(cap.webgpuSupported);
    });
    return () => {
      active = false;
      docGenRef.current++;
      loadRef.current?.abort();
      workerRef.current?.dispose();
      workerRef.current = null;
    };
  }, []);

  function handleCancelRun() {
    if (!running) return;
    docGenRef.current += 1;
    loadRef.current?.abort();
    loadRef.current = null;
    if (slicingRef.current) {
      if (workerRef.current?.cancel) workerRef.current.cancel();
      else workerRef.current?.dispose();
      workerRef.current = null;
      setInitializedBackend(null);
    }
    slicingRef.current = false;
    setJob(null);
    setRunning(false);
    setProgress(null);
  }

  function beginReplacement() {
    const gen = ++docGenRef.current;
    loadRef.current?.abort();
    if (slicingRef.current) workerRef.current?.dispose();
    setInitializedBackend(null);
    setJob(null);
    slicingRef.current = false;
    setProgress(null);
    setErrorMsg(null);
    setRunning(true);
    return gen;
  }

  function commitDocument(gen: number, doc: StudioDocument) {
    if (gen !== docGenRef.current) return;
    pageRevRef.current = doc.pages.map(() => 0);
    setDocument(doc);
    setActivePageIdx(0);
    setDragState(null);
  }

  async function runSliceOnSlots(
    targetSlots: PageSlot[],
    indices: number[],
    gen = docGenRef.current,
  ) {
    if (gen !== docGenRef.current || slicingRef.current || !indices.length) return;
    slicingRef.current = true;
    const settings = settingsRef.current;
    setJob(settings);
    setInitializedBackend(null);
    // Snapshot the entire batch before init so edits on queued pages win too.
    const revisions = pageRevRef.current.slice();
    setRunning(true);
    setProgress(null);
    setErrorMsg(null);
    setViewMode("live");
    const report = (ev: SliceProgressEvent) => {
      if (gen === docGenRef.current) setProgress(ev);
    };

    try {
      if (!workerRef.current) {
        workerRef.current = new StudioWorkerClient();
      }
      const client = workerRef.current;
      const { modelSource, preferredBackend } = settings;
      const backend = await client.init(
        {
          mode: "local",
          modelBaseUrl: modelSource === "local" ? "/models" : undefined,
          mirror: modelSource === "local" ? "huggingface" : modelSource,
          wasmPaths: import.meta.env.PROD ? __ORT_WASM_CDN_URL__ : undefined,
          preferredBackend,
          verifySha256: true,
        },
        report,
      );

      if (gen !== docGenRef.current) return;
      if (backend === "webgpu" || backend === "wasm") setInitializedBackend(backend);
      for (const pageIdx of indices) {
        if (gen !== docGenRef.current) return;
        const slot = targetSlots[pageIdx];
        if (!slot || revisions[pageIdx] !== pageRevRef.current[pageIdx]) continue;
        const prefix = indices.length > 1 ? `[${pageIdx + 1}/${targetSlots.length}] ` : "";
        const res = await client.sliceImageData(
          slot.asset.imageData,
          { enableOcr: true, enableAntiMergeSplit: true, enableNeuralGrouper: true },
          (ev) => report({ ...ev, message: `${prefix}${ev.message}` }),
        );
        if (gen !== docGenRef.current) return;
        if (revisions[pageIdx] !== pageRevRef.current[pageIdx]) continue;
        setDocument((doc) => ({
          ...doc,
          pages: doc.pages.map((item, idx) =>
            idx === pageIdx && item.asset === slot.asset
              ? { ...item, ...emptySelection(), history: [], result: res, nodes: res.nodes }
              : item,
          ),
        }));
        setDragState((drag) => (drag?.pageIndex === pageIdx ? null : drag));
      }
    } catch (err) {
      if (gen === docGenRef.current) setErrorMsg(localizePlaygroundError(err, locale));
    } finally {
      if (gen === docGenRef.current) {
        slicingRef.current = false;
        setJob(null);
        setRunning(false);
        setProgress(null);
      }
    }
  }

  function loadSample(sampleId: DemoSampleId, autoSlice = true) {
    const gen = beginReplacement();
    try {
      const { docName, asset } = buildDemoSamplePage(sampleId);
      const pages = [{ asset, result: null, nodes: [], history: [], ...emptySelection() }];
      commitDocument(gen, { docName, activeSample: sampleId, pages });
      if (autoSlice) void runSliceOnSlots(pages, [0], gen);
    } catch (err) {
      if (gen === docGenRef.current) setErrorMsg(localizePlaygroundError(err, locale));
    } finally {
      if (gen === docGenRef.current && !slicingRef.current) setRunning(false);
    }
  }

  const loadInitialSample = useEffectEvent((sample: DemoSampleId) => loadSample(sample, false));
  const requested = searchParams.get("sample") as DemoSampleId | null;
  useEffect(() => {
    if (requested && VALID_SAMPLES.includes(requested)) loadInitialSample(requested);
    else if (docGenRef.current === 0) loadInitialSample("math-2col");
  }, [requested]);

  async function loadSelectedFile(file: File) {
    const gen = beginReplacement();
    const controller = new AbortController();
    loadRef.current = controller;
    try {
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (isPdf) {
        setProgress({ stage: "load_models", message: `Rendering PDF pages (${file.name})...` });
        const { renderPdfFileToPages } = await import("../pdfRenderer.js");
        if (gen !== docGenRef.current) return;
        const rendered = await renderPdfFileToPages(file, { signal: controller.signal });
        commitDocument(gen, {
          docName: file.name,
          activeSample: null,
          totalPdfPages: rendered.totalPdfPages,
          pages: rendered.pages.map((asset) => ({
            asset,
            result: null,
            nodes: [],
            history: [],
            ...emptySelection(),
          })),
        });
      } else {
        const { asset, naturalWidth, naturalHeight } = await decodeImageFile(
          file,
          controller.signal,
        );
        if (gen !== docGenRef.current) return;
        const pages = [{ asset, result: null, nodes: [], history: [], ...emptySelection() }];
        const warning = isUltraTallScreenshot(naturalWidth, naturalHeight)
          ? { width: naturalWidth, height: naturalHeight }
          : undefined;
        commitDocument(gen, {
          docName: file.name,
          activeSample: null,
          pages,
          ultraTallWarning: warning,
        });
        if (!warning) await runSliceOnSlots(pages, [0], gen);
      }
    } catch (err) {
      if (gen === docGenRef.current) setErrorMsg(localizePlaygroundError(err, locale));
    } finally {
      if (gen === docGenRef.current) {
        loadRef.current = null;
        setRunning(false);
        setProgress(null);
      }
    }
  }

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

  const handleBoxPointerDown = (
    event: ReactPointerEvent,
    node: QuestionNode,
    boxIndex: number,
    mode: "move" | "se",
  ) => {
    event.stopPropagation();
    if (event.button !== 0 || dragState) return;
    const box = node.bboxes[boxIndex];
    if (!box) return;
    if (multiSelectMode || event.shiftKey || event.metaKey || event.ctrlKey) {
      setSelectedIds((prev) =>
        prev.includes(node.id) ? prev.filter((id) => id !== node.id) : [...prev, node.id],
      );
      return;
    }
    setSelectedIds([node.id]);
    try {
      overlayRef.current?.setPointerCapture(event.pointerId);
    } catch {
      // Detached overlays and synthetic events may not support capture.
    }
    setDragState({
      pointerId: event.pointerId,
      pageIndex: activePageIdx,
      previewNodes: activeNodes,
      nodeId: node.id,
      boxIndex,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      origBox: box,
      moved: false,
    });
  };

  const handleOverlayPointerMove = (event: ReactPointerEvent) => {
    if (
      !dragState ||
      dragState.pointerId !== event.pointerId ||
      dragState.pageIndex !== activePageIdx ||
      !overlayRef.current ||
      !activeSlot
    )
      return;
    const rect = overlayRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = ((event.clientX - dragState.startX) / rect.width) * activeSlot.asset.width;
    const dy = ((event.clientY - dragState.startY) / rect.height) * activeSlot.asset.height;
    const [x1, y1, x2, y2] = dragState.origBox;

    const nextBox: BBox =
      dragState.mode === "move"
        ? translateBox(dragState.origBox, dx, dy, activeSlot.asset.width, activeSlot.asset.height)
        : [x1, y1, Math.max(x1 + 24, x2 + dx), Math.max(y1 + 24, y2 + dy)];

    if (!dragState.moved) {
      setDragState((prev) => (prev ? { ...prev, moved: true } : prev));
    }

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

  const handleOverlayPointerUp = (event: ReactPointerEvent) => {
    if (dragState?.pointerId !== event.pointerId) return;
    const snapshot = dragState.moved ? dragState.previewNodes : null;
    setDragState(null);
    if (snapshot) {
      updateActiveSlot((slot) => ({
        ...slot,
        history: pushHistory(slot.history, snapshot),
      }));
    }
    try {
      if (overlayRef.current?.hasPointerCapture(event.pointerId))
        overlayRef.current.releasePointerCapture(event.pointerId);
    } catch {
      // Cancellation may have implicitly released this pointer.
    }
  };

  const handleMergeSelected = () => {
    if (!canMerge) return;
    updateActiveNodes((prev) => mergeQuestionNodes(prev, selectedIds), true);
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
    }, true);
    setSelectedIds([]);
  };

  const handleAddManualBox = () => {
    if (!activeSlot) return;
    const { width, height } = activeSlot.asset;
    updateActiveNodes((prev) => {
      const box = nextManualBox(prev, width, height);
      const nextNum = countQuestions(prev) + 1;
      const added = addManualQuestionNode(prev, box, width, height);
      const created = added[added.length - 1];
      if (!created) return added;
      const label = locale === "zh" ? `手动题 ${nextNum}` : `Manual Q${nextNum}`;
      return [...added.slice(0, -1), { ...created, label }];
    }, true);
  };

  const canExport = pages.some((slot) => slot.result || slot.nodes.length > 0);
  function exportCrop(imageData: ImageData, boxes: BBox[], filename: string) {
    const gen = docGenRef.current;
    void exportQuestionCropPng(imageData, boxes, filename).catch((error: unknown) => {
      if (gen === docGenRef.current)
        setErrorMsg(error instanceof Error ? error.message : String(error));
    });
  }

  const handleExportJson = () => {
    if (!canExport) return;
    const baseName = (docName || "exam").replace(/\.[^.]+$/, "");
    const metadata = { schemaVersion: "0.2.0", documentName: docName, totalPdfPages };
    const payload =
      pages.length === 1 && activeSlot
        ? { ...metadata, ...serializePage(activeSlot) }
        : {
            ...metadata,
            pageCount: pages.length,
            truncated: (totalPdfPages ?? pages.length) > pages.length,
            pages: pages.map(serializePage),
          };
    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
      `${baseName}${pages.length > 1 ? ".multipage" : ""}.examslice.json`,
    );
  };

  const activeNodes = activeSlot?.nodes ?? [];
  const activeResult = activeSlot?.result ?? null;
  const canMerge = canMergeSelectedNodes(activeNodes, selectedIds);
  const observedBackend = job
    ? initializedBackend
    : (activeResult?.backendUsed ?? initializedBackend);
  const effectiveBackend =
    observedBackend ?? (preferredBackend !== "wasm" && webgpuSupported ? "webgpu" : "wasm");
  const flatActiveNodes = useMemo(() => flattenNodes(activeNodes), [activeNodes]);

  const stats = useMemo(() => {
    let sections = 0;
    const questions = countQuestions(activeNodes);
    let subQuestions = 0;
    let figures = 0;
    for (const node of flatActiveNodes) {
      if (node.nodeType === "section") sections += 1;
      else if (node.nodeType === "sub_question") subQuestions += 1;
      if (node.nodeType !== "sub_question") {
        figures += node.figureBboxes.length;
      }
    }
    return { sections, questions, subQuestions, figures };
  }, [flatActiveNodes, activeNodes]);

  const totalLatencyMs = useMemo(() => {
    if (!activeResult) return null;
    const sum = activeResult.stageTimings.reduce((acc, item) => acc + item.durationMs, 0);
    return Math.round(sum);
  }, [activeResult]);

  const structureJsonString = useMemo(
    () =>
      viewMode === "json" && activeSlot
        ? JSON.stringify(
            {
              schemaVersion: "0.2.0",
              document: docName,
              page: activePageIdx + 1,
              totalPdfPages,
              ...serializePage(activeSlot),
            },
            null,
            2,
          )
        : "",
    [viewMode, activePageIdx, activeSlot, docName, totalPdfPages],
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
    <div
      className="relative flex min-h-[calc(100vh-3.5rem)] flex-col lg:h-[calc(100vh-3.5rem)] lg:overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={handleDrop}
    >
      <h1 className="sr-only">
        {locale === "zh"
          ? "ExamSlice 浏览器本地试卷切题工作台"
          : "ExamSlice In-Browser Exam Splitting Playground"}
      </h1>
      {isDraggingFile ? (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-primary/8 backdrop-blur-[2px]">
          <div className="flex items-center gap-2.5 rounded-xl border border-primary/40 bg-background/95 px-5 py-3 text-sm font-semibold text-primary shadow-lg">
            <FileUp className="size-4" />
            {copy.dropActive}
          </div>
        </div>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,application/pdf,.pdf"
        hidden
        onChange={handleFileChange}
      />

      {/* Row 1: Compact Primary Workspace Bar (single-row mobile scroll for samples, pinned file button) */}
      <div className="flex flex-col gap-2 border-b border-border bg-muted/40 px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4">
        {/* Left: Built-in Sample Switcher + Open Local File */}
        <div className="flex min-w-0 items-center gap-1.5 sm:flex-wrap">
          <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-none sm:flex-wrap sm:overflow-visible sm:pb-0">
            <span className="hidden xl:inline text-xs font-medium text-muted-foreground">
              {copy.samplesLabel}
            </span>
            {(
              [
                ["math-2col", copy.sampleMath2Col],
                ["a3-three-col", copy.sampleThreeCol],
                ["asymmetric-65-35", copy.sampleAsymmetric],
                ["mixed-1plus2", copy.sampleMixed],
                ["comprehensive-nested", copy.sampleComprehensive],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                type="button"
                size="xs"
                variant={activeSample === id ? "secondary" : "ghost"}
                disabled={running}
                onClick={() => loadSample(id, true)}
                className={cn(
                  "shrink-0 whitespace-nowrap",
                  activeSample === id &&
                    "bg-primary/10 text-primary hover:bg-primary/15 border border-primary/25",
                )}
              >
                {label}
              </Button>
            ))}
          </div>

          <Separator orientation="vertical" className="mx-0.5 h-4 shrink-0 sm:mx-1" />

          <Button
            type="button"
            variant="outline"
            size="xs"
            className="shrink-0 bg-background"
            disabled={running}
            onClick={() => fileInputRef.current?.click()}
          >
            <FolderOpen className="size-3.5" />
            {copy.openLocalFile}
          </Button>
        </div>

        {/* Center: Document Info & PDF Pager */}
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {activeSlot ? (
            <span className="hidden 2xl:inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-background px-2.5 py-1 font-mono text-[11px] text-foreground">
              <span className="max-w-[180px] truncate">{docName}</span>
              <span className="text-muted-foreground">
                {activeSlot.asset.width}×{activeSlot.asset.height}
              </span>
            </span>
          ) : null}

          {pages.length > 1 ? (
            <div className="inline-flex items-center gap-0.5 rounded-md border border-border bg-background p-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6"
                disabled={activePageIdx <= 0}
                aria-label={locale === "zh" ? "上一页" : "Previous page"}
                onClick={() => changePage(activePageIdx - 1)}
              >
                <ChevronLeft className="size-3.5" />
              </Button>
              <Select value={String(activePageIdx)} onValueChange={(v) => changePage(Number(v))}>
                <SelectTrigger
                  aria-label={locale === "zh" ? "页码" : "Page"}
                  className="h-6 min-w-[96px] border-0 bg-transparent px-1.5 text-xs font-medium shadow-none hover:bg-muted/60 focus:ring-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pages.map((slot, idx) => (
                    <SelectItem key={slot.asset.pageIndex} value={String(idx)}>
                      {slot.asset.label}
                      {slot.result || slot.nodes.length ? ` (${countQuestions(slot.nodes)} Q)` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6"
                disabled={activePageIdx >= pages.length - 1}
                aria-label={locale === "zh" ? "下一页" : "Next page"}
                onClick={() => changePage(activePageIdx + 1)}
              >
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          ) : null}
        </div>

        {/* Right: View Mode + Local Model Popover + Slice CTA */}
        <div className="flex w-full flex-wrap items-center justify-between gap-1.5 sm:w-auto sm:flex-nowrap sm:justify-end sm:gap-2">
          <div className="inline-flex h-7 gap-1 rounded-md bg-muted p-0.5">
            {(["live", "json"] as const).map((mode) => (
              <Button
                key={mode}
                size="xs"
                variant="ghost"
                aria-pressed={viewMode === mode}
                onClick={() => setViewMode(mode)}
                className="h-6 px-2 text-[11.5px] aria-pressed:bg-background aria-pressed:shadow-xs"
              >
                {mode === "live" ? <Layers className="size-3" /> : <FileJson className="size-3" />}
                {mode === "live" ? copy.tabLive : copy.tabJson}
              </Button>
            ))}
          </div>

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="xs" className="h-7 gap-1.5 bg-background px-2">
                {effectiveBackend === "webgpu" ? (
                  <Zap className="size-3 text-emerald-600" />
                ) : (
                  <Cpu className="size-3 text-amber-600" />
                )}
                <span
                  className={cn(
                    "font-mono text-[11px] font-medium",
                    effectiveBackend === "webgpu" ? "text-emerald-700" : "text-amber-700",
                  )}
                >
                  {observedBackend
                    ? locale === "zh"
                      ? "实际 "
                      : "Used "
                    : locale === "zh"
                      ? "预计 "
                      : "Expected "}
                  {effectiveBackend === "webgpu" ? "WebGPU" : "CPU (WASM)"}
                </span>
                <SlidersHorizontal className="size-3 text-muted-foreground" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[min(19rem,calc(100vw-2rem))] space-y-3.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-foreground">{copy.runtimeTitle}</h4>
                  <Badge
                    variant={effectiveBackend === "webgpu" ? "emerald" : "amber"}
                    className="font-mono text-[10px]"
                  >
                    {effectiveBackend === "webgpu" ? "WebGPU" : "CPU (WASM)"}
                  </Badge>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{copy.runtimeDesc}</p>
              </div>
              <Separator />
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-foreground">
                    {copy.mirrorLabel}
                  </span>
                  <Select
                    disabled={running}
                    value={job?.modelSource ?? pendingSource}
                    onValueChange={(v) => handleModelSourceChange(v as ModelSource)}
                  >
                    <SelectTrigger aria-label={copy.mirrorLabel}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {import.meta.env.DEV && __LOCAL_MODELS_AVAILABLE__ ? (
                        <SelectItem value="local">Local Dev (/models)</SelectItem>
                      ) : null}
                      <SelectItem value="modelscope">ModelScope (CN Mirror)</SelectItem>
                      <SelectItem value="huggingface">Hugging Face</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-foreground">
                    {copy.backendLabel}
                  </span>
                  <Select
                    disabled={running}
                    value={job?.preferredBackend ?? preferredBackend}
                    onValueChange={(v) => handleBackendChange(v as PreferredBackend)}
                  >
                    <SelectTrigger aria-label={copy.backendLabel}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">{copy.backendAuto}</SelectItem>
                      <SelectItem value="webgpu">WebGPU</SelectItem>
                      <SelectItem value="wasm">WASM (CPU)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </PopoverContent>
          </Popover>

          {pages.length > 1 ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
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
            size="xs"
            className="h-7 px-3"
            disabled={!activeSlot || running}
            onClick={() => void runSliceOnSlots(pages, [activePageIdx])}
          >
            {running ? (
              <>
                <Loader2 className="size-3 animate-spin" />
                {copy.slicing}
              </>
            ) : (
              <>
                <Play className="size-3 fill-current" />
                {copy.sliceCurrent}
              </>
            )}
          </Button>

          {running ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="h-7 border-destructive/30 px-2.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={handleCancelRun}
            >
              <Square className="size-3 fill-current" />
              {copy.cancel}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Progress / Error Strips */}
      {progress && running ? (
        <div className="flex items-center justify-between gap-4 border-b border-blue-200/70 bg-blue-50/75 px-4 py-1.5 text-xs text-blue-800">
          <div className="flex items-center gap-2 font-medium">
            <Loader2 className="size-3.5 animate-spin text-primary" />
            <span>{progress.message}</span>
          </div>
          {progress.modelProgress && !progress.modelProgress.fromCache ? (
            <span>{copy.firstDownloadHint}</span>
          ) : null}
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

      {totalPdfPages !== undefined && totalPdfPages > pages.length ? (
        <div
          role="alert"
          className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900"
        >
          {locale === "zh"
            ? `此 PDF 共 ${totalPdfPages} 页。受浏览器内存限制，仅加载前 ${pages.length} 页，切题和导出也仅包含这些页。`
            : `This PDF has ${totalPdfPages} pages. Only the first ${pages.length} are loaded and available for slicing and export.`}
        </div>
      ) : null}

      {ultraTallWarning ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/25 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-3.5 shrink-0 text-amber-600" />
            <span>
              {locale === "zh"
                ? `检测到超长拼接截图（${ultraTallWarning.width} × ${ultraTallWarning.height}）。开源版为单页端侧模型，不支持超长图自动拆页；请先拆分为单页图片或转 PDF 上传。`
                : `Ultra-tall stitched image detected (${ultraTallWarning.width} × ${ultraTallWarning.height}). The open-source single-page engine does not auto-slice long screenshots — please split into single pages or upload a PDF.`}
            </span>
          </div>
          <Link
            to={localizedPath("/compare")}
            className="shrink-0 font-semibold text-primary underline-offset-4 hover:underline"
          >
            {locale === "zh" ? "了解商用版自动拆页 →" : "See Commercial Pro auto-slicing →"}
          </Link>
        </div>
      ) : null}

      {pages.some((slot) => slot.result?.warnings?.length) && (
        <div
          role="status"
          className="max-h-24 overflow-y-auto break-words border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900"
        >
          <strong>{locale === "zh" ? "切题提示" : "Processing warnings"}</strong>
          {pages.map(({ asset, result }) =>
            result?.warnings?.map((warning, index) => {
              const message = warningLabel(warning, locale);
              const summary = `${asset.label} · ${message}`;
              const key = `${asset.pageIndex}-${index}`;
              return message === warning ? (
                <p key={key}>{summary}</p>
              ) : (
                <details key={key}>
                  <summary className="cursor-pointer">{summary}</summary>
                  {warning}
                </details>
              );
            }),
          )}
        </div>
      )}
      {errorMsg ? (
        <div
          role="alert"
          className="border-b border-destructive/20 bg-destructive/10 px-4 py-1.5 text-xs font-medium text-destructive"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Main Body: Live Split Workbench OR Full-Height Structure JSON */}
      {viewMode === "live" ? (
        <>
          {/* Row 2: Slim Layer & Box Editing Bar */}
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-border bg-background px-3 py-1.5 sm:px-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {layerItems.map((layer) => (
                <button
                  key={layer.key}
                  type="button"
                  aria-pressed={layer.active}
                  onClick={layer.toggle}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium transition-all cursor-pointer",
                    layer.active
                      ? layer.activeClass
                      : "border-border bg-background text-muted-foreground opacity-55 hover:opacity-100",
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

            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1.5 hidden xl:inline text-[11px] text-muted-foreground">
                {copy.editHint}
              </span>
              <Button
                type="button"
                variant={multiSelectMode ? "secondary" : "ghost"}
                size="xs"
                aria-pressed={multiSelectMode}
                className={cn(
                  multiSelectMode &&
                    "border border-primary/25 bg-primary/10 text-primary hover:bg-primary/15",
                )}
                onClick={() => setMultiSelectMode((v) => !v)}
              >
                <CheckSquare className="size-3.5" />
                {copy.multiSelect}
              </Button>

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
                className="disabled:pointer-events-auto disabled:cursor-not-allowed"
                disabled={!canMerge}
                title={
                  canMerge
                    ? undefined
                    : locale === "zh"
                      ? "请选择同一父节点下两个或更多类型兼容的同级节点"
                      : "Select two or more compatible sibling nodes with the same parent"
                }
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

              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={!canUndo}
                title={locale === "zh" ? "撤销 (Ctrl+Z)" : "Undo (Ctrl+Z)"}
                onClick={handleUndo}
              >
                <Undo2 className="size-3.5" />
                {copy.undo}
              </Button>

              <Separator orientation="vertical" className="mx-1 hidden h-4 sm:block" />

              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={!canExport}
                onClick={handleExportJson}
              >
                <Download className="size-3" />
                {copy.exportJson}
              </Button>
            </div>
          </div>

          {/* Full Remaining Height Split Grid */}
          <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] xl:grid-cols-[minmax(0,1fr)_460px]">
            {/* Left Canvas */}
            <div className="canvas-dot-grid flex items-start justify-center overflow-auto p-2.5 sm:p-6">
              {activeSlot ? (
                <div
                  ref={overlayRef}
                  className="relative inline-block max-w-full select-none rounded-sm bg-white shadow-md ring-1 ring-slate-900/10"
                  onPointerMove={handleOverlayPointerMove}
                  onPointerUp={handleOverlayPointerUp}
                  onPointerCancel={handleOverlayPointerUp}
                  onLostPointerCapture={handleOverlayPointerUp}
                  onPointerDown={(e) => {
                    if (
                      e.button === 0 &&
                      !dragState &&
                      (e.target === e.currentTarget || e.target instanceof HTMLImageElement)
                    )
                      setSelectedIds([]);
                  }}
                >
                  <img
                    className="block max-h-[58vh] w-auto max-w-full lg:max-h-[calc(100vh-11.5rem)]"
                    src={activeSlot.asset.previewUrl}
                    alt={docName}
                    draggable={false}
                  />

                  {flatActiveNodes.map((node) => {
                    if (node.nodeType === "section" && !showSections) return null;
                    if (
                      (node.nodeType === "question" || node.nodeType === "material") &&
                      !showQuestions
                    )
                      return null;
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
                          onPointerDown={(e) => handleBoxPointerDown(e, node, bIdx, "move")}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="slice-box-tag">{tag}</span>
                          <span
                            className="slice-box-handle"
                            onPointerDown={(e) => handleBoxPointerDown(e, node, bIdx, "se")}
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
                                    exportCrop(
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
                  className="my-auto flex max-w-md flex-col items-center gap-2 rounded-xl border-2 border-dashed border-border bg-background/85 p-10 text-center transition-colors hover:border-primary/50 cursor-pointer"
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

            {/* Right Hierarchy Tree Inspector */}
            <aside className="flex min-h-[420px] flex-col border-t border-border bg-background lg:min-h-0 lg:border-t-0 lg:border-l">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5 sm:px-4">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-foreground">{copy.hierarchyTitle}</h2>
                  {activeResult ? (
                    <Badge
                      variant={activeResult.backendUsed === "webgpu" ? "emerald" : "amber"}
                      className="font-mono text-[10px]"
                    >
                      {activeResult.backendUsed === "webgpu" ? "WebGPU" : "CPU (WASM)"}
                      {totalLatencyMs !== null ? ` · ${totalLatencyMs}ms` : ""}
                    </Badge>
                  ) : null}
                </div>

                <div className="flex items-center gap-2.5">
                  <label
                    htmlFor="playground-show-crops"
                    className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer"
                  >
                    <Switch
                      id="playground-show-crops"
                      checked={showCrops}
                      onCheckedChange={setShowCrops}
                    />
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

              <div className="grid grid-cols-4 divide-x divide-border border-b border-border bg-muted/30">
                <div className="px-2 py-2 text-center">
                  <div className="font-mono text-base font-bold text-violet-600">
                    {stats.sections}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{copy.statSections}</div>
                </div>
                <div className="px-2 py-2 text-center">
                  <div className="font-mono text-base font-bold text-primary">
                    {stats.questions}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{copy.statQuestions}</div>
                </div>
                <div className="px-2 py-2 text-center">
                  <div className="font-mono text-base font-bold text-teal-600">
                    {stats.subQuestions}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{copy.statSubQuestions}</div>
                </div>
                <div className="px-2 py-2 text-center">
                  <div className="font-mono text-base font-bold text-rose-600">{stats.figures}</div>
                  <div className="text-[11px] text-muted-foreground">{copy.statFigures}</div>
                </div>
              </div>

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
                    previewNodes={dragState?.previewNodes ?? activeNodes}
                    onExportCrop={exportCrop}
                    copy={copy}
                    onSelect={(id, multi) => {
                      if (multi || multiSelectMode) {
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
                  <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-3 px-6 text-center">
                    <div className="flex size-11 items-center justify-center rounded-xl border border-border bg-muted/60 text-muted-foreground">
                      <Layers className="size-5" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-foreground">
                        {errorMsg
                          ? locale === "zh"
                            ? "处理失败"
                            : "Processing failed"
                          : activeResult
                            ? locale === "zh"
                              ? "未检测到题目"
                              : "No questions detected"
                            : running
                              ? copy.slicing
                              : copy.emptyTreeTitle}
                      </h3>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {errorMsg || activeResult
                          ? locale === "zh"
                            ? "请重试或手动添加题框。"
                            : "Try again or add a box manually."
                          : running
                            ? null
                            : copy.emptyTreeHint}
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
        </>
      ) : (
        <div className="flex flex-1 min-h-0 flex-col bg-[#0b1120]">
          <CodeBlock
            code={structureJsonString}
            language="json"
            filename={`${docName || "exam"}.examslice.json · ${stats.questions}Q / ${stats.subQuestions}Sub / ${stats.figures}Fig`}
            framed={false}
            className="flex flex-1 min-h-0 flex-col"
            preClassName="flex-1 overflow-auto"
            headerRight={
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={!canExport}
                onClick={handleExportJson}
                className="h-6 px-2 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <Download className="size-3" />
                {copy.exportJson}
              </Button>
            }
          />
        </div>
      )}
    </div>
  );
}

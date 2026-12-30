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
  DEFAULT_MODEL_MANIFEST,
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
import { renderPdfFileToPages, type RenderedPageAsset } from "./pdfRenderer.js";
import { StudioWorkerClient } from "./slicerWorkerClient.js";

type ModelSource = "local" | ModelMirror;
type EngineMode = "local" | "byok" | "pro";

interface PageSlot {
  asset: RenderedPageAsset;
  result: PageSliceResult | null;
  nodes: QuestionNode[];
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

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exports a single-box or cross-column multi-box question as one vertically stitched PNG crop.
 */
async function exportQuestionCropPng(
  imageData: ImageData,
  bboxes: readonly BBox[],
  filename: string,
): Promise<void> {
  if (bboxes.length === 0) return;

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = imageData.width;
  srcCanvas.height = imageData.height;
  srcCanvas.getContext("2d")?.putImageData(imageData, 0, 0);

  const rects = bboxes.map((bbox) => {
    const x1 = Math.max(0, Math.floor(bbox[0]));
    const y1 = Math.max(0, Math.floor(bbox[1]));
    const x2 = Math.min(imageData.width, Math.ceil(bbox[2]));
    const y2 = Math.min(imageData.height, Math.ceil(bbox[3]));
    return { x1, y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
  });

  const gap = 8;
  const outW = Math.max(...rects.map((r) => r.w));
  const outH = rects.reduce((acc, r) => acc + r.h, 0) + gap * Math.max(0, rects.length - 1);

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, outW, outH);
  let yCursor = 0;
  for (const r of rects) {
    ctx.drawImage(srcCanvas, r.x1, r.y1, r.w, r.h, 0, yCursor, r.w, r.h);
    yCursor += r.h + gap;
  }

  const blob = await new Promise<Blob | null>((resolve) => outCanvas.toBlob(resolve, "image/png"));
  if (blob) {
    downloadBlob(blob, filename);
  }
}

export function App() {
  const probeSlicer = useMemo(() => createExamSlicer(), []);
  const workerRef = useRef<StudioWorkerClient | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const [capability, setCapability] = useState<WebGpuCapability | null>(null);
  const [modelSource, setModelSource] = useState<ModelSource>("local");
  const [engineMode, setEngineMode] = useState<EngineMode>("local");
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [enableOcr, setEnableOcr] = useState<boolean>(true);
  const [enableNeuralGrouper, setEnableNeuralGrouper] = useState<boolean>(true);
  const [showSubBoxes, setShowSubBoxes] = useState<boolean>(true);
  const [showFigures, setShowFigures] = useState<boolean>(true);

  const [byokBaseUrl, setByokBaseUrl] = useState<string>("http://127.0.0.1:11434/v1");
  const [byokModel, setByokModel] = useState<string>("qwen2.5vl");
  const [byokApiKey, setByokApiKey] = useState<string>("");
  const [proEndpoint, setProEndpoint] = useState<string>("https://api.examslice.dev");
  const [proApiKey, setProApiKey] = useState<string>("");

  const [docName, setDocName] = useState<string>("exam.png");
  const [pages, setPages] = useState<PageSlot[]>([]);
  const [activePageIdx, setActivePageIdx] = useState<number>(0);

  const [running, setRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<SliceProgressEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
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

  const loadSelectedFile = async (file: File) => {
    try {
      setErrorMsg(null);
      setSelectedIds([]);
      setDocName(file.name);
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (isPdf) {
        setRunning(true);
        setProgress({ stage: "load_models", message: `Rendering PDF pages (${file.name})...` });
        const rendered = await renderPdfFileToPages(file);
        setPages(rendered.map((asset) => ({ asset, result: null, nodes: [] })));
        setActivePageIdx(0);
        setRunning(false);
        setProgress(null);
      } else {
        const asset = await decodeImageFile(file);
        setPages([{ asset, result: null, nodes: [] }]);
        setActivePageIdx(0);
      }
    } catch (err) {
      setRunning(false);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void loadSelectedFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (file) void loadSelectedFile(file);
  };

  const slicePageIndices = async (indices: number[]) => {
    if (indices.length === 0 || running) return;
    setRunning(true);
    setErrorMsg(null);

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
        const slot = pages[pageIdx];
        if (!slot) continue;

        const prefix = indices.length > 1 ? `[Page ${pageIdx + 1}/${pages.length}] ` : "";
        const res = await client.sliceImageData(
          slot.asset.imageData,
          {
            enableOcr,
            enableAntiMergeSplit: true,
            enableNeuralGrouper,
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
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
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
    const baseName = docName.replace(/\.[^.]+$/, "");
    if (pages.length === 1 && activeSlot?.result) {
      const payload: PageSliceResult = { ...activeSlot.result, nodes: activeSlot.nodes };
      downloadBlob(
        new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
        `${baseName}.examslice.json`,
      );
      return;
    }
    const multiPayload = {
      schemaVersion: "0.1.0",
      documentName: docName,
      pageCount: pages.length,
      pages: pages.map((slot) => ({
        pageIndex: slot.asset.pageIndex,
        width: slot.asset.width,
        height: slot.asset.height,
        result: slot.result ? { ...slot.result, nodes: slot.nodes } : null,
      })),
    };
    downloadBlob(
      new Blob([JSON.stringify(multiPayload, null, 2)], { type: "application/json" }),
      `${baseName}.multipage.examslice.json`,
    );
  };

  const activeNodes = activeSlot?.nodes ?? [];
  const activeResult = activeSlot?.result ?? null;
  const flatActiveNodes = useMemo(() => flattenNodes(activeNodes), [activeNodes]);
  const totalQuestions = useMemo(() => countQuestions(activeNodes), [activeNodes]);
  const isComplexPage =
    (activeResult?.warnings.length ?? 0) > 0 ||
    flatActiveNodes.reduce((sum, n) => sum + n.figureBboxes.length, 0) >= 4;

  const renderTreeNode = (node: QuestionNode, depth = 0) => {
    const isSelected = selectedIds.includes(node.id);
    const hasCrossCol = node.bboxes.length > 1;
    return (
      <li key={node.id} className={`tree-branch depth-${Math.min(depth, 2)}`}>
        <div
          className={`node-item node-type-${node.nodeType} ${isSelected ? "node-item-selected" : ""}`}
          onClick={(e) => {
            e.stopPropagation();
            if (e.shiftKey || e.metaKey || e.ctrlKey) {
              setSelectedIds((prev) =>
                prev.includes(node.id) ? prev.filter((id) => id !== node.id) : [...prev, node.id],
              );
            } else {
              setSelectedIds([node.id]);
            }
          }}
        >
          <div className="node-head">
            <div className="node-title-row">
              <strong>{node.label}</strong>
              {hasCrossCol ? <span className="pill pill-stitch">跨栏 {node.bboxes.length}段</span> : null}
              {node.figureBboxes.length > 0 ? (
                <span className="pill pill-figure">附图 {node.figureBboxes.length}</span>
              ) : null}
            </div>
            <div className="node-actions">
              <span className={`pill pill-${node.nodeType}`}>{node.nodeType}</span>
              {activeSlot && node.bboxes.length > 0 ? (
                <button
                  className="btn btn-xs"
                  onClick={(e) => {
                    e.stopPropagation();
                    void exportQuestionCropPng(
                      activeSlot.asset.imageData,
                      node.bboxes,
                      `p${activeSlot.asset.pageIndex + 1}_${node.id}.png`,
                    );
                  }}
                >
                  PNG
                </button>
              ) : null}
            </div>
          </div>
          {activeSlot && node.figureBboxes.length > 0 ? (
            <div className="figure-actions">
              {node.figureBboxes.map((figBox, fIdx) => (
                <button
                  key={`${node.id}_fig_${fIdx}`}
                  className="btn btn-xs btn-figure"
                  onClick={(e) => {
                    e.stopPropagation();
                    void exportQuestionCropPng(
                      activeSlot.asset.imageData,
                      [figBox],
                      `p${activeSlot.asset.pageIndex + 1}_${node.id}_fig${fIdx + 1}.png`,
                    );
                  }}
                >
                  图{fIdx + 1} PNG
                </button>
              ))}
            </div>
          ) : null}
          {node.text ? <p className="node-text">{node.text}</p> : null}
        </div>
        {node.children.length > 0 ? (
          <ul className="tree-children">
            {node.children.map((child) => renderTreeNode(child, depth + 1))}
          </ul>
        ) : null}
      </li>
    );
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <h1 className="brand">ExamSlice Studio</h1>
          <p className="subtitle">
            Local-first WebGPU exam-paper &amp; PDF question splitting in your browser · Apache-2.0
          </p>
        </div>
        <div className="badge-row">
          <span className={`badge ${capability?.webgpuSupported ? "badge-ok" : "badge-warn"}`}>
            {capability
              ? capability.webgpuSupported
                ? `WebGPU Ready · ${capability.adapterName}`
                : "WASM Fallback Ready"
              : "Probing WebGPU..."}
          </span>
          <select
            className="select"
            value={modelSource}
            onChange={(e) => setModelSource(e.target.value as ModelSource)}
            title="ONNX Model Source"
          >
            <option value="local">Local Dev (/models)</option>
            <option value="huggingface">Hugging Face Mirror</option>
            <option value="modelscope">ModelScope Mirror (CN)</option>
          </select>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={enableOcr}
              onChange={(e) => setEnableOcr(e.target.checked)}
            />
            PP-OCRv5
          </label>
          <label className="checkbox-label" title="Use lightweight neural ONNX Layout-Tree Grouper">
            <input
              type="checkbox"
              checked={enableNeuralGrouper}
              onChange={(e) => setEnableNeuralGrouper(e.target.checked)}
            />
            Neural Tree
          </label>
          <button
            className="btn btn-sm"
            onClick={() => setShowSettings((prev) => !prev)}
          >
            Engine: {engineMode === "local" ? "Local Free" : engineMode === "byok" ? "BYOK VLM" : "Pro Cloud"}
          </button>
          <button
            className="btn btn-primary"
            disabled={!activeSlot || running}
            onClick={() => void slicePageIndices([activePageIdx])}
          >
            {running ? "Slicing..." : "Slice Page"}
          </button>
          {pages.length > 1 ? (
            <button
              className="btn"
              disabled={running}
              onClick={() => void slicePageIndices(pages.map((_, idx) => idx))}
            >
              Slice All ({pages.length})
            </button>
          ) : null}
        </div>
      </header>

      {showSettings ? (
        <section className="settings-panel">
          <div className="mode-tabs">
            <button
              className={`btn btn-sm ${engineMode === "local" ? "btn-primary" : ""}`}
              onClick={() => setEngineMode("local")}
            >
              100% Local WebGPU/WASM (Free)
            </button>
            <button
              className={`btn btn-sm ${engineMode === "byok" ? "btn-primary" : ""}`}
              onClick={() => setEngineMode("byok")}
            >
              Local + BYOK VLM (OpenAI / Ollama)
            </button>
            <button
              className={`btn btn-sm ${engineMode === "pro" ? "btn-primary" : ""}`}
              onClick={() => setEngineMode("pro")}
            >
              ExamSlice Pro Cloud (97%+ F1)
            </button>
          </div>
          {engineMode === "byok" ? (
            <div className="field-row">
              <label>
                <span>OpenAI-Compatible Base URL</span>
                <input
                  className="input"
                  value={byokBaseUrl}
                  onChange={(e) => setByokBaseUrl(e.target.value)}
                  placeholder="http://127.0.0.1:11434/v1"
                />
              </label>
              <label>
                <span>Model</span>
                <input
                  className="input"
                  value={byokModel}
                  onChange={(e) => setByokModel(e.target.value)}
                  placeholder="qwen2.5vl / gpt-4o"
                />
              </label>
              <label>
                <span>API Key (optional for local Ollama)</span>
                <input
                  className="input"
                  type="password"
                  value={byokApiKey}
                  onChange={(e) => setByokApiKey(e.target.value)}
                  placeholder="sk-..."
                />
              </label>
            </div>
          ) : null}
          {engineMode === "pro" ? (
            <div className="field-row">
              <label>
                <span>Pro Cloud Endpoint</span>
                <input
                  className="input"
                  value={proEndpoint}
                  onChange={(e) => setProEndpoint(e.target.value)}
                  placeholder="https://api.examslice.dev"
                />
              </label>
              <label>
                <span>Pro API Key</span>
                <input
                  className="input"
                  type="password"
                  value={proApiKey}
                  onChange={(e) => setProApiKey(e.target.value)}
                  placeholder="pk_live_..."
                />
              </label>
            </div>
          ) : null}
        </section>
      ) : null}

      {progress && running ? (
        <div className="progress-banner">
          <span>{progress.message}</span>
          {typeof progress.progress === "number" ? (
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${Math.round(progress.progress * 100)}%` }}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {errorMsg ? <div className="error-banner">{errorMsg}</div> : null}

      {pages.length > 1 ? (
        <div className="page-strip">
          {pages.map((slot, idx) => (
            <button
              key={slot.asset.pageIndex}
              className={`page-chip ${idx === activePageIdx ? "page-chip-active" : ""}`}
              onClick={() => {
                setActivePageIdx(idx);
                setSelectedIds([]);
              }}
            >
              <span>{slot.asset.label}</span>
              <span className="pill">
                {slot.result ? `${countQuestions(slot.nodes)} Q` : "pending"}
              </span>
            </button>
          ))}
        </div>
      ) : null}

      <main className="grid">
        <section className="card">
          <div className="card-head">
            <h2>1. Exam Page &amp; Interactive Boxes</h2>
            <div className="toolbar">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={showSubBoxes}
                  onChange={(e) => setShowSubBoxes(e.target.checked)}
                />
                Sub-Q
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={showFigures}
                  onChange={(e) => setShowFigures(e.target.checked)}
                />
                Figures
              </label>
              <button className="btn btn-sm" disabled={!activeSlot} onClick={handleAddManualBox}>
                + Box
              </button>
              <button
                className="btn btn-sm"
                disabled={selectedIds.length < 2}
                onClick={handleMergeSelected}
              >
                Merge ({selectedIds.length})
              </button>
              <button
                className="btn btn-sm btn-danger"
                disabled={selectedIds.length === 0}
                onClick={handleDeleteSelected}
              >
                Delete
              </button>
            </div>
          </div>

          <label
            className="upload-box"
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
          >
            <input type="file" accept="image/*,application/pdf,.pdf" onChange={handleFileChange} />
            <span>
              {activeSlot
                ? `${docName} · ${activeSlot.asset.label} (${activeSlot.asset.width}×${activeSlot.asset.height}) — click or drop image/PDF to replace`
                : "Drop or select an exam image (PNG/JPG/WebP) or multi-page PDF — 100% local"}
            </span>
          </label>

          {activeSlot ? (
            <div
              ref={overlayRef}
              className="canvas-stage"
              onMouseMove={handleOverlayMouseMove}
              onMouseUp={handleOverlayMouseUp}
              onMouseLeave={handleOverlayMouseUp}
              onClick={() => setSelectedIds([])}
            >
              <img
                className="preview-img"
                src={activeSlot.asset.previewUrl}
                alt="Exam page"
                draggable={false}
              />
              {flatActiveNodes.map((node) => {
                if (node.nodeType === "sub_question" && !showSubBoxes) {
                  return null;
                }
                const selected = selectedIds.includes(node.id);
                return node.bboxes.map((box, bIdx) => {
                  const left = `${(box[0] / activeSlot.asset.width) * 100}%`;
                  const top = `${(box[1] / activeSlot.asset.height) * 100}%`;
                  const width = `${((box[2] - box[0]) / activeSlot.asset.width) * 100}%`;
                  const height = `${((box[3] - box[1]) / activeSlot.asset.height) * 100}%`;
                  const tag =
                    node.bboxes.length > 1 ? `${node.label} (${bIdx + 1}/${node.bboxes.length})` : node.label;
                  return (
                    <div
                      key={`${node.id}_${bIdx}`}
                      className={`bbox-overlay bbox-${node.nodeType} ${selected ? "bbox-selected" : ""}`}
                      style={{ left, top, width, height }}
                      onMouseDown={(e) => handleBoxMouseDown(e, node, bIdx, "move")}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="bbox-tag">{tag}</span>
                      <span
                        className="bbox-handle"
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
                            key={`${node.id}_fig_overlay_${fIdx}`}
                            className="bbox-figure"
                            style={{ left, top, width, height }}
                            title={`${node.label} 附图 ${fIdx + 1}（点击导出 PNG）`}
                          >
                            <button
                              type="button"
                              className="bbox-figure-tag"
                              onClick={(e) => {
                                e.stopPropagation();
                                void exportQuestionCropPng(
                                  activeSlot.asset.imageData,
                                  [figBox],
                                  `p${activeSlot.asset.pageIndex + 1}_${node.id}_fig${fIdx + 1}.png`,
                                );
                              }}
                            >
                              {node.label}·图{fIdx + 1}
                            </button>
                          </div>
                        );
                      }),
                    )
                : null}
            </div>
          ) : (
            <div className="placeholder">
              Upload any exam page image or multi-page PDF above, then click{" "}
              <strong>Slice Page</strong> to run PP-DocLayout + batched PP-OCRv5 directly on your
              browser GPU/WASM. Shift-click boxes to merge, drag to move or resize.
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>2. Extracted Hierarchy ({totalQuestions} Q)</h2>
            <button
              className="btn btn-sm"
              disabled={!pages.some((p) => p.result !== null)}
              onClick={handleExportJson}
            >
              Export JSON
            </button>
          </div>

          {activeResult ? (
            <div className="result-meta">
              <span>Backend: {activeResult.backendUsed}</span>
              <span>Blocks: {activeResult.atomicBlocks.length}</span>
              {activeResult.stageTimings.map((t) => (
                <span key={t.stage}>
                  {t.stage}: {t.durationMs}ms
                </span>
              ))}
            </div>
          ) : (
            <div className="manifest-box">
              <strong>Verified FP16 ONNX Artifacts (Apache-2.0)</strong>
              <ul>
                {DEFAULT_MODEL_MANIFEST.artifacts
                  .filter((a) => a.required)
                  .map((a) => (
                    <li key={a.id}>
                      <code>{a.filename}</code> ({(a.sizeBytes / (1024 * 1024)).toFixed(1)} MB)
                    </li>
                  ))}
              </ul>
            </div>
          )}

          {isComplexPage ? (
            <div className="pro-banner">
              <strong>Complex multi-figure layout detected</strong> — Local WebGPU mode gives fast
              free cuts with manual box editing. For 97%+ zero-edit accuracy, handwriting erasure,
              LaTeX transcription &amp; Word export, switch Engine to <strong>Pro Cloud</strong> or
              call <code>createExamSlicer(&#123; mode: &quot;pro&quot; &#125;)</code>.
            </div>
          ) : null}

          <ul className="node-list">{activeNodes.map((node) => renderTreeNode(node, 0))}</ul>
        </section>
      </main>
    </div>
  );
}

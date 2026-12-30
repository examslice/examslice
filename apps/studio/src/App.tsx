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
  createExamSlicer,
  deleteQuestionNode,
  mergeQuestionNodes,
  updateNodeBbox,
  type BBox,
  type ModelMirror,
  type PageSliceResult,
  type QuestionNode,
  type SliceProgressEvent,
  type WebGpuCapability,
} from "examslice";
import { StudioWorkerClient } from "./slicerWorkerClient.js";

type ModelSource = "local" | ModelMirror;

async function decodeImageFile(file: File): Promise<{
  url: string;
  imageData: ImageData;
  width: number;
  height: number;
}> {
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
  return { url, imageData, width, height };
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportQuestionCropPng(
  imageData: ImageData,
  bbox: BBox,
  filename: string,
): Promise<void> {
  const x1 = Math.max(0, Math.floor(bbox[0]));
  const y1 = Math.max(0, Math.floor(bbox[1]));
  const x2 = Math.min(imageData.width, Math.ceil(bbox[2]));
  const y2 = Math.min(imageData.height, Math.ceil(bbox[3]));
  const w = Math.max(1, x2 - x1);
  const h = Math.max(1, y2 - y1);

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = imageData.width;
  srcCanvas.height = imageData.height;
  srcCanvas.getContext("2d")?.putImageData(imageData, 0, 0);

  const outCanvas = document.createElement("canvas");
  outCanvas.width = w;
  outCanvas.height = h;
  outCanvas.getContext("2d")?.drawImage(srcCanvas, x1, y1, w, h, 0, 0, w, h);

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
  const [enableOcr, setEnableOcr] = useState<boolean>(true);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageData, setImageData] = useState<ImageData | null>(null);
  const [fileName, setFileName] = useState<string>("exam.png");

  const [running, setRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<SliceProgressEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<PageSliceResult | null>(null);
  const [nodes, setNodes] = useState<QuestionNode[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [dragState, setDragState] = useState<{
    nodeId: string;
    mode: "move" | "se";
    startX: number;
    startY: number;
    origBox: BBox;
  } | null>(null);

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

  const loadSelectedFile = async (file: File) => {
    try {
      setErrorMsg(null);
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      const decoded = await decodeImageFile(file);
      setImageUrl(decoded.url);
      setImageData(decoded.imageData);
      setFileName(file.name);
      setResult(null);
      setNodes([]);
      setSelectedIds([]);
    } catch (err) {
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

  const handleRunSlice = async () => {
    if (!imageData || running) return;
    setRunning(true);
    setErrorMsg(null);
    setProgress({ stage: "load_models", message: "Initializing local WebGPU/WASM runtime..." });

    try {
      if (!workerRef.current) {
        workerRef.current = new StudioWorkerClient();
      }
      const client = workerRef.current;
      await client.init(
        {
          modelBaseUrl: modelSource === "local" ? "/models" : undefined,
          mirror: modelSource === "local" ? "huggingface" : modelSource,
          preferredBackend: "auto",
          verifySha256: true,
        },
        (ev) => setProgress(ev),
      );
      const res = await client.sliceImageData(
        imageData,
        { enableOcr, enableAntiMergeSplit: true },
        (ev) => setProgress(ev),
      );
      setResult(res);
      setNodes(res.nodes);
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
    mode: "move" | "se",
  ) => {
    event.stopPropagation();
    const box = node.bboxes[0];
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
      mode,
      startX: event.clientX,
      startY: event.clientY,
      origBox: box,
    });
  };

  const handleOverlayMouseMove = (event: ReactMouseEvent) => {
    if (!dragState || !overlayRef.current || !imageData) return;
    const rect = overlayRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = ((event.clientX - dragState.startX) / rect.width) * imageData.width;
    const dy = ((event.clientY - dragState.startY) / rect.height) * imageData.height;
    const [x1, y1, x2, y2] = dragState.origBox;

    const nextBox: BBox =
      dragState.mode === "move"
        ? [x1 + dx, y1 + dy, x2 + dx, y2 + dy]
        : [x1, y1, Math.max(x1 + 24, x2 + dx), Math.max(y1 + 24, y2 + dy)];

    setNodes((prev) =>
      updateNodeBbox(prev, dragState.nodeId, nextBox, imageData.width, imageData.height),
    );
  };

  const handleOverlayMouseUp = () => {
    if (dragState) setDragState(null);
  };

  const handleMergeSelected = () => {
    if (selectedIds.length < 2) return;
    setNodes((prev) => mergeQuestionNodes(prev, selectedIds));
    setSelectedIds([]);
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    setNodes((prev) => {
      let next = prev;
      for (const id of selectedIds) {
        next = deleteQuestionNode(next, id);
      }
      return next;
    });
    setSelectedIds([]);
  };

  const handleAddManualBox = () => {
    if (!imageData) return;
    const box: BBox = [
      imageData.width * 0.1,
      imageData.height * 0.1,
      imageData.width * 0.55,
      imageData.height * 0.28,
    ];
    setNodes((prev) => addManualQuestionNode(prev, box, imageData.width, imageData.height));
  };

  const handleExportJson = () => {
    if (!result) return;
    const payload: PageSliceResult = { ...result, nodes };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    downloadBlob(blob, `${fileName.replace(/\.[^.]+$/, "")}.examslice.json`);
  };

  const questionNodes = nodes.filter((n) => n.nodeType === "question");
  const isComplexPage =
    (result?.warnings.length ?? 0) > 0 ||
    nodes.reduce((sum, n) => sum + n.figureBboxes.length, 0) >= 4;

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <h1 className="brand">ExamSlice Studio</h1>
          <p className="subtitle">
            Local-first WebGPU exam-paper question splitting in your browser · Apache-2.0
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
          <button
            className="btn btn-primary"
            disabled={!imageData || running}
            onClick={() => void handleRunSlice()}
          >
            {running ? "Slicing locally..." : "Run Local Slice"}
          </button>
        </div>
      </header>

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

      <main className="grid">
        <section className="card">
          <div className="card-head">
            <h2>1. Exam Page &amp; Interactive Boxes</h2>
            <div className="toolbar">
              <button className="btn btn-sm" disabled={!imageData} onClick={handleAddManualBox}>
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
            <input type="file" accept="image/*" onChange={handleFileChange} />
            <span>
              {imageData
                ? `${fileName} (${imageData.width}×${imageData.height}) — click or drop to replace`
                : "Drop or select an exam page image (PNG / JPG / WebP) — 100% local"}
            </span>
          </label>

          {imageUrl && imageData ? (
            <div
              ref={overlayRef}
              className="canvas-stage"
              onMouseMove={handleOverlayMouseMove}
              onMouseUp={handleOverlayMouseUp}
              onMouseLeave={handleOverlayMouseUp}
              onClick={() => setSelectedIds([])}
            >
              <img className="preview-img" src={imageUrl} alt="Exam page" draggable={false} />
              {nodes.map((node) => {
                const box = node.bboxes[0];
                if (!box) return null;
                const left = `${(box[0] / imageData.width) * 100}%`;
                const top = `${(box[1] / imageData.height) * 100}%`;
                const width = `${((box[2] - box[0]) / imageData.width) * 100}%`;
                const height = `${((box[3] - box[1]) / imageData.height) * 100}%`;
                const selected = selectedIds.includes(node.id);
                return (
                  <div
                    key={node.id}
                    className={`bbox-overlay ${node.nodeType === "section" ? "bbox-section" : ""} ${selected ? "bbox-selected" : ""}`}
                    style={{ left, top, width, height }}
                    onMouseDown={(e) => handleBoxMouseDown(e, node, "move")}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="bbox-tag">{node.label}</span>
                    <span
                      className="bbox-handle"
                      onMouseDown={(e) => handleBoxMouseDown(e, node, "se")}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="placeholder">
              Upload any exam page image above, then click <strong>Run Local Slice</strong> to run
              PP-DocLayout + PP-OCRv5 directly on your browser GPU/WASM. Shift-click boxes to merge,
              drag to move or resize.
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>2. Extracted Questions ({questionNodes.length})</h2>
            <button className="btn btn-sm" disabled={!result} onClick={handleExportJson}>
              Export JSON
            </button>
          </div>

          {result ? (
            <div className="result-meta">
              <span>Backend: {result.backendUsed}</span>
              <span>Blocks: {result.atomicBlocks.length}</span>
              {result.stageTimings.map((t) => (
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
              LaTeX transcription &amp; Word export, upgrade seamlessly via{" "}
              <code>createExamSlicer(&#123; mode: &quot;pro&quot; &#125;)</code>.
            </div>
          ) : null}

          <ul className="node-list">
            {nodes.map((node) => {
              const box = node.bboxes[0];
              return (
                <li
                  key={node.id}
                  className={`node-item ${selectedIds.includes(node.id) ? "node-item-selected" : ""}`}
                  onClick={() => setSelectedIds([node.id])}
                >
                  <div className="node-head">
                    <strong>{node.label}</strong>
                    <div className="node-actions">
                      <span className="pill">{node.nodeType}</span>
                      {imageData && box ? (
                        <button
                          className="btn btn-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            void exportQuestionCropPng(imageData, box, `${node.id}.png`);
                          }}
                        >
                          PNG
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <p className="node-text">{node.text || "(figure / manual box)"}</p>
                </li>
              );
            })}
          </ul>
        </section>
      </main>
    </div>
  );
}

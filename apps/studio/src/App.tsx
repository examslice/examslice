import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import {
  DEFAULT_MODEL_MANIFEST,
  createExamSlicer,
  type AtomicBlock,
  type PageSliceResult,
  type WebGpuCapability,
} from "examslice";

const SAMPLE_BLOCKS: AtomicBlock[] = [
  {
    id: "S1",
    blockType: "title",
    bbox: [40, 40, 460, 82],
    text: "一、选择题",
    confidence: 0.99,
  },
  {
    id: "B1",
    blockType: "text",
    bbox: [40, 96, 460, 152],
    text: "1. 已知集合 A = {1, 2, 3}，B = {2, 3, 4}，则 A ∩ B =",
    confidence: 0.98,
  },
  {
    id: "B2",
    blockType: "text",
    bbox: [40, 158, 460, 196],
    text: "A. {1}   B. {2, 3}   C. {4}   D. {1, 2, 3, 4}",
    confidence: 0.97,
  },
  {
    id: "B3",
    blockType: "text",
    bbox: [540, 96, 960, 158],
    text: "2. 如图，在直角三角形 ABC 中，∠C = 90°，AB = 10，求 BC 的长度。",
    confidence: 0.98,
  },
  {
    id: "F1",
    blockType: "figure",
    bbox: [620, 172, 860, 340],
    text: "",
    confidence: 0.96,
  },
];

export function App() {
  const slicer = useMemo(() => createExamSlicer(), []);
  const [capability, setCapability] = useState<WebGpuCapability | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sampleResult, setSampleResult] = useState<PageSliceResult | null>(null);

  useEffect(() => {
    let active = true;
    void slicer.probeCapability().then((cap) => {
      if (active) setCapability(cap);
    });
    void slicer
      .sliceBlocks({ imageWidth: 1000, imageHeight: 420, blocks: SAMPLE_BLOCKS })
      .then((res) => {
        if (active) setSampleResult(res);
      });
    return () => {
      active = false;
    };
  }, [slicer]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(URL.createObjectURL(file));
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <h1 className="brand">ExamSlice Studio</h1>
          <p className="subtitle">Local-first WebGPU exam-paper question splitting in your browser</p>
        </div>
        <div className="badge-row">
          <span className={`badge ${capability?.webgpuSupported ? "badge-ok" : "badge-warn"}`}>
            {capability
              ? capability.webgpuSupported
                ? `WebGPU Ready · ${capability.adapterName}`
                : `WASM Fallback · ${capability.reason ?? "No WebGPU"}`
              : "Probing WebGPU..."}
          </span>
          <span className="badge badge-neutral">Apache-2.0</span>
        </div>
      </header>

      <main className="grid">
        <section className="card">
          <h2>1. Exam Page Input</h2>
          <p className="muted">
            100% local processing — images stay on your device. ONNX WebGPU inference hooks will
            plug directly into this canvas.
          </p>
          <label className="upload-box">
            <input type="file" accept="image/*" onChange={handleFileChange} />
            <span>Drop or select an exam page image (PNG / JPG / WebP)</span>
          </label>
          {previewUrl ? (
            <img className="preview-img" src={previewUrl} alt="Uploaded exam page preview" />
          ) : (
            <div className="placeholder">No local page uploaded yet. Showing built-in core smoke test on the right.</div>
          )}
        </section>

        <section className="card">
          <h2>2. Engine Status &amp; Core Output</h2>
          <div className="manifest-box">
            <strong>Configured ONNX Artifacts ({DEFAULT_MODEL_MANIFEST.artifacts.length})</strong>
            <ul>
              {DEFAULT_MODEL_MANIFEST.artifacts.map((artifact) => (
                <li key={artifact.id}>
                  <code>{artifact.filename}</code> — {artifact.name} ({artifact.license})
                </li>
              ))}
            </ul>
          </div>

          {sampleResult ? (
            <div className="result-box">
              <div className="result-meta">
                <span>Backend: {sampleResult.backendUsed}</span>
                <span>Nodes: {sampleResult.nodes.length}</span>
                <span>
                  Core time:{" "}
                  {sampleResult.stageTimings.reduce((acc, s) => acc + s.durationMs, 0).toFixed(2)} ms
                </span>
              </div>
              <ul className="node-list">
                {sampleResult.nodes.map((node) => (
                  <li key={node.id} className="node-item">
                    <div className="node-head">
                      <strong>{node.label}</strong>
                      <span className="pill">{node.nodeType}</span>
                    </div>
                    <p className="node-text">{node.text || "(figure only)"}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}

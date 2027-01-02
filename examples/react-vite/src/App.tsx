import { countQuestions, ExamSliceCanvas, useExamSlicer } from "@examslice/react";
import { useEffect, useRef, useState } from "react";

export function App() {
  const {
    status,
    backend,
    progress,
    result,
    nodes,
    reset,
    slice,
    updateNodeBox,
    mergeNodes,
    deleteNode,
    addManualNode,
  } = useExamSlicer({
    config: {
      mode: "local",
      mirror: "modelscope", // switch to "huggingface" outside China
      preferredBackend: "auto",
    },
  });

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drawMode, setDrawMode] = useState(false);

  const generation = useRef(0);
  const ownedUrl = useRef<string | null>(null);
  const [failure, setFailure] = useState("");

  function releasePreview() {
    generation.current++;
    if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current);
    ownedUrl.current = null;
  }

  useEffect(() => releasePreview, []);

  async function handleFileChange(file: File) {
    releasePreview();
    const page = generation.current;
    reset();
    setFailure("");
    setImageUrl(null);
    setSelectedIds([]);
    setDrawMode(false);
    try {
      await slice(file, { enableAntiMergeSplit: true, enableNeuralGrouper: true });
      if (page !== generation.current) return;
      ownedUrl.current = URL.createObjectURL(file);
      setImageUrl(ownedUrl.current);
    } catch (reason) {
      if (page !== generation.current || (reason instanceof Error && reason.name === "AbortError")) return;
      setFailure(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return (
    <main style={{ maxWidth: 960, margin: "24px auto", fontFamily: "system-ui, sans-serif" }}>
      <h1>ExamSlice + React</h1>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <input
          type="file"
          accept="image/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void handleFileChange(file);
          }}
        />
        <label style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
          <input
            type="checkbox"
            disabled={!imageUrl}
            checked={drawMode}
            onChange={(e) => setDrawMode(e.target.checked)}
          />
          Draw manual box
        </label>
        {selectedIds.length >= 2 && (
          <button
            type="button"
            onClick={() => {
              if (mergeNodes(selectedIds)) {
                setFailure("");
                setSelectedIds([]);
              } else {
                setFailure(
                  "Selected nodes cannot be merged (select sibling nodes of compatible types).",
                );
              }
            }}
          >
            Merge Selected ({selectedIds.length})
          </button>
        )}
        {selectedIds.length === 1 && (
          <button
            type="button"
            onClick={() => {
              if (deleteNode(selectedIds[0]!)) {
                setFailure("");
                setSelectedIds([]);
              }
            }}
          >
            Delete Selected
          </button>
        )}
      </div>

      <p style={{ color: "#475569", fontSize: 14 }}>
        Status: <strong>{status}</strong>
        {backend ? ` · Backend: ${backend}` : ""}
        {progress ? ` · ${progress.message}` : ""}
        {result ? ` · Questions: ${countQuestions(nodes)}` : ""}
      </p>

      {failure && <p role="alert">{failure}</p>}
      {imageUrl && result && (
        <div style={{ border: "1px solid #cbd5e1", borderRadius: 8, overflow: "hidden" }}>
          <ExamSliceCanvas
            key={imageUrl}
            imageSrc={imageUrl}
            imageWidth={result.imageWidth}
            imageHeight={result.imageHeight}
            nodes={nodes}
            selectedIds={selectedIds}
            editable
            drawMode={drawMode}
            onSelect={(id, { multi }) =>
              setSelectedIds((prev) =>
                multi ? (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]) : [id],
              )
            }
            onUpdateBbox={updateNodeBox}
            onAddManualBox={(bbox) => {
              addManualNode(bbox);
              setDrawMode(false);
            }}
          />
        </div>
      )}
    </main>
  );
}

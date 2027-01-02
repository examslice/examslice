import { countQuestions, ExamSliceCanvas, useExamSlicer } from "@examslice/react";
import { useEffect, useState } from "react";

export function App() {
  const {
    status,
    backend,
    progress,
    result,
    nodes,
    error,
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

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  async function handleFileChange(file: File) {
    setImageUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    setSelectedIds([]);
    await slice(file, { enableAntiMergeSplit: true, enableNeuralGrouper: true });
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
            if (file) void handleFileChange(file);
          }}
        />
        <label style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
          <input
            type="checkbox"
            checked={drawMode}
            onChange={(e) => setDrawMode(e.target.checked)}
          />
          Draw manual box
        </label>
        {selectedIds.length >= 2 && (
          <button
            type="button"
            onClick={() => {
              mergeNodes(selectedIds);
              setSelectedIds([]);
            }}
          >
            Merge Selected ({selectedIds.length})
          </button>
        )}
        {selectedIds.length === 1 && (
          <button
            type="button"
            onClick={() => {
              deleteNode(selectedIds[0]!);
              setSelectedIds([]);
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
      {error && <p style={{ color: "#dc2626" }}>{error.message}</p>}

      {imageUrl && result && (
        <div style={{ border: "1px solid #cbd5e1", borderRadius: 8, overflow: "hidden" }}>
          <ExamSliceCanvas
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

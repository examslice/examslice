export type ModelMirror = "huggingface" | "modelscope";

export interface ModelArtifact {
  id: string;
  name: string;
  filename: string;
  format: "onnx" | "text" | "json";
  precision: "fp16" | "int8" | "fp32" | "none";
  sizeBytes: number;
  sha256: string;
  license: string;
  required: boolean;
}

export interface ModelManifest {
  schemaVersion: string;
  defaultMirror: ModelMirror;
  mirrors: Record<ModelMirror, string>;
  artifacts: readonly ModelArtifact[];
}

export const DEFAULT_MODEL_MANIFEST: ModelManifest = {
  schemaVersion: "0.1.0",
  defaultMirror: "huggingface",
  mirrors: {
    huggingface: "https://huggingface.co/examslice/examslice-models/resolve/main",
    modelscope: "https://modelscope.cn/models/neatfold/examslice-models/resolve/master",
  },
  artifacts: [
    {
      id: "layout",
      name: "PP-DocLayout-Plus-L (FP16 ONNX)",
      filename: "pp_doclayout_plus_l_fp16.onnx",
      format: "onnx",
      precision: "fp16",
      sizeBytes: 65477191,
      sha256: "bca04749d698a455d4e651440d4f078a39f1e6128861dbfea4b98bd594ee3783",
      license: "Apache-2.0",
      required: true,
    },
    {
      id: "ocr-det",
      name: "PP-OCRv5 Detector (Weight-FP16 ONNX)",
      filename: "pp_ocr_v5_det_fp16.onnx",
      format: "onnx",
      precision: "fp16",
      sizeBytes: 44179993,
      sha256: "45ac34d0c39cdcd9f744e382605641fd02b948c9befec5fdbc625d35bd6baa58",
      license: "Apache-2.0",
      required: true,
    },
    {
      id: "ocr-rec",
      name: "PP-OCRv5 Recognizer (FP16 ONNX)",
      filename: "pp_ocr_v5_rec_fp16.onnx",
      format: "onnx",
      precision: "fp16",
      sizeBytes: 42348980,
      sha256: "d8f41845d2e445d194cde0395bbbf9e89cdabe63084e4adedf50291cfe65cc9f",
      license: "Apache-2.0",
      required: true,
    },
    {
      id: "ocr-dict",
      name: "PP-OCRv5 Character Dictionary",
      filename: "pp_ocr_v5_dict.txt",
      format: "text",
      precision: "none",
      sizeBytes: 74011,
      sha256: "17665d27ed39f0deb82007859992d626d3105d0ee4578c120b7c72138dc04d05",
      license: "Apache-2.0",
      required: true,
    },
    {
      id: "grouper",
      name: "ExamSlice 2D Layout-Graph Transformer (Weight-FP16 ONNX)",
      filename: "examslice_grouper_fp16.onnx",
      format: "onnx",
      precision: "fp16",
      sizeBytes: 3512684,
      sha256: "dffb1af1b88a01cf0b49d4ff05a8b738b8876227c50a526efd5d744d0e4afdd8",
      license: "Apache-2.0",
      required: true,
    },
    {
      id: "grouper-vocab",
      name: "ExamSlice 2D Layout-Graph Character Vocab",
      filename: "grouper_vocab.json",
      format: "json",
      precision: "none",
      sizeBytes: 25627,
      sha256: "141c201155484651a0f81b99bb1e2c85c1ddad4287c89b32f1cc734621485e35",
      license: "Apache-2.0",
      required: true,
    },
    {
      id: "dewarp",
      name: "UVDoc Page Dewarping (Weight-FP16 ONNX, Optional)",
      filename: "uvdoc_fp16.onnx",
      format: "onnx",
      precision: "fp16",
      sizeBytes: 16128500,
      sha256: "231e72af863888bfae585d7e11074ef0ded245ab83c1e4091e76d5d3ffc75e0c",
      license: "Apache-2.0",
      required: false,
    },
  ],
};

export function resolveArtifactUrl(
  artifact: ModelArtifact,
  manifest: ModelManifest = DEFAULT_MODEL_MANIFEST,
  mirror: ModelMirror = manifest.defaultMirror,
): string {
  const base = manifest.mirrors[mirror].replace(/\/+$/, "");
  return `${base}/${artifact.filename}`;
}

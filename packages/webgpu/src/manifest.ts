export type ModelMirror = "huggingface" | "modelscope";

export interface ModelArtifact {
  id: string;
  name: string;
  filename: string;
  format: "onnx" | "text";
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
    huggingface: "https://huggingface.co/examslice/models/resolve/main",
    modelscope: "https://modelscope.cn/models/examslice/models/resolve/master",
  },
  artifacts: [
    {
      id: "layout",
      name: "PP-DocLayout (ONNX)",
      filename: "pp_doclayout_fp16.onnx",
      format: "onnx",
      precision: "fp16",
      sizeBytes: 0,
      sha256: "",
      license: "Apache-2.0",
      required: true,
    },
    {
      id: "ocr-det",
      name: "PP-OCRv5 Detector (ONNX)",
      filename: "pp_ocr_v5_det_fp16.onnx",
      format: "onnx",
      precision: "fp16",
      sizeBytes: 0,
      sha256: "",
      license: "Apache-2.0",
      required: true,
    },
    {
      id: "ocr-rec",
      name: "PP-OCRv5 Recognizer (ONNX)",
      filename: "pp_ocr_v5_rec_fp16.onnx",
      format: "onnx",
      precision: "fp16",
      sizeBytes: 0,
      sha256: "",
      license: "Apache-2.0",
      required: true,
    },
    {
      id: "ocr-dict",
      name: "PP-OCRv5 Character Dictionary",
      filename: "pp_ocr_v5_dict.txt",
      format: "text",
      precision: "none",
      sizeBytes: 0,
      sha256: "",
      license: "Apache-2.0",
      required: true,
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

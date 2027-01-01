---
license: apache-2.0
tags:
  - onnx
  - webgpu
  - ocr
  - document-layout
  - examslice
---

# ExamSlice Pretrained FP16 ONNX Models (`examslice/examslice-models`)

Apache-2.0 ONNX model artifacts used by **[ExamSlice](https://github.com/examslice/examslice)** (`v0.1.5+`) for 100% browser-local WebGPU & CPU (WASM) exam-paper question splitting and multi-level nesting (`Section → Material / Question → Sub-Question → Linked Figures`).

- **Live Studio (EN)**: https://examslice.cc/
- **在线演示站 (中文)**: https://examslice.cc/zh-CN/
- **GitHub**: https://github.com/examslice/examslice
- **npm**: `pnpm add examslice`
- **ModelScope Mirror (CN)**: https://www.modelscope.cn/models/neatfold/examslice-models
- **Hugging Face**: https://huggingface.co/examslice/examslice-models

## What's New in ExamSlice `v0.1.5`

- **Monotonic Question-Number Consistency**: Prevents tightly spaced consecutive questions from merging while absorbing unnumbered continuation prose paragraphs inside multi-paragraph prompts.
- **Binding-Margin & Masthead Guards**: Filters outer sealing/binding-line bleed (`弥封线` / `密封线` / `装订线`), adjacent-page slivers, and pre-section masthead banners cleanly as ignored page furniture.
- **Browser In-Domain Pure-2D Grouper (`v0.5`, 3.35 MB)**: Handles 1/2/3-column spreads, `65/35` asymmetric workbooks, and `1+2` mixed layouts completely offline in WebGPU or multi-threaded CPU WASM.

## Quick Start

```ts
import { createExamSlicer } from "examslice";

const slicer = createExamSlicer({
  mode: "local",
  mirror: "huggingface", // or "modelscope" for CN users
  preferredBackend: "auto", // WebGPU -> multi-threaded CPU WASM fallback
});
```

## Artifacts (`manifest.json` v0.1.0)

| Filename | Model | Precision | Size | SHA-256 (prefix) | License | Required |
| :--- | :--- | :---: | :---: | :--- | :---: | :---: |
| `pp_doclayout_plus_l_fp16.onnx` | PP-DocLayout-Plus-L (FP16 ONNX) | fp16 | 62.44 MB | `bca04749d698a455...` | Apache-2.0 | Yes |
| `pp_ocr_v5_det_fp16.onnx` | PP-OCRv5 Detector (Weight-FP16 ONNX) | fp16 | 42.13 MB | `45ac34d0c39cdcd9...` | Apache-2.0 | Yes |
| `pp_ocr_v5_rec_fp16.onnx` | PP-OCRv5 Recognizer (FP16 ONNX) | fp16 | 40.39 MB | `d8f41845d2e445d1...` | Apache-2.0 | Yes |
| `pp_ocr_v5_dict.txt` | PP-OCRv5 Character Dictionary | none | 0.07 MB | `17665d27ed39f0de...` | Apache-2.0 | Yes |
| `examslice_grouper_fp16.onnx` | ExamSlice 2D Layout-Graph Transformer (Weight-FP16 ONNX) | fp16 | 3.35 MB | `e90b18330eb91693...` | Apache-2.0 | Yes |
| `grouper_vocab.json` | ExamSlice 2D Layout-Graph Character Vocab | none | 0.02 MB | `c7ff739fc9c612dc...` | Apache-2.0 | Yes |
| `uvdoc_fp16.onnx` | UVDoc Page Dewarping (Weight-FP16 ONNX, Optional) | fp16 | 15.38 MB | `231e72af863888bf...` | Apache-2.0 | Optional |

## Open Source vs. Spilt Commercial Pro

ExamSlice Open Source (`0 VLM`, `3.35 MB` Pure-2D Layout-Graph Transformer) targets clean single-page exam images and multi-page PDFs with zero server uploads (`88.2% F1@50`).

Need **Spilt Commercial Pro** (`97.7% F1@50`, hard STEM & handwritten VLM splitting, ultra-tall screenshot auto-slicing, handwriting erasure, Typst A3 sealed PDF + native OMML Word + supervision/mistake reports, crease & erasure-resistant OMR grading, millisecond-level school question banks, and live 2D/3D STEM whiteboards)?

- Compare editions: https://examslice.cc/compare
- Commercial / On-Prem Contact: `ooxpage@gmail.com` (WeChat QR available on [examslice.cc/zh-CN/compare](https://examslice.cc/zh-CN/compare))

## Attribution

Layout/OCR/dewarp models are derived from upstream Apache-2.0 PaddleOCR / PaddleX checkpoints (`PP-DocLayout-Plus-L`, `PP-OCRv5`, `UVDoc`), converted to FP16 / weight-only FP16 ONNX for browser WebGPU/WASM efficiency with near-lossless real-image numerical parity. `examslice_grouper_fp16.onnx` is ExamSlice's Apache-2.0 lightweight 2D-spatial Layout-Tree Grouper Transformer (~3.35 MB weight-FP16 ONNX).

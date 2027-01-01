# ExamSlice Open Source vs. Spilt Commercial Pro

## 1. Benchmark (12-Page Multi-Subject Validation Set, 64 GT Questions)

| Metric | ExamSlice Open Source (`0 VLM`) | Spilt Commercial Pro |
| :--- | :---: | :---: |
| **F1@50** | 88.2% | **97.7%** |
| **Strict F1@70** | 77.9% | **96.2%** |
| **Precision@50** | 83.3% | **95.5%** |
| **Recall@50** | 93.8% | **100.0%** |
| **Box mIoU** | 0.870 | **0.930** |
| **Miss Rate** | 6.2% | **0.0%** |

---

## 2. Feature Matrix

| Feature | ExamSlice Open Source | Spilt Commercial Pro |
| :--- | :---: | :---: |
| In-browser WebGPU / WASM (zero upload) | ✓ | Cloud / On-Prem |
| Section → Question → Sub-Q → Figure nesting | ✓ | ✓ |
| 2/3-column & 65/35 asymmetric workbooks | ✓ | ✓ |
| Cross-column multi-segment `bboxes` & figure crops | ✓ | ✓ |
| Interactive box editor & PNG / JSON export | ✓ | ✓ |
| Ultra-tall stitched screenshot auto-slicing | ✕ | ✓ |
| Camera paper crop, perspective deskew & lighting enhance | ✕ | ✓ |
| 8B SoM LoRA VLM + strong VLM Refiner (handwritten & STEM) | ✕ | ✓ |
| Cross-page PDF stitching & answer-sheet backfill | ✕ | ✓ |
| Heavy handwriting erasure & AI batch grading | ✕ | ✓ |
| Typst A3 sealed PDF, native OMML Word & dedicated supervision/mistake PDFs | ✕ | ✓ |
| High-precision multi-page PDF OMR grading (crease, shadow & erasure resilient) | ✕ | ✓ |
| Millisecond-level school question bank & full-text knowledge search | ✕ | ✓ |
| Second-level PPTX/WPS-to-whiteboard handoff + live 2D/3D STEM sync | ✕ | ✓ |
| Full K-12 multi-role suite (Teacher, Dept, Admin, Student & Parent H5) | ✕ | ✓ |
| License | `Apache-2.0` | Commercial / API |

### Spilt Commercial Pro Production Capabilities

- **Hard STEM & Multi-Column Handwritten Splitting**: 8B SoM LoRA VLM + strong VLM Refiner handles dense handwriting, multi-column figure attachments, tight A–D option boundaries, and multi-part numbered sub-questions.
- **Millisecond-Level School Question Bank**: Full-text & knowledge-tag search backed by PostgreSQL + FTS5, designed for high-concurrency campus workloads with full offline LAN deployment.
- **High-Precision OMR & Subjective Grading Loop**: Native PDFium multi-page OMR scanning resilient to perspective skew, uneven lighting/shadows, and pencil erasures, unified with teacher subjective review and mistake tracking.
- **Publishing, Reports & Live Teaching**: Typst A3 dual-column sealed exams, dedicated supervision & student mistake-book PDF reports, native OMML Word (`.docx`) export, second-level 2K PPTX/WPS-to-whiteboard conversion, and MLPS 2.0 campus isolation.

---

## 3. Open-Source Scope & Limitations

ExamSlice Open Source (`v0.1.5`, `0 VLM`, `3.35 MB` Pure-2D Grouper with binding-margin bleed filtering, masthead preamble anchoring, and monotonic question-number consistency) is designed for **clean single-page exam scans and multi-page PDFs** running 100% locally in the browser. Consider **Spilt Commercial Pro** when your workload involves:

- **Ultra-tall stitched screenshots** (e.g. multi-page WeChat/mobile long images such as `2381 × 27108`): single-page on-device models resize inputs to `800–960px`, crushing text readability; Commercial Pro slices long screenshots along whitespace valleys automatically before splitting.
- **Unconstrained phone photos & heavy handwriting**: open source does not perform paper border cropping, perspective deskew, shadow flattening, or handwriting/red-ink erasure.
- **Complex semantic nesting**: long Chinese/English reading passages with shared materials, unnumbered paragraphs, and irregular magazine-style cards benefit substantially from Commercial Pro's 8B SoM LoRA VLM + cloud VLM Refiner.
- **Whole-exam digitization workflows**: cross-page PDF question stitching, LaTeX formula/table transcription, editable Word (OMML) export, trailing answer-sheet backfill, and 200+ page resumable batch queues.

---

## 4. One-Line Upgrade

Both editions share the exact same `PageSliceResult` / `QuestionNode[]` contract:

```ts
import { createExamSlicer } from "examslice";

const proSlicer = createExamSlicer({
  mode: "pro",
  pro: { endpointUrl: "https://api.examslice.dev", apiKey: "pk_live_..." },
});
```

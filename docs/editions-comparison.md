# ExamSlice Open Source vs. Spilt Commercial Pro

ExamSlice follows an **Open-Core** model designed around clear engineering boundaries:

- **ExamSlice Open Source (`Apache-2.0`)** runs **100% inside the browser** (WebGPU / WASM) with zero server cost and zero data upload. It focuses on **visual question splitting, multi-level nesting, and clean PNG/JSON cropping**.
- **Spilt Commercial Pro** runs on **dedicated GPU inference infrastructure (Cloud API or Air-Gapped On-Premise)** powered by our finetuned **8B SoM LoRA VLM + Cloud Refiner routing** and full document-production pipeline.

---

## 1. Ground-Truth Benchmark Comparison

Evaluated on the 12-page multi-subject validation benchmark (`ccace/chinese-exam-question-regions`, 64 ground-truth questions):

| Metric / Subject | ExamSlice OSS (`mode: "local"`, 0 VLM) | ExamSlice OSS + BYOK VLM | Spilt Commercial Pro (`mode: "pro"`) |
| :--- | :---: | :---: | :---: |
| **Overall F1@50** | **88.2%** | ~88–94% | **97.7%** |
| **Overall Recall@50** | **93.8%** | ~95% | **100.0%** *(0% miss)* |
| **Strict F1@70** | 77.9% | ~82–88% | **96.2%** |
| **Math (数学)** | **100.0%** | 95%+ | **98%+** |
| **Physics (物理)** | **100.0%** | 95%+ | **98%+** |
| **English (英语)** | **100.0%** | 85%+ | **96%+** |
| **Biology (生物)** | **90.5%** | 85%+ | **97%+** |
| **Chinese Reading (语文长阅读)** | 40.0% | 85%+ | **96%+** |
| **Warm Latency / Page** | ~1.1–1.6s *(client WebGPU)* | 2–5s *(depends on VLM)* | ~1–3s *(parallel K-col GPU)* |
| **Server Cost** | **$0 (client-side)** | User's own VLM API | API usage / On-prem license |

---

## 2. Detailed Feature & Engineering Matrix

| Dimension | ExamSlice Open Source (`Apache-2.0`) | Spilt Commercial Pro (Cloud / On-Prem) |
| :--- | :--- | :--- |
| **Privacy & Deployment** | 100% client-side browser sandbox; exam images never leave the user's machine. | Managed Cloud API or air-gapped on-premise GPU server (Docker / systemd). |
| **Layout & Grouping Engine** | `PP-DocLayout-Plus-L` FP16 + `3.35 MB` permutation-invariant **Pure-2D Layout-Graph Transformer** + Recursive XY-Cut. | **8B SoM LoRA VLM** (`som-lora-v3`) + **Parallel K-Column HD VLM** + automatic strong VLM Refiner fallback. |
| **Multi-Column Support** | Single, 2-col, 3-col, asymmetric `65/35` workbooks, and `1+2` mixed layouts via Pure-2D spatial graph & XY-Cut. | Arbitrary `K`-column parallel HD cropping + `(k → k+1)` cross-column continuation guardrails + full-page refiner for magazine/card layouts that cannot be cleanly cut. |
| **Hierarchy & Nesting** | Single-page `Section → Material / Question → Sub-Question → Linked Figures` with cross-column multi-segment `bboxes`. | Deep multi-level hierarchy + **Cross-Page PDF Question Stitching** + shared reading-passage references across pages. |
| **Visual Pixels vs. Geometry** | Operates on layout boxes + 2D spatial relations (fast & lightweight, `3.35 MB`). | Direct pixel-level vision understanding: handles colored callout cards, dashed boxes, visual arrows, dense reading comprehension, and noisy camera captures. |
| **Handwriting Erasure** | Not included. | Production handwriting & red-pen erasure before splitting and transcription. |
| **Structured Transcription** | Pure splitting & PNG/JSON crops (no full-page LaTeX/Word OCR pipeline). | Dual-source high-accuracy **LaTeX formula transcription**, table reconstruction, and editable **OMML Word (`.docx`) / Markdown** export. |
| **Batch PDF & Answer Backfill** | Interactive client-side page-by-page PDF slicing (`pdfjs-dist`). | Resumable **200+ page workbook batch queue**, automatic end-of-book **answer-sheet matching & backfill**, and question-bank deduplication. |
| **Interactive Editing** | Built-in browser canvas editor: drag, resize, Shift-select merge, delete, add box, per-question & per-figure PNG export. | Full multi-role web platform (Admin / Teacher / Student RBAC, review queue, paper assembly, grading & analytics). |
| **License & Support** | Apache-2.0 open source, community GitHub issues. | Commercial license, SLA, custom dataset LoRA finetuning, and dedicated engineering support. |

---

## 3. Choosing the Right Edition

### Choose **ExamSlice Open Source** when:
- You want a **zero-backend**, privacy-first exam splitter embedded directly in a browser or Electron app.
- Your primary workload is **printed STEM/English exams, workbooks, and interactive human-in-the-loop cropping** (PNG crops + nested JSON).
- You need Apache-2.0 licensing with zero per-page inference fees.

### Choose **Spilt Commercial Pro** when:
- You run a **question-bank factory, publisher, school platform, or grading workflow** processing hundreds of PDF pages per batch with near-zero manual QA (`97.7% F1`, `0%` miss rate).
- You need **Chinese long reading comprehension, colorful irregular workbooks, heavy student handwriting removal, cross-page stitching, LaTeX/OMML Word export, or automatic answer-sheet matching**.
- You already use `examslice` in the frontend and want a **1-line upgrade** (`mode: "pro"`) without rewriting your `QuestionNode[]` consumer code.

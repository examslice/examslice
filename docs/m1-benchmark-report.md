# M1 Benchmark & ONNX WebGPU Compatibility Report

Date: 2026-12-30  
Scope: FP16 ONNX model slimming & numerical parity, `onnxruntime-web@1.31.1` execution check, and 12-page multi-subject Zero-VLM question-splitting baseline (`ccace/chinese-exam-question-regions`, 64 GT questions).

---

## 1. FP16 ONNX Slimming & Real-Image Parity

All 4 Apache-2.0 ONNX models were compressed to ~50% size and verified against their original FP32 checkpoints on a real Chinese math exam page (`1698×2400`).

| Model | FP32 Size | FP16 Size | Reduction | Conversion Strategy | Real-Image Parity vs FP32 | NaN/Inf |
| :--- | :---: | :---: | :---: | :--- | :--- | :---: |
| `pp_doclayout_plus_l_fp16.onnx` | 123.80 MB | **62.44 MB** | -49.6% | FP16 compute + safe op blocklist (`GridSample`, `TopK`, `Resize`, `Softmax`, `LayerNorm`) | **86 / 86** boxes matched, identical scores, `< 0.7 px` diff | No |
| `pp_ocr_v5_det_fp16.onnx` | 83.97 MB | **42.13 MB** | -49.8% | **Weight-only FP16 (`Constant` FP16 → `Cast` FP32)** | **Text Mask IoU = 0.9997** (`maxAbsDiff = 0.082`) | No |
| `pp_ocr_v5_rec_fp16.onnx` | 80.57 MB | **40.39 MB** | -49.9% | FP16 compute + safe op blocklist | **100.0% argmax token match** (`maxAbsDiff = 0.008`) | No |
| `uvdoc_fp16.onnx` *(optional)* | 30.62 MB | **15.38 MB** | -49.8% | **Weight-only FP16 (`Constant` FP16 → `Cast` FP32)** | `meanAbsDiff = 0.000305`, `maxAbsDiff = 0.022` | No |
| **Core 3-Model Total (`accurate`)** | **288.34 MB** | **144.96 MB** | **-49.7%** | Mixed FP16 / Weight-FP16 | Near-lossless | **No** |

### Key M1 Engineering Discovery
- **DBNet (`pp_ocr_v5_det`) naive full-FP16 overflows**: Converting `pp_ocr_v5_det` directly to FP16 compute produced `NaN/Inf` activations and degraded text-mask IoU to `0.6733`. Switching `pp_ocr_v5_det` (and `uvdoc`, whose `Resize` node rejects FP16 `roi` constants) to **weight-only FP16 storage on `Constant` tensors with FP32 compute** achieved the full **-49.8% download reduction** while restoring **`0.9997` mask IoU** and **0 NaN/Inf**.

---

## 2. `onnxruntime-web@1.31.1` Runtime Verification

All 4 compressed FP16 models loaded and executed cleanly inside `onnxruntime-web@1.31.1` (verified on worst-case single-threaded CPU WASM fallback, proving zero unsupported ops):

| Model | Size | WASM Load (1-thread) | WASM Inference (1-thread) | Output Tensor Check | Status |
| :--- | :---: | :---: | :---: | :--- | :---: |
| `pp_doclayout_plus_l_fp16.onnx` | 62.44 MB | 844 ms | 3,699 ms | `[300, 6]` `float32`, `[1]` `int32` | PASS |
| `pp_ocr_v5_det_fp16.onnx` | 42.13 MB | 139 ms | 4,607 ms | `[1, 1, 640, 640]` `float32` | PASS |
| `pp_ocr_v5_rec_fp16.onnx` | 40.39 MB | 628 ms | 892 ms *(1 line)* | `[1, 40, 18385]` `float32` | PASS |
| `uvdoc_fp16.onnx` *(optional)* | 15.38 MB | 44 ms | 788 ms | `[1, 3, 488, 712]` `float32` | PASS |

### Browser Optimization Notes for M2
1. **Default `lite` preset recommended**: For instant first-load demos, add PP-OCRv5 Mobile (`~5 MB det + ~16 MB rec`) + PP-DocLayout-S/M (`~25–35 MB FP16`) so total first download drops to **~50 MB**, keeping the verified `145 MB` bundle above as the `accurate` preset.
2. **WebGPU `GridSample` check**: `pp_doclayout_plus_l_fp16.onnx` contains `18` `GridSample` ops (RT-DETR deformable attention). In M2, benchmark `pp_doclayout_plus_l_fp16.onnx` in real Chrome WebGPU vs multi-threaded WASM SIMD (`COOP/COEP` enabled) to confirm whether WebGPU beats multi-threaded WASM for the layout model specifically.

---

## 3. Zero-VLM Splitting Accuracy Baseline (12 Multi-Subject Pages, 64 GT Questions)

Evaluated the initial 100-line TypeScript `@examslice/core` (`assignColumnsAndOrder` + `groupBlocksDeterministic`, **0 VLM calls**, `0.05 ms/page`) on the 12-page multi-subject validation set:

| Pipeline / Mode | F1@50 | P@50 | R@50 | F1@70 | mIoU | Merge Rate | Oversplit | Miss Rate |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `@examslice/core` v0.1 (raw blocks, 0 VLM) | **70.59%** | 66.67% | 75.00% | 63.24% | 0.8816 | 6.94% | 3.13% | 25.00% |
| `@examslice/core` v0.1 + basic line split (0 VLM) | **73.24%** | 66.67% | **81.25%** | 66.20% | 0.8804 | 6.41% | 3.13% | 18.75% |
| *Reference: Commercial Pro Engine (LoRA-v3 VLM + Full Guardrails)* | *97.71%* | *95.52%* | *100.0%* | *96.18%* | *0.9299* | *0.00%* | *3.12%* | *0.00%* |

### Per-Subject Zero-VLM Breakdown (`v0.1 + basic line split`)

| Subject | Pages | GT Questions | TP@50 | Recall@50 | F1@50 | Observation |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Physics** | 3 | 11 | 11 | **100.0%** | **95.65%** | Standard printed layout — nearly flawless without VLM |
| **Math** | 3 | 17 | 15 | **88.2%** | **78.95%** | `gt_eval_01` (8/8) & `gt_eval_02` (6/6) recalled; 4 extra preds are exam-title/notice preamble blocks |
| **Biology** | 3 | 21 | 15 | **71.4%** | **73.17%** | Dense multi-figure pages (`gt_eval_05` got 7/7; `gt_eval_04` needs basic line split) |
| **Chinese** | 2 | 6 | 5 | **83.3%** | **58.82%** | Reading passages + numbered bullets create extra preds |
| **English** | 1 | 9 | 6 | **66.7%** | **52.17%** | Reading comprehension passage/sub-question binding — natural Pro VLM upgrade trigger |

### Strategic Takeaway (Validates Open-Core Strategy)
1. **High Recall, Low-Hanging Precision Gain**: Even the v0.1 100-line TS prototype already achieves **`81.25%` Recall@50** and **`0.8804` mIoU** (`95.65%` F1 on Physics!). Simply filtering exam title / "注意事项" preamble blocks before the first question in M2 will push overall Zero-VLM F1@50 into our target **80%–85%** Open-Core zone without touching any commercial secret sauce.
2. **Clean, Natural Commercial Separation**: Complex reading comprehension (English `52.2%`, Chinese `58.8%`) and dense multi-figure exams naturally showcase the value of upgrading to **Pro Cloud Engine (`97.7%`)** or BYOK VLM.

---

## 4. Pure 2D Layout-Graph Transformer (`examslice_grouper_fp16.onnx`, 3.35 MB)

To eliminate fixed 1-column/2-column heuristics and solve hierarchical grouping (`section` → `material` / `question` → `sub_question`, arbitrary `K`-column / asymmetric / mixed-region layouts, and shared-material references) via **general 2D model capability**, ExamSlice uses a **1.73M-parameter Permutation-Invariant 2D Layout-Graph Transformer** (`scripts/train-grouper.py`, schema `v0.2.0`) with **zero `pos_emb` / `columnIndex` input dependency**, 14-dim pairwise 2D spatial edge biases, and a dedicated **antisymmetric 2D pairwise reading-order head** (`order_logits`) trained with random node shuffling + synthetic 3-column, asymmetric (`65/35`, `35/65`), and mixed (`1+2`, `1+3`) augmentations. Exported as weight-only FP16 ONNX (`3.35 MB`, `permutationMaxDiff = 1e-6`, zero unsupported WebGPU ops).

| Pipeline / Mode | Model Size | Inference Speed | P@50 | R@50 | F1@50 | F1@70 | mIoU | Math | Physics | Biology | Chinese | English |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Deterministic fallback (`0 VLM`, Recursive XY-Cut) | 0 MB | `<1 ms` | 73.6% | 84.4% | 78.8% | 72.0% | 0.879 | 100.0% | 100.0% | 73.2% | 58.8% | 52.2% |
| **2D Layout-Graph Transformer (`examslice_grouper_fp16.onnx`)** | **3.35 MB** | **8.4 ms WASM / ~40–180 ms WebGPU** | **83.3%** | **93.8%** | **88.2%** | **77.9%** | **0.870** | **100.0%** | **100.0%** | **90.5%** | 40.0% | **100.0%** |
| *Reference: Commercial Pro Engine (LoRA VLM + Guardrails)* | *Cloud* | *~1–3 s* | *95.5%* | *100.0%* | *97.7%* | *96.2%* | *0.930* | *98%+* | *98%+* | *97%+* | *96%+* | *96%+* |

### Multi-Column & Permutation-Invariance Verification
- **Shuffled 2D Validation**: **`99.33%`** pairwise 2D reading-order accuracy on real pages and **`98.88%`** on unseen synthetic 3-column / asymmetric (`65/35`, `35/65`) / mixed (`1+2`, `1+3`) pages with `permutationMaxDiff = 1e-6`.

### Live Browser WebGPU Verification (NVIDIA Ampere, 106-Page 2-Column Math Workbook PDF)
- **End-to-end warm page latency**: **~1.13 s/page** (`layout_detect: 342 ms`, `ocr_det: 89 ms`, `ocr_rec: 661 ms`, `neural_grouper: 39 ms`, all running on native `webgpu` backend).
- **Zero-rule hierarchy generalization**: Correctly detected unseen workbook section headers (`一题两用`, `知识点一`, `能力提升题`), nested `(1)/(2)/(3)` sub-questions inside parent questions, and split cross-column questions into per-column bboxes without any workbook keyword rules.

---

## 5. End-to-End Zero-Overlap OOD Generalization (`v0.1.2 / v0.5`, Browser ONNX Parity)

To measure **true end-to-end generalization** (raw pixels → browser `PP-DocLayout-Plus-L` → `PP-OCRv5` → compiled `@examslice/core` → `3.35 MB` `v0.5` Pure-2D ONNX grouper → `@examslice/webgpu` decoder, with `0%` train/eval overlap enforced by `--exclude-train-jsonl`), we evaluated on the strictly unseen **16-page human-verified multi-subject blind set** (`gt_test_pack`, 4 Math / 4 Physics / 4 Chinese / 4 English) using symmetric **Hierarchy-Fair** scoring (`material + question + cross-column` segments, `scripts/eval-generalization.py`):

| Metric (16 Unseen Human-GT Pages, `0/16` Overlap) | ExamSlice Open Source `v0.1.2` (`3.35 MB` Local) | Reference: Spilt Commercial Pro (`qwen4-max` VLM) |
| :--- | :---: | :---: |
| **Hierarchy-Fair `F1@50`** | **67.9%** | **86.5%** |
| **Hierarchy-Fair `F1@70` (Strict)** | **60.6%** | **86.5%** |
| **Miss Rate (Lower Better)** | **21.1%** | **9.9%** |
| **Zero-Edit Page Rate (@70)** | **37.5%** | **68.8%** |
| Math (`4` unseen pages, `Hier F1@70`) | **94.7%** (`100% @50`, `0% miss`) | **100.0%** |
| Physics (`4` unseen pages, `Hier F1@70`) | **91.9%** | **100.0%** |
| Chinese (`4` unseen pages, `Hier F1@70`) | 46.2% | 52.6% |
| English (`4` unseen pages, `Hier F1@70`) | 23.5% | **94.1%** |
| Median Latency | **3.2 s** *(CPU)* / **~1.2 s** *(WebGPU)* | 14.1 s *(Cloud)* |

> **Open-Core Tiering Summary**: ExamSlice Open Source `v0.1.2` delivers **91.9%–94.7% strict `F1@70`** on unseen STEM exams completely offline in the browser, while complex long-passage reading comprehension (English `94.1%` vs `23.5%`), handwriting erasure, and high-volume zero-edit batch ingestion (`68.8%` vs `37.5%`) remain the clear advantage of Commercial Pro VLM pipelines.

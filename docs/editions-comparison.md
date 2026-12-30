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
| 8B SoM LoRA VLM + strong VLM Refiner | ✕ | ✓ |
| Irregular magazine cards & long Chinese passages | ✕ | ✓ |
| Cross-page PDF question stitching | ✕ | ✓ |
| Heavy handwriting erasure | ✕ | ✓ |
| LaTeX formulas, tables & editable Word (OMML) | ✕ | ✓ |
| 200+ page batch queue & answer-sheet backfill | ✕ | ✓ |
| License | `Apache-2.0` | Commercial / API |

---

## 3. One-Line Upgrade

Both editions share the exact same `PageSliceResult` / `QuestionNode[]` contract:

```ts
import { createExamSlicer } from "examslice";

const proSlicer = createExamSlicer({
  mode: "pro",
  pro: { endpointUrl: "https://api.examslice.dev", apiKey: "pk_live_..." },
});
```

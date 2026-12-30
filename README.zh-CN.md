# ExamSlice

<p align="center">
  <strong>面向浏览器的本地优先 WebGPU 试卷与 PDF 切题引擎</strong><br/>
  零后端部署 · 100% 本地隐私推理 · WebGPU → WASM 自动降级 · 支持 BYOK VLM 与商业 Pro 一行升级
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./docs/open-source-plan.md">开源方案与路线图</a> ·
  <a href="./docs/m1-benchmark-report.md">M1 精度与算子报告</a> ·
  <a href="./LICENSE">Apache-2.0 协议</a>
</p>

---

## 核心特性

- **纯浏览器 WebGPU / WASM 本地切题**：基于 `onnxruntime-web` 在 Web Worker 内运行 Apache-2.0 FP16 ONNX 模型（`PP-DocLayout-Plus-L` + `PP-OCRv5` + 自研 3.4 MB 2D 空间神经层级分组模型 `ExamSliceLayoutGrouper`），常规试卷图片与多页 PDF 全程停留在本地设备，零上传、零关键词硬编码。
- **OPFS 本地模型缓存与 SHA-256 校验**：支持 Hugging Face 与 ModelScope（国内镜像）按需拉取，首次下载后缓存在浏览器 OPFS，二次打开零流量。
- **多页 PDF 与交互式框选微调（Studio）**：内置 `pdfjs-dist` 本地渲染多页 PDF，支持画布拖拽移动、缩放、Shift 多选合并、删框、手动补框，以及单题 PNG 裁图与 JSON 导出。
- **平滑精度阶梯**：默认零 VLM 即可免费搞定常规印刷卷；复杂卷可自带任意 OpenAI 兼容 VLM Key（OpenAI / Qwen / Ollama / vLLM），或一行配置升级到 **ExamSlice Pro Cloud**（`mode: "pro"`）。

---

## 开源版 vs 商业 Pro 实测对比

基于 12 页多学科真值验证集（`ccace/chinese-exam-question-regions`，共 64 道真值题）实测数据：

| 版本 / 引擎 | 数学 | 物理 | 生物 | 语文 | 英语 | 综合 F1@50 | 核心能力 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **ExamSlice 开源版（`mode: "local"`，纯 2D 空间图模型，零 VLM）** | **100.0%** | **100.0%** | **90.5%** | 40.0% | **100.0%** | **88.2%** | 免费本地 WebGPU/WASM（热启动 ~1.1–1.6s/页）、纯 2D 空间图+递归 XY-Cut（支持任意多栏/非对称/混排）、附图独立裁图、多页 PDF 与交互改框 |
| **ExamSlice 开源版 + BYOK VLM** | 95%+ | 95%+ | 85%+ | 85%+ | 85%+ | **~88–94%** | 自带 OpenAI 兼容 VLM 或本地 Ollama |
| **商业 Pro 版（`mode: "pro"`）** | **98%+** | **98%+** | **97%+** | **96%+** | **96%+** | **97.7%** | 自训微调 SoM LoRA VLM、重度手写擦除、双源高精度 LaTeX 转录、尾页参考答案自动回填、可编辑 OMML Word 导出 |

---

## 快速上手（SDK）

```bash
pnpm add examslice
```

```ts
import { createExamSlicer } from "examslice";

// 1. 默认：100% 浏览器本地 WebGPU/WASM（免费、零上传）
const slicer = createExamSlicer({
  mode: "local",
  mirror: "modelscope", // 国内推荐 modelscope，海外推荐 huggingface
});

const result = await slicer.sliceImage(imageData, {
  enableOcr: true,
  enableAntiMergeSplit: true,
  onProgress: (ev) => console.log(ev.stage, ev.message),
});

// 2. 可选：一行代码平滑升级至商业 Pro Cloud（返回完全一致的 PageSliceResult）
const proSlicer = createExamSlicer({
  mode: "pro",
  pro: { apiKey: "pk_live_..." },
});
```

---

## 本地开发与运行 Studio

```bash
pnpm install
pnpm check-types
pnpm test
pnpm build
pnpm dev
```

浏览器打开 `http://localhost:4173` 即可体验 **ExamSlice Studio**。本地开发时 Vite 会自动将 `./models/` 目录挂载到 `/models/*` 并附带 `COOP/COEP` 响应头。

## 开源协议与致谢

本项目采用 [Apache License 2.0](./LICENSE) 开源协议，第三方模型与运行时版权声明详见 [NOTICE](./NOTICE)。

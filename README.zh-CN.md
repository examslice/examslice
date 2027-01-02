<p align="center">
  <a href="https://examslice.cc">
    <img src="./docs/assets/banner.svg" alt="ExamSlice — 浏览器本地 WebGPU 与 CPU (WASM) 试卷切题与嵌套引擎" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://examslice.cc/zh-CN/"><img alt="在线演示" src="https://img.shields.io/badge/Live%20Demo-examslice.cc-274fee?style=flat-square" /></a>
  <a href="https://www.npmjs.com/package/examslice"><img alt="npm version" src="https://img.shields.io/npm/v/examslice?style=flat-square&color=cb3837&logo=npm" /></a>
  <a href="https://github.com/examslice/examslice/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/examslice/examslice/ci.yml?branch=main&style=flat-square&label=CI" /></a>
  <a href="./LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/License-Apache--2.0-274fee?style=flat-square" /></a>
  <img alt="Runtime" src="https://img.shields.io/badge/Runtime-WebGPU%20%2B%20CPU%20(WASM)-10b981?style=flat-square" />
  <img alt="Model" src="https://img.shields.io/badge/Pure--2D%20Grouper-3.35%20MB-6366f1?style=flat-square" />
  <a href="https://huggingface.co/examslice/examslice-models"><img alt="Hugging Face Models" src="https://img.shields.io/badge/Hugging%20Face-examslice%2Fexamslice--models-ffd21e?style=flat-square&logo=huggingface&logoColor=000" /></a>
  <a href="https://www.modelscope.cn/models/neatfold/examslice-models"><img alt="ModelScope Models" src="https://img.shields.io/badge/ModelScope-neatfold%2Fexamslice--models-624aff?style=flat-square" /></a>
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat-square" />
</p>

<p align="center">
  <a href="https://examslice.cc/zh-CN/"><strong>在线演示站 (中文)</strong></a> ·
  <a href="https://examslice.cc/"><strong>Live Studio (EN)</strong></a> ·
  <a href="https://examslice.cc/zh-CN/playground"><strong>在线工作台</strong></a> ·
  <a href="./README.md"><strong>English</strong></a> ·
  <a href="https://www.modelscope.cn/models/neatfold/examslice-models">魔搭 ModelScope</a> ·
  <a href="https://huggingface.co/examslice/examslice-models">Hugging Face</a> ·
  <a href="./docs/sdk-guide.md">SDK 文档</a> ·
  <a href="./docs/editions-comparison.md">开源版 vs 商用版</a>
</p>

---

## ✨ 核心亮点

- **纯 2D 版面图网络（`3.35 MB`）** — 置换不变 2D 空间图网络 + **递归 XY-Cut**，内置装订/弥封线外残片过滤、卷头区锚定与题号单调一致性校验（`v0.1.5`），无固定 1/2 栏假设，原生适配单栏、双栏、A3 三栏、65/35 教辅与上单下双混排。
- **多级嵌套结构树** — 直接输出 `大题 → 材料/主试题 → 嵌套小问 → 关联附图`（`QuestionNode[]`），跨栏自动分框，附图独立裁切。
- **支持 WebGPU 与纯 CPU（WASM）** — 有显卡走 WebGPU 加速（`~1.1–1.6s/页`），无独显设备自动降级多线程 CPU WASM SIMD，开箱即用。
- **100% 本地离线隐私** — 全程运行在浏览器 Web Worker 中；权重经 SHA-256 校验后缓存在本地 **OPFS**，试卷与 PDF 零上传。
- **多页面 Studio 工作台（`apps/studio`）** — 基于 React + shadcn/ui 构建（`/` · `/playground` · `/docs` · `/compare`），内置 5 套演示卷、多页 PDF 渲染、交互改框及 PNG/JSON 导出。

---

## 🎬 动图演示与真实工作台实拍

<p align="center">
  <img src="./docs/assets/demo.gif" alt="ExamSlice 多版式切题与嵌套动态演示（双栏、A3 三栏、65/35 教辅、上单下双混排）" width="100%" />
</p>

<details open>
<summary><strong>🖼️ 浏览器本地工作台实拍（真实 ONNX 推理 + 嵌套树实时裁图）</strong></summary>

<p align="center">
  <img src="./docs/assets/studio-playground.png" alt="ExamSlice Studio 浏览器本地真实切题与嵌套结构树" width="100%" />
</p>

</details>

<p align="center">
  <img src="./docs/assets/layouts-showcase.svg" alt="多版面支持：双栏跨栏卷、A3 三栏卷、65/35 教辅、上单下双混排" width="100%" />
</p>

---

## 🏗️ 端侧推理架构

<p align="center">
  <img src="./docs/assets/architecture.svg" alt="ExamSlice 四阶段端侧推理架构" width="100%" />
</p>

---

## 🚀 快速上手

```bash
pnpm add examslice
```

```ts
import { createExamSlicer } from "examslice";

const slicer = createExamSlicer({
  mode: "local",
  mirror: "modelscope",     // 国内推荐 modelscope，海外推荐 huggingface
  preferredBackend: "auto", // 自动 WebGPU -> CPU (WASM) 无感降级
});

const result = await slicer.sliceImage(imageData, {
  enableAntiMergeSplit: true,
  enableNeuralGrouper: true,
});

console.log(result.nodes); // 大题 -> 主试题 -> 小问 -> 附图
```

### React、Vue 3 与 Web Component 框架 SDK

官方提供轻量框架适配包，覆盖 React、Vue 3 以及零框架依赖的标准 Web Component（`<exam-slice-canvas>`，适用于原生 HTML / Svelte / Angular / Solid）：

```bash
# React 18 / 19
pnpm add @examslice/react

# Vue 3
pnpm add @examslice/vue

# 零框架 Web Component（原生 HTML / Svelte / Angular / Solid）
pnpm add @examslice/elements
```

<details>
<summary><strong>⚛️ React 接入（<code>@examslice/react</code>）与 💚 Vue 3 接入（<code>@examslice/vue</code>）</strong></summary>

```tsx
// React（完整示例见 examples/react-vite）
import { ExamSliceCanvas, useExamSlicer } from "@examslice/react";

const { status, nodes, result, slice, updateNodeBox } = useExamSlicer({
  config: { mirror: "modelscope", preferredBackend: "auto" },
});
await slice(file); // 直接支持 File / Blob / HTMLImageElement / Canvas / ImageData
```

```vue
<!-- Vue 3（完整示例见 examples/vue-vite） -->
<script setup lang="ts">
import { ExamSliceCanvas, useExamSlicer } from "@examslice/vue";

const { status, nodes, result, slice, updateNodeBox } = useExamSlicer({
  config: { mirror: "modelscope", preferredBackend: "auto" },
});
</script>
```

</details>

<details>
<summary><strong>🧵 Web Worker 与纯 CPU（WASM）模式配置</strong></summary>

```ts
// slicer.worker.ts
import "examslice/worker";

// 强制纯 CPU（WASM）模式（无显卡设备同样可用）
const cpuSlicer = createExamSlicer({
  preferredBackend: "wasm",
  wasmNumThreads: 4, // 开启 COOP/COEP 响应头可启用多线程 SIMD
});
```

完整 Worker 协议、`QuestionNode` 结构定义、改框 API 与模型自建 CDN 托管指南详见 [docs/sdk-guide.md](./docs/sdk-guide.md)。

</details>

---

## 📊 实测精度与版本对比

基于同一 12 页多学科真值验证集（`ccace/chinese-exam-question-regions`，64 道真值题）：

| 指标 | ExamSlice 开源版（零 VLM） | Spilt 商用高精度版 |
| :--- | :---: | :---: |
| **综合 F1@50** | 88.2% | **97.7%** |
| **严格框精度 F1@70** | 77.9% | **96.2%** |
| **查准率 P@50** | 83.3% | **95.5%** |
| **召回率 R@50** | 93.8% | **100.0%** |
| **边界 mIoU** | 0.870 | **0.930** |
| **漏题率** | 6.2% | **0.0%** |

| 功能项 | ExamSlice 开源版 | Spilt 商用高精度版 |
| :--- | :---: | :---: |
| 浏览器本地 WebGPU & CPU（WASM），零上传 | ✓ | 云端 / 私有化 |
| 大题 → 主题 → 小问 → 附图多级嵌套 | ✓ | ✓ |
| 双栏 / 三栏 / 65-35 / 上单下双混排 | ✓ | ✓ |
| 跨栏多段 `bboxes` 与独立附图裁切 | ✓ | ✓ |
| 交互式改框与 PNG / JSON 导出 | ✓ | ✓ |
| 超长拼接长图自动空白带拆页（微信/手机多页长图） | ✕ | ✓ |
| 拍照纸张裁切、透视展平、倾斜矫正与光照增强 | ✕ | ✓ |
| 8B SoM LoRA VLM + 强视觉模型复核（理化手写 / 异形卷） | ✕ | ✓ |
| 整本 PDF 跨页续题拼接 & 尾页答案回填 | ✕ | ✓ |
| 重度手写笔迹擦除 & 错题 AI 批量批改 | ✕ | ✓ |
| Typst A3 密封线试卷 / 原生 OMML Word / 督导与错题本 PDF 导出 | ✕ | ✓ |
| 高精度多页扫码 OMR 阅卷（抗折痕、阴影与擦除，客观主观闭环） | ✕ | ✓ |
| 校本题库与考点毫秒级全文检索（大并发全离线私有化） | ✕ | ✓ |
| 课件秒级转 2K 互动白板（兼容 PPTX / WPS）+ 2D/3D STEM & K-12 全角色平台 | ✕ | ✓ |
| 授权方式 | `Apache-2.0` | 商业授权 / API |

> **开源版适用边界**：ExamSlice 开源版（零 VLM、`3.35 MB`）定位为**清晰单页扫描件与多页 PDF 的浏览器本地切题**。不内置超长拼接长图自动拆页（单页输入会缩放到 `800–960px` 导致文字压扁）、拍照畸变展平 / 重度手写擦除、面向复杂长阅读与异形排版的 VLM 语义复核、整卷跨页续题拼接以及 LaTeX / Word (OMML) 导出；上述生产级能力均由 **Spilt 商用高精度版**提供（详见 [开源版 vs 商用版](./docs/editions-comparison.md)）。

---

## 📦 仓库包结构

| 包名 | 说明 |
| :--- | :--- |
| [`examslice`](./packages/examslice) | 统一浏览器 SDK 入口（`examslice` + `examslice/worker`） |
| [`@examslice/react`](./packages/react) | React 18/19 `useExamSlicer` Hook 与交互式切框画布 `<ExamSliceCanvas />` |
| [`@examslice/vue`](./packages/vue) | Vue 3 `useExamSlicer` Composable 与交互式切框画布 `<ExamSliceCanvas />` |
| [`@examslice/elements`](./packages/elements) | 零框架标准 Web Component（`<exam-slice-canvas>`）与 `ExamSliceController`（原生 HTML / Svelte / Angular / Solid） |
| [`@examslice/core`](./packages/core) | 零依赖 TS 几何、递归 XY-Cut、防黏连与交互改框树编辑器 |
| [`@examslice/webgpu`](./packages/webgpu) | `onnxruntime-web` WebGPU/CPU WASM 运行时、OPFS 缓存与 SHA-256 校验 |
| [`@examslice/studio`](./apps/studio) | 多页面 React + shadcn/ui 演示站（`/` · `/playground` · `/docs` · `/compare`） |

---

## 🗺️ 路线图

- [x] 纯 2D 置换不变版面图神经网络（`3.35 MB` FP16 ONNX）
- [x] 递归 XY-Cut 任意多栏与混排版面支持
- [x] 浏览器 WebGPU + 纯 CPU（WASM）运行时、OPFS 缓存与 Web Worker
- [x] 多页面 shadcn/ui 演示站与 5 套内置多版式样例
- [ ] 极速轻量权重包（`~50 MB` 总下载体积，进一步加快首次加载）
- [ ] Studio 浏览器端多页跨页续题辅助预览
- [ ] Node.js ONNX Runtime 服务端适配与 CLI 工具

---

## 🛠️ 本地开发

```bash
pnpm install
pnpm check-types
pnpm test
pnpm build
pnpm dev
```

浏览器打开 `http://localhost:4173` 即可启动 **ExamSlice Studio**。本地开发时 Vite 自动挂载 `./models/*` 并开启 `COOP/COEP` 响应头。

## 🤝 联系方式、社区与协议

- **商用高精度版 / 私有化部署与研发对接邮箱**：[`ooxpage@gmail.com`](mailto:ooxpage@gmail.com) · [开源版 vs 商用版](https://examslice.cc/zh-CN/compare)
- **微信技术对接**：扫码备注 **「ExamSlice」**

<p>
  <img src="./docs/assets/wechat-qr.png" alt="ExamSlice 微信技术对接二维码" width="148" />
</p>

- 欢迎提交 Issue 与 PR！请参阅 [CONTRIBUTING.md](./CONTRIBUTING.md) 与 [行为准则](./CODE_OF_CONDUCT.md)。
- 安全问题请通过 [SECURITY.md](./SECURITY.md) 私密上报。
- 采用 [Apache-2.0](./LICENSE) 开源协议，第三方致谢详见 [NOTICE](./NOTICE)。

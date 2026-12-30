# ExamSlice

<p align="center">
  <strong>面向浏览器的本地优先 WebGPU 试卷切题与多级嵌套引擎</strong><br/>
  零后端部署 · 100% 本地隐私推理 · 纯 2D 版面图网络 · WebGPU → WASM 自动降级
</p>

<p align="center">
  <img alt="License: Apache-2.0" src="https://img.shields.io/badge/License-Apache--2.0-274fee.svg" />
  <img alt="TypeScript Strict" src="https://img.shields.io/badge/TypeScript-Strict-3178c6.svg" />
  <img alt="Runtime: WebGPU / WASM" src="https://img.shields.io/badge/Runtime-WebGPU%20%2B%20WASM-10b981.svg" />
  <img alt="PRs Welcome" src="https://img.shields.io/badge/PRs-welcome-16a34a.svg" />
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./docs/sdk-guide.md">SDK 与架构文档</a> ·
  <a href="./docs/editions-comparison.md">开源版 vs 商用版对比</a> ·
  <a href="./docs/m1-benchmark-report.md">精度评测报告</a> ·
  <a href="./CHANGELOG.md">更新日志</a>
</p>

---

## 核心特性

- **聚焦纯视觉分割与多级嵌套**：直接输出 `大题分节（section）→ 材料/主试题（material / question）→ 嵌套小问（sub_question）→ 关联附图（figureBboxes）` 多级树结构，远离冗杂 OCR 文本干扰。
- **纯 2D 版面图神经网络（`3.35 MB` FP16）**：内置置换不变的 2D Layout-Graph Transformer 与无参 **递归 XY-Cut**，零 1/2 栏硬编码假设，原生支持单栏、双栏、A3 三栏、65/35 非对称教辅与跨栏续接。
- **100% 浏览器本地 WebGPU / WASM**：基于 `onnxruntime-web` 在 Web Worker 内离线执行，试卷图片与多页 PDF 全程不离开用户设备；权重经 SHA-256 校验后持久化缓存在浏览器 OPFS。
- **多页面 Studio 演示站（`apps/studio`）**：基于 React + React Router + Tailwind CSS v4 + shadcn/ui 构建（`/` 主页 · `/playground` 全屏切题工作台 · `/docs` 结构化文档 · `/compare` 版本对比），内置 3 套一键演示卷、拖拽/缩放/合并/删框及单题 PNG / JSON 导出。

---

## 流水线架构

```text
试卷图片 / PDF 渲染画布（RGBA ImageData）
  │
  ▼  Stage 1：PP-DocLayout-Plus-L（FP16 ONNX，62.4 MB）
原子版面检测块（文本 / 标题 / 公式 / 表格 / 插图 / 图注）
  │
  ▼  Stage 2：内部行级题号线索防黏连拆分
拆分后的独立原子块（界面保持纯视觉分割，无 OCR 噪声堆砌）
  │
  ▼  Stage 3：纯 2D 版面图神经网络（examslice_grouper_fp16.onnx，3.35 MB）
联合预测 2D 节点角色 + 2D 父子归属边 + 反对称 2D 两两阅读顺序
  │
  ▼  Stage 4：递归 XY-Cut + 2D Kahn 拓扑树解码（@examslice/core）
多级嵌套 QuestionNode[] 树（大题 → 主试题 → 小问 → 附图 + 跨栏多段 bboxes）
```

---

## 开源版（ExamSlice）vs. 商用高精度版（Spilt）

完整能力与部署选型对比详见 [docs/editions-comparison.md](./docs/editions-comparison.md)。

### 1. 同集真值实测精度对比（12 页多学科 / 64 题）

基于同一验证集 `ccace/chinese-exam-question-regions`（覆盖数学、物理、生物、语文、英语共 12 页 64 道真值题）：

| 版本 / 引擎 | 综合 F1@50 | 严格框精度 F1@70 | 查准率 P@50 | 召回率 R@50 | 边界 mIoU | 漏题率 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **ExamSlice 开源版（`mode: "local"`，零 VLM）** | **88.2%** | **77.9%** | 83.3% | 93.8% | 0.870 | 6.2% |
| **Spilt 商用高精度版（`mode: "pro"`）** | **97.7%** | **96.2%** | **95.5%** | **100.0%** | **0.930** | **0.0%** |

> 说明：开源版在常规印刷理化生/英语卷上开箱即有很高召回率，但在严格框贴合度（`F1@70` 差距 **18.3 个百分点**）、零漏题保障以及语文长阅读/异形教辅上，商用高精度版具备决定性的生产级优势。

### 2. 核心维度对比

| 对比维度 | ExamSlice 开源版（Apache-2.0） | Spilt 商用高精度版（云端 / 私有化） |
| :--- | :--- | :--- |
| **运行架构与隐私** | 100% 浏览器 WebGPU / WASM，原卷零上传、零服务器成本 | 云端弹性 API 或客户机房完全私有化 GPU 集群 |
| **核心分组模型** | `PP-DocLayout-Plus-L` FP16 + `3.35 MB` 纯 2D 版面图网络 | 自研微调 `8B SoM LoRA VLM` + 云端强 VLM 动态复核路由 |
| **分割与嵌套深度** | 单页内 `大题 → 主题 → 小问 → 附图` + 跨栏多段 `bboxes` | 深度多级嵌套 + **整本 PDF 跨页续题拼接** + 共享阅读材料引用 |
| **多栏与异形排版** | 递归 XY-Cut + 2D 拓扑排序（支持 1/2/3+ 栏与 65/35 教辅） | **任意 K 栏并行高清 VLM** + 异形/杂志卡片整页强模型兜底 |
| **手写 / 公式 / 文档还原** | 专注纯视觉切题与高清 PNG / JSON 裁剪 | 重度手写去痕、双源 LaTeX/表格转录、**可编辑 OMML Word / Markdown** |
| **批量生产与题库闭环** | 浏览器内拖拽/缩放/合并/删框与单题 PNG 导出 | 200+ 页整本教辅断点续跑队列、**尾页参考答案自动回填**、题库入库与批阅 |
| **典型适用场景** | 个人工具、前端插件、离线教学、隐私敏感轻量裁题 | 大型题库工厂、教研出版、校本作业平台与高并发阅卷系统 |

---

## 快速上手（SDK）

```bash
pnpm add examslice
```

```ts
import { createExamSlicer } from "examslice";

// 1. 默认：100% 浏览器本地 WebGPU / WASM（免费、零上传）
const slicer = createExamSlicer({
  mode: "local",
  mirror: "modelscope", // 国内推荐 modelscope，海外推荐 huggingface，或传入 modelBaseUrl 自建镜像
  preferredBackend: "auto",
});

// 2. 传入任意 <canvas>、图片或 pdfjs-dist 渲染的 RGBA ImageData
const result = await slicer.sliceImage(imageData, {
  enableAntiMergeSplit: true,
  enableNeuralGrouper: true,
  onProgress: (ev) => console.log(ev.stage, ev.message),
});

// 3. 遍历大题 -> 主试题 -> 小问 -> 附图多级嵌套树
for (const node of result.nodes) {
  console.log(node.nodeType, node.label, {
    segments: node.bboxes,
    figures: node.figureBboxes,
    children: node.children,
  });
}
```

更完整的 Web Worker 接入、交互式改框 API、模型私有化托管与 `QuestionNode` 协议说明，请参阅 [docs/sdk-guide.md](./docs/sdk-guide.md)。

---

## 本地开发与运行 Studio

```bash
pnpm install
pnpm check-types
pnpm test
pnpm build
pnpm dev
```

浏览器访问 `http://localhost:4173`（或直接进入 `/playground`）即可启动 **ExamSlice Studio**。本地开发模式下，Vite 会自动将 `./models/` 目录挂载到 `/models/*` 并配置 `COOP/COEP` 响应头。

## 社区、安全与开源协议

- 欢迎贡献代码与反馈！请参阅 [CONTRIBUTING.md](./CONTRIBUTING.md) 与 [行为准则](./CODE_OF_CONDUCT.md)。
- 安全漏洞请按 [SECURITY.md](./SECURITY.md) 指引私密反馈。
- 本项目采用 [Apache License 2.0](./LICENSE) 开源协议，第三方模型与运行时版权声明详见 [NOTICE](./NOTICE)。

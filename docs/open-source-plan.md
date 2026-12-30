# ExamSlice 开源方案与路线图

> **定位**：面向浏览器的本地优先（Local-First）WebGPU 试卷切题引擎。零后端部署、100% 本地隐私推理，支持 WebGPU → WASM 自动降级与可选自带 VLM Key（BYOK）精修。  
> **协议**：Apache-2.0（Open-Core 友好，兼容 Paddle / Qwen 生态，自带专利授权）。

---

## 1. Open-Core 商业引流与精度分层策略（核心定位）

本项目的核心商业目标是**以极致易用的浏览器端免费切题引擎获客引流，将高难度排版精度、结构化转录与全流程教学能力自然沉淀在商业版**。

坚持两大原则：
1. **单向依赖、物理隔离**：商业平台可按需引用开源 `examslice` npm 包；开源仓库对商业平台零感知、零内部配置、零历史提交关联。
2. **自然技术代差，而非人为阉割**：开源版保持真实可用、体验极佳（常规印刷卷 1–3 秒本地切好 + 交互式微调框选），商业版凭借**自训微调权重、重度实拍模型与全链路后端算力**自然拉开精度与效率代差。

| 维度 | ExamSlice 开源版（Apache-2.0，引流钩子） | 商业版 / Pro API（闭源变现壁垒） |
| :--- | :--- | :--- |
| **精度定位** | 常规印刷单/双栏试卷 **F1@50 ≈ 80%–86%**（开箱好用，配合交互微调可满足个人/轻度需求） | 复杂全学科/教辅/多图/实拍卷 **F1@50 ≈ 95%–97.7%**（生产级免人工微调） |
| **切题算法边界** | 基础且干净的纯 TS 规则层：单/双栏排序、常规题号分组、基础选项/子问防误切、简单配图就近归属 | 隐身保留：全量特化 Pre-SoM 反合并、复杂多栏/英语阅读材料绑定、教辅红蓝解析归属、视觉锚点融合、全量 FSM 护栏 |
| **模型与权重** | 纯 Apache-2.0 社区公开基础 ONNX（PP-DocLayout + PP-OCRv5 Mobile/Server） | 自训微调权重（SoM LoRA / 合并 VLM、手写擦除 `isnet_finetuned`、曲面展平与高阶蒸馏数据管线） |
| **实拍与脏数据处理** | 清晰扫描件 / 数字 PDF 优先 | 手机斜拍褶皱展平、重度手写笔迹擦除、阴影均匀化、装订线/模糊题号恢复 |
| **VLM 与扩展能力** | 开放标准 OpenAI-compatible BYOK 接口（通用 Prompt），并内置一键切换 Pro Cloud API | 商业云端高精度切题 API（一键平滑升级，零改代码）+ 双源高精度公式/Markdown/LaTeX 转录 + 尾页参考答案自动回填 + 跨页自动拼接 |
| **下游业务闭环** | 单页切图 + 基础 JSON / PNG 导出 | 可编辑 OMML Word 批量导出、大批量 PDF 异步队列、题库、白板、课堂切片、OMR 阅卷、AI 批改与多租户 RBAC |

### 自然引流转化触点（体面且高转化）

1. **SDK 平滑升级接口**：
   - 免费本地默认：`createExamSlicer({ mode: "local" })`（100% 浏览器离线运行）
   - 商业高精度升级：`createExamSlicer({ mode: "pro", apiKey: "..." })`（开发者无需换库即可从 85% 升级到 97%+）
2. **Studio 智能复杂度提示**：
   - 本地模式始终免费可用；当页面检测到**密集多图 / 阅读理解长文 / 重度手写 / 低置信度框**时，轻量提示可切换 **Pro Cloud Engine**（同时保留通用 BYOK 选项，保持开源社区口碑）。
3. **透明 Benchmark 对比**：
   - 在 README 中公开真实评测数据对比（本地 WebGPU 规则档 vs BYOK 通用模型 vs 商业 Pro 微调引擎的 F1 / 耗时 / 复杂题表现），用硬核数据自然引导 B 端/机构客户咨询商业 API。

---

## 2. 总体技术架构

```mermaid
flowchart LR
  Input["Exam Image / PDF (Local Browser)"] --> Prep["Preprocess (Canvas / OffscreenCanvas)"]
  Prep --> Worker["Web Worker (onnxruntime-web)"]
  subgraph Inference["Browser GPU / WASM Runtime (@examslice/webgpu)"]
    Cache["OPFS / Cache API Model Store"] --> Worker
    Worker --> Layout["PP-DocLayout ONNX"]
    Worker --> Det["PP-OCRv5 Det ONNX"]
    Det --> Rec["PP-OCRv5 Rec ONNX"]
  end
  Layout --> Core["@examslice/core (Pure TS)"]
  Rec --> Core
  subgraph CoreStages["Deterministic Slicing Core"]
    AntiMerge["Anti-Merge Line Split"] --> Order["Multi-Column & Reading Order"]
    Order --> FSM["Question Grouping & FSM Guardrails"]
    FSM --> Crop["Geometry Snap & Per-Question Crop"]
  end
  Core --> CoreStages
  Crop --> OptionalVlm{"BYOK VLM Enabled?"}
  OptionalVlm -- No --> Output["PageSliceResult JSON + Cropped Images"]
  OptionalVlm -- Yes --> VLM["User OpenAI-Compatible VLM / Ollama"]
  VLM --> Output
```

### 关键架构决策
1. **默认 100% 本地零上传**：所有推理跑在浏览器 Web Worker 中，不阻塞 UI 主线程；优先启用 WebGPU EP，不支持或显存受限时自动降级到 WASM（SIMD + 多线程，依赖 `COOP/COEP` 响应头）。
2. **代码与权重彻底解耦**：
   - GitHub / npm 只发代码与 `models/manifest.json`（含 `sha256` 校验与镜像地址）；
   - ONNX 权重托管在 **Hugging Face (`examslice/models`)**，同步一份 **ModelScope** 镜像保证国内浏览器下载速度；
   - 浏览器首次拉取后写入 **OPFS（Origin Private File System）**，二次访问零网络开销。
3. **严格遵守许可证红线**：
   - **严禁引入** `doclayout-yolo`、`ultralytics`、YOLO11 权重（AGPL-3.0 传染风险）；
   - 全部核心依赖与模型锁定在 **Apache-2.0 / MIT / BSD** 体系内。

---

## 3. 模型选型与实测 ONNX WebGPU 算子分析

基于对现有本地 ONNX 模型的实测检查（均为 `ai.onnx` opset 17），关键发现如下：

| 模型 | 现有 FP32 体积 | 输入 / 输出签名 | WebGPU 敏感算子实测 | 优化策略 |
| :--- | :---: | :--- | :--- | :--- |
| `pp_ocr_v5_det.onnx` | 84.0 MB | `[B, 3, H, W] → [B, 1, H, W]` | 仅 `Resize×7`，无高危算子 | **WebGPU 极度友好**；提供 Mobile 版（~5 MB）与 Server FP16 版（~42 MB） |
| `pp_ocr_v5_rec.onnx` | 80.6 MB | `[B, 3, 48, W] → [B, T, 18385]` | **0 个高危算子** | **WebGPU 极度友好**；提供 Mobile 版（~16 MB）与 Server FP16 版（~40 MB） |
| `pp_doclayout_plus_l.onnx` | 123.8 MB | `[B, 3, 800, 800]` + `im_shape` + `scale_factor` | 含 `GridSample×18`、`GatherND×3`、`TopK×2`、`Mod×1`（RT-DETR 可变形注意力） | **重点优化项**：先做未使用 initializer 清理 + `onnxsim` + FP16（~62 MB）；在 Chrome WebGPU 实测 `GridSample` 是否触发 CPU 往返拷贝，并对比 `PP-DocLayout-M / S`（~25–40 MB FP16）的耗时与精度 |
| `uvdoc.onnx`（可选） | 30.6 MB | `[B, 3, H, W] → [B, 3, H, W]` | `GridSample×1`、`Resize×2` | 作为可选“拍照展平”插件按需下载（FP16 ~15 MB），不计入首屏必须权重 |

### 规划两档模型包（Manifest Preset）

| 档位 | 模型组合 | 预估总下载体积 | 目标场景 | 预期精度（零 VLM） |
| :--- | :--- | :---: | :--- | :---: |
| **`lite`（默认首屏）** | PP-DocLayout-M/S (FP16) + PP-OCRv5 Mobile (FP16) | **~45–65 MB** | 在线 Demo 秒开、笔记本核显 / 普通用户 | 常规单双栏卷 `F1@50 ≈ 82%–86%` |
| **`accurate`（高精度本地）** | PP-DocLayout-Plus-L (FP16) + PP-OCRv5 Server (FP16) | **~145 MB** | 独显 / Apple Silicon、密集排版试卷 | 常规卷 `F1@50 ≈ 86%–90%` |
| **`accurate + BYOK VLM`** | 上述 + 用户自带 VLM（Qwen-VL / GPT-4o / Gemini / Ollama） | 前端同上 | 英语阅读材料绑定、多图嵌套、复杂教辅 | `F1@50 ≈ 94%–97%+` |

---

## 4. 开源核心算法边界（`@examslice/core`）

保持 `@examslice/core` 为**零外部运行时依赖的纯 TypeScript 包**，只实现**清晰、通用、对常规印刷卷好用的基础切题能力**，把复杂特化策略自然留在商业版：

1. **阶段 1 — 基础几何与版面后处理（已建立骨架）**
   - `geometry.ts`：IoU / IoA / 合并框 / 裁剪边界校验
   - `ordering.ts`：单栏 / 双栏基础阅读顺序（含常规页眉页脚过滤）
   - `grouping.ts`：顶层阿拉伯题号、大题标题、选项行（`A.B.C.D.`）、基础子问（`(1)/①`）防误切基线
2. **阶段 2 — 常规印刷卷可用性强化（开源体面线）**
   - **基础行级防合并拆分**：解决常规印刷卷中相邻题号黏连在同一个文本框的问题（仅做通用题号与行距规则，不移植商业版全量教辅/完形/多栏特化状态机）
   - **基础配图就近归属与裁图**：把紧邻题干的配图合并进题目框，并输出干净的浏览器端 Canvas 单题裁图
   - **Studio 交互式微调**：支持用户直接在浏览器拖拽修改框、合并/拆分框、一键打包导出 PNG + JSON
3. **阶段 3 — 输入格式与 Pro 平滑升级**
   - 浏览器端 PDF 逐页渲染切分（基于 `pdfjs-dist`）
   - 通用 OpenAI-compatible BYOK VLM 钩子（基础通用 Prompt，不含商业版精调 SoM Prompt 与自修复策略）
   - `Pro Cloud Engine` 一键升级接入点（平滑切换到商业版 97%+ 精度、手写擦除、双源公式转录与 Word 导出）

> **明确不开源到 `@examslice/core` 的商业壁垒模块**：全量特化 FSM 护栏、视觉锚点融合、英语阅读理解/完形材料深度绑定、教辅红蓝字解析剥离、跨页自动拼接、重度手写擦除权重、自训 SoM LoRA 权重与高精度公式双源转录/答案回填。

---

## 5. 包体系与第三方分发规范

| 资产 | 分发渠道 | 标识 / 地址 | 说明 |
| :--- | :--- | :--- | :--- |
| 源码仓库 | GitHub | `github.com/examslice/examslice` | 公开仓库，启用 Issues / Discussions / Releases / CI |
| 统一入口 SDK | npm | `examslice` | `pnpm add examslice` 一行安装，re-export core + webgpu |
| 底层算法包 | npm | `@examslice/core` | 纯 TS，无 DOM/WebGPU 依赖，Node 与浏览器通用 |
| 浏览器推理包 | npm | `@examslice/webgpu` | `onnxruntime-web` 封装、Worker 调度、OPFS 缓存、BYOK VLM |
| ONNX 权重仓库 | Hugging Face + ModelScope | `huggingface.co/examslice/models` | 附带 `manifest.json`、`LICENSE`、模型来源与 SHA-256 校验表 |
| 在线演练场 | Cloudflare Pages / Vercel | `apps/studio` 静态构建 | 必须配置 `COOP: same-origin` 与 `COEP: require-corp` 以开启多线程 WASM |

### 版本与发布机制
- 使用 **Changesets** 管理多包版本与自动生成 `CHANGELOG.md`；
- 遵循 **Conventional Commits**（`feat` / `fix` / `perf` / `docs` / `chore`）；
- 通过 GitHub Actions + npm Provenance（OIDC Trusted Publishing）自动发布 npm 包，保证供应链透明可信。

---

## 6. 分阶段里程碑与量化验收标准

| 里程碑 | 核心目标 | 交付物 | 量化验收标准 |
| :--- | :--- | :--- | :--- |
| **M0：仓库与脚手架**（已完成） | 独立 Turborepo 骨架、Apache-2.0、CI 与包结构 | `packages/{core,webgpu,examslice}` + `apps/studio` | `check-types` / `test` / `build` 全绿 |
| **M1：精度与 WebGPU 摸底**（1–3 天） | 消除最大技术不确定性 | 零 VLM 精度基线报告 + Chrome WebGPU 算子压测报告 + FP16 瘦身 ONNX | 明确 `lite` / `accurate` 真实 F1@50、首屏下载体积与单页耗时 |
| **M2：浏览器端到端跑通（v0.1.0-alpha）**（1–2 周） | 拖入一张真实试卷图，浏览器本地 WebGPU 端到端出单题框与裁图 | Worker 推理管道 + `PP-DocLayout` / `PP-OCRv5` 前后处理 + OPFS 缓存 + 交互式 Studio 框选与导出 | 桌面 WebGPU 单页 `< 3s`；WASM 降级可用；二次打开零模型下载 |
| **M3：体验完善与 SDK 发布（v0.1.0）**（1–2 周） | 基础行级防合并 + Studio 框选微调 + PDF 支持 + 通用 BYOK / Pro Cloud 升级接口 | 发布首个正式 npm 包 `examslice@0.1.0` + 公开对比评测表（本地 WebGPU vs Pro Cloud） | 常规印刷卷本地 `F1@50 ≈ 80%–86%`；Studio 3 秒内可手调导出；`mode: "pro"` 一行升级 |
| **M4：开源正式推广（v0.2.0）** | 完善生态文档、Demo 录屏、双语 README 与社区贡献指南 | 上线在线 Demo 站、Hugging Face 模型卡、`CONTRIBUTING.md`、性能对比图 | GitHub 仓库一键体验，零配置跑通在线 Demo |

---

## 7. 开源前合规与发布检查清单

- [ ] **代码脱敏**：零商业域名、零内部 API Key、零真实学生/学校含 PII 试卷样本进入仓库或 Demo。
- [ ] **依赖许可证审计**：确认所有 npm 依赖与 ONNX 权重均无 AGPL/GPL 传染组件，在 `NOTICE` 中标明上游模型（PaddleOCR / PP-DocLayout）版权与 Apache-2.0 致谢。
- [ ] **模型校验**：`models/manifest.json` 补齐每个 `.onnx` 的精确 `sizeBytes` 与 `sha256`，下载后强制校验完整性。
- [ ] **跨浏览器兼容**：实测 Chrome（WebGPU）、Edge（WebGPU）、Safari / Firefox（WASM 降级）以及移动端 OOM 保护（大图自动按长边缩放，如 `maxSide = 1600`）。
- [ ] **公开样本集**：准备 3–5 张无版权纠纷的自制/脱敏中英文数学、英语、理综试卷作为 Studio 内置“一键试用”样例。

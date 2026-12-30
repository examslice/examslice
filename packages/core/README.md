# @examslice/core

Zero-dependency TypeScript geometry primitives, **Recursive XY-Cut** arbitrary multi-column ordering (1/2/3+ columns, `65/35` asymmetric workbooks, `1+2` mixed pages), line-level anti-merge splitting, deterministic exam-question grouping, and immutable interactive bounding-box tree editors for **[ExamSlice](https://examslice.cc)**.

Works identically in browsers, Web Workers, and Node.js.

## Install

```bash
pnpm add @examslice/core
# Or install the all-in-one browser SDK:
pnpm add examslice
```

## Highlights

- `assignColumnsAndOrder()` — Recursive XY-Cut for arbitrary K-column & mixed layouts
- `attachOcrAndSplitMergedBlocks()` — 1-to-1 line matching and anti-merge splitting
- `groupBlocksDeterministic()` — Fast fallback hierarchical tree builder
- `updateNodeBbox()`, `mergeQuestionNodes()`, `deleteQuestionNode()`, `addManualQuestionNode()` — Immutable UI box editors

## Links

- Live Demo: [https://examslice.cc](https://examslice.cc)
- Repository: [https://github.com/examslice/examslice](https://github.com/examslice/examslice)

## License

Apache-2.0

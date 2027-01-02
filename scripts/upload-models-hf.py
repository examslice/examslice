#!/usr/bin/env python3
"""Verify local ONNX model artifacts against models/manifest.json and upload to Hugging Face Hub.

Usage:
    python3 scripts/upload-models-hf.py --dry-run
    HF_TOKEN=hf_xxx python3 scripts/upload-models-hf.py --repo examslice/examslice-models
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = REPO_ROOT / "models"
MANIFEST_PATH = MODELS_DIR / "manifest.json"
LICENSE_PATH = REPO_ROOT / "LICENSE"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def build_model_card(manifest: dict[str, Any], repo_id: str) -> str:
    rows: list[str] = []
    for art in manifest.get("artifacts", []):
        size_mb = float(art.get("sizeBytes") or 0) / (1024 * 1024)
        rows.append(
            f"| `{art['filename']}` | {art['name']} | {art['precision']} | "
            f"{size_mb:.2f} MB | `{art['sha256'][:16]}...` | {art['license']} | "
            f"{'Yes' if art.get('required') else 'Optional'} |"
        )
    table = "\n".join(rows)
    return f"""---
license: apache-2.0
tags:
  - onnx
  - webgpu
  - ocr
  - document-layout
  - examslice
---

# ExamSlice Pretrained FP16 ONNX Models (`{repo_id}`)

Apache-2.0 ONNX model artifacts used by **[ExamSlice](https://github.com/examslice/examslice)** (`v0.1.5+`) for 100% browser-local WebGPU & CPU (WASM) exam-paper question splitting and multi-level nesting (`Section → Material / Question → Sub-Question → Linked Figures`).

- **Live Studio (EN)**: https://examslice.cc/en/
- **在线演示站 (中文)**: https://examslice.cc/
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
import {{ createExamSlicer }} from "examslice";

const slicer = createExamSlicer({{
  mode: "local",
  mirror: "huggingface", // or "modelscope" for CN users
  preferredBackend: "auto", // WebGPU -> multi-threaded CPU WASM fallback
}});
```

## Artifacts (`manifest.json` v{manifest.get('schemaVersion', '0.1.0')})

| Filename | Model | Precision | Size | SHA-256 (prefix) | License | Required |
| :--- | :--- | :---: | :---: | :--- | :---: | :---: |
{table}

## Open Source vs. Spilt Commercial Pro

ExamSlice Open Source (`0 VLM`, `3.35 MB` Pure-2D Layout-Graph Transformer) targets clean single-page exam images and multi-page PDFs with zero server uploads (`88.2% F1@50`).

Need **Spilt Commercial Pro** (`97.7% F1@50`, hard STEM & handwritten VLM splitting, ultra-tall screenshot auto-slicing, handwriting erasure, Typst A3 sealed PDF + native OMML Word + supervision/mistake reports, crease & erasure-resistant OMR grading, millisecond-level school question banks, and live 2D/3D STEM whiteboards)?

- Compare editions: https://examslice.cc/en/compare
- Commercial / On-Prem Contact: `ooxpage@gmail.com` (WeChat QR available on [examslice.cc/compare](https://examslice.cc/compare))

## Attribution

Layout/OCR/dewarp models are derived from upstream Apache-2.0 PaddleOCR / PaddleX checkpoints (`PP-DocLayout-Plus-L`, `PP-OCRv5`, `UVDoc`), converted to FP16 / weight-only FP16 ONNX for browser WebGPU/WASM efficiency with near-lossless real-image numerical parity. `examslice_grouper_fp16.onnx` is ExamSlice's Apache-2.0 lightweight 2D-spatial Layout-Tree Grouper Transformer (~3.35 MB weight-FP16 ONNX).
"""


def verify_artifacts(manifest: dict[str, Any], *, metadata_only: bool = False) -> list[Path]:
    files: list[Path] = []
    errors: list[str] = []
    seen: set[str] = set()
    models_dir = MODELS_DIR.resolve()
    artifacts = manifest.get("artifacts")
    if not isinstance(artifacts, list) or not artifacts:
        sys.exit("[error] Expected a non-empty list of artifacts")

    for art in artifacts:
        filename = art.get("filename") if isinstance(art, dict) else None
        if (
            not isinstance(filename, str)
            or not re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:onnx|onnx\.data|txt|json)", filename)
            or filename.lower() == "manifest.json"
            or filename.lower() in seen
        ):
            errors.append(f"Invalid or duplicate artifact filename: {filename!r}")
            continue
        seen.add(filename.lower())
        expected_size = art.get("sizeBytes")
        expected_sha = art.get("sha256")
        if type(expected_size) is not int or expected_size <= 0:
            errors.append(f"Invalid sizeBytes for {filename}")
            continue
        if not isinstance(expected_sha, str) or not re.fullmatch(r"[0-9a-fA-F]{64}", expected_sha):
            errors.append(f"Invalid sha256 for {filename}")
            continue
        if metadata_only:
            continue
        path = models_dir / filename
        if path.is_symlink() or not path.is_file() or path.resolve().parent != models_dir:
            errors.append(f"Missing or unsafe artifact: {path}")
            continue
        actual_size = path.stat().st_size
        if actual_size != expected_size:
            errors.append(f"Size mismatch for {filename}: expected {expected_size}, got {actual_size}")
            continue
        actual_sha = sha256_file(path)
        if actual_sha != expected_sha.lower():
            errors.append(f"SHA-256 mismatch for {filename}: expected {expected_sha}, got {actual_sha}")
            continue
        print(f"[ok] {filename}: {actual_size / (1024 * 1024):.2f} MB  sha256={actual_sha[:16]}...")
        files.append(path)

    if errors:
        for err in errors:
            print(f"[error] {err}", file=sys.stderr)
        sys.exit(1)
    return files


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify and upload ExamSlice ONNX models to Hugging Face Hub.")
    parser.add_argument("--repo", default="examslice/examslice-models", help="Target Hugging Face model repo ID")
    parser.add_argument("--dry-run", action="store_true", help="Verify checksums and print upload plan without uploading")
    parser.add_argument("--export-card", default="", help="Write generated model card markdown to this path and exit")
    parser.add_argument("--card-only", action="store_true", help="Upload only README.md model card without re-uploading binaries")
    args = parser.parse_args()

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    artifact_files = verify_artifacts(manifest, metadata_only=args.card_only or bool(args.export_card))
    card_md = build_model_card(manifest, args.repo)
    if args.export_card:
        Path(args.export_card).write_text(card_md, encoding="utf-8")
        print(f"Exported model card to {args.export_card}")
        return

    if artifact_files:
        print(f"\nVerified {len(artifact_files)} model artifacts cleanly against {MANIFEST_PATH.name}.")
    uploads: dict[str, bytes | Path] = {"README.md": card_md.encode("utf-8")}
    if not args.card_only:
        uploads.update({f.name: f for f in [MANIFEST_PATH, LICENSE_PATH, *artifact_files]})
    if args.dry_run:
        print(f"[dry-run] Would upload to https://huggingface.co/{args.repo}:")
        for name, source in uploads.items():
            size = len(source) if isinstance(source, bytes) else source.stat().st_size
            print(f"  - {name} ({size} bytes)")
        return

    token = os.environ.get("HF_TOKEN")
    if not token:
        print("Error: set HF_TOKEN environment variable before uploading.", file=sys.stderr)
        sys.exit(1)

    from huggingface_hub import CommitOperationAdd, HfApi  # type: ignore[import-not-found]

    api = HfApi(token=token)
    api.create_repo(repo_id=args.repo, repo_type="model", exist_ok=True)
    api.create_commit(
        repo_id=args.repo,
        repo_type="model",
        operations=[
            CommitOperationAdd(path_in_repo=name, path_or_fileobj=source)
            for name, source in uploads.items()
        ],
        commit_message="docs: update model card" if args.card_only else "chore(models): update artifacts and card",
    )
    print(f"\nUpload complete: https://huggingface.co/{args.repo}")


if __name__ == "__main__":
    main()

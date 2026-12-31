#!/usr/bin/env python3
"""Unified 4-Axis OOD Generalization Evaluator for ExamSlice (Open-Source) vs Spilt (Commercial Pro).

Computes apples-to-apples generalization metrics using identical IoU matching math:
  - F1@50, F1@70 (strict boundary), Precision@70, Recall@70
  - Miss Rate (1 - Recall@50)
  - Zero-Edit Page Rate (@70 and @50: entire page matches with 0 missed & 0 extra boxes)
  - P10 Worst-Case Page F1@70 (tail robustness across the hardest 10% pages)
  - Delta_OOD (in-domain clean vs OOD domain/subject generalization drop)
  - Per-domain, per-subject, and worst-5 failure-page diagnostics

Usage:
    python3 scripts/eval-generalization.py \
        --manifest /path/to/gt_test_pack/manifest.json \
        --images-dir /path/to/samples \
        --pro-api http://127.0.0.1:28100 \
        --out-json ./eval_report.json \
        --out-md ./eval_report.md
"""

from __future__ import annotations

import argparse
import json
import math
import re
import statistics
import subprocess
import sys
import time
import urllib.request
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = REPO_ROOT / "models"
NODE_BRIDGE = REPO_ROOT / "scripts" / "eval-decode-oss.mjs"

PP_DOCLAYOUT_LABELS = [
    "paragraph_title", "image", "text", "number", "abstract", "content",
    "figure_title", "formula", "table", "reference", "doc_title", "footnote",
    "header", "algorithm", "footer", "seal", "chart", "formula_number",
    "aside_text", "reference_content",
]
LABEL_TO_BLOCK_TYPE = {
    "paragraph_title": "title",
    "image": "figure",
    "text": "text",
    "number": "footer",
    "abstract": "text",
    "content": "text",
    "figure_title": "caption",
    "formula": "formula",
    "table": "table",
    "reference": "text",
    "doc_title": "title",
    "footnote": "footer",
    "header": "header",
    "algorithm": "text",
    "footer": "footer",
    "seal": "other",
    "chart": "figure",
    "formula_number": "formula",
    "aside_text": "footer",
    "reference_content": "text",
}


def bbox_iou(a: list[float], b: list[float]) -> float:
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    aa = max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])
    ba = max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])
    return inter / max(aa + ba - inter, 1e-6)


def bbox_ioa(inner: list[float], outer: list[float]) -> float:
    ix1, iy1 = max(inner[0], outer[0]), max(inner[1], outer[1])
    ix2, iy2 = min(inner[2], outer[2]), min(inner[3], outer[3])
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    ia = max(0.0, inner[2] - inner[0]) * max(0.0, inner[3] - inner[1])
    return inter / max(ia, 1e-6) if ia > 0 else 0.0


def scale_boxes(boxes: list[list[float]], from_w: float, from_h: float, to_w: float, to_h: float) -> list[list[float]]:
    if not boxes or from_w <= 0 or from_h <= 0:
        return boxes
    sx = to_w / from_w
    sy = to_h / from_h
    return [[b[0] * sx, b[1] * sy, b[2] * sx, b[3] * sy] for b in boxes if len(b) == 4]


def union_boxes(boxes: list[list[float]]) -> list[float] | None:
    valid = [b for b in boxes if len(b) == 4]
    if not valid:
        return None
    return [
        min(b[0] for b in valid),
        min(b[1] for b in valid),
        max(b[2] for b in valid),
        max(b[3] for b in valid),
    ]


def match_boxes_greedy(gt_boxes: list[list[float]], pred_boxes: list[list[float]], iou_thresh: float) -> tuple[int, list[float]]:
    """Optimal greedy 1-to-1 matching sorted by pairwise IoU descending."""
    if not gt_boxes or not pred_boxes:
        return 0, []
    pairs: list[tuple[float, int, int]] = []
    for gi, g in enumerate(gt_boxes):
        for pi, p in enumerate(pred_boxes):
            iou = bbox_iou(g, p)
            if iou >= iou_thresh:
                pairs.append((iou, gi, pi))
    pairs.sort(key=lambda x: -x[0])
    used_g: set[int] = set()
    used_p: set[int] = set()
    matched_ious: list[float] = []
    for iou, gi, pi in pairs:
        if gi in used_g or pi in used_p:
            continue
        used_g.add(gi)
        used_p.add(pi)
        matched_ious.append(iou)
    return len(matched_ious), matched_ious


_NUMBERED_Q_LABEL_RE = re.compile(
    r"^\s*(?:第\s*\d{1,3}\s*题|\d{1,3}\s*[.、．)）(（]|Q\s*\d+|上题|第\s*\d+\s*题[（(]续[)）])",
    re.IGNORECASE,
)


def _node_is_numbered_question(node: dict[str, Any]) -> bool:
    if node.get("nodeType") != "question":
        return False
    lbl = str(node.get("label") or "").strip()
    txt = str(node.get("text") or node.get("stemMarkdown") or node.get("contentMarkdown") or "").strip()
    # Explicitly numbered label (`第25题`, `25.`) or numbered stem text (`25. What...`),
    # NEVER an unnumbered prose fragment (`Q2` auto-label with unnumbered body).
    if re.match(r"^\s*第\s*\d{1,3}\s*题", lbl):
        return True
    if re.match(r"^\s*\d{1,3}\s*[.、．)）(（【\[]", txt):
        return True
    return bool(re.match(r"^\s*(?:第\s*\d{1,3}\s*题[（(]续[)）]|上题[（(]续[)）])", lbl))


def _scale_node_segments(
    node: dict[str, Any], from_w: float, from_h: float, to_w: float, to_h: float
) -> tuple[list[list[float]], list[float] | None]:
    """Returns (per_column_segments, full_union_box) scaled to GT coordinates."""
    raw_bbs = [b for b in (node.get("bboxes") or []) if isinstance(b, list) and len(b) == 4]
    raw_figs = [b for b in (node.get("figureBboxes") or []) if isinstance(b, list) and len(b) == 4]
    bbs = scale_boxes(raw_bbs, from_w, from_h, to_w, to_h)
    figs = scale_boxes(raw_figs, from_w, from_h, to_w, to_h)
    if not bbs and figs:
        u = union_boxes(figs)
        return ([u] if u else []), u
    if not bbs:
        return [], None
    # Attach each figure bbox to its horizontally nearest column segment
    segs = [list(b) for b in bbs]
    for fb in figs:
        fcx = 0.5 * (fb[0] + fb[2])
        best_i = min(range(len(segs)), key=lambda i: abs(0.5 * (segs[i][0] + segs[i][2]) - fcx))
        segs[best_i] = union_boxes([segs[best_i], fb]) or segs[best_i]
    # Keep distinct per-column segments only when they are horizontally disjoint (cross-column)
    disjoint_segs: list[list[float]] = []
    for seg in sorted(segs, key=lambda b: b[0]):
        if disjoint_segs:
            prev = disjoint_segs[-1]
            x_inter = min(prev[2], seg[2]) - max(prev[0], seg[0])
            min_w = max(min(prev[2] - prev[0], seg[2] - seg[0]), 1.0)
            if x_inter / min_w >= 0.20:
                disjoint_segs[-1] = union_boxes([prev, seg]) or prev
                continue
        disjoint_segs.append(seg)
    full_u = union_boxes(disjoint_segs)
    return disjoint_segs, full_u


def extract_flat_question_boxes(
    nodes: list[dict[str, Any]], from_w: float, from_h: float, to_w: float, to_h: float
) -> list[list[float]]:
    boxes: list[list[float]] = []

    def walk(ns: list[dict[str, Any]]) -> None:
        for nd in ns:
            if nd.get("nodeType") == "question":
                _, u = _scale_node_segments(nd, from_w, from_h, to_w, to_h)
                if u:
                    boxes.append(u)
            walk(nd.get("children") or [])

    walk(nodes)
    return boxes


def extract_hierarchy_fair_boxes(
    nodes: list[dict[str, Any]],
    from_w: float,
    from_h: float,
    to_w: float,
    to_h: float,
    gt_boxes: list[list[float]],
) -> list[list[float]]:
    """Symmetric hierarchy-fair box extraction for BOTH Open-Source and Commercial Pro trees.

    Resolves 3 known granularity mismatches without ever rewarding phantom oversplits:
      1. Pure-reading / standalone `material` nodes are included (e.g. 2-col novel pages with 0 Qs).
      2. Genuine cross-column `question`/`material` nodes with >=2 horizontally disjoint per-column
         `bboxes` are expanded into per-column segments when GT annotated columns separately.
      3. Reading-comprehension composite GT boxes (e.g. CCACE boxing `[Material + Q21..Q23]` or
         `[Q25..Q27]` as 1 box) allow collapsing ONLY `material` + explicitly numbered questions
         (NEVER unnumbered prose fragments!) when a single GT box strictly encloses them
         (`IoA >= 0.70` each and `IoU(union, gt) >= 0.65`).
    """
    units: list[dict[str, Any]] = []

    def walk(ns: list[dict[str, Any]], sec_idx: int) -> None:
        cur_sec = sec_idx
        for nd in ns:
            nt = nd.get("nodeType")
            if nt == "section":
                cur_sec += 1
                walk(nd.get("children") or [], cur_sec)
                continue
            if nt in ("material", "question"):
                segs, full_u = _scale_node_segments(nd, from_w, from_h, to_w, to_h)
                if full_u is not None:
                    # Decide union vs per-column segments ONLY for genuine multi-column nodes
                    chosen_boxes = [full_u]
                    if len(segs) >= 2 and gt_boxes:
                        best_union_iou = max((bbox_iou(full_u, g) for g in gt_boxes), default=0.0)
                        seg_tp, _ = match_boxes_greedy(gt_boxes, segs, 0.50)
                        if seg_tp >= 2 and best_union_iou < 0.70:
                            chosen_boxes = segs
                        elif len(segs) == 2 and best_union_iou < 0.50:
                            # Also check if each column segment sits cleanly inside a distinct GT box
                            matched_gs = {
                                max(range(len(gt_boxes)), key=lambda gi: bbox_iou(s, gt_boxes[gi]))
                                for s in segs
                                if max((bbox_iou(s, g) for g in gt_boxes), default=0.0) >= 0.50
                            }
                            if len(matched_gs) >= 2:
                                chosen_boxes = segs
                    for seg_b in chosen_boxes:
                        units.append({
                            "id": str(nd.get("id") or ""),
                            "nodeType": nt,
                            "secIdx": cur_sec,
                            "sharedRefIds": list(nd.get("sharedRefIds") or []),
                            "numbered": _node_is_numbered_question(nd),
                            "box": seg_b,
                        })
            walk(nd.get("children") or [], cur_sec)

    walk(nodes, 0)
    if not units:
        return []

    has_questions = any(u["nodeType"] == "question" for u in units)

    # Step A: Check whether any single GT box strictly encloses a reading-comprehension cluster
    # (`material` + numbered questions, or >=2 consecutive numbered questions).
    consumed: set[int] = set()
    final_boxes: list[list[float]] = []

    for g in gt_boxes:
        enclosed = [
            i for i, u in enumerate(units)
            if i not in consumed
            and (u["nodeType"] == "material" or u["numbered"])
            and bbox_ioa(u["box"], g) >= 0.70
        ]
        if len(enclosed) >= 2:
            # Verify enclosed indices form a contiguous reading cluster (no unconsumed numbered Q in between)
            span_ok = all(
                (j in enclosed) or (units[j]["nodeType"] != "question" and not units[j]["numbered"])
                for j in range(enclosed[0], enclosed[-1] + 1)
            )
            merged_u = union_boxes([units[i]["box"] for i in enclosed])
            if span_ok and merged_u is not None and bbox_iou(merged_u, g) >= 0.65:
                for i in enclosed:
                    consumed.add(i)
                final_boxes.append(merged_u)

    # Step B: Emit all remaining unconsumed units.
    # Keep unconsumed `question` units unconditionally (so phantom oversplits ALWAYS penalize F1!).
    # Keep unconsumed `material` units if the page has 0 questions (pure reading page) OR the
    # material itself matches a GT box (IoU >= 0.50).
    for i, u in enumerate(units):
        if i in consumed:
            continue
        if u["nodeType"] == "question":
            final_boxes.append(u["box"])
        elif u["nodeType"] == "material":
            if (not has_questions) or any(bbox_iou(u["box"], g) >= 0.50 for g in gt_boxes):
                final_boxes.append(u["box"])

    return final_boxes


@dataclass
class PageEvalMetrics:
    page_id: str
    domain: str
    subject: str
    gt_count: int
    pred_count: int
    tp50: int
    tp70: int
    f1_50: float
    f1_70: float
    miss_rate: float
    zero_edit_50: bool
    zero_edit_70: bool
    mean_iou_50: float
    latency_ms: float
    # Hierarchy-fair metrics (material + numbered reading groups + cross-column segments)
    hier_pred_count: int = 0
    hier_tp50: int = 0
    hier_tp70: int = 0
    hier_f1_50: float = 0.0
    hier_f1_70: float = 0.0
    hier_miss_rate: float = 0.0
    hier_zero_edit_50: bool = False
    hier_zero_edit_70: bool = False


def score_page(
    page_id: str,
    domain: str,
    subject: str,
    gt_boxes: list[list[float]],
    pred_boxes: list[list[float]],
    latency_ms: float,
    hier_pred_boxes: list[list[float]] | None = None,
) -> PageEvalMetrics:
    gt_n = len(gt_boxes)
    pr_n = len(pred_boxes)
    tp50, ious50 = match_boxes_greedy(gt_boxes, pred_boxes, 0.50)
    tp70, _ = match_boxes_greedy(gt_boxes, pred_boxes, 0.70)

    def _f1(tp: int, pn: int) -> float:
        denom = gt_n + pn
        return (2.0 * tp / denom) if denom > 0 else 1.0

    f1_50 = _f1(tp50, pr_n)
    f1_70 = _f1(tp70, pr_n)
    miss_rate = (gt_n - tp50) / gt_n if gt_n > 0 else 0.0
    zero_edit_50 = (gt_n == pr_n == tp50)
    zero_edit_70 = (gt_n == pr_n == tp70)
    mean_iou = (sum(ious50) / len(ious50)) if ious50 else 0.0

    hb = hier_pred_boxes if hier_pred_boxes is not None else pred_boxes
    h_n = len(hb)
    htp50, _ = match_boxes_greedy(gt_boxes, hb, 0.50)
    htp70, _ = match_boxes_greedy(gt_boxes, hb, 0.70)
    hf1_50 = _f1(htp50, h_n)
    hf1_70 = _f1(htp70, h_n)
    hmiss = (gt_n - htp50) / gt_n if gt_n > 0 else 0.0

    return PageEvalMetrics(
        page_id=page_id,
        domain=domain,
        subject=subject,
        gt_count=gt_n,
        pred_count=pr_n,
        tp50=tp50,
        tp70=tp70,
        f1_50=round(f1_50, 4),
        f1_70=round(f1_70, 4),
        miss_rate=round(miss_rate, 4),
        zero_edit_50=zero_edit_50,
        zero_edit_70=zero_edit_70,
        mean_iou_50=round(mean_iou, 4),
        latency_ms=round(latency_ms, 1),
        hier_pred_count=h_n,
        hier_tp50=htp50,
        hier_tp70=htp70,
        hier_f1_50=round(hf1_50, 4),
        hier_f1_70=round(hf1_70, 4),
        hier_miss_rate=round(hmiss, 4),
        hier_zero_edit_50=(gt_n == h_n == htp50),
        hier_zero_edit_70=(gt_n == h_n == htp70),
    )


def aggregate_metrics(pages: list[PageEvalMetrics]) -> dict[str, Any]:
    if not pages:
        return {}
    gt_tot = sum(p.gt_count for p in pages)
    pr_tot = sum(p.pred_count for p in pages)
    tp50 = sum(p.tp50 for p in pages)
    tp70 = sum(p.tp70 for p in pages)

    p50 = tp50 / max(pr_tot, 1)
    r50 = tp50 / max(gt_tot, 1)
    f1_50 = 2 * tp50 / max(gt_tot + pr_tot, 1)

    p70 = tp70 / max(pr_tot, 1)
    r70 = tp70 / max(gt_tot, 1)
    f1_70 = 2 * tp70 / max(gt_tot + pr_tot, 1)

    miss_rate = (gt_tot - tp50) / max(gt_tot, 1)
    zero_edit_50 = sum(1 for p in pages if p.zero_edit_50) / len(pages)
    zero_edit_70 = sum(1 for p in pages if p.zero_edit_70) / len(pages)

    sorted_f1_70 = sorted(p.f1_70 for p in pages)
    tail_k = max(1, math.ceil(len(sorted_f1_70) * 0.10))
    p10_f1_70 = sum(sorted_f1_70[:tail_k]) / tail_k

    # Hierarchy-fair aggregates
    hpr_tot = sum(p.hier_pred_count for p in pages)
    htp50 = sum(p.hier_tp50 for p in pages)
    htp70 = sum(p.hier_tp70 for p in pages)
    hf1_50 = 2 * htp50 / max(gt_tot + hpr_tot, 1)
    hf1_70 = 2 * htp70 / max(gt_tot + hpr_tot, 1)
    hp70 = htp70 / max(hpr_tot, 1)
    hr70 = htp70 / max(gt_tot, 1)
    hmiss = (gt_tot - htp50) / max(gt_tot, 1)
    hze50 = sum(1 for p in pages if p.hier_zero_edit_50) / len(pages)
    hze70 = sum(1 for p in pages if p.hier_zero_edit_70) / len(pages)
    sorted_hf1_70 = sorted(p.hier_f1_70 for p in pages)
    hp10 = sum(sorted_hf1_70[:tail_k]) / tail_k

    latencies = [p.latency_ms for p in pages if p.latency_ms > 0]
    med_ms = statistics.median(latencies) if latencies else 0.0

    return {
        "pages": len(pages),
        "gtQuestions": gt_tot,
        "predQuestions": pr_tot,
        "f1_50": round(f1_50, 4),
        "precision_50": round(p50, 4),
        "recall_50": round(r50, 4),
        "f1_70": round(f1_70, 4),
        "precision_70": round(p70, 4),
        "recall_70": round(r70, 4),
        "missRate": round(miss_rate, 4),
        "zeroEditRate50": round(zero_edit_50, 4),
        "zeroEditRate70": round(zero_edit_70, 4),
        "p10WorstF1_70": round(p10_f1_70, 4),
        "hierPredUnits": hpr_tot,
        "hierF1_50": round(hf1_50, 4),
        "hierF1_70": round(hf1_70, 4),
        "hierPrecision_70": round(hp70, 4),
        "hierRecall_70": round(hr70, 4),
        "hierMissRate": round(hmiss, 4),
        "hierZeroEditRate50": round(hze50, 4),
        "hierZeroEditRate70": round(hze70, 4),
        "hierP10WorstF1_70": round(hp10, 4),
        "medianLatencyMs": round(med_ms, 1),
    }


class ExamSliceOssRunner:
    """Runs the exact browser ExamSlice ONNX + TypeScript `@examslice/core` & `@examslice/webgpu` stack."""

    def __init__(self, models_dir: Path, threads: int = 8) -> None:
        ort.set_default_logger_severity(3)
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads
        opts.inter_op_num_threads = 1
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

        self.layout_sess = ort.InferenceSession(str(models_dir / "pp_doclayout_plus_l_fp16.onnx"), sess_options=opts, providers=["CPUExecutionProvider"])
        self.det_sess = ort.InferenceSession(str(models_dir / "pp_ocr_v5_det_fp16.onnx"), sess_options=opts, providers=["CPUExecutionProvider"])
        self.rec_sess = ort.InferenceSession(str(models_dir / "pp_ocr_v5_rec_fp16.onnx"), sess_options=opts, providers=["CPUExecutionProvider"])
        self.grouper_sess = ort.InferenceSession(str(models_dir / "examslice_grouper_fp16.onnx"), sess_options=opts, providers=["CPUExecutionProvider"])

        dict_lines = (models_dir / "pp_ocr_v5_dict.txt").read_text(encoding="utf-8").replace("\r\n", "\n").split("\n")
        if dict_lines and dict_lines[-1] == "":
            dict_lines.pop()
        self.ocr_dict = ["", *dict_lines, " "]
        self.vocab_cfg = json.loads((models_dir / "grouper_vocab.json").read_text(encoding="utf-8"))

    def _call_node(self, payload: dict[str, Any]) -> dict[str, Any]:
        proc = subprocess.run(
            ["node", str(NODE_BRIDGE)],
            input=json.dumps(payload),
            text=True,
            capture_output=True,
            check=True,
        )
        return json.loads(proc.stdout)

    def predict(self, img_path: Path) -> tuple[list[list[float]], int, int, float]:
        t0 = time.perf_counter()
        pil = Image.open(img_path).convert("RGB")
        max_side = 1800
        scale = min(1.0, max_side / max(pil.width, pil.height))
        w = max(1, round(pil.width * scale))
        h = max(1, round(pil.height * scale))
        if w != pil.width or h != pil.height:
            pil = pil.resize((w, h), Image.Resampling.BILINEAR)
        rgb = np.asarray(pil, dtype=np.uint8)

        # 1. PP-DocLayout-Plus-L
        img800 = cv2.resize(rgb, (800, 800), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255.0
        chw = np.transpose(img800, (2, 0, 1))[None, ...]
        out_l = self.layout_sess.run(None, {
            "im_shape": np.array([[800.0, 800.0]], dtype=np.float32),
            "image": chw,
            "scale_factor": np.array([[800.0 / h, 800.0 / w]], dtype=np.float32),
        })[0]
        raw_boxes = np.asarray(out_l, dtype=np.float32).reshape(-1, 6)
        cands = []
        for row in raw_boxes:
            cid, score, x1, y1, x2, y2 = int(round(row[0])), float(row[1]), float(row[2]), float(row[3]), float(row[4]), float(row[5])
            if score < 0.42 or cid < 0 or cid >= len(PP_DOCLAYOUT_LABELS):
                continue
            x1, y1 = max(0.0, min(w, x1)), max(0.0, min(h, y1))
            x2, y2 = max(0.0, min(w, x2)), max(0.0, min(h, y2))
            if x2 - x1 < 4 or y2 - y1 < 4:
                continue
            cands.append((score, LABEL_TO_BLOCK_TYPE[PP_DOCLAYOUT_LABELS[cid]], [x1, y1, x2, y2]))
        cands.sort(key=lambda x: -x[0])
        layout_blocks: list[dict[str, Any]] = []
        for score, btype, box in cands:
            if any(bbox_iou(existing["bbox"], box) >= 0.55 for existing in layout_blocks):
                continue
            layout_blocks.append({
                "id": f"L{len(layout_blocks) + 1}",
                "blockType": btype,
                "bbox": box,
                "text": "",
                "confidence": round(score, 4),
            })

        # 2. PP-OCRv5 Det
        det_max = 1280 if (w / max(h, 1) >= 1.25 and w >= 1400) else 960
        long_side = max(w, h)
        ratio = det_max / long_side if long_side > det_max else 1.0
        rw = max(32, round((w * ratio) / 32) * 32)
        rh = max(32, round((h * ratio) / 32) * 32)
        bgr_det = cv2.resize(rgb, (rw, rh), interpolation=cv2.INTER_LINEAR)[:, :, ::-1].astype(np.float32) / 255.0
        mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
        std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
        det_in = np.transpose((bgr_det - mean) / std, (2, 0, 1))[None, ...]
        prob_map = np.asarray(self.det_sess.run(None, {"x": det_in})[0], dtype=np.float32)[0, 0]

        sx, sy = w / rw, h / rh
        mask = (prob_map > 0.30).astype(np.uint8)
        n_labels, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=4)
        det_boxes: list[list[float]] = []
        for lbl in range(1, n_labels):
            cnt = int(stats[lbl, cv2.CC_STAT_AREA])
            bw_c = int(stats[lbl, cv2.CC_STAT_WIDTH])
            bh_c = int(stats[lbl, cv2.CC_STAT_HEIGHT])
            if cnt < 10 or bw_c < 3 or bh_c < 3:
                continue
            lx = int(stats[lbl, cv2.CC_STAT_LEFT])
            ly = int(stats[lbl, cv2.CC_STAT_TOP])
            comp_mask = (labels[ly:ly + bh_c, lx:lx + bw_c] == lbl)
            if float(prob_map[ly:ly + bh_c, lx:lx + bw_c][comp_mask].mean()) < 0.52:
                continue
            pad = min(max(1.0, (bw_c * bh_c * 0.45) / max(2 * (bw_c + bh_c), 1)), bh_c * 0.65)
            bx1, by1 = max(0.0, min(w, (lx - pad) * sx)), max(0.0, min(h, (ly - pad) * sy))
            bx2, by2 = max(0.0, min(w, (lx + bw_c + pad) * sx)), max(0.0, min(h, (ly + bh_c + pad) * sy))
            if bx2 - bx1 >= 6 and by2 - by1 >= 6:
                det_boxes.append([bx1, by1, bx2, by2])

        ignored_zones = [b["bbox"] for b in layout_blocks if b["blockType"] in ("header", "footer")]
        det_boxes = [db for db in det_boxes if not any(bbox_ioa(db, z) >= 0.75 for z in ignored_zones)]
        det_boxes.sort(key=lambda b: (b[2] - b[0]) / max(b[3] - b[1], 1.0))

        # 3. Batched PP-OCRv5 Rec
        ocr_lines: list[dict[str, Any]] = []
        bgr_full = rgb[:, :, ::-1]
        for start in range(0, len(det_boxes), 8):
            chunk = det_boxes[start:start + 8]
            resized_crops = []
            max_raw_w = 32
            for box in chunk:
                x1, y1 = max(0, min(w - 1, int(math.floor(box[0])))), max(0, min(h - 1, int(math.floor(box[1]))))
                x2, y2 = max(x1 + 1, min(w, int(math.ceil(box[2])))), max(y1 + 1, min(h, int(math.ceil(box[3]))))
                crop = bgr_full[y1:y2, x1:x2]
                raw_w = max(32, min(1600, int(math.ceil(48 * (crop.shape[1] / max(crop.shape[0], 1))))))
                max_raw_w = max(max_raw_w, raw_w)
                resized_crops.append(cv2.resize(crop, (raw_w, 48), interpolation=cv2.INTER_LINEAR))
            target_w = int(math.ceil(max_raw_w / 8) * 8)
            batch_arr = np.zeros((len(chunk), 3, 48, target_w), dtype=np.float32)
            for bi, rc in enumerate(resized_crops):
                norm = (rc.astype(np.float32) / 255.0 - 0.5) / 0.5
                batch_arr[bi, :, :, :rc.shape[1]] = np.transpose(norm, (2, 0, 1))
            logits = np.asarray(self.rec_sess.run(None, {"x": batch_arr})[0], dtype=np.float32)
            idxs = logits.argmax(axis=2)
            vals = logits.max(axis=2)
            for bi, box in enumerate(chunk):
                prev, chars, scores = 0, [], []
                for t in range(idxs.shape[1]):
                    ci = int(idxs[bi, t])
                    if ci != 0 and ci != prev and ci < len(self.ocr_dict):
                        chars.append(self.ocr_dict[ci])
                        scores.append(max(0.0, min(1.0, float(vals[bi, t]))))
                    prev = ci
                txt = "".join(chars).strip()
                if txt:
                    ocr_lines.append({"bbox": box, "text": txt, "confidence": round(sum(scores) / max(len(scores), 1), 4)})

        # 4. Exact TS anti-merge + XY-Cut + featurization + ONNX Pure-2D Grouper + Exact TS Decoder
        prep = self._call_node({
            "mode": "prepare",
            "layoutBlocks": layout_blocks,
            "ocrLines": ocr_lines,
            "width": w,
            "height": h,
            "vocabCfg": self.vocab_cfg,
        })
        n = int(prep["numBlocks"])
        if n == 0:
            return [], w, h, (time.perf_counter() - t0) * 1000.0

        bt = np.array(prep["blockTypes"], dtype=np.int64).reshape(1, n)
        gm = np.array(prep["geom"], dtype=np.float32).reshape(1, n, int(prep["geomDim"]))
        ch = np.array(prep["charIds"], dtype=np.int64).reshape(1, n, int(prep["maxCharLen"]))
        g_outs = self.grouper_sess.run(None, {"block_types": bt, "geom": gm, "char_ids": ch})
        names = [o.name for o in self.grouper_sess.get_outputs()]
        out_map = dict(zip(names, g_outs, strict=True))

        dec = self._call_node({
            "mode": "decode",
            "ordered": prep["ordered"],
            "roleLogits": np.asarray(out_map["role_logits"], dtype=np.float32).ravel().tolist(),
            "attachLogits": np.asarray(out_map["attach_logits"], dtype=np.float32).ravel().tolist(),
            "matRefLogits": np.asarray(out_map["mat_ref_logits"], dtype=np.float32).ravel().tolist(),
            "orderLogits": np.asarray(out_map["order_logits"], dtype=np.float32).ravel().tolist() if "order_logits" in out_map else None,
        })
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        return dec.get("nodes") or [], w, h, elapsed_ms


def load_pro_pred_from_run(run_json_path: Path) -> tuple[list[dict[str, Any]], int, int, float]:
    d = json.loads(run_json_path.read_text(encoding="utf-8"))
    w = int(d.get("imageWidth") or 1)
    h = int(d.get("imageHeight") or 1)
    m = d.get("metrics") or {}
    ms = float(m.get("totalDurationMs") or m.get("totalMs") or 0.0)
    return list(d.get("nodes") or []), w, h, ms


def call_pro_api(
    pro_api_url: str,
    sample_id: str,
    attribution_mode: str = "hybrid",
    bearer_token: str | None = None,
) -> tuple[list[dict[str, Any]], int, int, float]:
    url = f"{pro_api_url.rstrip('/')}/api/v1/splits/run"
    body = json.dumps({
        "sampleId": sample_id,
        "pipelineId": "pipeline_c_paddle",
        "options": {
            "attributionMode": attribution_mode,
            "enablePaperCrop": False,
            "enableDeskew": False,
            "autoTranscribeHighRisk": False,
        },
    }).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if bearer_token:
        headers["Authorization"] = f"Bearer {bearer_token}"
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=180) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    data = payload.get("data") or payload
    w = int(data.get("imageWidth") or 1)
    h = int(data.get("imageHeight") or 1)
    return list(data.get("nodes") or []), w, h, elapsed_ms


def resolve_image_path(item: dict[str, Any], manifest_dir: Path, images_dir: Path | None) -> Path | None:
    for k in ("imagePath", "image_path", "path"):
        if item.get(k) and Path(str(item[k])).is_file():
            return Path(str(item[k]))
    fn = str(item.get("filename") or "")
    if fn:
        for base in [images_dir, manifest_dir, Path("/home/emesh/work/spilt/data/samples")]:
            if base and (base / fn).is_file():
                return base / fn
    return None


def format_markdown_report(
    title: str,
    oss_summary: dict[str, Any],
    pro_summary: dict[str, Any] | None,
    by_domain_oss: dict[str, dict[str, Any]],
    by_domain_pro: dict[str, dict[str, Any]] | None,
    by_subject_oss: dict[str, dict[str, Any]],
    by_subject_pro: dict[str, dict[str, Any]] | None,
    worst_oss: list[PageEvalMetrics],
    leak_count: int,
    leak_audited: bool,
    unlabeled_stats: dict[str, dict[str, Any]] | None = None,
    id_domain: str | None = None,
) -> str:
    def pct(v: float | None) -> str:
        return f"{v * 100:.1f}%" if isinstance(v, (int, float)) else "—"

    lines = [f"# {title}", ""]
    if not leak_audited:
        lines.append("> Leakage audit: not run (pass `--exclude-train-jsonl` to verify train/eval disjointness).\n")
    elif leak_count > 0:
        lines.append(f"> Warning: **{leak_count} labeled page(s)** overlapped with training JSONL and should be treated as in-domain rather than strictly unseen OOD.\n")
    else:
        lines.append("> Leakage audit: **0 overlapping pages** with training set (100% strictly unseen blind test).\n")

    lines.append("## 1. Overall Generalization Comparison (Hierarchy-Fair Primary + Flat Reference)")
    lines.append("")
    lines.append("| Metric | ExamSlice Open Source (3.35 MB) | Spilt Commercial Pro (VLM) | Gap (Pro − OSS) |")
    lines.append("| :--- | :---: | :---: | :---: |")
    metric_rows = [
        ("**Hierarchy-Fair F1@50** (`material+Q+cross-col`)", "hierF1_50", True),
        ("**Hierarchy-Fair F1@70 (Strict)**", "hierF1_70", True),
        ("Hierarchy-Fair Precision@70", "hierPrecision_70", True),
        ("Hierarchy-Fair Recall@70", "hierRecall_70", True),
        ("**Hierarchy-Fair Miss Rate (Lower Better)**", "hierMissRate", True),
        ("**Hierarchy-Fair Zero-Edit Page Rate (@70)**", "hierZeroEditRate70", True),
        ("**Hierarchy-Fair P10 Worst-Case Page F1@70**", "hierP10WorstF1_70", True),
        ("Flat Question-Only F1@50 (ref)", "f1_50", True),
        ("Flat Question-Only F1@70 (ref)", "f1_70", True),
        ("Median Latency (ms)", "medianLatencyMs", False),
    ]
    for label, key, is_pct in metric_rows:
        ov = oss_summary.get(key)
        pv = pro_summary.get(key) if pro_summary else None
        if is_pct:
            gap = f"{(pv - ov) * 100:+.1f}%" if (isinstance(ov, (int, float)) and isinstance(pv, (int, float))) else "—"
            lines.append(f"| {label} | {pct(ov)} | {pct(pv)} | {gap} |")
        else:
            o_s = f"{ov:.0f} ms" if isinstance(ov, (int, float)) else "—"
            p_s = f"{pv:.0f} ms" if isinstance(pv, (int, float)) else "—"
            lines.append(f"| {label} | {o_s} | {p_s} | — |")

    if len(by_domain_oss) > 1:
        lines.extend(["", "## 2. Per-Domain OOD Breakdown (Hierarchy-Fair `F1@50` / `F1@70` / `Zero-Edit@70` / `P10`)", ""])
        lines.append("| Domain | Pages | OSS Hier F1@50 | OSS Hier F1@70 | Pro Hier F1@50 | Pro Hier F1@70 | OSS Zero-Edit@70 | Pro Zero-Edit@70 | OSS P10 | Pro P10 |")
        lines.append("| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |")
        for dom in sorted(by_domain_oss.keys()):
            o = by_domain_oss[dom]
            p = (by_domain_pro or {}).get(dom)
            lines.append(
                f"| `{dom}` | {o['pages']} | {pct(o['hierF1_50'])} | {pct(o['hierF1_70'])} | "
                f"{pct(p['hierF1_50']) if p else '—'} | {pct(p['hierF1_70']) if p else '—'} | "
                f"{pct(o['hierZeroEditRate70'])} | {pct(p['hierZeroEditRate70']) if p else '—'} | "
                f"{pct(o['hierP10WorstF1_70'])} | {pct(p['hierP10WorstF1_70']) if p else '—'} |"
            )
        ref_dom = id_domain if (id_domain and id_domain in by_domain_oss) else ("ccace_clean" if "ccace_clean" in by_domain_oss else None)
        if ref_dom:
            lines.extend(["", f"### OOD Drop `Δ_OOD` vs `{ref_dom}` (Lower Drop = Stronger Generalization)", ""])
            lines.append("| Target OOD Domain | OSS Δ_OOD (Hier F1@70) | Pro Δ_OOD (Hier F1@70) |")
            lines.append("| :--- | :---: | :---: |")
            for dom in sorted(by_domain_oss.keys()):
                if dom == ref_dom:
                    continue
                d_oss = (by_domain_oss[ref_dom]["hierF1_70"] - by_domain_oss[dom]["hierF1_70"]) * 100
                if by_domain_pro and ref_dom in by_domain_pro and dom in by_domain_pro:
                    d_pro = f"{(by_domain_pro[ref_dom]['hierF1_70'] - by_domain_pro[dom]['hierF1_70']) * 100:+.1f}%"
                else:
                    d_pro = "—"
                lines.append(f"| `{dom}` | {d_oss:+.1f}% | {d_pro} |")

    if unlabeled_stats:
        lines.extend(["", "## Unlabeled Stress Domains (Structural Health Only — No GT Boxes)", ""])
        lines.append("| Domain | Pages | OSS Avg Pred Qs | OSS Zero-Q Pages | Pro Avg Pred Qs | Pro Zero-Q Pages |")
        lines.append("| :--- | :---: | :---: | :---: | :---: | :---: |")
        for dom, st in sorted(unlabeled_stats.items()):
            o_avg = f"{st['ossAvgPred']:.2f}"
            p_avg = f"{st['proAvgPred']:.2f}" if st.get("proPages", 0) > 0 else "—"
            p_zero = str(st["proZeroQ"]) if st.get("proPages", 0) > 0 else "—"
            lines.append(f"| `{dom}` | {st['pages']} | {o_avg} | {st['ossZeroQ']} | {p_avg} | {p_zero} |")

    lines.extend(["", "## 3. Per-Subject Generalization (Hierarchy-Fair `F1@50` / `F1@70` / `Miss Rate`)", ""])
    lines.append("| Subject | Pages | OSS Hier F1@50 | OSS Hier F1@70 | Pro Hier F1@50 | Pro Hier F1@70 | OSS Miss | Pro Miss |")
    lines.append("| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |")
    for subj in sorted(by_subject_oss.keys()):
        o = by_subject_oss[subj]
        p = (by_subject_pro or {}).get(subj)
        lines.append(
            f"| `{subj}` | {o['pages']} | {pct(o['hierF1_50'])} | {pct(o['hierF1_70'])} | "
            f"{pct(p['hierF1_50']) if p else '—'} | {pct(p['hierF1_70']) if p else '—'} | "
            f"{pct(o['hierMissRate'])} | {pct(p['hierMissRate']) if p else '—'} |"
        )

    lines.extend(["", "## 4. Hardest Failure Pages (OSS Bottom-5 by Hierarchy-Fair `F1@70`)", ""])
    lines.append("| Page ID | Domain | Subject | GT Units | OSS Units | Hier F1@50 | Hier F1@70 | Hier Miss |")
    lines.append("| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |")
    for p in worst_oss[:5]:
        lines.append(
            f"| `{p.page_id}` | `{p.domain}` | `{p.subject}` | {p.gt_count} | {p.hier_pred_count} | "
            f"{pct(p.hier_f1_50)} | {pct(p.hier_f1_70)} | {pct(p.hier_miss_rate)} |"
        )
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description="Unified OOD Generalization Evaluator: ExamSlice OSS vs Spilt Pro")
    parser.add_argument("--manifest", type=Path, required=True, help="Ground-truth manifest.json path")
    parser.add_argument("--images-dir", type=Path, default=None, help="Optional fallback directory for sample images")
    parser.add_argument("--models-dir", type=Path, default=MODELS_DIR)
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--limit", type=int, default=0, help="Optional max pages to evaluate (0 = all)")
    parser.add_argument("--exclude-train-jsonl", type=Path, default=None, help="Audit/report train-set overlap")
    parser.add_argument("--skip-leaked", action="store_true", help="Skip pages that appear in --exclude-train-jsonl")
    parser.add_argument("--id-domain", type=str, default=None, help="Reference in-domain split name for Delta_OOD calculation")
    parser.add_argument("--pro-api", type=str, default=None, help="Optional live Spilt Pro API URL (e.g. http://127.0.0.1:28100)")
    parser.add_argument("--pro-token", type=str, default=None, help="Optional Bearer token for Spilt Pro API")
    parser.add_argument("--pro-mode", type=str, default="hybrid", choices=["local", "hybrid", "cloud"])
    parser.add_argument("--pro-progress-jsonl", type=Path, default=None, help="Optional precomputed commercial_blind_100 progress.jsonl")
    parser.add_argument("--pro-eval-json", type=Path, default=None, help="Optional precomputed gt_eval_*.json containing per-page runId")
    parser.add_argument("--pro-latest-vlm", type=str, default=None, help="Optional: load latest run in --runs-dir matching vlmModel (e.g. qwen4-max)")
    parser.add_argument("--runs-dir", type=Path, default=Path("/home/emesh/work/spilt/data/runs"))
    parser.add_argument("--title", type=str, default="ExamSlice Open Source vs Spilt Pro — Generalization Report")
    parser.add_argument("--out-json", type=Path, default=None)
    parser.add_argument("--out-md", type=Path, default=None)
    args = parser.parse_args()

    items = json.loads(args.manifest.read_text(encoding="utf-8"))
    if args.limit > 0:
        items = items[:args.limit]

    # Audit train leakage
    train_sids: set[str] = set()
    leak_audited = False
    if args.exclude_train_jsonl and args.exclude_train_jsonl.is_file():
        leak_audited = True
        for ln in args.exclude_train_jsonl.read_text(encoding="utf-8").splitlines():
            if ln.strip():
                sid = json.loads(ln).get("sampleId")
                if sid:
                    train_sids.add(str(sid))

    # Optional precomputed Pro runs map (by sampleId, filename, or sourceId)
    pro_run_by_key: dict[str, str] = {}
    if args.pro_latest_vlm and args.runs_dir.is_dir():
        for rp in sorted(args.runs_dir.glob("*/result.json"), key=lambda p: p.stat().st_mtime):
            if (rp.parent / "paper_cropped.jpg").exists():
                continue
            try:
                d = json.loads(rp.read_text(encoding="utf-8"))
            except Exception:
                continue
            if (d.get("metrics") or {}).get("vlmModel") == args.pro_latest_vlm:
                sid_k = str(d.get("sampleId") or "")
                if sid_k:
                    pro_run_by_key[sid_k] = rp.parent.name
    if args.pro_progress_jsonl and args.pro_progress_jsonl.is_file():
        for ln in args.pro_progress_jsonl.read_text(encoding="utf-8").splitlines():
            if not ln.strip():
                continue
            d = json.loads(ln)
            rid = d.get("runId")
            if rid:
                for k in ("sampleId", "filename", "sourceId", "pageId"):
                    if d.get(k):
                        pro_run_by_key[str(d[k])] = str(rid)
    if args.pro_eval_json and args.pro_eval_json.is_file():
        ev = json.loads(args.pro_eval_json.read_text(encoding="utf-8"))
        for p in ev.get("pages") or []:
            rid = p.get("runId")
            if rid:
                for k in ("sampleId", "filename", "pageId", "sourceId"):
                    if p.get(k):
                        pro_run_by_key[str(p[k])] = str(rid)

    oss_runner = ExamSliceOssRunner(args.models_dir, threads=args.threads)
    oss_pages: list[PageEvalMetrics] = []
    pro_pages: list[PageEvalMetrics] = []
    unlabeled_acc: dict[str, dict[str, Any]] = defaultdict(lambda: {
        "pages": 0, "ossPredSum": 0, "ossZeroQ": 0, "proPages": 0, "proPredSum": 0, "proZeroQ": 0,
    })
    leak_count = 0

    for idx, item in enumerate(items, 1):
        sid = str(item.get("sampleId") or item.get("sample_id") or "")
        fn = str(item.get("filename") or "")
        pid = str(item.get("pageId") or item.get("source_id") or sid or fn or f"p_{idx}")
        is_leaked = bool(sid and sid in train_sids)
        if is_leaked and args.skip_leaked:
            print(f"[{idx:02d}/{len(items)}] {pid} [skip: train-set overlap]", flush=True)
            continue

        domain = str(item.get("domain") or item.get("split") or "blind")
        subject = str(item.get("subject") or "unknown")
        gt_w = float(item.get("width") or 1)
        gt_h = float(item.get("height") or 1)
        raw_gt = item.get("gtBboxes") if "gtBboxes" in item else item.get("gt_boxes")
        has_gt = isinstance(raw_gt, list) and len(raw_gt) > 0
        gt_boxes = list(raw_gt) if has_gt else []
        img_path = resolve_image_path(item, args.manifest.parent, args.images_dir)
        if not img_path:
            print(f"[skip] missing image for {pid}", file=sys.stderr)
            continue

        if is_leaked and has_gt:
            leak_count += 1

        # 1. Evaluate Open-Source ExamSlice (exact browser ONNX + TS stack)
        oss_nodes, ow, oh, oss_ms = oss_runner.predict(img_path)
        oss_flat = extract_flat_question_boxes(oss_nodes, ow, oh, gt_w, gt_h)

        # 2. Evaluate Commercial Pro (if requested)
        matched_rid = next((pro_run_by_key[k] for k in (sid, fn, pid) if k and k in pro_run_by_key), None)
        pro_raw: tuple[list[dict[str, Any]], int, int, float] | None = None
        if matched_rid and (args.runs_dir / matched_rid / "result.json").is_file():
            pro_raw = load_pro_pred_from_run(args.runs_dir / matched_rid / "result.json")
        elif args.pro_api and sid:
            try:
                pro_raw = call_pro_api(args.pro_api, sid, args.pro_mode, args.pro_token)
            except Exception as err:
                print(f"[warn] Pro API failed on {sid}: {err}", file=sys.stderr)

        if not has_gt:
            st = unlabeled_acc[domain]
            st["pages"] += 1
            st["ossPredSum"] += len(oss_flat)
            st["ossZeroQ"] += int(len(oss_flat) == 0)
            p_flat_n = 0
            if pro_raw is not None:
                p_flat_n = len(extract_flat_question_boxes(pro_raw[0], pro_raw[1], pro_raw[2], gt_w, gt_h))
                st["proPages"] += 1
                st["proPredSum"] += p_flat_n
                st["proZeroQ"] += int(p_flat_n == 0)
            p_info = f" | Pro pred={p_flat_n}Q" if pro_raw is not None else ""
            print(f"[{idx:02d}/{len(items)}] {pid} ({domain}/{subject}) [unlabeled] | OSS pred={len(oss_flat)}Q ({oss_ms:.0f}ms){p_info}", flush=True)
            continue

        oss_hier = extract_hierarchy_fair_boxes(oss_nodes, ow, oh, gt_w, gt_h, gt_boxes)
        oss_m = score_page(pid, domain, subject, gt_boxes, oss_flat, oss_ms, oss_hier)
        oss_pages.append(oss_m)

        pro_m: PageEvalMetrics | None = None
        if pro_raw is not None:
            p_nodes, pw, ph, p_ms = pro_raw
            p_flat = extract_flat_question_boxes(p_nodes, pw, ph, gt_w, gt_h)
            p_hier = extract_hierarchy_fair_boxes(p_nodes, pw, ph, gt_w, gt_h, gt_boxes)
            pro_m = score_page(pid, domain, subject, gt_boxes, p_flat, p_ms, p_hier)
            pro_pages.append(pro_m)

        pro_str = (
            f" | Pro HierF1@50={pro_m.hier_f1_50:.3f} HierF1@70={pro_m.hier_f1_70:.3f} ({pro_m.latency_ms:.0f}ms)"
            if pro_m else ""
        )
        print(
            f"[{idx:02d}/{len(items)}] {pid} ({domain}/{subject}) | "
            f"OSS HierF1@50={oss_m.hier_f1_50:.3f} HierF1@70={oss_m.hier_f1_70:.3f} ({oss_m.latency_ms:.0f}ms){pro_str}",
            flush=True,
        )

    oss_summary = aggregate_metrics(oss_pages)
    pro_summary = aggregate_metrics(pro_pages) if pro_pages else None
    unlabeled_stats = {
        dom: {
            "pages": st["pages"],
            "ossAvgPred": st["ossPredSum"] / max(st["pages"], 1),
            "ossZeroQ": st["ossZeroQ"],
            "proPages": st["proPages"],
            "proAvgPred": st["proPredSum"] / max(st["proPages"], 1) if st["proPages"] else 0.0,
            "proZeroQ": st["proZeroQ"],
        }
        for dom, st in unlabeled_acc.items()
    } or None

    def group_by(pages: list[PageEvalMetrics], attr: str) -> dict[str, dict[str, Any]]:
        buckets: dict[str, list[PageEvalMetrics]] = defaultdict(list)
        for p in pages:
            buckets[getattr(p, attr)].append(p)
        return {k: aggregate_metrics(v) for k, v in buckets.items()}

    by_dom_oss = group_by(oss_pages, "domain")
    by_dom_pro = group_by(pro_pages, "domain") if pro_pages else None
    by_sub_oss = group_by(oss_pages, "subject")
    by_sub_pro = group_by(pro_pages, "subject") if pro_pages else None
    worst_oss = sorted(oss_pages, key=lambda p: (p.hier_f1_70, p.hier_f1_50))

    md = format_markdown_report(
        args.title, oss_summary, pro_summary, by_dom_oss, by_dom_pro, by_sub_oss, by_sub_pro,
        worst_oss, leak_count, leak_audited, unlabeled_stats, args.id_domain,
    )
    print("\n" + md)

    if args.out_md:
        args.out_md.parent.mkdir(parents=True, exist_ok=True)
        args.out_md.write_text(md, encoding="utf-8")
    if args.out_json:
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        args.out_json.write_text(
            json.dumps(
                {
                    "title": args.title,
                    "leakAudited": leak_audited,
                    "leakCount": leak_count,
                    "unlabeledDomains": unlabeled_stats,
                    "oss": {
                        "overall": oss_summary,
                        "byDomain": by_dom_oss,
                        "bySubject": by_sub_oss,
                        "pages": [p.__dict__ for p in oss_pages],
                    },
                    "pro": {
                        "overall": pro_summary,
                        "byDomain": by_dom_pro,
                        "bySubject": by_sub_pro,
                        "pages": [p.__dict__ for p in pro_pages],
                    } if pro_summary else None,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Train ExamSlice's pure 2D Permutation-Invariant Layout-Graph Transformer and export Weight-FP16 ONNX.

Key architectural properties (schema v0.2.0):
  - ZERO dependency on 1D sequence index (`pos_emb`), `columnIndex`, or `prev/next` heuristics.
  - 100% permutation-invariant 2D Spatial Graph Transformer using 14-dim pairwise 2D edge features.
  - Jointly predicts:
      1) `role_logits`    [1, N, 9] : IGNORE / B|I_SECTION / B|I_MATERIAL / B|I_QUESTION / B|I_SUBQ
      2) `attach_logits`  [1, N, N] : 2D parent/anchor pointer graph
      3) `order_logits`   [1, N, N] : Antisymmetric 2D pairwise reading-order tournament `P(i precedes j)`
      4) `mat_ref_logits` [1, N, N] : Question -> shared material pointer
  - Trained with random node shuffling + synthetic 3-column, asymmetric (65/35, 35/65),
    mixed (1-col top + 2/3-col bottom), and mid-sentence side-figure augmentations.

Usage:
    python3 scripts/train-grouper.py \
        --train /path/to/train.jsonl \
        --val /path/to/val.jsonl \
        --out-dir ./models \
        --epochs 75
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import re
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import onnx
import onnxruntime as ort
import torch
import torch.nn as nn
import torch.nn.functional as F

BLOCK_TYPES = [
    "text",
    "title",
    "figure",
    "table",
    "formula",
    "caption",
    "header",
    "footer",
    "other",
]
BLOCK_TYPE_TO_ID = {k: i for i, k in enumerate(BLOCK_TYPES)}

ROLES = [
    "IGNORE",
    "B_SECTION",
    "I_SECTION",
    "B_MATERIAL",
    "I_MATERIAL",
    "B_QUESTION",
    "I_QUESTION",
    "B_SUBQ",
    "I_SUBQ",
]
ROLE_TO_ID = {k: i for i, k in enumerate(ROLES)}

SCHEMA_VERSION = "0.2.0"
MAX_CHAR_LEN = 32
VOCAB_SIZE = 2048
GEOM_DIM = 16
PAIR_DIM = 14

ARABIC_Q_START_RE = re.compile(r"^\s*\d{1,3}\s*(?:[.、．)）]|[（(【\[])")
SUBQ_START_RE = re.compile(r"^\s*(?:[（(]\s*\d{1,3}\s*[)）]|[①②③④⑤⑥⑦⑧⑨⑩])")
CHOICE_OPT_START_RE = re.compile(r"^\s*[A-H]\s*[.、．)）](?!\s*\d{1,2}\s*[.、．])")
CJK_HEADING_START_RE = re.compile(
    r"^\s*(?:[一二三四五六七八九十]+[、.．]|第\s*[一二三四五六七八九十\d]+\s*[部分节大题]|Part\s+[IVX\d]+)",
    re.IGNORECASE,
)
# Note: colons (`:` / `：`) are intentionally NOT terminal because stems like `9.(综合与实践)联想与探索：` introduce continuations.
TERMINAL_PUNCT_RE = re.compile(r"[.。?？!！)）;；…_—\s]$")

# Format 1: `- B1 (text, col=0, bbox=[x1, y1, x2, y2]) [锚点:V1]: text`
BLOCK_RE_DASH = re.compile(
    r"^- (B\d+)\s*\(([^,]+),\s*col=(-?\d+),\s*bbox=\[([^\]]+)\]\)(?:\s*\[[^\]]+\])?:\s*(.*)$"
)
# Format 2: `B1 | title | col=-1 | 视觉锚点=- | [x1,y1,x2,y2] | text`
BLOCK_RE_PIPE = re.compile(
    r"^(B\d+)\s*\|\s*([^|]+?)\s*\|\s*col=(-?\d+)\s*\|\s*[^|]*\|\s*\[([^\]]+)\]\s*\|\s*(.*)$"
)
PAGE_SIZE_RE = re.compile(r"页面尺寸:\s*(\d+)\s*x\s*(\d+)")


def normalize_block_type(raw: str) -> str:
    b = raw.strip().lower()
    if b in BLOCK_TYPE_TO_ID:
        return b
    if "header" in b:
        return "header"
    if "footer" in b or "page_number" in b or "footnote" in b:
        return "footer"
    if "title" in b:
        return "title"
    if "fig" in b or "image" in b or "chart" in b:
        return "figure"
    if "table" in b:
        return "table"
    if "formula" in b or "equation" in b:
        return "formula"
    if "caption" in b:
        return "caption"
    return "text"


@dataclass
class RawBlockSample:
    block_id: str
    block_type: str
    col: int
    bbox: tuple[float, float, float, float]
    text: str


@dataclass
class PageTrainingSample:
    page_id: str
    width: float
    height: float
    blocks: list[RawBlockSample]
    roles: list[int]
    attach_targets: list[int]
    mat_ref_pairs: list[tuple[int, int]]
    order_ranks: list[int]  # true 0..N-1 reading order rank of each block


def parse_prompt_blocks(user_prompt: str) -> tuple[float, float, list[RawBlockSample]]:
    blocks: list[RawBlockSample] = []
    size_m = PAGE_SIZE_RE.search(user_prompt)
    page_w = float(size_m.group(1)) if size_m else 0.0
    page_h = float(size_m.group(2)) if size_m else 0.0

    for line in user_prompt.splitlines():
        s = line.strip()
        m = BLOCK_RE_DASH.match(s) or BLOCK_RE_PIPE.match(s)
        if not m:
            continue
        bid, btype, col_s, bbox_s, text = m.groups()
        coords = [float(x.strip()) for x in bbox_s.split(",") if x.strip()]
        if len(coords) != 4:
            continue
        blocks.append(
            RawBlockSample(
                block_id=bid,
                block_type=normalize_block_type(btype),
                col=int(col_s),
                bbox=(coords[0], coords[1], coords[2], coords[3]),
                text=text.strip(),
            )
        )

    if blocks:
        if page_w <= 0:
            page_w = max(b.bbox[2] for b in blocks) * 1.05
        if page_h <= 0:
            page_h = max(b.bbox[3] for b in blocks) * 1.05
    return max(page_w, 1.0), max(page_h, 1.0), blocks


def build_supervision(
    blocks: list[RawBlockSample],
    tree: dict[str, Any],
) -> tuple[list[int], list[int], list[tuple[int, int]]] | None:
    n = len(blocks)
    if n < 2 or n > 256:
        return None
    id_to_idx = {b.block_id: i for i, b in enumerate(blocks)}
    roles = [ROLE_TO_ID["IGNORE"]] * n
    attach = list(range(n))
    mat_anchor_by_node_id: dict[str, int] = {}
    mat_ref_pairs: list[tuple[int, int]] = []

    def assign_node(node: dict[str, Any], parent_q_anchor: int | None = None) -> None:
        ntype = str(node.get("nodeType") or "question")
        raw_bids = [bid for bid in (node.get("blockIds") or []) if bid in id_to_idx]
        idxs = [id_to_idx[bid] for bid in raw_bids]
        children = node.get("children") or []

        anchor: int | None = None
        if idxs:
            non_fig = [i for i in idxs if blocks[i].block_type != "figure"]
            anchor = non_fig[0] if non_fig else idxs[0]

            if ntype == "section":
                b_role, i_role = ROLE_TO_ID["B_SECTION"], ROLE_TO_ID["I_SECTION"]
            elif ntype == "material":
                b_role, i_role = ROLE_TO_ID["B_MATERIAL"], ROLE_TO_ID["I_MATERIAL"]
                nid = str(node.get("id") or "")
                if nid:
                    mat_anchor_by_node_id[nid] = anchor
            elif ntype == "sub_question":
                b_role, i_role = ROLE_TO_ID["B_SUBQ"], ROLE_TO_ID["I_SUBQ"]
            else:
                b_role, i_role = ROLE_TO_ID["B_QUESTION"], ROLE_TO_ID["I_QUESTION"]

            for idx in idxs:
                if idx == anchor:
                    roles[idx] = b_role
                    if ntype == "sub_question" and parent_q_anchor is not None:
                        attach[idx] = parent_q_anchor
                    else:
                        attach[idx] = idx
                else:
                    roles[idx] = i_role
                    attach[idx] = anchor

            if ntype == "question":
                for ref_id in node.get("sharedRefIds") or []:
                    if isinstance(ref_id, str) and ref_id in mat_anchor_by_node_id:
                        mat_ref_pairs.append((anchor, mat_anchor_by_node_id[ref_id]))

        next_parent_q = anchor if ntype == "question" else parent_q_anchor
        for child in children:
            if isinstance(child, dict):
                assign_node(child, parent_q_anchor=next_parent_q)

    nodes = tree.get("nodes") or []
    for nd in nodes:
        if isinstance(nd, dict) and nd.get("nodeType") == "material":
            raw_bids = [bid for bid in (nd.get("blockIds") or []) if bid in id_to_idx]
            if raw_bids:
                idxs = [id_to_idx[bid] for bid in raw_bids]
                non_fig = [i for i in idxs if blocks[i].block_type != "figure"]
                nid = str(nd.get("id") or "")
                if nid:
                    mat_anchor_by_node_id[nid] = non_fig[0] if non_fig else idxs[0]

    for nd in nodes:
        if isinstance(nd, dict):
            assign_node(nd, parent_q_anchor=None)

    if all(r == ROLE_TO_ID["IGNORE"] for r in roles):
        return None
    return roles, attach, mat_ref_pairs


def load_dataset(jsonl_path: Path) -> list[PageTrainingSample]:
    samples: list[PageTrainingSample] = []
    for idx, line in enumerate(jsonl_path.read_text(encoding="utf-8").splitlines()):
        if not line.strip():
            continue
        d = json.loads(line)
        user_prompt = d.get("user_prompt")
        assistant_json = d.get("assistant_json")
        if user_prompt is None and "messages" in d:
            for m in d["messages"]:
                c = m.get("content")
                txt = (
                    "\n".join(x.get("text", "") for x in c if x.get("type") == "text")
                    if isinstance(c, list)
                    else str(c)
                )
                if m.get("role") == "user":
                    user_prompt = txt
                elif m.get("role") == "assistant":
                    assistant_json = txt
        if not user_prompt or not assistant_json:
            continue
        w, h, blocks = parse_prompt_blocks(str(user_prompt))
        try:
            tree = json.loads(assistant_json) if isinstance(assistant_json, str) else assistant_json
        except Exception:
            continue
        if not isinstance(tree, dict) or "nodes" not in tree:
            continue
        sup = build_supervision(blocks, tree)
        if sup is None:
            continue
        roles, attach, mat_refs = sup
        samples.append(
            PageTrainingSample(
                page_id=str(d.get("page_id") or d.get("sampleId") or f"p_{idx}"),
                width=w,
                height=h,
                blocks=blocks,
                roles=roles,
                attach_targets=attach,
                mat_ref_pairs=mat_refs,
                order_ranks=list(range(len(blocks))),
            )
        )
    return samples


def build_char_vocab(samples: list[PageTrainingSample], vocab_size: int = VOCAB_SIZE) -> dict[str, int]:
    counts: Counter[str] = Counter()
    for s in samples:
        for b in s.blocks:
            for ch in b.text[:MAX_CHAR_LEN]:
                counts[ch] += 1
    vocab: dict[str, int] = {"<PAD>": 0, "<UNK>": 1}
    for ch, _ in counts.most_common(vocab_size - 2):
        if ch not in vocab:
            vocab[ch] = len(vocab)
    return vocab


def _extract_column_slices(sample: PageTrainingSample) -> list[PageTrainingSample]:
    """Extract self-contained contiguous column/page slices for synthetic multi-column composition."""
    by_col: dict[int, list[int]] = {}
    for i, b in enumerate(sample.blocks):
        if b.block_type in ("header", "footer") or b.col < 0:
            continue
        by_col.setdefault(b.col, []).append(i)

    slices: list[PageTrainingSample] = []
    for col_id in sorted(by_col.keys()):
        idxs = by_col[col_id]
        if len(idxs) < 2 or len(idxs) > 45:
            continue
        idx_set = set(idxs)
        old_to_new = {old: new for new, old in enumerate(idxs)}
        # Keep slice only if internal attachment links stay inside the slice
        new_blocks: list[RawBlockSample] = []
        new_roles: list[int] = []
        new_attach: list[int] = []
        xs1 = [sample.blocks[i].bbox[0] for i in idxs]
        ys1 = [sample.blocks[i].bbox[1] for i in idxs]
        xs2 = [sample.blocks[i].bbox[2] for i in idxs]
        ys2 = [sample.blocks[i].bbox[3] for i in idxs]
        min_x, max_x = min(xs1), max(xs2)
        min_y, max_y = min(ys1), max(ys2)
        sw = max(max_x - min_x, 1.0)
        sh = max(max_y - min_y, 1.0)

        valid = True
        for new_i, old_i in enumerate(idxs):
            b = sample.blocks[old_i]
            r = sample.roles[old_i]
            att = sample.attach_targets[old_i]
            if att not in idx_set:
                valid = False
                break
            new_blocks.append(
                RawBlockSample(
                    block_id=f"S{new_i}",
                    block_type=b.block_type,
                    col=0,
                    bbox=(
                        (b.bbox[0] - min_x) / sw,
                        (b.bbox[1] - min_y) / sh,
                        (b.bbox[2] - min_x) / sw,
                        (b.bbox[3] - min_y) / sh,
                    ),
                    text=b.text,
                )
            )
            new_roles.append(r)
            new_attach.append(old_to_new[att])
        if not valid:
            continue
        new_refs = [
            (old_to_new[qi], old_to_new[mi])
            for qi, mi in sample.mat_ref_pairs
            if qi in idx_set and mi in idx_set
        ]
        slices.append(
            PageTrainingSample(
                page_id=f"{sample.page_id}_c{col_id}",
                width=1.0,
                height=1.0,
                blocks=new_blocks,
                roles=new_roles,
                attach_targets=new_attach,
                mat_ref_pairs=new_refs,
                order_ranks=list(range(len(new_blocks))),
            )
        )
    return slices


def compose_multi_layout_page(
    slice_pool: list[PageTrainingSample],
    layout_mode: str,
) -> PageTrainingSample | None:
    """Synthesizes 3-column, asymmetric 2-column (65/35, 35/65), or mixed (1-col top + 2/3-col bottom) pages."""
    if len(slice_pool) < 4:
        return None

    # Define target normalized (x1, y1, x2, y2) boxes for each zone in true reading order
    if layout_mode == "three_col":
        zones = [
            (0.03, 0.06, 0.31, 0.94),
            (0.35, 0.06, 0.64, 0.94),
            (0.68, 0.06, 0.96, 0.94),
        ]
    elif layout_mode == "asym_65_35":
        zones = [
            (0.04, 0.06, 0.61, 0.94),
            (0.65, 0.06, 0.96, 0.94),
        ]
    elif layout_mode == "asym_35_65":
        zones = [
            (0.04, 0.06, 0.34, 0.94),
            (0.38, 0.06, 0.96, 0.94),
        ]
    elif layout_mode == "mixed_1_plus_2":
        split_y = random.uniform(0.32, 0.44)
        zones = [
            (0.05, 0.05, 0.95, split_y),
            (0.05, split_y + 0.04, 0.48, 0.95),
            (0.52, split_y + 0.04, 0.95, 0.95),
        ]
    else:  # mixed_1_plus_3
        split_y = random.uniform(0.28, 0.38)
        zones = [
            (0.04, 0.05, 0.96, split_y),
            (0.04, split_y + 0.04, 0.32, 0.95),
            (0.36, split_y + 0.04, 0.64, 0.95),
            (0.68, split_y + 0.04, 0.96, 0.95),
        ]

    picked = random.sample(slice_pool, k=len(zones))
    all_blocks: list[RawBlockSample] = []
    all_roles: list[int] = []
    all_attach: list[int] = []
    all_refs: list[tuple[int, int]] = []

    for z_idx, (sl, (zx1, zy1, zx2, zy2)) in enumerate(zip(picked, zones, strict=True)):
        zw = zx2 - zx1
        zh = zy2 - zy1
        offset = len(all_blocks)
        if offset + len(sl.blocks) > 120:
            break
        for bi, b in enumerate(sl.blocks):
            all_blocks.append(
                RawBlockSample(
                    block_id=f"M{offset + bi}",
                    block_type=b.block_type,
                    col=z_idx,
                    bbox=(
                        zx1 + b.bbox[0] * zw,
                        zy1 + b.bbox[1] * zh,
                        zx1 + b.bbox[2] * zw,
                        zy1 + b.bbox[3] * zh,
                    ),
                    text=b.text,
                )
            )
            all_roles.append(sl.roles[bi])
            all_attach.append(offset + sl.attach_targets[bi])
        for qi, mi in sl.mat_ref_pairs:
            all_refs.append((offset + qi, offset + mi))

    if len(all_blocks) < 4:
        return None
    return PageTrainingSample(
        page_id=f"synth_{layout_mode}",
        width=1.0,
        height=1.0,
        blocks=all_blocks,
        roles=all_roles,
        attach_targets=all_attach,
        mat_ref_pairs=all_refs,
        order_ranks=list(range(len(all_blocks))),
    )


def maybe_augment_split_blocks(sample: PageTrainingSample) -> PageTrainingSample:
    """Synthetically splits a mid-sentence question block (optionally with a side-by-side figure)."""
    if len(sample.blocks) > 160 or random.random() > 0.30:
        return sample

    old_blocks = sample.blocks
    old_roles = sample.roles
    old_attach = sample.attach_targets

    cands = [
        i
        for i, (b, r) in enumerate(zip(old_blocks, old_roles, strict=True))
        if r == ROLE_TO_ID["B_QUESTION"]
        and b.block_type == "text"
        and len(b.text.strip()) >= 16
        and (b.bbox[3] - b.bbox[1]) >= sample.height * 0.015
    ]
    if not cands:
        return sample

    chosen = set(random.sample(cands, k=min(len(cands), random.choice([1, 2]))))
    new_blocks: list[RawBlockSample] = []
    new_roles: list[int] = []
    raw_new_attach: list[int] = []
    old_to_new: dict[int, int] = {}

    for i, b in enumerate(old_blocks):
        if i not in chosen:
            old_to_new[i] = len(new_blocks)
            new_blocks.append(b)
            new_roles.append(old_roles[i])
            raw_new_attach.append(old_attach[i])
            continue

        txt = b.text.strip()
        cut = random.randint(max(6, len(txt) // 3), max(7, (2 * len(txt)) // 3))
        head_txt = txt[:cut].rstrip()
        tail_txt = txt[cut:].lstrip()
        if not tail_txt:
            old_to_new[i] = len(new_blocks)
            new_blocks.append(b)
            new_roles.append(old_roles[i])
            raw_new_attach.append(old_attach[i])
            continue

        x1, y1, x2, y2 = b.bbox
        bw = x2 - x1
        bh = y2 - y1
        split_y = y1 + bh * random.uniform(0.55, 0.72)
        with_side_fig = random.random() < 0.65 and bw >= sample.width * 0.12
        head_x2 = x1 + bw * 0.74 if with_side_fig else x2

        anchor_new_idx = len(new_blocks)
        old_to_new[i] = anchor_new_idx
        new_blocks.append(
            RawBlockSample(
                block_id=b.block_id,
                block_type="text",
                col=b.col,
                bbox=(x1, y1, head_x2, split_y),
                text=head_txt,
            )
        )
        new_roles.append(ROLE_TO_ID["B_QUESTION"])
        raw_new_attach.append(-1 - anchor_new_idx)

        if with_side_fig:
            fig_x1 = head_x2 + max(sample.width * 0.004, bw * 0.03)
            new_blocks.append(
                RawBlockSample(
                    block_id=f"{b.block_id}_sf",
                    block_type="figure",
                    col=b.col,
                    bbox=(fig_x1, y1, x2, split_y),
                    text="",
                )
            )
            new_roles.append(ROLE_TO_ID["I_QUESTION"])
            raw_new_attach.append(-1 - anchor_new_idx)

        indent = min(bw * 0.08, sample.width * random.uniform(0.006, 0.018))
        new_blocks.append(
            RawBlockSample(
                block_id=f"{b.block_id}_cont",
                block_type="text",
                col=b.col,
                bbox=(x1 + indent, split_y + sample.height * 0.003, x2, y2),
                text=tail_txt,
            )
        )
        new_roles.append(ROLE_TO_ID["I_QUESTION"])
        raw_new_attach.append(-1 - anchor_new_idx)

    final_attach = [
        (-1 - a) if a < 0 else old_to_new.get(a, idx)
        for idx, a in enumerate(raw_new_attach)
    ]
    final_mat_refs = [
        (old_to_new[qi], old_to_new[mi])
        for qi, mi in sample.mat_ref_pairs
        if qi in old_to_new and mi in old_to_new
    ]
    return PageTrainingSample(
        page_id=sample.page_id,
        width=sample.width,
        height=sample.height,
        blocks=new_blocks,
        roles=new_roles,
        attach_targets=final_attach,
        mat_ref_pairs=final_mat_refs,
        order_ranks=list(range(len(new_blocks))),
    )


def maybe_augment_page_furniture(sample: PageTrainingSample) -> PageTrainingSample:
    """Teaches the 2D graph model to predict ROLE_IGNORE on page footers, page numbers,
    and binding-margin seal lines even when DocLayout mislabels them as plain `text`."""
    blocks = list(sample.blocks)
    roles = list(sample.roles)
    attach = list(sample.attach_targets)
    mat_refs = list(sample.mat_ref_pairs)
    order_ranks = list(sample.order_ranks)

    # 1) Randomly flip ground-truth IGNORE header/footer blockType to `text` (35%),
    #    and simulate browser DocLayout labeling stacked-fraction choice options as `formula` (25%)
    for i, b in enumerate(blocks):
        if roles[i] == ROLE_TO_ID["IGNORE"] and b.block_type in ("footer", "header") and random.random() < 0.35:
            blocks[i] = RawBlockSample(
                block_id=b.block_id,
                block_type="text",
                col=b.col,
                bbox=b.bbox,
                text=b.text,
            )
        elif (
            roles[i] == ROLE_TO_ID["I_QUESTION"]
            and b.block_type == "text"
            and CHOICE_OPT_START_RE.match(b.text.strip())
            and random.random() < 0.25
        ):
            blocks[i] = RawBlockSample(
                block_id=b.block_id,
                block_type="formula",
                col=b.col,
                bbox=b.bbox,
                text=b.text if random.random() < 0.5 else "",
            )

    # 2) Inject realistic orphan footer page-number & binding-margin distractors (40% of pages)
    if random.random() < 0.40 and len(blocks) + 3 <= 250:
        w, h = sample.width, sample.height
        next_rank = (max(order_ranks) + 1) if order_ranks else len(blocks)
        footer_texts = [
            f"{random.randint(1, 16)}",
            f"✦ {random.randint(1, 12)} ✦",
            f"· {random.randint(1, 12)} ·",
            f"— {random.randint(1, 12)} —",
            f"第 {random.randint(1, 8)} 页 共 8 页",
        ]
        # 1 or 2 bottom page numbers (A3 landscape sheets often have two footers: left & right)
        n_footers = 2 if (w > h * 1.15 and random.random() < 0.7) else 1
        x_centers = [0.25, 0.75] if n_footers == 2 else [random.uniform(0.42, 0.58)]
        for fi, cx in enumerate(x_centers):
            txt = random.choice(footer_texts)
            bw = w * random.uniform(0.015, 0.06)
            bh = h * random.uniform(0.012, 0.022)
            fy1 = h * random.uniform(0.92, 0.965)
            fx1 = max(0.0, cx * w - bw * 0.5)
            idx = len(blocks)
            blocks.append(
                RawBlockSample(
                    block_id=f"SYN_F{fi}",
                    block_type="text",
                    col=-1,
                    bbox=(fx1, fy1, min(w, fx1 + bw), min(h, fy1 + bh)),
                    text=txt,
                )
            )
            roles.append(ROLE_TO_ID["IGNORE"])
            attach.append(idx)
            order_ranks.append(next_rank)
            next_rank += 1

        # Optional binding-margin seal text at far left or far right edge
        if random.random() < 0.5:
            is_left = random.random() < 0.65
            margin_txt = random.choice(["密", "封", "线", "学号：", "姓名：", "班级：", "密封线内不要答题"])
            bw = w * random.uniform(0.012, 0.032)
            bh = h * random.uniform(0.015, 0.08)
            mx1 = w * random.uniform(0.008, 0.035) if is_left else w * random.uniform(0.945, 0.975)
            my1 = h * random.uniform(0.12, 0.82)
            idx = len(blocks)
            blocks.append(
                RawBlockSample(
                    block_id="SYN_M0",
                    block_type="text",
                    col=-1,
                    bbox=(mx1, my1, min(w, mx1 + bw), min(h, my1 + bh)),
                    text=margin_txt,
                )
            )
            roles.append(ROLE_TO_ID["IGNORE"])
            attach.append(idx)
            order_ranks.append(next_rank)

    return PageTrainingSample(
        page_id=sample.page_id,
        width=sample.width,
        height=sample.height,
        blocks=blocks,
        roles=roles,
        attach_targets=attach,
        mat_ref_pairs=mat_refs,
        order_ranks=order_ranks,
    )


def maybe_augment_reading_passage(sample: PageTrainingSample) -> PageTrainingSample:
    """Teaches the 2D graph model reading-passage continuity so long English/Chinese
    reading passages (multi-paragraph prose, dialogue lines, footnotes) stay unified as
    `B_MATERIAL -> I_MATERIAL*` instead of over-splitting into phantom `B_QUESTION`s."""
    if random.random() > 0.28 or len(sample.blocks) > 220:
        return sample
    b_mat_id = ROLE_TO_ID["B_MATERIAL"]
    i_mat_id = ROLE_TO_ID["I_MATERIAL"]
    if not any(r in (b_mat_id, i_mat_id) for r in sample.roles):
        return sample

    new_blocks: list[RawBlockSample] = []
    new_roles: list[int] = []
    raw_new_attach: list[int] = []
    old_to_new: dict[int, int] = {}

    for old_i, (b, r, a) in enumerate(zip(sample.blocks, sample.roles, sample.attach_targets, strict=True)):
        cur_idx = len(new_blocks)
        old_to_new[old_i] = cur_idx
        x1, y1, x2, y2 = b.bbox
        bh = y2 - y1
        # Split tall material blocks into 2-3 consecutive unnumbered prose/dialogue paragraphs
        if (
            r in (b_mat_id, i_mat_id)
            and b.block_type == "text"
            and bh >= sample.height * 0.05
            and len(b.text) >= 40
            and len(new_blocks) + 3 <= 245
            and random.random() < 0.55
        ):
            n_parts = 3 if bh >= sample.height * 0.11 else 2
            step_y = bh / n_parts
            txt = b.text
            chunk_len = max(12, len(txt) // n_parts)
            anchor_ref = cur_idx if r == b_mat_id else a
            for p_idx in range(n_parts):
                py1 = y1 + p_idx * step_y + (sample.height * 0.002 if p_idx > 0 else 0.0)
                py2 = y1 + (p_idx + 1) * step_y - (sample.height * 0.002 if p_idx < n_parts - 1 else 0.0)
                part_txt = txt[p_idx * chunk_len : (p_idx + 1) * chunk_len if p_idx < n_parts - 1 else len(txt)].strip()
                if p_idx > 0 and random.random() < 0.25 and not part_txt.startswith("“"):
                    part_txt = f"“{part_txt}"
                new_blocks.append(
                    RawBlockSample(
                        block_id=b.block_id if p_idx == 0 else f"{b.block_id}_mp{p_idx}",
                        block_type="text",
                        col=b.col,
                        bbox=(x1, py1, x2, max(py1 + 4.0, py2)),
                        text=part_txt or b.text[:24],
                    )
                )
                if p_idx == 0:
                    new_roles.append(r)
                    raw_new_attach.append(a)
                else:
                    new_roles.append(i_mat_id)
                    raw_new_attach.append(-1 - cur_idx if r == b_mat_id else anchor_ref)
        else:
            new_blocks.append(b)
            new_roles.append(r)
            raw_new_attach.append(a)

    final_attach = [
        (-1 - a) if a < 0 else old_to_new.get(a, idx)
        for idx, a in enumerate(raw_new_attach)
    ]
    final_mat_refs = [
        (old_to_new[qi], old_to_new[mi])
        for qi, mi in sample.mat_ref_pairs
        if qi in old_to_new and mi in old_to_new
    ]
    return PageTrainingSample(
        page_id=sample.page_id,
        width=sample.width,
        height=sample.height,
        blocks=new_blocks,
        roles=new_roles,
        attach_targets=final_attach,
        mat_ref_pairs=final_mat_refs,
        order_ranks=list(range(len(new_blocks))),
    )


def permute_sample(sample: PageTrainingSample, rng: random.Random | None = None) -> PageTrainingSample:
    """Randomly permutes node order while preserving exact 2D targets & true reading order ranks."""
    n = len(sample.blocks)
    perm = list(range(n))
    (rng or random).shuffle(perm)
    old_to_new = {old: new for new, old in enumerate(perm)}
    return PageTrainingSample(
        page_id=sample.page_id,
        width=sample.width,
        height=sample.height,
        blocks=[sample.blocks[old] for old in perm],
        roles=[sample.roles[old] for old in perm],
        attach_targets=[old_to_new[sample.attach_targets[old]] for old in perm],
        mat_ref_pairs=[(old_to_new[qi], old_to_new[mi]) for qi, mi in sample.mat_ref_pairs],
        order_ranks=[sample.order_ranks[old] for old in perm],
    )


def featurize_page_2d(
    sample: PageTrainingSample,
    vocab: dict[str, int],
    *,
    augment: bool = False,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Pure 2D, 100% permutation-invariant per-node featurization (GEOM_DIM = 16)."""
    blocks = sample.blocks
    n = len(blocks)
    w = sample.width
    h = sample.height

    block_types = np.zeros((n,), dtype=np.int64)
    geom = np.zeros((n, GEOM_DIM), dtype=np.float32)
    char_ids = np.zeros((n, MAX_CHAR_LEN), dtype=np.int64)

    sx = random.uniform(0.94, 1.06) if augment else 1.0
    sy = random.uniform(0.94, 1.06) if augment else 1.0
    ox = random.uniform(-0.03, 0.03) if augment else 0.0
    oy = random.uniform(-0.03, 0.03) if augment else 0.0

    for i, b in enumerate(blocks):
        block_types[i] = BLOCK_TYPE_TO_ID.get(b.block_type, BLOCK_TYPE_TO_ID["text"])
        jx = random.uniform(-0.006, 0.006) if augment else 0.0
        jy = random.uniform(-0.006, 0.006) if augment else 0.0
        x1 = max(0.0, min(1.0, (b.bbox[0] / w) * sx + ox + jx))
        y1 = max(0.0, min(1.0, (b.bbox[1] / h) * sy + oy + jy))
        x2 = max(x1 + 1e-4, min(1.0, (b.bbox[2] / w) * sx + ox + jx))
        y2 = max(y1 + 1e-4, min(1.0, (b.bbox[3] / h) * sy + oy + jy))

        bw = x2 - x1
        bh = y2 - y1
        cx = (x1 + x2) * 0.5
        cy = (y1 + y2) * 0.5
        log_aspect = math.log1p(bw / max(bh, 1e-4)) / 4.0
        rel_area = bw * bh
        text_len_norm = min(len(b.text), 200) / 200.0

        txt = b.text
        if augment and len(txt) >= 3 and random.random() < 0.12:
            txt = re.sub(r"^(\d{1,3})[.、．]", r"\1", txt, count=1)

        trimmed = txt.strip()
        starts_arabic = 1.0 if ARABIC_Q_START_RE.match(trimmed) else 0.0
        starts_subq = 1.0 if SUBQ_START_RE.match(trimmed) else 0.0
        starts_choice = 1.0 if CHOICE_OPT_START_RE.match(trimmed) else 0.0
        starts_cjk_head = 1.0 if CJK_HEADING_START_RE.match(trimmed) else 0.0
        ends_open = 1.0 if (len(trimmed) >= 4 and not TERMINAL_PUNCT_RE.search(trimmed)) else 0.0

        geom[i] = [
            x1, y1, x2, y2, bw, bh, cx, cy,
            log_aspect, rel_area, text_len_norm,
            starts_arabic, starts_subq, starts_choice, starts_cjk_head, ends_open,
        ]

        for ci, ch in enumerate(trimmed[:MAX_CHAR_LEN]):
            if augment and random.random() < 0.04:
                char_ids[i, ci] = 1
            else:
                char_ids[i, ci] = vocab.get(ch, 1)

    return block_types, geom, char_ids


class SpatialGraphTransformerBlock(nn.Module):
    """WebGPU-native pre-norm 2D Graph Transformer block with fully dynamic N."""

    def __init__(self, d_model: int, nhead: int, dim_ff: int, dropout: float = 0.15) -> None:
        super().__init__()
        assert d_model % nhead == 0
        self.d_model = d_model
        self.nhead = nhead
        self.head_dim = d_model // nhead

        self.norm1 = nn.LayerNorm(d_model)
        self.qkv = nn.Linear(d_model, d_model * 3)
        self.out_proj = nn.Linear(d_model, d_model)
        self.attn_drop = nn.Dropout(dropout)
        self.resid_drop = nn.Dropout(dropout)

        self.norm2 = nn.LayerNorm(d_model)
        self.ffn = nn.Sequential(
            nn.Linear(d_model, dim_ff),
            nn.GELU(),
            nn.Dropout(dropout),
            nn.Linear(dim_ff, d_model),
            nn.Dropout(dropout),
        )

    def forward(self, x: torch.Tensor, pair_bias: torch.Tensor) -> torch.Tensor:
        h = self.norm1(x)
        qkv = self.qkv(h)
        q, k, v = torch.chunk(qkv, 3, dim=-1)
        q = q.reshape(1, -1, self.nhead, self.head_dim).transpose(1, 2)
        k = k.reshape(1, -1, self.nhead, self.head_dim).transpose(1, 2)
        v = v.reshape(1, -1, self.nhead, self.head_dim).transpose(1, 2)

        scores = torch.matmul(q, k.transpose(-2, -1)) * (1.0 / math.sqrt(self.head_dim))
        scores = scores + pair_bias
        attn = self.attn_drop(torch.softmax(scores, dim=-1))
        out = torch.matmul(attn, v).transpose(1, 2).reshape(1, -1, self.d_model)
        x = x + self.resid_drop(self.out_proj(out))
        x = x + self.ffn(self.norm2(x))
        return x


class ExamSliceLayoutGraph(nn.Module):
    """Pure 2D, 100% permutation-invariant Layout-Graph Transformer for arbitrary K-column pages."""

    def __init__(
        self,
        vocab_size: int = VOCAB_SIZE,
        num_block_types: int = len(BLOCK_TYPES),
        num_roles: int = len(ROLES),
        d_model: int = 192,
        nhead: int = 6,
        num_layers: int = 4,
        dim_ff: int = 512,
        dropout: float = 0.15,
    ) -> None:
        super().__init__()
        self.d_model = d_model
        self.nhead = nhead
        self.type_emb = nn.Embedding(num_block_types, 32)
        self.geom_proj = nn.Sequential(
            nn.Linear(GEOM_DIM, 64),
            nn.GELU(),
            nn.Linear(64, 64),
        )
        self.char_emb = nn.Embedding(vocab_size, 64, padding_idx=0)
        self.char_conv = nn.Conv1d(64, 96, kernel_size=3, padding=1)
        self.char_proj = nn.Linear(96 * 2, 96)

        self.in_proj = nn.Sequential(
            nn.Linear(32 + 64 + 96, d_model),
            nn.LayerNorm(d_model),
            nn.GELU(),
        )

        # Pure 2D pairwise spatial edge encoder: PAIR_DIM(14) -> nhead attn biases + attach bias + order bias
        self.pair_mlp = nn.Sequential(
            nn.Linear(PAIR_DIM, 48),
            nn.GELU(),
            nn.Linear(48, 48),
            nn.GELU(),
            nn.Linear(48, nhead + 2),
        )

        self.layers = nn.ModuleList(
            [SpatialGraphTransformerBlock(d_model, nhead, dim_ff, dropout) for _ in range(num_layers)]
        )
        self.out_norm = nn.LayerNorm(d_model)

        # Head 1: Node Role [1, N, 9]
        self.role_head = nn.Linear(d_model, num_roles)
        # Head 2: 2D Parent / Anchor Pointer [1, N, N]
        self.attach_q = nn.Linear(d_model, d_model)
        self.attach_k = nn.Linear(d_model, d_model)
        # Head 3: 2D Pairwise Reading Order Tournament `P(i precedes j)` [1, N, N]
        self.order_q = nn.Linear(d_model, 64)
        self.order_k = nn.Linear(d_model, 64)
        # Head 4: Material Reference Pointer [1, N, N]
        self.mat_q = nn.Linear(d_model, 64)
        self.mat_k = nn.Linear(d_model, 64)

    def _build_2d_pair_features(self, geom: torch.Tensor) -> torch.Tensor:
        # geom: [1, N, 16] -> x1, y1, x2, y2, bw, bh, cx, cy
        x1 = geom[:, :, 0]
        y1 = geom[:, :, 1]
        x2 = geom[:, :, 2]
        y2 = geom[:, :, 3]
        bw = torch.clamp(geom[:, :, 4], min=1e-3)
        bh = torch.clamp(geom[:, :, 5], min=1e-3)
        cx = geom[:, :, 6]
        cy = geom[:, :, 7]

        n_blocks = geom.shape[1]
        idx = torch.arange(n_blocks, device=geom.device, dtype=geom.dtype)

        # Pair (i, j): source i on dim 1, target j on dim 2
        dx_left = torch.clamp(x1.unsqueeze(1) - x1.unsqueeze(2), -1.0, 1.0)
        dx_center = torch.clamp(cx.unsqueeze(1) - cx.unsqueeze(2), -1.0, 1.0)
        dy_top = torch.clamp(y1.unsqueeze(1) - y1.unsqueeze(2), -1.0, 1.0)
        dy_center = torch.clamp(cy.unsqueeze(1) - cy.unsqueeze(2), -1.0, 1.0)

        # Vertical gap from j's bottom to i's top; horizontal gap from j's right to i's left
        vgap = torch.clamp(y1.unsqueeze(2) - y2.unsqueeze(1), -1.0, 1.0)
        hgap = torch.clamp(x1.unsqueeze(2) - x2.unsqueeze(1), -1.0, 1.0)

        inter_x = torch.clamp(
            torch.minimum(x2.unsqueeze(2), x2.unsqueeze(1)) - torch.maximum(x1.unsqueeze(2), x1.unsqueeze(1)),
            min=0.0,
        )
        min_w = torch.clamp(torch.minimum(bw.unsqueeze(2), bw.unsqueeze(1)), min=1e-3)
        h_overlap = torch.clamp(inter_x / min_w, 0.0, 1.0)

        inter_y = torch.clamp(
            torch.minimum(y2.unsqueeze(2), y2.unsqueeze(1)) - torch.maximum(y1.unsqueeze(2), y1.unsqueeze(1)),
            min=0.0,
        )
        min_h = torch.clamp(torch.minimum(bh.unsqueeze(2), bh.unsqueeze(1)), min=1e-3)
        v_overlap = torch.clamp(inter_y / min_h, 0.0, 1.0)

        euclid = torch.sqrt(dx_center * dx_center + dy_center * dy_center + 1e-6)
        log_w_ratio = torch.clamp(torch.log(bw.unsqueeze(2) / bw.unsqueeze(1)) / 3.0, -1.0, 1.0)
        log_h_ratio = torch.clamp(torch.log(bh.unsqueeze(2) / bh.unsqueeze(1)) / 3.0, -1.0, 1.0)

        # Pure 2D spatial relations (no sequence index!)
        below_same_band = ((h_overlap > 0.25) & (cy.unsqueeze(2) > cy.unsqueeze(1))).to(geom.dtype)
        right_of = (x1.unsqueeze(2) > (x2.unsqueeze(1) - 0.015)).to(geom.dtype)
        is_self = (torch.abs(idx.unsqueeze(1) - idx.unsqueeze(0)) < 0.5).to(geom.dtype).unsqueeze(0)

        return torch.stack(
            [
                dx_left, dx_center, dy_top, dy_center,
                vgap, hgap, h_overlap, v_overlap,
                euclid, log_w_ratio, log_h_ratio,
                below_same_band, right_of, is_self,
            ],
            dim=-1,
        )  # [1, N, N, 14]

    def forward(
        self,
        block_types: torch.Tensor,
        geom: torch.Tensor,
        char_ids: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
        t_feat = self.type_emb(block_types)  # [1, N, 32]
        g_feat = self.geom_proj(geom)  # [1, N, 64]

        c = self.char_emb(char_ids).reshape(-1, MAX_CHAR_LEN, 64).transpose(1, 2)
        c = F.gelu(self.char_conv(c))
        c_mean = c.mean(dim=2)
        c_max = c.amax(dim=2)
        c_feat = self.char_proj(torch.cat([c_mean, c_max], dim=-1)).reshape(1, -1, 96)

        # Pure 2D node representation — NO 1D positional embedding!
        h = self.in_proj(torch.cat([t_feat, g_feat, c_feat], dim=-1))

        pair_all = self.pair_mlp(self._build_2d_pair_features(geom))  # [1, N, N, H+2]
        attn_bias = pair_all[:, :, :, : self.nhead].permute(0, 3, 1, 2)  # [1, H, N, N]
        attach_pair_bias = pair_all[:, :, :, self.nhead]  # [1, N, N]
        order_pair_bias = pair_all[:, :, :, self.nhead + 1]  # [1, N, N]

        for layer in self.layers:
            h = layer(h, attn_bias)
        h = self.out_norm(h)

        role_logits = self.role_head(h)  # [1, N, 9]

        q_att = self.attach_q(h)
        k_att = self.attach_k(h)
        attach_logits = torch.matmul(q_att, k_att.transpose(1, 2)) / math.sqrt(self.d_model) + attach_pair_bias

        # Antisymmetric pairwise reading-order tournament: order_logits[i, j] = -order_logits[j, i]
        q_ord = self.order_q(h)
        k_ord = self.order_k(h)
        ord_raw = torch.matmul(q_ord, k_ord.transpose(1, 2)) / 8.0 + order_pair_bias
        order_logits = ord_raw - ord_raw.transpose(1, 2)

        q_mat = self.mat_q(h)
        k_mat = self.mat_k(h)
        mat_ref_logits = torch.matmul(q_mat, k_mat.transpose(1, 2)) / 8.0

        return role_logits, attach_logits, order_logits, mat_ref_logits


def compute_loss(
    role_logits: torch.Tensor,
    attach_logits: torch.Tensor,
    order_logits: torch.Tensor,
    mat_ref_logits: torch.Tensor,
    sample: PageTrainingSample,
    role_weights: torch.Tensor,
    device: torch.device,
) -> torch.Tensor:
    n = len(sample.blocks)
    y_role = torch.tensor(sample.roles, dtype=torch.long, device=device)
    y_att = torch.tensor(sample.attach_targets, dtype=torch.long, device=device)

    loss_role = F.cross_entropy(role_logits[0], y_role, weight=role_weights, label_smoothing=0.04)
    loss_att = F.cross_entropy(attach_logits[0], y_att, label_smoothing=0.02)

    # Pairwise 2D reading order BCE over all off-diagonal pairs (i != j)
    ranks = torch.tensor(sample.order_ranks, dtype=torch.long, device=device)
    y_ord = (ranks.unsqueeze(1) < ranks.unsqueeze(0)).to(torch.float32)  # [N, N]
    off_diag = ~torch.eye(n, dtype=torch.bool, device=device)
    if off_diag.any():
        loss_ord = F.binary_cross_entropy_with_logits(order_logits[0][off_diag], y_ord[off_diag])
    else:
        loss_ord = torch.tensor(0.0, device=device)

    y_mat = torch.zeros((n, n), dtype=torch.float32, device=device)
    for qi, mi in sample.mat_ref_pairs:
        if 0 <= qi < n and 0 <= mi < n:
            y_mat[qi, mi] = 1.0
    pos_weight = torch.tensor([12.0], device=device)
    loss_mat = F.binary_cross_entropy_with_logits(mat_ref_logits[0], y_mat, pos_weight=pos_weight)

    return loss_role + 1.2 * loss_att + 0.85 * loss_ord + 0.30 * loss_mat


@torch.no_grad()
def evaluate_split(
    model: ExamSliceLayoutGraph,
    samples: list[PageTrainingSample],
    vocab: dict[str, int],
    device: torch.device,
) -> dict[str, float]:
    model.eval()
    rng = random.Random(1234)
    role_correct = role_total = 0
    att_correct = att_non_self_correct = att_non_self_total = 0
    ord_correct = ord_total = 0
    bq_tp = bq_fp = bq_fn = 0

    for raw_s in samples:
        # Evaluate on randomly SHUFFLED node order to prove true 2D permutation invariance!
        s = permute_sample(raw_s, rng=rng)
        bt, gm, ch = featurize_page_2d(s, vocab, augment=False)
        rl, al, ol, _ = model(
            torch.from_numpy(bt).unsqueeze(0).to(device),
            torch.from_numpy(gm).unsqueeze(0).to(device),
            torch.from_numpy(ch).unsqueeze(0).to(device),
        )
        pred_r = rl[0].argmax(dim=-1).cpu().tolist()
        pred_a = al[0].argmax(dim=-1).cpu().tolist()
        ord_mat = ol[0].cpu().numpy()

        n = len(s.blocks)
        for i in range(n):
            for j in range(i + 1, n):
                gt_before = s.order_ranks[i] < s.order_ranks[j]
                pred_before = float(ord_mat[i, j]) > 0.0
                ord_total += 1
                if gt_before == pred_before:
                    ord_correct += 1

        for i, (pr, tr, pa, ta) in enumerate(zip(pred_r, s.roles, pred_a, s.attach_targets, strict=True)):
            role_total += 1
            if pr == tr:
                role_correct += 1
            if pa == ta:
                att_correct += 1
            if ta != i:
                att_non_self_total += 1
                if pa == ta:
                    att_non_self_correct += 1
            if pr == ROLE_TO_ID["B_QUESTION"] and tr == ROLE_TO_ID["B_QUESTION"]:
                bq_tp += 1
            elif pr == ROLE_TO_ID["B_QUESTION"] and tr != ROLE_TO_ID["B_QUESTION"]:
                bq_fp += 1
            elif pr != ROLE_TO_ID["B_QUESTION"] and tr == ROLE_TO_ID["B_QUESTION"]:
                bq_fn += 1

    bq_p = bq_tp / max(bq_tp + bq_fp, 1)
    bq_r = bq_tp / max(bq_tp + bq_fn, 1)
    bq_f1 = 2 * bq_p * bq_r / max(bq_p + bq_r, 1e-9)
    return {
        "roleAcc": round(role_correct / max(role_total, 1), 4),
        "attachAcc": round(att_correct / max(role_total, 1), 4),
        "nonSelfAttachAcc": round(att_non_self_correct / max(att_non_self_total, 1), 4),
        "orderAcc": round(ord_correct / max(ord_total, 1), 4),
        "bQuestionF1": round(bq_f1, 4),
    }


def convert_weights_to_fp16_cast_fp32(model: onnx.ModelProto, min_elems: int = 64) -> onnx.ModelProto:
    """Store large FP32 initializers as FP16 with a Cast(FP32) node (~50% size, near-zero drift)."""
    from onnx import TensorProto, helper, numpy_helper

    graph = model.graph
    new_inits: list[onnx.TensorProto] = []
    cast_nodes: list[onnx.NodeProto] = []

    for init in graph.initializer:
        if init.data_type == TensorProto.FLOAT:
            arr = numpy_helper.to_array(init)
            if arr.size >= min_elems:
                fp16_name = f"{init.name}__fp16"
                arr16 = np.clip(arr, -65504.0, 65504.0).astype(np.float16)
                new_inits.append(numpy_helper.from_array(arr16, name=fp16_name))
                cast_nodes.append(
                    helper.make_node(
                        "Cast",
                        inputs=[fp16_name],
                        outputs=[init.name],
                        to=TensorProto.FLOAT,
                        name=f"Cast_fp16_{len(cast_nodes)}",
                    )
                )
                continue
        new_inits.append(init)

    del graph.initializer[:]
    graph.initializer.extend(new_inits)
    for idx, cnode in enumerate(cast_nodes):
        graph.node.insert(idx, cnode)
    return model


def export_onnx_fp16(
    model: ExamSliceLayoutGraph,
    out_dir: Path,
    vocab: dict[str, int],
) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    model_cpu = model.to("cpu").eval()

    fp32_path = out_dir / "examslice_grouper_fp32.onnx"
    fp16_path = out_dir / "examslice_grouper_fp16.onnx"
    vocab_path = out_dir / "grouper_vocab.json"

    dummy_bt = torch.zeros((1, 24), dtype=torch.long)
    dummy_gm = torch.zeros((1, 24, GEOM_DIM), dtype=torch.float32)
    dummy_ch = torch.zeros((1, 24, MAX_CHAR_LEN), dtype=torch.long)

    torch.onnx.export(
        model_cpu,
        (dummy_bt, dummy_gm, dummy_ch),
        str(fp32_path),
        input_names=["block_types", "geom", "char_ids"],
        output_names=["role_logits", "attach_logits", "order_logits", "mat_ref_logits"],
        dynamic_axes={
            "block_types": {1: "num_blocks"},
            "geom": {1: "num_blocks"},
            "char_ids": {1: "num_blocks"},
            "role_logits": {1: "num_blocks"},
            "attach_logits": {1: "num_blocks", 2: "num_blocks"},
            "order_logits": {1: "num_blocks", 2: "num_blocks"},
            "mat_ref_logits": {1: "num_blocks", 2: "num_blocks"},
        },
        opset_version=17,
        do_constant_folding=True,
        dynamo=False,
    )

    m_fp32 = onnx.load(str(fp32_path))
    m_fp16 = convert_weights_to_fp16_cast_fp32(m_fp32, min_elems=64)
    onnx.save(m_fp16, str(fp16_path))
    fp32_path.unlink(missing_ok=True)

    # Verify numerical parity across multiple dynamic N (1, 17, 43) AND permutation invariance!
    sess = ort.InferenceSession(str(fp16_path), providers=["CPUExecutionProvider"])
    max_diff = 0.0
    for test_n in (1, 17, 43):
        test_bt = np.random.randint(0, len(BLOCK_TYPES), size=(1, test_n), dtype=np.int64)
        test_gm = np.random.uniform(0, 1, size=(1, test_n, GEOM_DIM)).astype(np.float32)
        test_ch = np.random.randint(0, len(vocab), size=(1, test_n, MAX_CHAR_LEN), dtype=np.int64)
        ort_out = sess.run(None, {"block_types": test_bt, "geom": test_gm, "char_ids": test_ch})
        with torch.no_grad():
            pt_out = model_cpu(
                torch.from_numpy(test_bt),
                torch.from_numpy(test_gm),
                torch.from_numpy(test_ch),
            )
        diff = max(
            float(np.abs(np.asarray(o) - p.numpy()).max())
            for o, p in zip(ort_out, pt_out, strict=True)
        )
        max_diff = max(max_diff, diff)

    # Explicitly assert permutation invariance on N=15
    t_bt = np.random.randint(0, len(BLOCK_TYPES), size=(1, 15), dtype=np.int64)
    t_gm = np.random.uniform(0, 1, size=(1, 15, GEOM_DIM)).astype(np.float32)
    t_ch = np.random.randint(0, len(vocab), size=(1, 15, MAX_CHAR_LEN), dtype=np.int64)
    perm = np.random.permutation(15)
    out_a = sess.run(None, {"block_types": t_bt, "geom": t_gm, "char_ids": t_ch})
    out_b = sess.run(
        None,
        {"block_types": t_bt[:, perm], "geom": t_gm[:, perm, :], "char_ids": t_ch[:, perm, :]},
    )
    perm_diff = float(np.abs(np.asarray(out_a[0])[:, perm, :] - np.asarray(out_b[0])).max())
    assert perm_diff < 1e-4, f"Permutation invariance broken: {perm_diff}"

    vocab_payload = {
        "schemaVersion": SCHEMA_VERSION,
        "maxCharLen": MAX_CHAR_LEN,
        "geomDim": GEOM_DIM,
        "hasOrderHead": True,
        "blockTypes": BLOCK_TYPES,
        "roles": ROLES,
        "vocab": vocab,
    }
    vocab_path.write_text(json.dumps(vocab_payload, ensure_ascii=False), encoding="utf-8")

    fp16_sha = hashlib.sha256(fp16_path.read_bytes()).hexdigest()
    vocab_sha = hashlib.sha256(vocab_path.read_bytes()).hexdigest()
    return {
        "onnx": {
            "filename": fp16_path.name,
            "sizeBytes": fp16_path.stat().st_size,
            "sizeMB": round(fp16_path.stat().st_size / (1024 * 1024), 2),
            "sha256": fp16_sha,
            "maxAbsDiffVsTorch": round(max_diff, 5),
            "permutationMaxDiff": round(perm_diff, 6),
        },
        "vocab": {
            "filename": vocab_path.name,
            "sizeBytes": vocab_path.stat().st_size,
            "sha256": vocab_sha,
            "vocabSize": len(vocab),
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--train", type=Path, required=True)
    parser.add_argument("--val", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, default=Path("models"))
    parser.add_argument("--epochs", type=int, default=75)
    parser.add_argument("--lr", type=float, default=1.2e-3)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)

    train_samples = load_dataset(args.train)
    val_samples = load_dataset(args.val)
    slice_pool = [sl for s in train_samples for sl in _extract_column_slices(s)]
    print(f"Loaded train={len(train_samples)} pages, val={len(val_samples)} pages, slice_pool={len(slice_pool)}")

    # Build a synthetic multi-layout validation suite (3-col, asym 65/35, mixed 1+2, mixed 1+3)
    synth_val_pool = [sl for s in val_samples for sl in _extract_column_slices(s)]
    rng_val = random.Random(999)
    saved_state = random.getstate()
    random.seed(999)
    synth_val_samples: list[PageTrainingSample] = []
    for mode in ("three_col", "asym_65_35", "asym_35_65", "mixed_1_plus_2", "mixed_1_plus_3"):
        for _ in range(6):
            comp = compose_multi_layout_page(synth_val_pool, mode)
            if comp is not None:
                synth_val_samples.append(comp)
    random.setstate(saved_state)
    del rng_val
    print(f"Built synth multi-layout val={len(synth_val_samples)} pages (3-col / asym / mixed)")

    vocab = build_char_vocab(train_samples, VOCAB_SIZE)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Training pure-2D Layout-Graph on device={device}, vocab_size={len(vocab)}")

    role_counts = Counter(r for s in train_samples for r in s.roles)
    total_r = sum(role_counts.values())
    weights = [
        min(3.2, (total_r / max(role_counts[i] * len(ROLES), 1)) ** 0.38)
        for i in range(len(ROLES))
    ]
    # Upweight minority reading-material roles so long English/Chinese reading passages
    # don't collapse into phantom B_QUESTION splits.
    weights[ROLE_TO_ID["B_MATERIAL"]] = min(3.8, weights[ROLE_TO_ID["B_MATERIAL"]] * 1.35)
    weights[ROLE_TO_ID["I_MATERIAL"]] = min(3.5, weights[ROLE_TO_ID["I_MATERIAL"]] * 1.25)
    role_weights = torch.tensor(weights, dtype=torch.float32, device=device)

    model = ExamSliceLayoutGraph(vocab_size=len(vocab)).to(device)
    n_params = sum(p.numel() for p in model.parameters())
    print(f"Model parameters: {n_params / 1e6:.2f}M")

    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=2e-2)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs, eta_min=3e-5)

    layout_modes = ("three_col", "asym_65_35", "asym_35_65", "mixed_1_plus_2", "mixed_1_plus_3")
    best_score = -1.0
    best_state: dict[str, torch.Tensor] | None = None

    for epoch in range(1, args.epochs + 1):
        model.train()
        random.shuffle(train_samples)
        running_loss = 0.0
        accum = 4
        optimizer.zero_grad()

        # Train on real pages (upsampling landscape A3 2x) + ~30% synthetic multi-column pages every epoch
        step_items: list[PageTrainingSample] = list(train_samples)
        landscape_real = [s for s in train_samples if s.width > s.height * 1.15]
        step_items.extend(landscape_real)
        n_synth = int(len(train_samples) * 0.30)
        for _ in range(n_synth):
            comp = compose_multi_layout_page(slice_pool, random.choice(layout_modes))
            if comp is not None:
                step_items.append(comp)
        random.shuffle(step_items)

        for step, raw_s in enumerate(step_items, start=1):
            s = maybe_augment_split_blocks(raw_s)
            s = maybe_augment_reading_passage(s)
            s = maybe_augment_page_furniture(s)
            # Always shuffle input node order so model is 100% pure 2D permutation-invariant
            s = permute_sample(s)
            bt, gm, ch = featurize_page_2d(s, vocab, augment=True)
            rl, al, ol, ml = model(
                torch.from_numpy(bt).unsqueeze(0).to(device),
                torch.from_numpy(gm).unsqueeze(0).to(device),
                torch.from_numpy(ch).unsqueeze(0).to(device),
            )
            loss = compute_loss(rl, al, ol, ml, s, role_weights, device) / accum
            loss.backward()
            running_loss += float(loss.item()) * accum

            if step % accum == 0 or step == len(step_items):
                nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                optimizer.step()
                optimizer.zero_grad()

        scheduler.step()

        if epoch % 5 == 0 or epoch == args.epochs:
            metrics = evaluate_split(model, val_samples, vocab, device)
            synth_m = evaluate_split(model, synth_val_samples, vocab, device) if synth_val_samples else metrics
            combo = (
                0.35 * metrics["roleAcc"]
                + 0.30 * metrics["attachAcc"]
                + 0.15 * metrics["orderAcc"]
                + 0.10 * metrics["bQuestionF1"]
                + 0.10 * synth_m["orderAcc"]
            )
            print(
                f"Epoch {epoch:02d}/{args.epochs} | loss={running_loss / len(step_items):.4f} "
                f"| val role={metrics['roleAcc']:.4f} att={metrics['attachAcc']:.4f} "
                f"nonSelf={metrics['nonSelfAttachAcc']:.4f} ord={metrics['orderAcc']:.4f} bQ={metrics['bQuestionF1']:.4f} "
                f"| multiCol ord={synth_m['orderAcc']:.4f} role={synth_m['roleAcc']:.4f}"
            )
            if combo > best_score:
                best_score = combo
                best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}

    assert best_state is not None
    model.load_state_dict(best_state)
    final_val = evaluate_split(model, val_samples, vocab, device)
    final_synth = evaluate_split(model, synth_val_samples, vocab, device) if synth_val_samples else {}
    print("\nBest Val Metrics (shuffled 2D):", final_val)
    print("Best Multi-Layout Synth Val (3-col / asym / mixed):", final_synth)

    export_info = export_onnx_fp16(model, args.out_dir, vocab)
    print("Exported:", json.dumps(export_info, indent=2))


if __name__ == "__main__":
    main()

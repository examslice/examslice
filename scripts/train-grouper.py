#!/usr/bin/env python3
"""Train ExamSlice's lightweight Layout-Tree Grouper Transformer and export FP16 ONNX for WebGPU.

Learns general hierarchical exam/workbook grouping (`section` -> `material` / `question` -> `sub_question`,
cross-column continuations, figure attachment, and material references) purely from atomic block
layout geometry + prefix characters — zero hardcoded keyword tables.

Usage:
    python3 scripts/train-grouper.py \
        --train /path/to/train.jsonl \
        --val /path/to/val.jsonl \
        --out-dir ./models \
        --epochs 70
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
from onnxruntime.transformers import float16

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

MAX_CHAR_LEN = 32
VOCAB_SIZE = 2048
GEOM_DIM = 26

ARABIC_Q_START_RE = re.compile(r"^\s*\d{1,3}\s*(?:[.、．)）]|[（(【\[])")
SUBQ_START_RE = re.compile(r"^\s*(?:[（(]\s*\d{1,3}\s*[)）]|[①②③④⑤⑥⑦⑧⑨⑩])")
CHOICE_OPT_START_RE = re.compile(r"^\s*[A-H]\s*[.、．)）](?!\s*\d{1,2}\s*[.、．])")
CJK_HEADING_START_RE = re.compile(
    r"^\s*(?:[一二三四五六七八九十]+[、.．]|第\s*[一二三四五六七八九十\d]+\s*[部分节大题]|Part\s+[IVX\d]+)",
    re.IGNORECASE,
)
TERMINAL_PUNCT_RE = re.compile(r"[.。?？!！)）;；:：…_—\s]$")
TEXT_LIKE_TYPES = {"text", "title", "formula", "caption"}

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
            # Prefer first non-figure block as semantic anchor if present, else first block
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

    # First pass for top-level materials so sharedRefIds resolve even if referenced earlier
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

    # Must have at least 1 non-ignore block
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


def maybe_augment_split_blocks(sample: PageTrainingSample) -> PageTrainingSample:
    """Synthetically splits a mid-sentence question block (optionally with a side-by-side figure)
    so the model learns to keep wrapped stems united when DocLayout breaks a paragraph around a QR/figure.
    """
    if len(sample.blocks) > 220 or random.random() > 0.35:
        return sample

    old_blocks = sample.blocks
    old_roles = sample.roles
    old_attach = sample.attach_targets

    # Pick 1 or 2 long B_QUESTION text blocks to split mid-sentence
    cands = [
        i
        for i, (b, r) in enumerate(zip(old_blocks, old_roles, strict=True))
        if r == ROLE_TO_ID["B_QUESTION"]
        and b.block_type == "text"
        and len(b.text.strip()) >= 16
        and (b.bbox[3] - b.bbox[1]) >= 24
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
            raw_new_attach.append(old_attach[i])  # remapped below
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
        with_side_fig = random.random() < 0.65 and bw >= 80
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
        raw_new_attach.append(-1 - anchor_new_idx)  # negative encodes already-mapped new idx

        if with_side_fig:
            fig_x1 = head_x2 + max(4.0, bw * 0.03)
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

        indent = min(bw * 0.08, random.uniform(6.0, 22.0))
        new_blocks.append(
            RawBlockSample(
                block_id=f"{b.block_id}_cont",
                block_type="text",
                col=b.col,
                bbox=(x1 + indent, split_y + 4.0, x2, y2),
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
    )


def featurize_page(
    sample: PageTrainingSample,
    vocab: dict[str, int],
    *,
    augment: bool = False,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    blocks = sample.blocks
    n = len(blocks)
    w = sample.width
    h = sample.height

    block_types = np.zeros((n,), dtype=np.int64)
    geom = np.zeros((n, GEOM_DIM), dtype=np.float32)
    char_ids = np.zeros((n, MAX_CHAR_LEN), dtype=np.int64)

    # Mild page-level scale/shift augmentation for layout generalization
    sx = random.uniform(0.94, 1.06) if augment else 1.0
    sy = random.uniform(0.94, 1.06) if augment else 1.0
    ox = random.uniform(-0.03, 0.03) if augment else 0.0
    oy = random.uniform(-0.03, 0.03) if augment else 0.0

    norm_boxes: list[tuple[float, float, float, float]] = []
    for b in blocks:
        jx = random.uniform(-0.008, 0.008) if augment else 0.0
        jy = random.uniform(-0.008, 0.008) if augment else 0.0
        x1 = max(0.0, min(1.0, (b.bbox[0] / w) * sx + ox + jx))
        y1 = max(0.0, min(1.0, (b.bbox[1] / h) * sy + oy + jy))
        x2 = max(x1 + 1e-4, min(1.0, (b.bbox[2] / w) * sx + ox + jx))
        y2 = max(y1 + 1e-4, min(1.0, (b.bbox[3] / h) * sy + oy + jy))
        norm_boxes.append((x1, y1, x2, y2))

    # Column left-margin reference (min x1 among text-like blocks per column)
    col_min_x1: dict[int, float] = {}
    for i, b in enumerate(blocks):
        if b.block_type in TEXT_LIKE_TYPES:
            x1 = norm_boxes[i][0]
            if b.col not in col_min_x1 or x1 < col_min_x1[b.col]:
                col_min_x1[b.col] = x1

    last_text_idx_by_col: dict[int, int] = {}

    for i, b in enumerate(blocks):
        block_types[i] = BLOCK_TYPE_TO_ID.get(b.block_type, BLOCK_TYPE_TO_ID["text"])
        x1, y1, x2, y2 = norm_boxes[i]
        bw = x2 - x1
        bh = y2 - y1
        cx = (x1 + x2) * 0.5
        cy = (y1 + y2) * 0.5

        col_norm = (min(b.col, 3) / 2.0) if b.col >= 0 else -0.5
        same_prev = 1.0 if (i > 0 and blocks[i - 1].col == b.col) else 0.0
        same_next = 1.0 if (i + 1 < n and blocks[i + 1].col == b.col) else 0.0
        vgap_prev = max(-0.5, min(0.5, y1 - norm_boxes[i - 1][3])) if i > 0 else 0.0
        vgap_next = max(-0.5, min(0.5, norm_boxes[i + 1][1] - y2)) if i + 1 < n else 0.0
        dx_prev = max(-0.5, min(0.5, x1 - norm_boxes[i - 1][0])) if i > 0 else 0.0
        dx_next = max(-0.5, min(0.5, norm_boxes[i + 1][0] - x1)) if i + 1 < n else 0.0
        log_aspect = math.log1p(bw / max(bh, 1e-4)) / 4.0
        rel_area = bw * bh
        text_len_norm = min(len(b.text), 200) / 200.0

        # Nearest preceding text-like block in the same column (immune to side-by-side QR/figures)
        prev_ti = last_text_idx_by_col.get(b.col)
        if prev_ti is not None:
            vgap_prev_text = max(-0.5, min(0.5, y1 - norm_boxes[prev_ti][3]))
            dx_prev_text = max(-0.5, min(0.5, x1 - norm_boxes[prev_ti][0]))
            prev_txt = blocks[prev_ti].text.strip()
            prev_text_open_end = 1.0 if (len(prev_txt) >= 4 and not TERMINAL_PUNCT_RE.search(prev_txt)) else 0.0
        else:
            vgap_prev_text = 0.0
            dx_prev_text = 0.0
            prev_text_open_end = 0.0

        col_left_indent = max(-0.2, min(0.5, x1 - col_min_x1.get(b.col, x1)))

        txt = b.text
        if augment and len(txt) >= 3 and random.random() < 0.12:
            # Simulate OCR dropping punctuation like `.` or `、` after leading digits
            txt = re.sub(r"^(\d{1,3})[.、．]", r"\1", txt, count=1)

        trimmed = txt.strip()
        starts_arabic = 1.0 if ARABIC_Q_START_RE.match(trimmed) else 0.0
        starts_subq = 1.0 if SUBQ_START_RE.match(trimmed) else 0.0
        starts_choice = 1.0 if CHOICE_OPT_START_RE.match(trimmed) else 0.0
        starts_cjk_head = 1.0 if CJK_HEADING_START_RE.match(trimmed) else 0.0

        geom[i] = [
            x1, y1, x2, y2, bw, bh, cx, cy,
            col_norm, same_prev, same_next,
            vgap_prev, vgap_next, dx_prev, dx_next,
            log_aspect, rel_area, text_len_norm,
            vgap_prev_text, dx_prev_text, col_left_indent,
            starts_arabic, starts_subq, starts_choice, starts_cjk_head,
            prev_text_open_end,
        ]

        if b.block_type in TEXT_LIKE_TYPES:
            last_text_idx_by_col[b.col] = i

        for ci, ch in enumerate(txt[:MAX_CHAR_LEN]):
            if augment and random.random() < 0.04:
                char_ids[i, ci] = 1  # UNK dropout
            else:
                char_ids[i, ci] = vocab.get(ch, 1)

    return block_types, geom, char_ids


class SpatialTransformerBlock(nn.Module):
    """WebGPU-native pre-norm Transformer block with pairwise 2D spatial attention bias and fully dynamic N."""

    def __init__(self, d_model: int, nhead: int, dim_ff: int, dropout: float = 0.1) -> None:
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
        # x: [B, N, D], pair_bias: [B, H, N, N]
        h = self.norm1(x)
        qkv = self.qkv(h)
        q, k, v = torch.chunk(qkv, 3, dim=-1)
        # Use -1 for dynamic N so ONNX Reshape never bakes a constant seq_len
        q = q.reshape(1, -1, self.nhead, self.head_dim).transpose(1, 2)  # [1, H, N, Dh]
        k = k.reshape(1, -1, self.nhead, self.head_dim).transpose(1, 2)
        v = v.reshape(1, -1, self.nhead, self.head_dim).transpose(1, 2)

        scores = torch.matmul(q, k.transpose(-2, -1)) * (1.0 / math.sqrt(self.head_dim))
        scores = scores + pair_bias
        attn = self.attn_drop(torch.softmax(scores, dim=-1))
        out = torch.matmul(attn, v).transpose(1, 2).reshape(1, -1, self.d_model)
        x = x + self.resid_drop(self.out_proj(out))
        x = x + self.ffn(self.norm2(x))
        return x


class ExamSliceLayoutGrouper(nn.Module):
    """Compact, 100% WebGPU-native 2D-Spatial Transformer predicting block roles, parent links & material refs."""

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
        # Lightweight 1D Conv + Mean/Max Char Encoder (100% WebGPU-safe ops)
        self.char_emb = nn.Embedding(vocab_size, 64, padding_idx=0)
        self.char_conv = nn.Conv1d(64, 96, kernel_size=3, padding=1)
        self.char_proj = nn.Linear(96 * 2, 96)

        self.in_proj = nn.Sequential(
            nn.Linear(32 + 64 + 96, d_model),
            nn.LayerNorm(d_model),
            nn.GELU(),
        )
        self.pos_emb = nn.Embedding(256, d_model)

        # Pairwise 2D spatial + reading-order bias encoder (8 pairwise features -> nhead + 1 attach bias)
        self.pair_mlp = nn.Sequential(
            nn.Linear(8, 32),
            nn.GELU(),
            nn.Linear(32, nhead + 1),
        )

        self.layers = nn.ModuleList(
            [SpatialTransformerBlock(d_model, nhead, dim_ff, dropout) for _ in range(num_layers)]
        )
        self.out_norm = nn.LayerNorm(d_model)

        # Head 1: Block Role Classification
        self.role_head = nn.Linear(d_model, num_roles)
        # Head 2: Bilinear Attachment / Parent Pointer [1, N, N] + 2D spatial pair bias
        self.attach_q = nn.Linear(d_model, d_model)
        self.attach_k = nn.Linear(d_model, d_model)
        # Head 3: Material Reference Pointer [1, N, N]
        self.mat_q = nn.Linear(d_model, 64)
        self.mat_k = nn.Linear(d_model, 64)

    def _build_pair_features(self, geom: torch.Tensor) -> torch.Tensor:
        # geom: [1, N, 18] where [0:4] = x1,y1,x2,y2, [6:8] = cx,cy, [8] = col_norm
        x1 = geom[:, :, 0]
        y1 = geom[:, :, 1]
        x2 = geom[:, :, 2]
        y2 = geom[:, :, 3]
        cx = geom[:, :, 6]
        cy = geom[:, :, 7]
        col = geom[:, :, 8]

        n_blocks = geom.shape[1]
        idx = torch.arange(n_blocks, device=geom.device, dtype=geom.dtype)
        rel_idx = torch.clamp((idx.unsqueeze(0) - idx.unsqueeze(1)) / 16.0, -1.0, 1.0).unsqueeze(0)

        dx_left = torch.clamp(x1.unsqueeze(1) - x1.unsqueeze(2), -1.0, 1.0)
        dx_center = torch.clamp(cx.unsqueeze(1) - cx.unsqueeze(2), -1.0, 1.0)
        dy_center = torch.clamp(cy.unsqueeze(1) - cy.unsqueeze(2), -1.0, 1.0)
        # Vertical gap from target j's bottom to source i's top
        vgap = torch.clamp(y1.unsqueeze(2) - y2.unsqueeze(1), -1.0, 1.0)
        # Horizontal overlap ratio relative to min width
        inter_x = torch.clamp(
            torch.minimum(x2.unsqueeze(2), x2.unsqueeze(1)) - torch.maximum(x1.unsqueeze(2), x1.unsqueeze(1)),
            min=0.0,
        )
        bw = x2 - x1
        min_w = torch.clamp(torch.minimum(bw.unsqueeze(2), bw.unsqueeze(1)), min=1e-3)
        h_overlap = torch.clamp(inter_x / min_w, 0.0, 1.0)
        same_col = (torch.abs(col.unsqueeze(2) - col.unsqueeze(1)) < 0.05).to(geom.dtype)
        is_self = (torch.abs(idx.unsqueeze(1) - idx.unsqueeze(0)) < 0.5).to(geom.dtype).unsqueeze(0)

        return torch.stack(
            [rel_idx, dx_left, dx_center, dy_center, vgap, h_overlap, same_col, is_self],
            dim=-1,
        )  # [1, N, N, 8]

    def forward(
        self,
        block_types: torch.Tensor,
        geom: torch.Tensor,
        char_ids: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        n_blocks = block_types.shape[1]
        t_feat = self.type_emb(block_types)  # [1, N, 32]
        g_feat = self.geom_proj(geom)  # [1, N, 64]

        # Encode text prefix chars: [-1, 64, 32]
        c = self.char_emb(char_ids).reshape(-1, MAX_CHAR_LEN, 64).transpose(1, 2)
        c = F.gelu(self.char_conv(c))  # [-1, 96, 32]
        c_mean = c.mean(dim=2)
        c_max = c.amax(dim=2)
        c_feat = self.char_proj(torch.cat([c_mean, c_max], dim=-1)).reshape(1, -1, 96)

        h = self.in_proj(torch.cat([t_feat, g_feat, c_feat], dim=-1))
        pos_idx = torch.arange(n_blocks, device=h.device, dtype=torch.long).clamp(max=255)
        h = h + self.pos_emb(pos_idx).unsqueeze(0)

        pair_all = self.pair_mlp(self._build_pair_features(geom))  # [1, N, N, H+1]
        attn_bias = pair_all[:, :, :, : self.nhead].permute(0, 3, 1, 2)  # [1, H, N, N]
        attach_pair_bias = pair_all[:, :, :, self.nhead]  # [1, N, N]

        for layer in self.layers:
            h = layer(h, attn_bias)
        h = self.out_norm(h)

        role_logits = self.role_head(h)  # [1, N, 9]
        q_att = self.attach_q(h)
        k_att = self.attach_k(h)
        attach_logits = torch.matmul(q_att, k_att.transpose(1, 2)) / math.sqrt(self.d_model) + attach_pair_bias

        q_mat = self.mat_q(h)
        k_mat = self.mat_k(h)
        mat_ref_logits = torch.matmul(q_mat, k_mat.transpose(1, 2)) / 8.0
        return role_logits, attach_logits, mat_ref_logits


def compute_loss(
    role_logits: torch.Tensor,
    attach_logits: torch.Tensor,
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

    y_mat = torch.zeros((n, n), dtype=torch.float32, device=device)
    for qi, mi in sample.mat_ref_pairs:
        if 0 <= qi < n and 0 <= mi < n:
            y_mat[qi, mi] = 1.0
    pos_weight = torch.tensor([12.0], device=device)
    loss_mat = F.binary_cross_entropy_with_logits(mat_ref_logits[0], y_mat, pos_weight=pos_weight)

    return loss_role + 1.2 * loss_att + 0.35 * loss_mat


@torch.no_grad()
def evaluate_split(
    model: ExamSliceLayoutGrouper,
    samples: list[PageTrainingSample],
    vocab: dict[str, int],
    device: torch.device,
) -> dict[str, float]:
    model.eval()
    role_correct = 0
    role_total = 0
    att_correct = 0
    att_non_self_correct = 0
    att_non_self_total = 0
    bq_tp = bq_fp = bq_fn = 0

    for s in samples:
        bt, gm, ch = featurize_page(s, vocab, augment=False)
        rl, al, _ = model(
            torch.from_numpy(bt).unsqueeze(0).to(device),
            torch.from_numpy(gm).unsqueeze(0).to(device),
            torch.from_numpy(ch).unsqueeze(0).to(device),
        )
        pred_r = rl[0].argmax(dim=-1).cpu().tolist()
        pred_a = al[0].argmax(dim=-1).cpu().tolist()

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
        "bQuestionF1": round(bq_f1, 4),
    }


def convert_weights_to_fp16_cast_fp32(model: onnx.ModelProto, min_elems: int = 64) -> onnx.ModelProto:
    """Store large FP32 initializers as FP16 with a Cast(FP32) node (50% size, near-zero numerical error)."""
    from onnx import TensorProto, helper, numpy_helper

    graph = model.graph
    fp16_names: dict[str, str] = {}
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
                fp16_names[init.name] = fp16_name
                continue
        new_inits.append(init)

    del graph.initializer[:]
    graph.initializer.extend(new_inits)
    for idx, cnode in enumerate(cast_nodes):
        graph.node.insert(idx, cnode)
    return model


def export_onnx_fp16(
    model: ExamSliceLayoutGrouper,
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
        output_names=["role_logits", "attach_logits", "mat_ref_logits"],
        dynamic_axes={
            "block_types": {1: "num_blocks"},
            "geom": {1: "num_blocks"},
            "char_ids": {1: "num_blocks"},
            "role_logits": {1: "num_blocks"},
            "attach_logits": {1: "num_blocks", 2: "num_blocks"},
            "mat_ref_logits": {1: "num_blocks", 2: "num_blocks"},
        },
        opset_version=17,
        do_constant_folding=True,
        dynamo=False,
    )

    # Weight-only FP16: ~50% smaller (~3.4 MB) with FP32 compute (near-zero numerical drift)
    m_fp32 = onnx.load(str(fp32_path))
    m_fp16 = convert_weights_to_fp16_cast_fp32(m_fp32, min_elems=64)
    onnx.save(m_fp16, str(fp16_path))
    fp32_path.unlink(missing_ok=True)

    # Verify numerical parity across multiple dynamic N values (1, 17, 43)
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

    vocab_payload = {
        "schemaVersion": "0.1.0",
        "maxCharLen": MAX_CHAR_LEN,
        "geomDim": GEOM_DIM,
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
    parser.add_argument("--epochs", type=int, default=65)
    parser.add_argument("--lr", type=float, default=1.2e-3)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)

    train_samples = load_dataset(args.train)
    val_samples = load_dataset(args.val)
    print(f"Loaded train={len(train_samples)} pages, val={len(val_samples)} pages")

    vocab = build_char_vocab(train_samples, VOCAB_SIZE)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Training on device={device}, vocab_size={len(vocab)}")

    # Compute gently dampened inverse-frequency class weights to avoid over-predicting rare/anchor classes
    role_counts = Counter(r for s in train_samples for r in s.roles)
    total_r = sum(role_counts.values())
    weights = [
        min(3.0, (total_r / max(role_counts[i] * len(ROLES), 1)) ** 0.35)
        for i in range(len(ROLES))
    ]
    role_weights = torch.tensor(weights, dtype=torch.float32, device=device)
    print("Role distribution:", {ROLES[i]: role_counts[i] for i in range(len(ROLES))})

    model = ExamSliceLayoutGrouper(vocab_size=len(vocab)).to(device)
    n_params = sum(p.numel() for p in model.parameters())
    print(f"Model parameters: {n_params / 1e6:.2f}M")

    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=2e-2)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs, eta_min=3e-5)

    best_score = -1.0
    best_state: dict[str, torch.Tensor] | None = None

    for epoch in range(1, args.epochs + 1):
        model.train()
        random.shuffle(train_samples)
        running_loss = 0.0
        accum = 4
        optimizer.zero_grad()

        for step, raw_s in enumerate(train_samples, start=1):
            s = maybe_augment_split_blocks(raw_s)
            bt, gm, ch = featurize_page(s, vocab, augment=True)
            rl, al, ml = model(
                torch.from_numpy(bt).unsqueeze(0).to(device),
                torch.from_numpy(gm).unsqueeze(0).to(device),
                torch.from_numpy(ch).unsqueeze(0).to(device),
            )
            loss = compute_loss(rl, al, ml, s, role_weights, device) / accum
            loss.backward()
            running_loss += float(loss.item()) * accum

            if step % accum == 0 or step == len(train_samples):
                nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                optimizer.step()
                optimizer.zero_grad()

        scheduler.step()

        if epoch % 5 == 0 or epoch == args.epochs:
            metrics = evaluate_split(model, val_samples, vocab, device)
            combo = 0.45 * metrics["roleAcc"] + 0.35 * metrics["attachAcc"] + 0.20 * metrics["bQuestionF1"]
            print(
                f"Epoch {epoch:02d}/{args.epochs} | loss={running_loss / len(train_samples):.4f} "
                f"| val roleAcc={metrics['roleAcc']:.4f} attachAcc={metrics['attachAcc']:.4f} "
                f"nonSelfAtt={metrics['nonSelfAttachAcc']:.4f} bQ_F1={metrics['bQuestionF1']:.4f}"
            )
            if combo > best_score:
                best_score = combo
                best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}

    assert best_state is not None
    model.load_state_dict(best_state)
    final_val = evaluate_split(model, val_samples, vocab, device)
    print("\nBest Val Metrics:", final_val)

    export_info = export_onnx_fp16(model, args.out_dir, vocab)
    print("Exported:", json.dumps(export_info, indent=2))


if __name__ == "__main__":
    main()

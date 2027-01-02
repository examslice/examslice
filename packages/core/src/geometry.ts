import type { BBox } from "./types.js";

export function validatePageSize(width: number, height: number): void {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    !Number.isSafeInteger(width * height * 4)
  ) {
    throw new RangeError("Expected positive integer page dimensions within the safe pixel range");
  }
}

export function checkedPageBbox(bbox: BBox, width: number, height: number): BBox {
  validatePageSize(width, height);
  if (!isValidBbox(bbox)) throw new RangeError("Invalid bounding box");
  const box = clampBbox(bbox, width, height);
  if (!isValidBbox(box)) throw new RangeError("Bounding box is outside the page");
  return box;
}

export function isValidBbox(bbox: BBox): boolean {
  if (!Array.isArray(bbox) || bbox.length !== 4) return false;
  const [x1, y1, x2, y2] = bbox;
  return (
    Number.isFinite(x1) &&
    Number.isFinite(y1) &&
    Number.isFinite(x2) &&
    Number.isFinite(y2) &&
    x2 > x1 &&
    y2 > y1
  );
}

export function bboxArea(bbox: BBox): number {
  const width = Math.max(0, bbox[2] - bbox[0]);
  const height = Math.max(0, bbox[3] - bbox[1]);
  return width * height;
}

export function bboxIntersectionArea(a: BBox, b: BBox): number {
  const x1 = Math.max(a[0], b[0]);
  const y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[2], b[2]);
  const y2 = Math.min(a[3], b[3]);
  if (x2 <= x1 || y2 <= y1) {
    return 0;
  }
  return (x2 - x1) * (y2 - y1);
}

export function bboxIou(a: BBox, b: BBox): number {
  const inter = bboxIntersectionArea(a, b);
  if (inter <= 0) {
    return 0;
  }
  const union = bboxArea(a) + bboxArea(b) - inter;
  return union > 0 ? inter / union : 0;
}

export function bboxIoa(inner: BBox, outer: BBox): number {
  const area = bboxArea(inner);
  if (area <= 0) {
    return 0;
  }
  return bboxIntersectionArea(inner, outer) / area;
}

export function clampBbox(bbox: BBox, width: number, height: number): BBox {
  const x1 = Math.max(0, Math.min(width, bbox[0]));
  const y1 = Math.max(0, Math.min(height, bbox[1]));
  const x2 = Math.max(x1, Math.min(width, bbox[2]));
  const y2 = Math.max(y1, Math.min(height, bbox[3]));
  return [x1, y1, x2, y2] as const;
}

export function unionBboxes(bboxes: readonly BBox[]): BBox | null {
  const valid = bboxes.filter(isValidBbox);
  const first = valid[0];
  if (!first) {
    return null;
  }
  let x1 = first[0];
  let y1 = first[1];
  let x2 = first[2];
  let y2 = first[3];
  for (let i = 1; i < valid.length; i += 1) {
    const current = valid[i];
    if (!current) continue;
    x1 = Math.min(x1, current[0]);
    y1 = Math.min(y1, current[1]);
    x2 = Math.max(x2, current[2]);
    y2 = Math.max(y2, current[3]);
  }
  return [x1, y1, x2, y2] as const;
}

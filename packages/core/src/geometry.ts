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
  if (!isValidBbox(bbox)) return 0;
  return (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]);
}

export function bboxIntersectionArea(a: BBox, b: BBox): number {
  if (!isValidBbox(a) || !isValidBbox(b)) return 0;
  const x1 = Math.max(a[0], b[0]);
  const y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[2], b[2]);
  const y2 = Math.min(a[3], b[3]);
  if (!(x2 > x1 && y2 > y1)) {
    return 0;
  }
  return (x2 - x1) * (y2 - y1);
}

export function bboxIou(a: BBox, b: BBox): number {
  if (!isValidBbox(a) || !isValidBbox(b)) return 0;
  const ix1 = Math.max(a[0], b[0]);
  const iy1 = Math.max(a[1], b[1]);
  const ix2 = Math.min(a[2], b[2]);
  const iy2 = Math.min(a[3], b[3]);
  if (!(ix2 > ix1 && iy2 > iy1)) {
    return 0;
  }
  const aw = a[2] - a[0];
  const ah = a[3] - a[1];
  const bw = b[2] - b[0];
  const bh = b[3] - b[1];
  const scale = Math.max(aw, ah, bw, bh);
  if (!(scale > 0)) return 0;
  if (!Number.isFinite(scale)) {
    const coordScale = Math.max(
      Math.abs(a[0]),
      Math.abs(a[1]),
      Math.abs(a[2]),
      Math.abs(a[3]),
      Math.abs(b[0]),
      Math.abs(b[1]),
      Math.abs(b[2]),
      Math.abs(b[3]),
    );
    if (!(coordScale > 0)) return 0;
    const sa: BBox = [a[0] / coordScale, a[1] / coordScale, a[2] / coordScale, a[3] / coordScale];
    const sb: BBox = [b[0] / coordScale, b[1] / coordScale, b[2] / coordScale, b[3] / coordScale];
    const inter = bboxIntersectionArea(sa, sb);
    const union = bboxArea(sa) + bboxArea(sb) - inter;
    return union > 0 ? inter / union : 0;
  }
  const inter = ((ix2 - ix1) / scale) * ((iy2 - iy1) / scale);
  const union = (aw / scale) * (ah / scale) + (bw / scale) * (bh / scale) - inter;
  return union > 0 ? inter / union : 0;
}

export function bboxIoa(inner: BBox, outer: BBox): number {
  if (!isValidBbox(inner) || !isValidBbox(outer)) return 0;
  const ix1 = Math.max(inner[0], outer[0]);
  const iy1 = Math.max(inner[1], outer[1]);
  const ix2 = Math.min(inner[2], outer[2]);
  const iy2 = Math.min(inner[3], outer[3]);
  if (!(ix2 > ix1 && iy2 > iy1)) {
    return 0;
  }
  const aw = inner[2] - inner[0];
  const ah = inner[3] - inner[1];
  if (Number.isFinite(aw) && Number.isFinite(ah)) {
    return ((ix2 - ix1) / aw) * ((iy2 - iy1) / ah);
  }
  const coordScale = Math.max(
    Math.abs(inner[0]),
    Math.abs(inner[1]),
    Math.abs(inner[2]),
    Math.abs(inner[3]),
    Math.abs(outer[0]),
    Math.abs(outer[1]),
    Math.abs(outer[2]),
    Math.abs(outer[3]),
  );
  if (!(coordScale > 0)) return 0;
  const si: BBox = [
    inner[0] / coordScale,
    inner[1] / coordScale,
    inner[2] / coordScale,
    inner[3] / coordScale,
  ];
  const so: BBox = [
    outer[0] / coordScale,
    outer[1] / coordScale,
    outer[2] / coordScale,
    outer[3] / coordScale,
  ];
  const area = bboxArea(si);
  return area > 0 ? bboxIntersectionArea(si, so) / area : 0;
}

export function clampBbox(bbox: BBox, width: number, height: number): BBox {
  const maxW = Number.isFinite(width) && width > 0 ? width : 0;
  const maxH = Number.isFinite(height) && height > 0 ? height : 0;
  const clampCoord = (v: number, min: number, max: number): number =>
    Number.isNaN(v) ? min : Math.max(min, Math.min(max, v));
  const x1 = clampCoord(bbox[0], 0, maxW);
  const y1 = clampCoord(bbox[1], 0, maxH);
  const x2 = clampCoord(bbox[2], x1, maxW);
  const y2 = clampCoord(bbox[3], y1, maxH);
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

import { type BBox, isValidBbox, type QuestionNode } from "examslice";
import {
  type BoxCornerHandle,
  clampResizedBbox,
  normalizeDragBbox,
  safeDimension,
} from "./internal.js";

// JavaScript consumers can pass partial or boxless nodes. Keep their keyboard
// selection targets, and never renumber fragments when rejecting invalid boxes.
export function overlayNodes(nodes: readonly QuestionNode[], showSections: boolean) {
  const flat: QuestionNode[] = [];
  const visit = (items: readonly QuestionNode[]) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item.id !== "string") continue;
      if (showSections || item.nodeType !== "section") {
        const boxes = item.bboxes;
        const figures = item.figureBboxes;
        flat.push({
          ...item,
          label: item.label || item.id,
          bboxes: Array.isArray(boxes) && boxes.every(isValidBbox) ? boxes : [],
          figureBboxes: Array.isArray(figures) ? figures.filter(isValidBbox) : [],
        });
      }
      visit(item.children);
    }
  };
  visit(nodes);
  return flat;
}

interface Resize {
  kind: "resize";
  nodeId: string;
  boxIndex: number;
  corner: BoxCornerHandle;
  origin: BBox;
}
interface Draw {
  kind: "draw";
  startX: number;
  startY: number;
}
export type DragSession = (Resize | Draw) & {
  current: BBox;
  pointerId: number;
  pageKey: string;
  drawMode: boolean;
};

interface Page {
  imageSrc: string;
  imageWidth: number;
  imageHeight: number;
  editable: boolean;
  drawMode: boolean;
  selectedIds: readonly string[];
  nodes: readonly QuestionNode[];
}

function pageKey(page: Page) {
  return `${page.imageWidth}x${page.imageHeight}:${page.imageSrc}`;
}

function sameBbox(a: BBox | undefined, b: BBox): boolean {
  return (
    Array.isArray(a) &&
    a.length === 4 &&
    a[0] === b[0] &&
    a[1] === b[1] &&
    a[2] === b[2] &&
    a[3] === b[3]
  );
}

function point(svg: SVGSVGElement, page: Page, event: PointerEvent): [number, number] | null {
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const w = safeDimension(page.imageWidth);
  const h = safeDimension(page.imageHeight);
  return [
    Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * w,
    Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) * h,
  ];
}

export class PointerSession {
  private active: DragSession | null = null;
  private svg: SVGSVGElement | null = null;
  private fallbackWindow: Window | null = null;
  private lastMoveEvent: PointerEvent | null = null;
  private page!: Page;
  private preview!: (drag: DragSession | null) => void;
  private commit!: (drag: DragSession) => void;

  sync(
    page: Page,
    preview: (drag: DragSession | null) => void,
    commit: (drag: DragSession) => void,
  ) {
    this.page = page;
    this.preview = preview;
    this.commit = commit;
    const drag = this.active;
    if (!drag) return;
    if (
      !page.editable ||
      pageKey(page) !== drag.pageKey ||
      page.drawMode !== drag.drawMode ||
      (drag.kind === "resize" &&
        (!page.selectedIds.includes(drag.nodeId) ||
          !page.nodes.some(
            (n) => n.id === drag.nodeId && sameBbox(n.bboxes?.[drag.boxIndex], drag.origin),
          )))
    ) {
      this.cancel();
    }
  }

  start(svg: SVGSVGElement, event: PointerEvent, resize?: Resize) {
    const page = this.page;
    if (!page?.editable || this.active || event.button !== 0 || (!resize && !page.drawMode)) return;
    const pt = point(svg, page, event);
    if (!pt && !resize) return;
    const [startX, startY] = pt ?? [0, 0];
    this.active = {
      ...(resize ?? { kind: "draw", startX, startY }),
      pointerId: event.pointerId,
      pageKey: pageKey(page),
      drawMode: page.drawMode,
      current: resize?.origin ?? [startX, startY, startX, startY],
    };
    this.svg = svg;
    this.lastMoveEvent = null;
    svg.addEventListener("pointermove", this.move);
    svg.addEventListener("pointerup", this.up);
    svg.addEventListener("pointercancel", this.lost);
    svg.addEventListener("lostpointercapture", this.lost);
    svg.ownerDocument.addEventListener("keydown", this.key);
    svg.addEventListener("keydown", this.key);
    try {
      svg.setPointerCapture(event.pointerId);
    } catch {
      // Without capture, accept outside moves/releases as long as this pointer owns the drag.
      const win = svg.ownerDocument.defaultView;
      if (win) {
        this.fallbackWindow = win;
        win.addEventListener("pointermove", this.move);
        win.addEventListener("pointerup", this.up);
        win.addEventListener("pointercancel", this.lost);
      }
    }
    this.preview(this.active);
  }

  private key = (event: KeyboardEvent) => {
    if (event.key === "Escape") this.cancel();
  };
  private lost = (event: PointerEvent) => {
    if (event.pointerId === this.active?.pointerId) this.cancel();
  };
  private position(event: PointerEvent): DragSession | null {
    const drag = this.active;
    if (!drag || !this.svg || event.pointerId !== drag.pointerId) return null;
    const pt = point(this.svg, this.page, event);
    if (!pt) return drag;
    const { imageWidth: w, imageHeight: h } = this.page;
    const current =
      drag.kind === "resize"
        ? clampResizedBbox(drag.origin, drag.corner, ...pt, w, h)
        : normalizeDragBbox(drag.startX, drag.startY, ...pt, w, h);
    return { ...drag, current };
  }
  private move = (event: PointerEvent) => {
    if (event === this.lastMoveEvent) return;
    this.lastMoveEvent = event;
    const next = this.position(event);
    if (next) {
      this.active = next;
      this.preview(next);
    }
  };
  private up = (event: PointerEvent) => {
    const finished = this.position(event);
    if (!finished) return;
    this.cancel();
    if (!isValidBbox(finished.current)) return;
    const [x1, y1, x2, y2] = finished.current;
    if (finished.kind === "resize" || (x2 - x1 >= 12 && y2 - y1 >= 12)) this.commit(finished);
  };
  cancel = () => {
    const svg = this.svg;
    const drag = this.active;
    if (!drag || !svg) return;
    this.active = null;
    this.svg = null;
    this.lastMoveEvent = null;
    const win = this.fallbackWindow ?? svg.ownerDocument.defaultView;
    this.fallbackWindow = null;
    svg.removeEventListener("pointermove", this.move);
    svg.removeEventListener("pointerup", this.up);
    svg.removeEventListener("pointercancel", this.lost);
    svg.removeEventListener("lostpointercapture", this.lost);
    svg.ownerDocument.removeEventListener("keydown", this.key);
    svg.removeEventListener("keydown", this.key);
    win?.removeEventListener("pointermove", this.move);
    win?.removeEventListener("pointerup", this.up);
    win?.removeEventListener("pointercancel", this.lost);
    try {
      svg.releasePointerCapture(drag.pointerId);
    } catch {
      /* Capture may have been lost. */
    }
    this.preview(null);
  };
}

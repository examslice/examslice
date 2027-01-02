import { flattenNodes, type BBox, type QuestionNode } from "examslice";
import {
  clampResizedBbox,
  NODE_STYLE_MAP,
  normalizeDragBbox,
  type BoxCornerHandle,
} from "./internal.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const CORNERS: readonly BoxCornerHandle[] = ["nw", "ne", "sw", "se"];

export interface ExamSliceSelectDetail {
  nodeId: string;
  multi: boolean;
}

export interface ExamSliceHoverDetail {
  nodeId: string | null;
}

export interface ExamSliceUpdateBboxDetail {
  nodeId: string;
  bbox: BBox;
  boxIndex: number;
}

export interface ExamSliceAddBoxDetail {
  bbox: BBox;
}

interface ResizeSession {
  kind: "resize";
  nodeId: string;
  boxIndex: number;
  corner: BoxCornerHandle;
  origin: BBox;
  current: BBox;
}

interface DrawSession {
  kind: "draw";
  startX: number;
  startY: number;
  current: BBox;
}

type DragSession = ResizeSession | DrawSession;

const BaseHTMLElement: typeof HTMLElement =
  typeof HTMLElement !== "undefined" ? HTMLElement : (class {} as unknown as typeof HTMLElement);

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | undefined> = {},
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined) {
      el.setAttribute(k, String(v));
    }
  }
  return el;
}

/**
 * Standard, zero-framework Custom Element (`<exam-slice-canvas>`) using Shadow DOM
 * for rendering and editing ExamSlice question bounding boxes in Vanilla HTML, Svelte,
 * Angular, Solid, Astro, or any web stack.
 */
export class ExamSliceCanvasElement extends BaseHTMLElement {
  static readonly tagName = "exam-slice-canvas";

  static get observedAttributes(): string[] {
    return [
      "image-src",
      "image-width",
      "image-height",
      "alt",
      "show-sections",
      "show-figures",
      "show-labels",
      "editable",
      "draw-mode",
      "hovered-id",
    ];
  }

  private _imageSrc = "";
  private _imageWidth = 1;
  private _imageHeight = 1;
  private _nodes: readonly QuestionNode[] = [];
  private _selectedIds: readonly string[] = [];
  private _hoveredId: string | null = null;
  private _showSections = true;
  private _showFigures = true;
  private _showLabels = true;
  private _editable = false;
  private _drawMode = false;
  private _alt = "Exam page";

  private drag: DragSession | null = null;
  private readonly root: ShadowRoot;
  private readonly imgEl: HTMLImageElement;
  private readonly svgEl: SVGSVGElement;

  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        display: block;
        width: 100%;
      }
      .wrapper {
        position: relative;
        display: inline-block;
        width: 100%;
        line-height: 0;
        user-select: none;
      }
      img {
        display: block;
        width: 100%;
        height: auto;
        pointer-events: none;
      }
      svg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
      }
    `;

    const wrapper = document.createElement("div");
    wrapper.className = "wrapper";
    wrapper.setAttribute("data-examslice-canvas", "elements");

    this.imgEl = document.createElement("img");
    this.imgEl.draggable = false;
    this.imgEl.alt = this._alt;

    this.svgEl = svgEl("svg", { preserveAspectRatio: "none" });
    this.svgEl.addEventListener("pointerdown", this.handleCanvasPointerDown);
    this.svgEl.addEventListener("pointermove", this.handlePointerMove);
    this.svgEl.addEventListener("pointerup", this.handlePointerUp);
    this.svgEl.addEventListener("pointercancel", () => {
      this.drag = null;
      this.renderSvg();
    });

    wrapper.append(this.imgEl, this.svgEl);
    this.root.append(style, wrapper);
  }

  connectedCallback(): void {
    this.render();
  }

  attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null): void {
    switch (name) {
      case "image-src":
        this._imageSrc = newValue ?? "";
        break;
      case "image-width":
        this._imageWidth = Number(newValue) || 1;
        break;
      case "image-height":
        this._imageHeight = Number(newValue) || 1;
        break;
      case "alt":
        this._alt = newValue ?? "Exam page";
        break;
      case "show-sections":
        this._showSections = newValue !== "false";
        break;
      case "show-figures":
        this._showFigures = newValue !== "false";
        break;
      case "show-labels":
        this._showLabels = newValue !== "false";
        break;
      case "editable":
        this._editable = newValue !== null && newValue !== "false";
        break;
      case "draw-mode":
        this._drawMode = newValue !== null && newValue !== "false";
        break;
      case "hovered-id":
        this._hoveredId = newValue;
        break;
      default:
        break;
    }
    this.render();
  }

  get imageSrc(): string {
    return this._imageSrc;
  }
  set imageSrc(value: string) {
    this._imageSrc = value;
    this.render();
  }

  get imageWidth(): number {
    return this._imageWidth;
  }
  set imageWidth(value: number) {
    this._imageWidth = value;
    this.render();
  }

  get imageHeight(): number {
    return this._imageHeight;
  }
  set imageHeight(value: number) {
    this._imageHeight = value;
    this.render();
  }

  get nodes(): readonly QuestionNode[] {
    return this._nodes;
  }
  set nodes(value: readonly QuestionNode[]) {
    this._nodes = Array.isArray(value) ? value : [];
    this.renderSvg();
  }

  get selectedIds(): readonly string[] {
    return this._selectedIds;
  }
  set selectedIds(value: readonly string[]) {
    this._selectedIds = Array.isArray(value) ? value : [];
    this.renderSvg();
  }

  get hoveredId(): string | null {
    return this._hoveredId;
  }
  set hoveredId(value: string | null) {
    this._hoveredId = value;
    this.renderSvg();
  }

  get showSections(): boolean {
    return this._showSections;
  }
  set showSections(value: boolean) {
    this._showSections = value;
    this.renderSvg();
  }

  get showFigures(): boolean {
    return this._showFigures;
  }
  set showFigures(value: boolean) {
    this._showFigures = value;
    this.renderSvg();
  }

  get showLabels(): boolean {
    return this._showLabels;
  }
  set showLabels(value: boolean) {
    this._showLabels = value;
    this.renderSvg();
  }

  get editable(): boolean {
    return this._editable;
  }
  set editable(value: boolean) {
    this._editable = value;
    this.renderSvg();
  }

  get drawMode(): boolean {
    return this._drawMode;
  }
  set drawMode(value: boolean) {
    this._drawMode = value;
    this.renderSvg();
  }

  get alt(): string {
    return this._alt;
  }
  set alt(value: string) {
    this._alt = value;
    this.imgEl.alt = value;
  }

  private safeWidth(): number {
    return Math.max(1, this._imageWidth);
  }

  private safeHeight(): number {
    return Math.max(1, this._imageHeight);
  }

  private clientToImagePoint(clientX: number, clientY: number): [number, number] | null {
    const rect = this.svgEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = ((clientX - rect.left) / rect.width) * this.safeWidth();
    const y = ((clientY - rect.top) / rect.height) * this.safeHeight();
    return [x, y];
  }

  private emit<T>(name: string, detail: T): void {
    this.dispatchEvent(
      new CustomEvent<T>(name, {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  private readonly handleCanvasPointerDown = (event: PointerEvent): void => {
    if (!this._editable || !this._drawMode || event.button !== 0) return;
    const pt = this.clientToImagePoint(event.clientX, event.clientY);
    if (!pt) return;
    this.svgEl.setPointerCapture?.(event.pointerId);
    this.drag = {
      kind: "draw",
      startX: pt[0],
      startY: pt[1],
      current: [pt[0], pt[1], pt[0], pt[1]],
    };
    this.renderSvg();
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (!this.drag) return;
    const pt = this.clientToImagePoint(event.clientX, event.clientY);
    if (!pt) return;

    if (this.drag.kind === "resize") {
      this.drag = {
        ...this.drag,
        current: clampResizedBbox(
          this.drag.origin,
          this.drag.corner,
          pt[0],
          pt[1],
          this.safeWidth(),
          this.safeHeight(),
        ),
      };
    } else {
      this.drag = {
        ...this.drag,
        current: normalizeDragBbox(
          this.drag.startX,
          this.drag.startY,
          pt[0],
          pt[1],
          this.safeWidth(),
          this.safeHeight(),
        ),
      };
    }
    this.renderSvg();
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (!this.drag) return;
    this.svgEl.releasePointerCapture?.(event.pointerId);
    const finished = this.drag;
    this.drag = null;
    this.renderSvg();

    if (finished.kind === "resize") {
      this.emit<ExamSliceUpdateBboxDetail>("examslice-update-bbox", {
        nodeId: finished.nodeId,
        bbox: finished.current,
        boxIndex: finished.boxIndex,
      });
    } else {
      const [x1, y1, x2, y2] = finished.current;
      if (x2 - x1 >= 12 && y2 - y1 >= 12) {
        this.emit<ExamSliceAddBoxDetail>("examslice-add-box", { bbox: finished.current });
      }
    }
  };

  private render(): void {
    if (this.imgEl.getAttribute("src") !== this._imageSrc) {
      this.imgEl.src = this._imageSrc;
    }
    this.imgEl.alt = this._alt;
    this.renderSvg();
  }

  private renderSvg(): void {
    const width = this.safeWidth();
    const height = this.safeHeight();
    const strokeUnit = Math.max(1.5, width / 520);
    const fontSize = Math.max(11, Math.round(width / 64));
    const handleRadius = Math.max(5, width / 150);

    this.svgEl.setAttribute("viewBox", `0 0 ${width} ${height}`);
    this.svgEl.style.cursor = this._editable && this._drawMode ? "crosshair" : "default";
    this.svgEl.style.touchAction = this._editable ? "none" : "auto";
    this.svgEl.replaceChildren();

    const selectedSet = new Set(this._selectedIds);
    const flatNodes = flattenNodes(this._nodes).filter((node) =>
      this._showSections ? true : node.nodeType !== "section",
    );

    for (const node of flatNodes) {
      const palette = NODE_STYLE_MAP[node.nodeType] ?? NODE_STYLE_MAP.question;
      const isSelected = selectedSet.has(node.id);
      const isHovered = this._hoveredId === node.id;

      const nodeGroup = svgEl("g", {
        "data-node-id": node.id,
        "data-node-type": node.nodeType,
      });

      node.bboxes.forEach((rawBox, boxIndex) => {
        const isResizingThis =
          this.drag?.kind === "resize" &&
          this.drag.nodeId === node.id &&
          this.drag.boxIndex === boxIndex;
        const box = isResizingThis && this.drag ? this.drag.current : rawBox;
        const [x1, y1, x2, y2] = box;
        const w = Math.max(1, x2 - x1);
        const h = Math.max(1, y2 - y1);
        const labelText =
          node.bboxes.length > 1
            ? `${node.label} [${boxIndex + 1}/${node.bboxes.length}]`
            : node.label;
        const badgeHeight = fontSize * 1.45;
        const badgeWidth = Math.max(fontSize * 2.8, labelText.length * fontSize * 0.72 + fontSize);
        const badgeY = Math.max(0, y1 - badgeHeight);

        const boxGroup = svgEl("g");
        const rect = svgEl("rect", {
          x: x1,
          y: y1,
          width: w,
          height: h,
          fill: palette.fill,
          "fill-opacity": isSelected ? 0.24 : isHovered ? 0.18 : 0.1,
          stroke: palette.stroke,
          "stroke-width": isSelected ? strokeUnit * 1.8 : strokeUnit,
          "stroke-dasharray":
            node.nodeType === "section" ? `${strokeUnit * 4} ${strokeUnit * 2}` : undefined,
        });
        rect.style.cursor = this._editable && this._drawMode ? "crosshair" : "pointer";
        rect.addEventListener("click", (event: MouseEvent) => {
          if (this._editable && this._drawMode) return;
          event.stopPropagation();
          this.emit<ExamSliceSelectDetail>("examslice-select", {
            nodeId: node.id,
            multi: event.shiftKey || event.metaKey || event.ctrlKey,
          });
        });
        rect.addEventListener("pointerenter", () => {
          this.emit<ExamSliceHoverDetail>("examslice-hover", { nodeId: node.id });
        });
        rect.addEventListener("pointerleave", () => {
          this.emit<ExamSliceHoverDetail>("examslice-hover", { nodeId: null });
        });
        boxGroup.append(rect);

        if (this._showLabels && labelText) {
          const labelGroup = svgEl("g");
          labelGroup.style.pointerEvents = "none";
          const bg = svgEl("rect", {
            x: x1,
            y: badgeY,
            width: badgeWidth,
            height: badgeHeight,
            rx: strokeUnit * 1.5,
            fill: palette.badge,
          });
          const text = svgEl("text", {
            x: x1 + fontSize * 0.45,
            y: badgeY + badgeHeight * 0.74,
            fill: "#ffffff",
            "font-size": fontSize,
            "font-weight": 600,
            "font-family": "system-ui, -apple-system, sans-serif",
          });
          text.textContent = labelText;
          labelGroup.append(bg, text);
          boxGroup.append(labelGroup);
        }

        if (this._editable && isSelected) {
          for (const corner of CORNERS) {
            const cx = corner === "nw" || corner === "sw" ? x1 : x2;
            const cy = corner === "nw" || corner === "ne" ? y1 : y2;
            const cursor = corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize";
            const handle = svgEl("circle", {
              "data-handle": `${node.id}-${boxIndex}-${corner}`,
              cx,
              cy,
              r: handleRadius,
              fill: "#ffffff",
              stroke: palette.stroke,
              "stroke-width": strokeUnit * 1.2,
            });
            handle.style.cursor = cursor;
            handle.addEventListener("pointerdown", (event: PointerEvent) => {
              event.stopPropagation();
              this.svgEl.setPointerCapture?.(event.pointerId);
              this.drag = {
                kind: "resize",
                nodeId: node.id,
                boxIndex,
                corner,
                origin: box,
                current: box,
              };
            });
            boxGroup.append(handle);
          }
        }

        nodeGroup.append(boxGroup);
      });

      if (this._showFigures) {
        node.figureBboxes.forEach((figBox, figIndex) => {
          const figRect = svgEl("rect", {
            "data-figure-box": `${node.id}-${figIndex}`,
            x: figBox[0],
            y: figBox[1],
            width: Math.max(1, figBox[2] - figBox[0]),
            height: Math.max(1, figBox[3] - figBox[1]),
            fill: NODE_STYLE_MAP.figure.fill,
            stroke: NODE_STYLE_MAP.figure.stroke,
            "stroke-width": strokeUnit,
            "stroke-dasharray": `${strokeUnit * 3} ${strokeUnit * 2}`,
          });
          figRect.style.pointerEvents = "none";
          nodeGroup.append(figRect);
        });
      }

      this.svgEl.append(nodeGroup);
    }

    if (this.drag?.kind === "draw") {
      const preview = svgEl("rect", {
        "data-draw-preview": "true",
        x: this.drag.current[0],
        y: this.drag.current[1],
        width: Math.max(1, this.drag.current[2] - this.drag.current[0]),
        height: Math.max(1, this.drag.current[3] - this.drag.current[1]),
        fill: "rgba(37, 99, 235, 0.14)",
        stroke: "#2563eb",
        "stroke-width": strokeUnit * 1.5,
        "stroke-dasharray": `${strokeUnit * 4} ${strokeUnit * 2}`,
      });
      preview.style.pointerEvents = "none";
      this.svgEl.append(preview);
    }
  }
}

/**
 * Safely defines `<exam-slice-canvas>` in the browser's `customElements` registry.
 * Idempotent and SSR-safe (no-op when `customElements` is unavailable).
 */
export function defineExamSliceElements(tagName = ExamSliceCanvasElement.tagName): void {
  if (typeof customElements === "undefined") return;
  if (!customElements.get(tagName)) {
    customElements.define(tagName, ExamSliceCanvasElement);
  }
}

import type { BBox, QuestionNode } from "examslice";
import { type DragSession, overlayNodes, PointerSession } from "./drag.js";
import { type BoxCornerHandle, NODE_STYLE_MAP, safeDimension } from "./internal.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const CORNERS: readonly BoxCornerHandle[] = ["nw", "ne", "sw", "se"];

const UPGRADEABLE_PROPS = new Set<string>([
  "imageSrc",
  "src",
  "alt",
  "nodes",
  "imageWidth",
  "imageHeight",
  "selectedIds",
  "hoveredId",
  "editable",
  "drawMode",
  "showSections",
  "showFigures",
  "showLabels",
]);

const ATTR_TO_PROPS: Record<string, readonly string[]> = {
  src: ["src", "imageSrc"],
  "image-src": ["src", "imageSrc"],
  "image-width": ["imageWidth"],
  "image-height": ["imageHeight"],
  alt: ["alt"],
  "show-sections": ["showSections"],
  "show-figures": ["showFigures"],
  "show-labels": ["showLabels"],
  editable: ["editable"],
  "draw-mode": ["drawMode"],
  "hovered-id": ["hoveredId"],
};

function parseDimensionAttr(value: string | null): number {
  if (value === null || value.trim() === "") return 1;
  return safeDimension(Number(value));
}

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

// Reuse children by key and avoid moving an unchanged hit target during hover.
function layer(parent: SVGElement) {
  const old = new Map<string, Element[]>();
  for (const child of Array.from(parent.children)) {
    const key = child.getAttribute("data-key") ?? "";
    const bucket = old.get(key);
    if (bucket) bucket.push(child);
    else old.set(key, [child]);
  }
  let index = 0;
  return {
    patch<K extends keyof SVGElementTagNameMap>(
      tag: K,
      key: string,
      attrs: Record<string, string | number | undefined>,
      init?: (el: SVGElementTagNameMap[K]) => void,
    ) {
      const bucket = old.get(key);
      const existing = bucket?.shift();
      if (bucket && bucket.length === 0) old.delete(key);
      const el =
        (existing as SVGElementTagNameMap[K] | undefined) ?? svgEl(tag, { "data-key": key });
      if (!existing) init?.(el);
      for (const [name, value] of Object.entries(attrs)) {
        if (value === undefined) el.removeAttribute(name);
        else if (el.getAttribute(name) !== String(value)) el.setAttribute(name, String(value));
      }
      const at = parent.children.item(index++);
      if (at !== el) parent.insertBefore(el, at);
      return el;
    },
    finish() {
      for (const bucket of old.values()) {
        for (const child of bucket) child.remove();
      }
    },
  };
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
      "src",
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

  private readonly session = new PointerSession();
  private drag: DragSession | null = null;
  private readonly _pendingUpgrade = new Map<string, unknown>();
  private readonly _initialAttrs = new Map<string, string | null>();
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
    this.svgEl.addEventListener("pointerdown", (event) => this.session.start(this.svgEl, event));
    wrapper.append(this.imgEl, this.svgEl);
    this.root.append(style, wrapper);

    for (const attr of ExamSliceCanvasElement.observedAttributes) {
      if (this.hasAttribute(attr)) {
        this._initialAttrs.set(attr, this.getAttribute(attr));
      }
    }
    this._capturePreUpgradeProperties();
  }

  private _applyInternalProperty(prop: string, value: unknown) {
    switch (prop) {
      case "src":
      case "imageSrc":
        this._imageSrc = value == null ? "" : String(value);
        break;
      case "imageWidth":
        this._imageWidth = safeDimension(Number(value));
        break;
      case "imageHeight":
        this._imageHeight = safeDimension(Number(value));
        break;
      case "alt":
        this._alt = value == null ? "Exam page" : String(value);
        break;
      case "nodes":
        this._nodes = Array.isArray(value) ? value : [];
        break;
      case "selectedIds":
        this._selectedIds = Array.isArray(value) ? value : [];
        break;
      case "hoveredId":
        this._hoveredId = value == null ? null : String(value);
        break;
      case "editable":
        this._editable = Boolean(value);
        break;
      case "drawMode":
        this._drawMode = Boolean(value);
        break;
      case "showSections":
        this._showSections = Boolean(value);
        break;
      case "showFigures":
        this._showFigures = Boolean(value);
        break;
      case "showLabels":
        this._showLabels = Boolean(value);
        break;
      default:
        break;
    }
  }

  private _capturePreUpgradeProperties() {
    for (const prop of Object.getOwnPropertyNames(this)) {
      if (!UPGRADEABLE_PROPS.has(prop)) continue;
      const value = Reflect.get(this, prop);
      Reflect.deleteProperty(this, prop);
      this._pendingUpgrade.delete(prop);
      this._pendingUpgrade.set(prop, value);
      this._applyInternalProperty(prop, value);
    }
  }

  connectedCallback(): void {
    this._capturePreUpgradeProperties();
    const pending = Array.from(this._pendingUpgrade.entries());
    this._pendingUpgrade.clear();
    this._initialAttrs.clear();
    for (const [prop, value] of pending) {
      Reflect.set(this, prop, value);
    }
    this.render();
  }
  disconnectedCallback() {
    this.session.cancel();
  }

  private reflect(name: string, value: string | null | undefined) {
    const normalized = value == null ? null : String(value);
    if (this.getAttribute(name) === normalized) return;
    if (normalized === null) this.removeAttribute(name);
    else this.setAttribute(name, normalized);
  }

  get src() {
    return this._imageSrc;
  }
  set src(value: string) {
    this.imageSrc = value;
  }

  private reflectSource() {
    const value = this._imageSrc || null;
    this.reflect("src", value);
    this.reflect("image-src", value);
  }

  attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null): void {
    if (_oldValue === newValue) return;
    if (
      _oldValue === null &&
      this._initialAttrs.has(name) &&
      this._initialAttrs.get(name) === newValue
    ) {
      this._initialAttrs.delete(name);
    } else {
      for (const prop of ATTR_TO_PROPS[name] ?? []) {
        this._pendingUpgrade.delete(prop);
        if (Object.hasOwn(this, prop)) Reflect.deleteProperty(this, prop);
      }
    }
    switch (name) {
      case "src":
      case "image-src":
        this._imageSrc = newValue ?? "";
        this.reflectSource();
        break;
      case "image-width":
        this._imageWidth = parseDimensionAttr(newValue);
        if (newValue !== null) this.reflect("image-width", String(this._imageWidth));
        break;
      case "image-height":
        this._imageHeight = parseDimensionAttr(newValue);
        if (newValue !== null) this.reflect("image-height", String(this._imageHeight));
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
    this._pendingUpgrade.delete("src");
    this._pendingUpgrade.delete("imageSrc");
    const normalized = value == null ? "" : String(value);
    const prev = this._imageSrc;
    this._imageSrc = normalized;
    this.reflectSource();
    if (prev !== normalized || !normalized) this.render();
  }
  get imageWidth(): number {
    return this._imageWidth;
  }
  set imageWidth(value: number) {
    this._pendingUpgrade.delete("imageWidth");
    const safe = safeDimension(Number(value));
    const prev = this._imageWidth;
    this._imageWidth = safe;
    const attrStr = String(safe);
    if (this.getAttribute("image-width") !== attrStr) {
      this.reflect("image-width", attrStr);
    } else if (prev !== safe) {
      this.renderSvg();
    }
  }
  get imageHeight(): number {
    return this._imageHeight;
  }
  set imageHeight(value: number) {
    this._pendingUpgrade.delete("imageHeight");
    const safe = safeDimension(Number(value));
    const prev = this._imageHeight;
    this._imageHeight = safe;
    const attrStr = String(safe);
    if (this.getAttribute("image-height") !== attrStr) {
      this.reflect("image-height", attrStr);
    } else if (prev !== safe) {
      this.renderSvg();
    }
  }
  get nodes(): readonly QuestionNode[] {
    return this._nodes;
  }
  set nodes(value: readonly QuestionNode[]) {
    this._pendingUpgrade.delete("nodes");
    if (this._nodes === value) return;
    this._nodes = Array.isArray(value) ? value : [];
    this.renderSvg();
  }
  get selectedIds(): readonly string[] {
    return this._selectedIds;
  }
  set selectedIds(value: readonly string[]) {
    this._pendingUpgrade.delete("selectedIds");
    if (this._selectedIds === value) return;
    this._selectedIds = Array.isArray(value) ? value : [];
    this.renderSvg();
  }
  get hoveredId(): string | null {
    return this._hoveredId;
  }
  set hoveredId(value: string | null) {
    this._pendingUpgrade.delete("hoveredId");
    const normalized = value == null ? null : String(value);
    const prev = this._hoveredId;
    this._hoveredId = normalized;
    if (this.getAttribute("hovered-id") !== normalized) {
      this.reflect("hovered-id", normalized);
    } else if (prev !== normalized) {
      this.renderSvg();
    }
  }
  get showSections(): boolean {
    return this._showSections;
  }
  set showSections(value: boolean) {
    this._pendingUpgrade.delete("showSections");
    this.reflect("show-sections", value ? "" : "false");
  }
  get showFigures(): boolean {
    return this._showFigures;
  }
  set showFigures(value: boolean) {
    this._pendingUpgrade.delete("showFigures");
    this.reflect("show-figures", value ? "" : "false");
  }
  get showLabels(): boolean {
    return this._showLabels;
  }
  set showLabels(value: boolean) {
    this._pendingUpgrade.delete("showLabels");
    this.reflect("show-labels", value ? "" : "false");
  }
  get editable(): boolean {
    return this._editable;
  }
  set editable(value: boolean) {
    this._pendingUpgrade.delete("editable");
    this.reflect("editable", value ? "" : null);
  }
  get drawMode(): boolean {
    return this._drawMode;
  }
  set drawMode(value: boolean) {
    this._pendingUpgrade.delete("drawMode");
    this.reflect("draw-mode", value ? "" : null);
  }
  get alt(): string {
    return this._alt;
  }
  set alt(value: string) {
    this._pendingUpgrade.delete("alt");
    const normalized = value == null ? null : String(value);
    const nextAlt = normalized ?? "Exam page";
    const prev = this._alt;
    this._alt = nextAlt;
    if (this.getAttribute("alt") !== normalized) {
      this.reflect("alt", normalized);
    } else if (prev !== nextAlt) {
      this.render();
    }
  }
  private safeWidth(): number {
    return safeDimension(this._imageWidth);
  }

  private safeHeight(): number {
    return safeDimension(this._imageHeight);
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

  private render(): void {
    if (!this._imageSrc) this.imgEl.removeAttribute("src");
    else if (this.imgEl.getAttribute("src") !== this._imageSrc) {
      this.imgEl.src = this._imageSrc;
    }
    if (this.imgEl.alt !== this._alt) this.imgEl.alt = this._alt;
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

    const selectedSet = new Set(this._selectedIds);
    const flatNodes = overlayNodes(this._nodes, this._showSections);

    this.session.sync(
      {
        imageSrc: this._imageSrc,
        imageWidth: width,
        imageHeight: height,
        editable: this._editable,
        drawMode: this._drawMode,
        selectedIds: this._selectedIds,
        nodes: flatNodes,
      },
      (next) => {
        this.drag = next;
        this.renderSvg();
      },
      (finished) => {
        if (finished.kind === "resize")
          this.emit<ExamSliceUpdateBboxDetail>("examslice-update-bbox", {
            nodeId: finished.nodeId,
            bbox: finished.current,
            boxIndex: finished.boxIndex,
          });
        else this.emit<ExamSliceAddBoxDetail>("examslice-add-box", { bbox: finished.current });
      },
    );
    const root = layer(this.svgEl);
    const shapes = layer(root.patch("g", "shapes", { "data-layer": "shapes" }));
    const draft = layer(root.patch("g", "draft", { "data-layer": "draft" }));
    const handles = layer(root.patch("g", "handles", { "data-layer": "handles" }));
    for (const node of flatNodes) {
      const palette = NODE_STYLE_MAP[node.nodeType] ?? NODE_STYLE_MAP.question;
      const isSelected = selectedSet.has(node.id);
      const isHovered = this._hoveredId === node.id;

      const id = node.id;
      const select = (event: KeyboardEvent | MouseEvent) => {
        event.stopPropagation();
        this.emit<ExamSliceSelectDetail>("examslice-select", {
          nodeId: id,
          multi: event.shiftKey || event.metaKey || event.ctrlKey,
        });
      };
      const nodeGroup = layer(
        shapes.patch(
          "g",
          id,
          {
            role: "button",
            tabindex: 0,
            "aria-pressed": String(isSelected),
            "aria-label": node.label || id,
            "data-node-id": node.id,
            "data-node-type": node.nodeType,
          },
          (group) =>
            group.addEventListener("keydown", (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                select(event);
              }
            }),
        ),
      );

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

        const boxGroup = layer(nodeGroup.patch("g", `box-${boxIndex}`, {}));
        boxGroup.patch(
          "rect",
          "hit",
          {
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
            cursor: this._editable && this._drawMode ? "crosshair" : "pointer",
          },
          (rect) => {
            rect.addEventListener("click", (event) => {
              if (!this._editable || !this._drawMode) select(event);
            });
            rect.addEventListener("pointerenter", () =>
              this.emit<ExamSliceHoverDetail>("examslice-hover", { nodeId: id }),
            );
            rect.addEventListener("pointerleave", () =>
              this.emit<ExamSliceHoverDetail>("examslice-hover", { nodeId: null }),
            );
          },
        );

        if (this._showLabels && labelText) {
          const labelGroup = layer(boxGroup.patch("g", "label", { "pointer-events": "none" }));
          labelGroup.patch("rect", "badge", {
            x: x1,
            y: badgeY,
            width: badgeWidth,
            height: badgeHeight,
            rx: strokeUnit * 1.5,
            fill: palette.badge,
          });
          const text = labelGroup.patch("text", "text", {
            x: x1 + fontSize * 0.45,
            y: badgeY + badgeHeight * 0.74,
            fill: "#ffffff",
            "font-size": fontSize,
            "font-weight": 600,
            "font-family": "system-ui, -apple-system, sans-serif",
          });
          if (text.textContent !== labelText) text.textContent = labelText;
          labelGroup.finish();
        }

        if (this._editable && isSelected) {
          for (const corner of CORNERS) {
            const cx = corner === "nw" || corner === "sw" ? x1 : x2;
            const cy = corner === "nw" || corner === "ne" ? y1 : y2;
            const cursor = corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize";
            const handle = handles.patch("circle", `${id}-${boxIndex}-${corner}`, {
              cursor,
              "data-handle": `${node.id}-${boxIndex}-${corner}`,
              cx,
              cy,
              r: handleRadius,
              fill: "#ffffff",
              stroke: palette.stroke,
              "stroke-width": strokeUnit * 1.2,
            });
            handle.onpointerdown = (event) => {
              event.stopPropagation();
              this.session.start(this.svgEl, event, {
                kind: "resize",
                nodeId: id,
                boxIndex,
                corner,
                origin: rawBox,
              });
            };
          }
        }
        boxGroup.finish();
      });

      if (this._showFigures) {
        node.figureBboxes.forEach((figBox, figIndex) => {
          nodeGroup.patch("rect", `fig-${figIndex}`, {
            "pointer-events": "none",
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
        });
      }

      nodeGroup.finish();
    }

    if (this.drag?.kind === "draw") {
      draft.patch("rect", "preview", {
        "pointer-events": "none",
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
    }
    shapes.finish();
    draft.finish();
    handles.finish();
    root.finish();
  }
}

/**
 * Safely defines `<exam-slice-canvas>` in the browser's `customElements` registry.
 * Idempotent and SSR-safe (no-op when `customElements` is unavailable).
 */
export function defineExamSliceElements(tagName = ExamSliceCanvasElement.tagName): void {
  if (typeof customElements === "undefined") return;
  if (!customElements.get(tagName)) {
    customElements.define(
      tagName,
      tagName === ExamSliceCanvasElement.tagName
        ? ExamSliceCanvasElement
        : class extends ExamSliceCanvasElement {},
    );
  }
}

import { flattenNodes, type BBox, type QuestionNode } from "examslice";
import {
  computed,
  defineComponent,
  h,
  ref,
  shallowRef,
  type PropType,
  type VNode,
} from "vue";
import {
  clampResizedBbox,
  NODE_STYLE_MAP,
  normalizeDragBbox,
  type BoxCornerHandle,
  type ExamSliceSelectionEvent,
} from "./internal.js";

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

const CORNERS: readonly BoxCornerHandle[] = ["nw", "ne", "sw", "se"];

/**
 * Lightweight, zero-CSS-dependency Vue 3 interactive SVG overlay component
 * for displaying and editing ExamSlice question bounding boxes over an exam scan.
 */
export const ExamSliceCanvas = defineComponent({
  name: "ExamSliceCanvas",
  props: {
    imageSrc: { type: String, required: true },
    imageWidth: { type: Number, required: true },
    imageHeight: { type: Number, required: true },
    nodes: { type: Array as PropType<readonly QuestionNode[]>, required: true },
    selectedIds: { type: Array as PropType<readonly string[]>, default: () => [] },
    hoveredId: { type: String as PropType<string | null>, default: null },
    showSections: { type: Boolean, default: true },
    showFigures: { type: Boolean, default: true },
    showLabels: { type: Boolean, default: true },
    editable: { type: Boolean, default: false },
    drawMode: { type: Boolean, default: false },
    alt: { type: String, default: "Exam page" },
  },
  emits: {
    select: (_nodeId: string, _event: ExamSliceSelectionEvent) => true,
    hover: (_nodeId: string | null) => true,
    "update:bbox": (_nodeId: string, _bbox: BBox, _boxIndex: number) => true,
    "add-box": (_bbox: BBox) => true,
  },
  setup(props, { emit }) {
    const svgRef = ref<SVGSVGElement | null>(null);
    const drag = shallowRef<DragSession | null>(null);

    const selectedSet = computed(() => new Set(props.selectedIds));
    const flatNodes = computed(() =>
      flattenNodes(props.nodes).filter((node) =>
        props.showSections ? true : node.nodeType !== "section",
      ),
    );
    const safeWidth = computed(() => Math.max(1, props.imageWidth));
    const safeHeight = computed(() => Math.max(1, props.imageHeight));

    const clientToImagePoint = (clientX: number, clientY: number): [number, number] | null => {
      const svg = svgRef.value;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const x = ((clientX - rect.left) / rect.width) * safeWidth.value;
      const y = ((clientY - rect.top) / rect.height) * safeHeight.value;
      return [x, y];
    };

    const onCanvasPointerDown = (event: PointerEvent) => {
      if (!props.editable || !props.drawMode || event.button !== 0) return;
      const pt = clientToImagePoint(event.clientX, event.clientY);
      if (!pt) return;
      svgRef.value?.setPointerCapture?.(event.pointerId);
      drag.value = {
        kind: "draw",
        startX: pt[0],
        startY: pt[1],
        current: [pt[0], pt[1], pt[0], pt[1]],
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      const active = drag.value;
      if (!active) return;
      const pt = clientToImagePoint(event.clientX, event.clientY);
      if (!pt) return;

      if (active.kind === "resize") {
        drag.value = {
          ...active,
          current: clampResizedBbox(
            active.origin,
            active.corner,
            pt[0],
            pt[1],
            safeWidth.value,
            safeHeight.value,
          ),
        };
      } else {
        drag.value = {
          ...active,
          current: normalizeDragBbox(
            active.startX,
            active.startY,
            pt[0],
            pt[1],
            safeWidth.value,
            safeHeight.value,
          ),
        };
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const finished = drag.value;
      if (!finished) return;
      svgRef.value?.releasePointerCapture?.(event.pointerId);
      drag.value = null;

      if (finished.kind === "resize") {
        emit("update:bbox", finished.nodeId, finished.current, finished.boxIndex);
      } else {
        const [x1, y1, x2, y2] = finished.current;
        if (x2 - x1 >= 12 && y2 - y1 >= 12) {
          emit("add-box", finished.current);
        }
      }
    };

    return () => {
      const width = safeWidth.value;
      const height = safeHeight.value;
      const strokeUnit = Math.max(1.5, width / 520);
      const fontSize = Math.max(11, Math.round(width / 64));
      const handleRadius = Math.max(5, width / 150);
      const activeDrag = drag.value;

      const svgChildren: VNode[] = flatNodes.value.map((node) => {
        const palette = NODE_STYLE_MAP[node.nodeType] ?? NODE_STYLE_MAP.question;
        const isSelected = selectedSet.value.has(node.id);
        const isHovered = props.hoveredId === node.id;

        const boxGroups: VNode[] = node.bboxes.map((rawBox, boxIndex) => {
          const isResizingThis =
            activeDrag?.kind === "resize" &&
            activeDrag.nodeId === node.id &&
            activeDrag.boxIndex === boxIndex;
          const box = isResizingThis ? activeDrag.current : rawBox;
          const [x1, y1, x2, y2] = box;
          const w = Math.max(1, x2 - x1);
          const hBox = Math.max(1, y2 - y1);
          const labelText =
            node.bboxes.length > 1
              ? `${node.label} [${boxIndex + 1}/${node.bboxes.length}]`
              : node.label;
          const badgeHeight = fontSize * 1.45;
          const badgeWidth = Math.max(
            fontSize * 2.8,
            labelText.length * fontSize * 0.72 + fontSize,
          );
          const badgeY = Math.max(0, y1 - badgeHeight);

          const groupItems: VNode[] = [
            h("rect", {
              x: x1,
              y: y1,
              width: w,
              height: hBox,
              fill: palette.fill,
              "fill-opacity": isSelected ? 0.24 : isHovered ? 0.18 : 0.1,
              stroke: palette.stroke,
              "stroke-width": isSelected ? strokeUnit * 1.8 : strokeUnit,
              "stroke-dasharray":
                node.nodeType === "section" ? `${strokeUnit * 4} ${strokeUnit * 2}` : undefined,
              style: { cursor: props.editable && props.drawMode ? "crosshair" : "pointer" },
              onClick: (event: MouseEvent) => {
                if (props.editable && props.drawMode) return;
                event.stopPropagation();
                emit("select", node.id, {
                  multi: event.shiftKey || event.metaKey || event.ctrlKey,
                });
              },
              onPointerenter: () => emit("hover", node.id),
              onPointerleave: () => emit("hover", null),
            }),
          ];

          if (props.showLabels && labelText) {
            groupItems.push(
              h("g", { style: { pointerEvents: "none" } }, [
                h("rect", {
                  x: x1,
                  y: badgeY,
                  width: badgeWidth,
                  height: badgeHeight,
                  rx: strokeUnit * 1.5,
                  fill: palette.badge,
                }),
                h(
                  "text",
                  {
                    x: x1 + fontSize * 0.45,
                    y: badgeY + badgeHeight * 0.74,
                    fill: "#ffffff",
                    "font-size": fontSize,
                    "font-weight": 600,
                    "font-family": "system-ui, -apple-system, sans-serif",
                  },
                  labelText,
                ),
              ]),
            );
          }

          if (props.editable && isSelected) {
            for (const corner of CORNERS) {
              const cx = corner === "nw" || corner === "sw" ? x1 : x2;
              const cy = corner === "nw" || corner === "ne" ? y1 : y2;
              const cursor = corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize";
              groupItems.push(
                h("circle", {
                  key: corner,
                  "data-handle": `${node.id}-${boxIndex}-${corner}`,
                  cx,
                  cy,
                  r: handleRadius,
                  fill: "#ffffff",
                  stroke: palette.stroke,
                  "stroke-width": strokeUnit * 1.2,
                  style: { cursor },
                  onPointerdown: (event: PointerEvent) => {
                    event.stopPropagation();
                    svgRef.value?.setPointerCapture?.(event.pointerId);
                    drag.value = {
                      kind: "resize",
                      nodeId: node.id,
                      boxIndex,
                      corner,
                      origin: box,
                      current: box,
                    };
                  },
                }),
              );
            }
          }

          return h("g", { key: `${node.id}-${boxIndex}` }, groupItems);
        });

        const figureRects: VNode[] = props.showFigures
          ? node.figureBboxes.map((figBox, figIndex) =>
              h("rect", {
                key: `${node.id}-fig-${figIndex}`,
                "data-figure-box": `${node.id}-${figIndex}`,
                x: figBox[0],
                y: figBox[1],
                width: Math.max(1, figBox[2] - figBox[0]),
                height: Math.max(1, figBox[3] - figBox[1]),
                fill: NODE_STYLE_MAP.figure.fill,
                stroke: NODE_STYLE_MAP.figure.stroke,
                "stroke-width": strokeUnit,
                "stroke-dasharray": `${strokeUnit * 3} ${strokeUnit * 2}`,
                style: { pointerEvents: "none" },
              }),
            )
          : [];

        return h(
          "g",
          { key: node.id, "data-node-id": node.id, "data-node-type": node.nodeType },
          [...boxGroups, ...figureRects],
        );
      });

      if (activeDrag?.kind === "draw") {
        svgChildren.push(
          h("rect", {
            "data-draw-preview": "true",
            x: activeDrag.current[0],
            y: activeDrag.current[1],
            width: Math.max(1, activeDrag.current[2] - activeDrag.current[0]),
            height: Math.max(1, activeDrag.current[3] - activeDrag.current[1]),
            fill: "rgba(37, 99, 235, 0.14)",
            stroke: "#2563eb",
            "stroke-width": strokeUnit * 1.5,
            "stroke-dasharray": `${strokeUnit * 4} ${strokeUnit * 2}`,
            style: { pointerEvents: "none" },
          }),
        );
      }

      return h(
        "div",
        {
          "data-examslice-canvas": "vue",
          style: {
            position: "relative",
            display: "inline-block",
            width: "100%",
            lineHeight: 0,
            userSelect: "none",
          },
        },
        [
          h("img", {
            src: props.imageSrc,
            alt: props.alt,
            draggable: false,
            style: {
              display: "block",
              width: "100%",
              height: "auto",
              pointerEvents: "none",
            },
          }),
          h(
            "svg",
            {
              ref: svgRef,
              viewBox: `0 0 ${width} ${height}`,
              preserveAspectRatio: "none",
              onPointerdown: onCanvasPointerDown,
              onPointermove: onPointerMove,
              onPointerup: onPointerUp,
              onPointercancel: () => {
                drag.value = null;
              },
              style: {
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                cursor: props.editable && props.drawMode ? "crosshair" : "default",
                touchAction: props.editable ? "none" : "auto",
              },
            },
            svgChildren,
          ),
        ],
      );
    };
  },
});

import type { BBox, QuestionNode } from "examslice";
import {
  computed,
  defineComponent,
  h,
  onBeforeUnmount,
  type PropType,
  ref,
  shallowRef,
  type VNode,
  watchSyncEffect,
} from "vue";
import { type DragSession, overlayNodes, PointerSession } from "./drag.js";
import {
  type BoxCornerHandle,
  type ExamSliceSelectionEvent,
  NODE_STYLE_MAP,
  safeDimension,
} from "./internal.js";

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
    const flatNodes = computed(() => overlayNodes(props.nodes, props.showSections));
    const safeWidth = computed(() => safeDimension(props.imageWidth));
    const safeHeight = computed(() => safeDimension(props.imageHeight));

    const session = new PointerSession();
    watchSyncEffect(() => {
      const selectedIds = [...props.selectedIds];
      session.sync(
        {
          ...props,
          imageWidth: safeWidth.value,
          imageHeight: safeHeight.value,
          selectedIds,
          nodes: flatNodes.value,
        },
        (next) => {
          drag.value = next;
        },
        (finished) => {
          if (finished.kind === "resize")
            emit("update:bbox", finished.nodeId, finished.current, finished.boxIndex);
          else emit("add-box", finished.current);
        },
      );
    });
    onBeforeUnmount(session.cancel);

    return () => {
      const width = safeWidth.value;
      const height = safeHeight.value;
      const strokeUnit = Math.max(1.5, width / 520);
      const fontSize = Math.max(11, Math.round(width / 64));
      const handleRadius = Math.max(5, width / 150);
      const activeDrag = drag.value;

      const handles: VNode[] = [];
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
              handles.push(
                h("circle", {
                  key: `${node.id}-${boxIndex}-${corner}`,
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
                    if (svgRef.value)
                      session.start(svgRef.value, event, {
                        kind: "resize",
                        nodeId: node.id,
                        boxIndex,
                        corner,
                        origin: rawBox,
                      });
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
          {
            key: node.id,
            "data-node-id": node.id,
            "data-node-type": node.nodeType,
            role: "button",
            tabindex: 0,
            "aria-label": node.label || node.id,
            "aria-pressed": isSelected,
            onKeydown: (event: KeyboardEvent) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                emit("select", node.id, {
                  multi: event.shiftKey || event.metaKey || event.ctrlKey,
                });
              }
            },
          },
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

      svgChildren.push(h("g", { "data-layer": "handles" }, handles));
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
              onPointerdown: (event: PointerEvent) => {
                if (svgRef.value) session.start(svgRef.value, event);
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

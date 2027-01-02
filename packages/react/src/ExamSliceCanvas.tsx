import { flattenNodes, type BBox, type QuestionNode } from "examslice";
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  clampResizedBbox,
  NODE_STYLE_MAP,
  normalizeDragBbox,
  type BoxCornerHandle,
  type ExamSliceSelectionEvent,
} from "./internal.js";

export interface ExamSliceCanvasProps {
  /** URL, Object URL, or Data URL of the exam page image. */
  imageSrc: string;
  /** Natural pixel width of the exam page image. */
  imageWidth: number;
  /** Natural pixel height of the exam page image. */
  imageHeight: number;
  /** Hierarchical question nodes returned by ExamSlice. */
  nodes: readonly QuestionNode[];
  /** Currently selected node IDs. */
  selectedIds?: readonly string[];
  /** Currently hovered node ID. */
  hoveredId?: string | null;
  /** Show top-level `section` outlines (default: `true`). */
  showSections?: boolean;
  /** Show linked `figureBboxes` outlines (default: `true`). */
  showFigures?: boolean;
  /** Show label badges on top of each box (default: `true`). */
  showLabels?: boolean;
  /** Enable corner-handle dragging to resize selected boxes (default: `false`). */
  editable?: boolean;
  /** When `editable` is true, allow dragging on the canvas to draw a manual box (default: `false`). */
  drawMode?: boolean;
  /** Accessible alt text for the underlying exam image. */
  alt?: string;
  className?: string;
  style?: CSSProperties;
  onSelect?: (nodeId: string, event: ExamSliceSelectionEvent) => void;
  onHover?: (nodeId: string | null) => void;
  onUpdateBbox?: (nodeId: string, nextBbox: BBox, boxIndex: number) => void;
  onAddManualBox?: (bbox: BBox) => void;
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

const CORNERS: readonly BoxCornerHandle[] = ["nw", "ne", "sw", "se"];

/**
 * Lightweight, zero-CSS-dependency interactive SVG overlay component for displaying
 * and editing ExamSlice question bounding boxes over an exam scan.
 */
export function ExamSliceCanvas({
  imageSrc,
  imageWidth,
  imageHeight,
  nodes,
  selectedIds = [],
  hoveredId = null,
  showSections = true,
  showFigures = true,
  showLabels = true,
  editable = false,
  drawMode = false,
  alt = "Exam page",
  className,
  style,
  onSelect,
  onHover,
  onUpdateBbox,
  onAddManualBox,
}: ExamSliceCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState<DragSession | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const flatNodes = useMemo(
    () =>
      flattenNodes(nodes).filter((node) => (showSections ? true : node.nodeType !== "section")),
    [nodes, showSections],
  );

  const safeWidth = Math.max(1, imageWidth);
  const safeHeight = Math.max(1, imageHeight);
  const strokeUnit = Math.max(1.5, safeWidth / 520);
  const fontSize = Math.max(11, Math.round(safeWidth / 64));
  const handleRadius = Math.max(5, safeWidth / 150);

  const clientToImagePoint = useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const x = ((clientX - rect.left) / rect.width) * safeWidth;
      const y = ((clientY - rect.top) / rect.height) * safeHeight;
      return [x, y];
    },
    [safeWidth, safeHeight],
  );

  const handleCanvasPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!editable || !drawMode) return;
    if (event.button !== 0) return;
    const pt = clientToImagePoint(event.clientX, event.clientY);
    if (!pt) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDrag({
      kind: "draw",
      startX: pt[0],
      startY: pt[1],
      current: [pt[0], pt[1], pt[0], pt[1]],
    });
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const pt = clientToImagePoint(event.clientX, event.clientY);
    if (!pt) return;

    if (drag.kind === "resize") {
      const next = clampResizedBbox(
        drag.origin,
        drag.corner,
        pt[0],
        pt[1],
        safeWidth,
        safeHeight,
      );
      setDrag({ ...drag, current: next });
    } else {
      const next = normalizeDragBbox(drag.startX, drag.startY, pt[0], pt[1], safeWidth, safeHeight);
      setDrag({ ...drag, current: next });
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    const finished = drag;
    setDrag(null);

    if (finished.kind === "resize") {
      onUpdateBbox?.(finished.nodeId, finished.current, finished.boxIndex);
    } else {
      const [x1, y1, x2, y2] = finished.current;
      if (x2 - x1 >= 12 && y2 - y1 >= 12) {
        onAddManualBox?.(finished.current);
      }
    }
  };

  return (
    <div
      className={className}
      data-examslice-canvas="react"
      style={{
        position: "relative",
        display: "inline-block",
        width: "100%",
        lineHeight: 0,
        userSelect: "none",
        ...style,
      }}
    >
      <img
        src={imageSrc}
        alt={alt}
        draggable={false}
        style={{ display: "block", width: "100%", height: "auto", pointerEvents: "none" }}
      />
      <svg
        ref={svgRef}
        viewBox={`0 0 ${safeWidth} ${safeHeight}`}
        preserveAspectRatio="none"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => setDrag(null)}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          cursor: editable && drawMode ? "crosshair" : "default",
          touchAction: editable ? "none" : "auto",
        }}
      >
        {flatNodes.map((node) => {
          const palette = NODE_STYLE_MAP[node.nodeType] ?? NODE_STYLE_MAP.question;
          const isSelected = selectedSet.has(node.id);
          const isHovered = hoveredId === node.id;

          return (
            <g key={node.id} data-node-id={node.id} data-node-type={node.nodeType}>
              {node.bboxes.map((rawBox, boxIndex) => {
                const isResizingThis =
                  drag?.kind === "resize" &&
                  drag.nodeId === node.id &&
                  drag.boxIndex === boxIndex;
                const box = isResizingThis ? drag.current : rawBox;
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

                return (
                  <g key={`${node.id}-${boxIndex}`}>
                    <rect
                      x={x1}
                      y={y1}
                      width={w}
                      height={h}
                      fill={palette.fill}
                      fillOpacity={isSelected ? 0.24 : isHovered ? 0.18 : 0.1}
                      stroke={palette.stroke}
                      strokeWidth={isSelected ? strokeUnit * 1.8 : strokeUnit}
                      strokeDasharray={node.nodeType === "section" ? `${strokeUnit * 4} ${strokeUnit * 2}` : undefined}
                      style={{ cursor: editable && drawMode ? "crosshair" : "pointer" }}
                      onClick={(event) => {
                        if (editable && drawMode) return;
                        event.stopPropagation();
                        onSelect?.(node.id, {
                          multi: event.shiftKey || event.metaKey || event.ctrlKey,
                        });
                      }}
                      onPointerEnter={() => onHover?.(node.id)}
                      onPointerLeave={() => onHover?.(null)}
                    />

                    {showLabels && labelText ? (
                      <g style={{ pointerEvents: "none" }}>
                        <rect
                          x={x1}
                          y={badgeY}
                          width={badgeWidth}
                          height={badgeHeight}
                          rx={strokeUnit * 1.5}
                          fill={palette.badge}
                        />
                        <text
                          x={x1 + fontSize * 0.45}
                          y={badgeY + badgeHeight * 0.74}
                          fill="#ffffff"
                          fontSize={fontSize}
                          fontWeight={600}
                          fontFamily="system-ui, -apple-system, sans-serif"
                        >
                          {labelText}
                        </text>
                      </g>
                    ) : null}

                    {editable && isSelected
                      ? CORNERS.map((corner) => {
                          const cx = corner === "nw" || corner === "sw" ? x1 : x2;
                          const cy = corner === "nw" || corner === "ne" ? y1 : y2;
                          const cursor =
                            corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize";
                          return (
                            <circle
                              key={corner}
                              data-handle={`${node.id}-${boxIndex}-${corner}`}
                              cx={cx}
                              cy={cy}
                              r={handleRadius}
                              fill="#ffffff"
                              stroke={palette.stroke}
                              strokeWidth={strokeUnit * 1.2}
                              style={{ cursor }}
                              onPointerDown={(event) => {
                                event.stopPropagation();
                                svgRef.current?.setPointerCapture?.(event.pointerId);
                                setDrag({
                                  kind: "resize",
                                  nodeId: node.id,
                                  boxIndex,
                                  corner,
                                  origin: box,
                                  current: box,
                                });
                              }}
                            />
                          );
                        })
                      : null}
                  </g>
                );
              })}

              {showFigures
                ? node.figureBboxes.map((figBox, figIndex) => {
                    const [fx1, fy1, fx2, fy2] = figBox;
                    return (
                      <rect
                        key={`${node.id}-fig-${figIndex}`}
                        data-figure-box={`${node.id}-${figIndex}`}
                        x={fx1}
                        y={fy1}
                        width={Math.max(1, fx2 - fx1)}
                        height={Math.max(1, fy2 - fy1)}
                        fill={NODE_STYLE_MAP.figure.fill}
                        stroke={NODE_STYLE_MAP.figure.stroke}
                        strokeWidth={strokeUnit}
                        strokeDasharray={`${strokeUnit * 3} ${strokeUnit * 2}`}
                        style={{ pointerEvents: "none" }}
                      />
                    );
                  })
                : null}
            </g>
          );
        })}

        {drag?.kind === "draw" ? (
          <rect
            data-draw-preview="true"
            x={drag.current[0]}
            y={drag.current[1]}
            width={Math.max(1, drag.current[2] - drag.current[0])}
            height={Math.max(1, drag.current[3] - drag.current[1])}
            fill="rgba(37, 99, 235, 0.14)"
            stroke="#2563eb"
            strokeWidth={strokeUnit * 1.5}
            strokeDasharray={`${strokeUnit * 4} ${strokeUnit * 2}`}
            style={{ pointerEvents: "none" }}
          />
        ) : null}
      </svg>
    </div>
  );
}

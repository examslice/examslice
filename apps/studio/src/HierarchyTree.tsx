import { useMemo } from "react";
import type { BBox, QuestionNode } from "examslice";
import { buildCropPreviewDataUrl, exportQuestionCropPng, formatBboxSize } from "./cropUtils.js";
import type { Copy } from "./i18n.js";

interface HierarchyTreeProps {
  nodes: QuestionNode[];
  imageData: ImageData | null;
  pageIndex: number;
  selectedIds: string[];
  hoveredId: string | null;
  collapsedIds: Set<string>;
  showCrops: boolean;
  copy: Copy;
  onSelect: (nodeId: string, multi: boolean) => void;
  onHover: (nodeId: string | null) => void;
  onToggleCollapse: (nodeId: string) => void;
}

function collectPreviewMap(
  nodes: QuestionNode[],
  imageData: ImageData | null,
  enabled: boolean,
): Map<string, string> {
  const map = new Map<string, string>();
  if (!imageData || !enabled) return map;

  const visit = (list: QuestionNode[]) => {
    for (const node of list) {
      if (node.bboxes.length > 0 && node.nodeType !== "section") {
        const url = buildCropPreviewDataUrl(imageData, node.bboxes, 420);
        if (url) map.set(node.id, url);
      }
      node.figureBboxes.forEach((figBox: BBox, idx: number) => {
        const figUrl = buildCropPreviewDataUrl(imageData, [figBox], 240);
        if (figUrl) map.set(`${node.id}::fig::${idx}`, figUrl);
      });
      if (node.children.length > 0) {
        visit(node.children);
      }
    }
  };
  visit(nodes);
  return map;
}

export function HierarchyTree({
  nodes,
  imageData,
  pageIndex,
  selectedIds,
  hoveredId,
  collapsedIds,
  showCrops,
  copy,
  onSelect,
  onHover,
  onToggleCollapse,
}: HierarchyTreeProps) {
  const previewMap = useMemo(
    () => collectPreviewMap(nodes, imageData, showCrops),
    [nodes, imageData, showCrops],
  );

  const typeLabel = (nodeType: QuestionNode["nodeType"]) => {
    if (nodeType === "section") return copy.badgeSection;
    if (nodeType === "sub_question") return copy.badgeSubQuestion;
    return copy.badgeQuestion;
  };

  const renderBranch = (node: QuestionNode, depth = 0) => {
    const isSelected = selectedIds.includes(node.id);
    const isHovered = hoveredId === node.id;
    const hasChildren = node.children.length > 0;
    const isCollapsed = collapsedIds.has(node.id);
    const cropUrl = previewMap.get(node.id);
    const sizeText = formatBboxSize(node.bboxes);

    return (
      <li key={node.id} className={`ht-branch ht-depth-${Math.min(depth, 3)}`}>
        <div
          className={[
            "ht-card",
            `ht-card-${node.nodeType}`,
            isSelected ? "ht-card-selected" : "",
            isHovered ? "ht-card-hovered" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          onMouseEnter={() => onHover(node.id)}
          onMouseLeave={() => onHover(null)}
          onClick={(e) => {
            e.stopPropagation();
            onSelect(node.id, e.shiftKey || e.metaKey || e.ctrlKey);
          }}
        >
          <div className="ht-row">
            <div className="ht-left">
              {hasChildren ? (
                <button
                  type="button"
                  className="ht-chevron"
                  aria-label="Toggle children"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleCollapse(node.id);
                  }}
                >
                  {isCollapsed ? "▸" : "▾"}
                </button>
              ) : (
                <span className="ht-dot" />
              )}
              <span className={`ht-type ht-type-${node.nodeType}`}>{typeLabel(node.nodeType)}</span>
              <strong className="ht-label">{node.label}</strong>
              {node.bboxes.length > 1 ? (
                <span className="ht-chip ht-chip-amber">{copy.badgeCrossCol(node.bboxes.length)}</span>
              ) : null}
              {hasChildren ? (
                <span className="ht-chip ht-chip-teal">{copy.badgeChildren(node.children.length)}</span>
              ) : null}
              {node.figureBboxes.length > 0 ? (
                <span className="ht-chip ht-chip-rose">{copy.badgeFigCount(node.figureBboxes.length)}</span>
              ) : null}
            </div>

            <div className="ht-right">
              {sizeText ? <span className="ht-dim">{sizeText}</span> : null}
              {imageData && node.bboxes.length > 0 ? (
                <button
                  type="button"
                  className="ox-btn-ghost ox-btn-xs"
                  onClick={(e) => {
                    e.stopPropagation();
                    void exportQuestionCropPng(
                      imageData,
                      node.bboxes,
                      `p${pageIndex + 1}_${node.id}.png`,
                    );
                  }}
                >
                  {copy.exportPng}
                </button>
              ) : null}
            </div>
          </div>

          {showCrops && cropUrl ? (
            <div className="ht-crop-frame">
              <img src={cropUrl} alt={node.label} loading="lazy" />
            </div>
          ) : null}

          {imageData && node.figureBboxes.length > 0 ? (
            <div className="ht-figures-strip">
              {node.figureBboxes.map((figBox, fIdx) => {
                const figThumb = previewMap.get(`${node.id}::fig::${fIdx}`);
                return (
                  <button
                    key={`${node.id}_fig_${fIdx}`}
                    type="button"
                    className="ht-figure-chip"
                    onClick={(e) => {
                      e.stopPropagation();
                      void exportQuestionCropPng(
                        imageData,
                        [figBox],
                        `p${pageIndex + 1}_${node.id}_fig${fIdx + 1}.png`,
                      );
                    }}
                    title={copy.exportFigPng(fIdx + 1)}
                  >
                    {showCrops && figThumb ? (
                      <img src={figThumb} alt={`${node.label} fig ${fIdx + 1}`} />
                    ) : null}
                    <span>{copy.exportFigPng(fIdx + 1)}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {hasChildren && !isCollapsed ? (
          <ul className="ht-children">
            {node.children.map((child) => renderBranch(child, depth + 1))}
          </ul>
        ) : null}
      </li>
    );
  };

  return <ul className="ht-root">{nodes.map((node) => renderBranch(node, 0))}</ul>;
}

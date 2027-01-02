import type { BBox, QuestionNode } from "examslice";
import { ChevronDown, ChevronRight, Download, Image as ImageIcon } from "lucide-react";
import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { buildCropPreviewDataUrl, formatBboxSize } from "./cropUtils.js";
import type { Copy } from "./i18n.js";

interface HierarchyTreeProps {
  nodes: QuestionNode[];
  imageData: ImageData | null;
  pageIndex: number;
  selectedIds: string[];
  hoveredId: string | null;
  collapsedIds: Set<string>;
  showCrops: boolean;
  previewNodes: QuestionNode[];
  copy: Copy;
  onExportCrop: (image: ImageData, boxes: BBox[], filename: string) => void;
  onSelect: (nodeId: string, multi: boolean) => void;
  onHover: (nodeId: string | null) => void;
  onToggleCollapse: (nodeId: string) => void;
}

function collectPreviewMap(
  nodes: QuestionNode[],
  imageData: ImageData | null,
  enabled: boolean,
  collapsedIds: Set<string>,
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
      if (!collapsedIds.has(node.id) && node.children.length > 0) {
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
  previewNodes,
  copy,
  onExportCrop,
  onSelect,
  onHover,
  onToggleCollapse,
}: HierarchyTreeProps) {
  const { previewMap, previewError } = useMemo(() => {
    try {
      return { previewMap: collectPreviewMap(previewNodes, imageData, showCrops, collapsedIds) };
    } catch (error) {
      return {
        previewMap: new Map<string, string>(),
        previewError: error instanceof Error ? error.message : String(error),
      };
    }
  }, [previewNodes, imageData, showCrops, collapsedIds]);

  const typeMeta = (nodeType: QuestionNode["nodeType"]) => {
    if (nodeType === "section") {
      return {
        label: copy.badgeSection,
        variant: "violet" as const,
        accentBorder: "border-l-violet-500",
        dotColor: "bg-violet-500",
      };
    }
    if (nodeType === "material") {
      return {
        label: copy.badgeMaterial,
        variant: "amber" as const,
        accentBorder: "border-l-amber-500",
        dotColor: "bg-amber-500",
      };
    }
    if (nodeType === "sub_question") {
      return {
        label: copy.badgeSubQuestion,
        variant: "teal" as const,
        accentBorder: "border-l-teal-500",
        dotColor: "bg-teal-500",
      };
    }
    return {
      label: copy.badgeQuestion,
      variant: "blue" as const,
      accentBorder: "border-l-primary",
      dotColor: "bg-primary",
    };
  };

  const renderBranch = (node: QuestionNode, depth = 0) => {
    const isSelected = selectedIds.includes(node.id);
    const isHovered = hoveredId === node.id;
    const hasChildren = node.children.length > 0;
    const isCollapsed = collapsedIds.has(node.id);
    const cropUrl = previewMap.get(node.id);
    const sizeText = formatBboxSize(node.bboxes);
    const meta = typeMeta(node.nodeType);

    return (
      <li key={node.id} className="relative">
        <div
          className={cn(
            "group rounded-lg border border-border bg-card border-l-[3px] p-2.5 transition-all cursor-pointer",
            meta.accentBorder,
            isHovered && "border-primary/40 bg-blue-50/35 shadow-2xs",
            isSelected && "ring-2 ring-primary/35 border-primary/60 bg-blue-50/50",
            node.nodeType === "section" && "bg-violet-50/30",
          )}
          role="button"
          aria-pressed={isSelected}
          tabIndex={0}
          onKeyDown={(event) => {
            if (
              event.target !== event.currentTarget ||
              (event.key !== "Enter" && event.key !== " ")
            )
              return;
            event.preventDefault();
            onSelect(node.id, event.shiftKey || event.metaKey || event.ctrlKey);
          }}
          onMouseEnter={() => onHover(node.id)}
          onMouseLeave={() => onHover(null)}
          onClick={(e) => {
            e.stopPropagation();
            onSelect(node.id, e.shiftKey || e.metaKey || e.ctrlKey);
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {hasChildren ? (
                <button
                  type="button"
                  aria-label="Toggle children"
                  aria-expanded={!isCollapsed}
                  className="inline-flex size-5 items-center justify-center rounded hover:bg-muted text-muted-foreground transition-colors cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleCollapse(node.id);
                  }}
                >
                  {isCollapsed ? (
                    <ChevronRight className="size-3.5" />
                  ) : (
                    <ChevronDown className="size-3.5" />
                  )}
                </button>
              ) : (
                <span className="inline-flex size-5 items-center justify-center">
                  <span className={cn("size-1.5 rounded-full", meta.dotColor)} />
                </span>
              )}

              <Badge variant={meta.variant} className="px-1.5 py-0 text-[10.5px]">
                {meta.label}
              </Badge>

              <span className="truncate text-xs font-semibold text-foreground">{node.label}</span>

              {node.bboxes.length > 1 ? (
                <Badge variant="amber" className="px-1.5 py-0 text-[10px]">
                  {copy.badgeCrossCol(node.bboxes.length)}
                </Badge>
              ) : null}

              {hasChildren ? (
                <Badge variant="teal" className="px-1.5 py-0 text-[10px]">
                  {copy.badgeChildren(node.children.length)}
                </Badge>
              ) : null}

              {node.figureBboxes.length > 0 ? (
                <Badge variant="rose" className="px-1.5 py-0 text-[10px]">
                  {copy.badgeFigCount(node.figureBboxes.length)}
                </Badge>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {sizeText ? (
                <span className="hidden sm:inline font-mono text-[10px] text-muted-foreground">
                  {sizeText}
                </span>
              ) : null}
              {imageData && node.bboxes.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                  onClick={(e) => {
                    e.stopPropagation();
                    onExportCrop(imageData, node.bboxes, `p${pageIndex + 1}_${node.id}.png`);
                  }}
                >
                  <Download className="size-3" />
                  {copy.exportPng}
                </Button>
              ) : null}
            </div>
          </div>

          {showCrops && cropUrl ? (
            <div className="mt-2 overflow-hidden rounded-md border border-border/80 bg-white p-1">
              <img
                src={cropUrl}
                alt={node.label}
                loading="lazy"
                className="max-h-36 w-full object-contain object-left"
              />
            </div>
          ) : null}

          {imageData && node.figureBboxes.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {node.figureBboxes.map((figBox, fIdx) => {
                const figThumb = previewMap.get(`${node.id}::fig::${fIdx}`);
                return (
                  <button
                    key={`${node.id}_fig_${fIdx}`}
                    type="button"
                    className="inline-flex items-center gap-1.5 rounded-md border border-rose-200/80 bg-rose-50/60 px-2 py-1 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-100/80 cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      onExportCrop(
                        imageData,
                        [figBox],
                        `p${pageIndex + 1}_${node.id}_fig${fIdx + 1}.png`,
                      );
                    }}
                    title={copy.exportFigPng(fIdx + 1)}
                  >
                    {showCrops && figThumb ? (
                      <img
                        src={figThumb}
                        alt={`${node.label} fig ${fIdx + 1}`}
                        className="h-7 w-10 rounded-xs border border-rose-200 bg-white object-contain"
                      />
                    ) : (
                      <ImageIcon className="size-3" />
                    )}
                    <span>{copy.exportFigPng(fIdx + 1)}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {hasChildren && !isCollapsed ? (
          <ul className="mt-1.5 ml-3.5 space-y-1.5 border-l border-border/90 pl-3">
            {node.children.map((child) => renderBranch(child, depth + 1))}
          </ul>
        ) : null}
      </li>
    );
  };

  return (
    <>
      {previewError ? (
        <p role="alert" className="text-xs text-destructive">
          {previewError}
        </p>
      ) : null}
      <ul className="space-y-2">{nodes.map((node) => renderBranch(node, 0))}</ul>
    </>
  );
}

import type { HomeWidgetItem } from "@shared/home-workbench";
import type { WidgetDrop } from "@/hooks/home-widget-move";

type Box = { left: number; top: number; width: number; height: number };
type Offset = { x: number; y: number };

// Keep collision rectangles fixed until release. Lay out the proposed order
// using the same row-major packing as the editor (no grid-auto-flow: dense).
export function widgetDropLayout(
  widgets: HomeWidgetItem[],
  active: HomeWidgetItem,
  drop: WidgetDrop,
  rects: Pick<ReadonlyMap<string, Box>, "get">,
  twoColumns: boolean,
  gap: number,
) {
  const first = widgets[0];
  const origin = rects.get(first?.id);
  const order = widgets.filter(widget => widget.id !== active.id);
  const index = order.findIndex(widget => widget.id === drop.anchor);
  if (!origin || index < 0) return null;
  order.splice(index + Number(drop.edge === "after"), 0, active);

  const width = twoColumns && first.span === 1 ? origin.width * 2 + gap : origin.width;
  const halfWidth = (width - gap) / 2;
  const offsets = new Map<string, Offset>();
  let slot: Box | undefined;
  let rowHeight = 0;
  let left = 0;
  let top = 0;
  let previousHeight = 0;
  for (const widget of order) {
    const rect = rects.get(widget.id);
    if (!rect) return null;
    const half = twoColumns && widget.span === 1;
    if (left && !half) {
      top += rowHeight + gap;
      left = rowHeight = 0;
    }
    rowHeight = Math.max(rowHeight, rect.height);
    if (widget.id === active.id) {
      slot = { left, top, width: half ? halfWidth : width, height: rowHeight };
    } else {
      offsets.set(widget.id, {
        x: origin.left + left - rect.left,
        y: origin.top + top - rect.top,
      });
    }
    if (slot?.top === top) slot.height = rowHeight;
    if (half && !left) {
      left = halfWidth + gap;
    } else {
      top += rowHeight + gap;
      left = rowHeight = 0;
    }
  }
  for (const widget of widgets) {
    const rect = rects.get(widget.id)!;
    previousHeight = Math.max(previousHeight, rect.top + rect.height - origin.top);
  }
  const height = rowHeight ? top + rowHeight : top - gap;
  return slot && { slot, offsets, extra: Math.max(0, height - previousHeight) };
}

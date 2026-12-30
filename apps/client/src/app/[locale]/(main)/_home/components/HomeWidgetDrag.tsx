"use client";

import {
  closestCenter,
  pointerWithin,
  useDndContext,
  useDraggable,
  useDroppable,
  type CollisionDetection,
  type DragEndEvent,
  type DroppableContainer,
  type KeyboardCoordinateGetter,
  type Modifier,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useCombinedRefs } from "@dnd-kit/utilities";
import type { HomeWidgetItem, HomeWorkbenchSection } from "@shared/home-workbench";
import { acceptsHomeWidget, type WidgetDrop } from "@/hooks/home-widget-move";
import type { HomeWorkbenchColumn, useHomeWorkbenchConfig } from "@/hooks/useHomeWorkbenchConfig";
import { restrictToParentElement } from "@/lib/dnd-modifiers";
import { createContext, useContext, useMemo, type ReactNode, type Ref } from "react";
import { widgetDropLayout } from "./widget-drop-layout";

const WidgetOffsets = createContext<ReadonlyMap<string, { x: number; y: number }> | null>(null);

export function useWidgetDrag(widget: HomeWidgetItem, disabled = false) {
  const options = { id: widget.id, data: { widget }, disabled };
  const drag = useDraggable(options);
  const drop = useDroppable(options);
  const setNodeRef = useCombinedRefs(drag.setNodeRef, drop.setNodeRef);
  const offset = useContext(WidgetOffsets)?.get(widget.id);
  return {
    ...drag,
    setNodeRef,
    transform: offset ? { ...offset, scaleX: 1, scaleY: 1 } : drag.transform,
    shifting: !!offset,
  };
}

export const restrictSection: Modifier = (args) =>
  args.active?.data.current?.widget ? args.transform : restrictToParentElement(args);

function isWidgetTarget(container: DroppableContainer) {
  const data = container.data.current;
  return Boolean(data?.widget || data?.collapsed || data?.section?.widgets.length === 0);
}

// Do not let arrow navigation stop on a child of a dragged section or on
// an expanded section instead of one of its cards.
export const workbenchKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const { active, droppableContainers, droppableRects } = args.context;
  const targets = new Map(droppableRects);
  for (const container of droppableContainers.getEnabled()) {
    if (active?.data.current?.widget ? !isWidgetTarget(container) : !container.data.current?.section) {
      targets.delete(container.id);
    }
  }
  return sortableKeyboardCoordinates(event, {
    ...args,
    context: { ...args.context, droppableRects: targets },
  });
};

// Keyboard moves align the top-left corners. A large card's center can still
// be over its source, and the mobile drag scale can offset the corner slightly.
function keyboardWidgetTarget({ droppableContainers, droppableRects, collisionRect }: Parameters<CollisionDetection>[0]) {
  let nearest: DroppableContainer | undefined;
  let distance = Infinity;
  for (const candidate of droppableContainers) {
    if (!isWidgetTarget(candidate)) continue;
    const rect = droppableRects.get(candidate.id);
    if (!rect) continue;
    const d = Math.hypot(rect.left - collisionRect.left, rect.top - collisionRect.top);
    if (d < distance) {
      distance = d;
      nearest = candidate;
    }
  }
  return nearest?.id;
}

// A pointer must actually be inside an eligible section, even if the dragged
// element is clamped to the column.
export const workbenchCollision: CollisionDetection = (args) => {
  const { active, droppableContainers, droppableRects, pointerCoordinates: point } = args;
  const sections = droppableContainers.filter(c => c.data.current?.section);
  // Rectangles extend behind the sticky toolbar and the mobile tab strip.
  // Check the visible column first, then use untransformed rects for sorting.
  const column = sections[0]?.node.current?.parentElement;
  if (point && column && !column.contains(column.ownerDocument.elementFromPoint(point.x, point.y))) {
    return [];
  }
  const item: HomeWidgetItem | undefined = active.data.current?.widget;
  if (!item) {
    const detect = point ? pointerWithin : closestCenter;
    return detect({ ...args, droppableContainers: sections });
  }

  const hit = point
    ? pointerWithin({ ...args, droppableContainers: sections })[0]?.id
    : keyboardWidgetTarget(args);
  if (hit == null) return [];

  const destination = sections.find(c =>
    c.id === hit || (!point && c.data.current?.section.widgets.some((w: HomeWidgetItem) => w.id === hit)),
  );
  const section: HomeWorkbenchSection | undefined = destination?.data.current?.section;
  if (!section || !acceptsHomeWidget(section, item)) return [];
  if (destination?.data.current?.collapsed) {
    const drop: WidgetDrop = { sectionId: section.id, anchor: section.widgets.at(-1)?.id, edge: "after" };
    return [{ id: section.id, data: { drop } }];
  }
  if (!section.widgets.length) {
    const drop: WidgetDrop = { sectionId: section.id, edge: "before" };
    return [{ id: section.id, data: { drop } }];
  }

  // Include gaps between cards by measuring distance to their edges. Outside
  // this section (including the gutter between sections) is never a target.
  let distance = Infinity;
  let index = -1;
  section.widgets.forEach((w, i) => {
    const r = droppableRects.get(w.id);
    if (!r) return;
    const d = point ? Math.hypot(
      Math.max(r.left - point.x, 0, point.x - r.right),
      Math.max(r.top - point.y, 0, point.y - r.bottom),
    ) : w.id === hit ? 0 : Infinity;
    if (d < distance) {
      distance = d;
      index = i;
    }
  });
  const anchor = section.widgets[index]?.id;
  if (!anchor || anchor === active.id) return [];
  const rect = droppableRects.get(anchor)!;
  const source = section.widgets.findIndex(w => w.id === item.id);
  const after = source >= 0 ? source < index : point && point.y >= rect.top + rect.height / 2;
  const drop: WidgetDrop = { sectionId: section.id, anchor, edge: after ? "after" : "before" };
  return [{ id: anchor, data: { drop } }];
};

export function finishWorkbenchDrag(
  event: DragEndEvent,
  column: HomeWorkbenchColumn,
  workbench: ReturnType<typeof useHomeWorkbenchConfig>,
) {
  const { active, collisions } = event;
  const target = collisions?.[0];
  if (active.data.current?.widget) {
    const drop: WidgetDrop | undefined = target?.data?.drop;
    if (drop) workbench.reorderWidgets(column, String(active.id), drop);
  } else if (target && active.id !== target.id) {
    workbench.reorderSections(column, String(active.id), String(target.id));
  }
}

const landing = "pointer-events-none absolute rounded-card border-2 border-dashed border-brand/70 bg-brand/10";

// Empty or collapsed groups can receive a card without showing their list.
export function WidgetInsertion({ id }: { id: string }) {
  const { collisions } = useDndContext();
  const target = collisions?.[0];
  const drop: WidgetDrop | undefined = target?.data?.drop;
  if (!drop || target?.id !== id) return null;
  return <span aria-hidden data-insertion={drop.edge} className={`${landing} -inset-1 z-10`} />;
}

export function WidgetDragList({
  section,
  listRef,
  grid = false,
  compact = false,
  children,
}: {
  section: HomeWorkbenchSection;
  listRef: Ref<HTMLDivElement>;
  grid?: boolean;
  compact?: boolean;
  children: ReactNode;
}) {
  const { active, collisions, droppableRects } = useDndContext();
  const widget: HomeWidgetItem | undefined = active?.data.current?.widget;
  const drop: WidgetDrop | undefined = collisions?.[0]?.data?.drop;
  const anchor = drop?.sectionId === section.id ? drop.anchor : undefined;
  const edge = drop?.edge;
  // The grid spans the entire home column. Use its untransformed width,
  // including section padding, to match the @container breakpoint below.
  const twoColumns = grid && (droppableRects.get(section.id)?.width ?? 0) >= 580;
  const layout = useMemo(() => {
    if (!widget || !anchor || !edge) return null;
    return widgetDropLayout(section.widgets, widget, { sectionId: section.id, anchor, edge },
      droppableRects, twoColumns, compact ? 8 : 12);
  }, [section, widget, anchor, edge, droppableRects, twoColumns, compact]);

  return (
    <div
      ref={listRef}
      className={grid
        ? "relative grid grid-cols-1 items-stretch gap-3 @min-[580px]/home-col:grid-cols-2"
        : compact ? "relative flex flex-col gap-2" : "relative flex flex-col gap-3"}
      style={layout?.extra ? { paddingBottom: layout.extra } : undefined}
    >
      <WidgetOffsets.Provider value={layout?.offsets ?? null}>
        {children}
      </WidgetOffsets.Provider>
      {layout && (
        <span
          aria-hidden
          data-insertion={edge}
          className={`${landing} motion-safe:transition-[left,top,width,height] motion-safe:duration-150`}
          style={layout.slot}
        />
      )}
    </div>
  );
}

// Sections already displace peers via dnd-kit. Draw their landing slot
// outside the transformed source, only for compatible column widths.
export function SectionLanding({ sections }: { sections: HomeWorkbenchSection[] }) {
  const { active, collisions, droppableRects } = useDndContext();
  const target = collisions?.[0]?.id;
  if (!active?.data.current?.section || target == null || target === active.id) return null;

  const origin = droppableRects.get(sections[0]?.id);
  const from = droppableRects.get(active.id);
  const to = droppableRects.get(target);
  if (!origin || !from || !to || Math.abs(from.width - to.width) > 1) return null;
  const bottomAligned = from.top < to.top && from.left === to.left;
  return (
    <span
      aria-hidden
      data-section-landing=""
      className={`${landing} motion-safe:transition-[left,top] motion-safe:duration-150`}
      style={{
        left: to.left - origin.left,
        top: (bottomAligned ? to.bottom - from.height : to.top) - origin.top,
        width: from.width,
        height: from.height,
      }}
    />
  );
}

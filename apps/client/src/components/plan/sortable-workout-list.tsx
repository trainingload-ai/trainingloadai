"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { DragDropVerticalIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  DndContext, PointerSensor, KeyboardSensor, closestCenter,
  useSensor, useSensors,
} from "@dnd-kit/core";
import {
  SortableContext, useSortable, arrayMove,
  sortableKeyboardCoordinates, verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";

function SortableItem({ id, label, disabled, children }: {
  id: string;
  label: string;
  disabled: boolean;
  children: (handle: ReactNode) => ReactNode;
}) {
  const t = useTranslations("SharedUI.sortable");
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id, disabled });
  return (
    <div
      ref={setNodeRef}
      className={cn("relative min-w-0 rounded-surface motion-reduce:!transition-none has-[[data-drag-handle]:focus-visible]:outline-2 has-[[data-drag-handle]:focus-visible]:outline-ring", isDragging && "z-10 bg-background shadow-md")}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {children(disabled ? null : (
        <button
          ref={setActivatorNodeRef}
          type="button"
          data-drag-handle
          {...attributes}
          {...listeners}
          aria-label={t("drag", { item: label })}
          className="grid size-7 shrink-0 touch-none cursor-grab select-none place-items-center rounded-control text-muted-foreground [-webkit-user-select:none] hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:outline-none active:cursor-grabbing"
        >
          <HugeIcon icon={DragDropVerticalIcon} className="size-4" />
        </button>
      ))}
    </div>
  );
}

export function SortableWorkoutList<T extends object>({ items, onChange, label, disabled = false, children }: {
  items: T[];
  onChange: (items: T[]) => void;
  label: (item: T, index: number) => string;
  disabled?: boolean;
  children: (item: T, index: number, handle: ReactNode) => ReactNode;
}) {
  const t = useTranslations("SharedUI.sortable");
  const prefix = useId();
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (!dragging) return;
    // A sortable Escape cancels its drag before the surrounding dialog handles it.
    const keepDialogOpen = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.preventDefault();
    };
    window.addEventListener("keydown", keepDialogOpen, true);
    return () => window.removeEventListener("keydown", keepDialogOpen, true);
  }, [dragging]);
  const sequence = useRef(0);
  const records = useRef<{ item: T; id: string }[]>([]);
  const used = new Set<string>();
  // Preserve identity through immutable field edits and through duplicate grouped rows.
  const matched = items.map((item) => {
    const previous = records.current.find((record) => record.item === item && !used.has(record.id));
    if (previous) used.add(previous.id);
    return previous;
  });
  const next = items.map((item, index) => {
    const previous = matched[index] ?? records.current[index];
    const id = matched[index]?.id ?? (previous && !used.has(previous.id) ? previous.id : `${prefix}-${sequence.current++}`);
    used.add(id);
    return { item, id };
  });
  records.current = next;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const name = (id: string | number) => {
    const index = next.findIndex((record) => record.id === id);
    return index < 0 ? "" : label(next[index].item, index);
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={() => setDragging(true)}
      onDragCancel={() => setDragging(false)}
      accessibility={{
        screenReaderInstructions: { draggable: t("instructions") },
        announcements: {
          onDragStart: ({ active }) => t("picked", { item: name(active.id) }),
          onDragOver: ({ active, over }) => over ? t("position", { item: name(active.id), position: next.findIndex((r) => r.id === over.id) + 1 }) : undefined,
          onDragEnd: ({ active, over }) => over ? t("position", { item: name(active.id), position: next.findIndex((r) => r.id === over.id) + 1 }) : undefined,
          onDragCancel: ({ active }) => t("cancelled", { item: name(active.id) }),
        },
      }}
      onDragEnd={({ active, over }) => {
        setDragging(false);
        if (disabled || !over || active.id === over.id) return;
        const from = next.findIndex((record) => record.id === active.id);
        const to = next.findIndex((record) => record.id === over.id);
        if (from < 0 || to < 0) return;
        records.current = arrayMove(next, from, to);
        onChange(arrayMove(items, from, to));
      }}
    >
      <SortableContext items={next.map((record) => record.id)} strategy={verticalListSortingStrategy}>
        <div className="flex min-w-0 flex-col gap-3">
          {next.map(({ item, id }, index) => (
            <SortableItem key={id} id={id} label={label(item, index)} disabled={disabled}>
              {(handle) => children(item, index, handle)}
            </SortableItem>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}

"use client";

import { useState } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Add01Icon,
  Cancel01Icon,
  DragDropHorizontalIcon,
  Remove01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  normalizeHomeSectionSpan,
  type HomeSectionSpan,
  type HomeWidgetItem,
  type HomeWidgetSpan,
  type HomeWorkbenchSection,
} from "@shared/home-workbench";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  restrictToParentElement,
  restrictToVerticalAxis,
} from "@/lib/dnd-modifiers";
import type {
  HomeWorkbenchColumn,
  useHomeWorkbenchConfig,
} from "@/hooks/useHomeWorkbenchConfig";
import { HomeWorkbenchWidgetPickerDialog } from "./HomeWorkbenchWidgetPickerDialog";
import {
  HomeEditModeContentGuard,
  resolveLeftWidgetRenderSpan,
  sectionSpanClass,
  widgetSpanClass,
} from "./HomeWorkbenchLeftSections";

function SortableWidgetCard({
  widget,
  column,
  sectionSpan,
  widgetCount,
  singleColumn,
  locked,
  zh,
  onRemove,
  onSpanChange,
  children,
}: {
  widget: HomeWidgetItem;
  column: HomeWorkbenchColumn;
  sectionSpan: HomeSectionSpan;
  widgetCount: number;
  singleColumn: boolean;
  locked: boolean;
  zh: boolean;
  onRemove: () => void;
  onSpanChange: (span: HomeWidgetSpan) => void;
  children: React.ReactNode;
}) {
  const draggable = !locked;
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: widget.id, disabled: !draggable });

  const transformWithoutScale = transform
    ? { ...transform, scaleX: 1, scaleY: 1 }
    : null;

  const normalizedSpan = resolveLeftWidgetRenderSpan({
    span: widget.span,
    sectionSpan,
    widgetCount,
    isEditing: true,
  });
  const canResizeWidth = column === "left" && !singleColumn && sectionSpan === 2;

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transformWithoutScale),
        transition: isDragging ? undefined : transition,
      }}
      className={cn(
        "group/widget relative h-full min-w-0 overflow-visible",
        column === "left" &&
          !singleColumn &&
          widgetSpanClass(normalizedSpan, sectionSpan),
        draggable && "cursor-grab touch-none select-none active:cursor-grabbing",
        isDragging && "z-30 opacity-70",
      )}
      {...(draggable ? attributes : {})}
      {...(draggable ? listeners : {})}
    >
      {draggable ? (
        <>
          <div className="pointer-events-none absolute left-1/2 top-2 z-30 -translate-x-1/2 opacity-0 transition-opacity group-hover/widget:opacity-100 group-focus-within/widget:opacity-100">
            <div className="flex h-5 items-center rounded-control bg-popover px-2 shadow-popover">
              <HugeIcon
                icon={DragDropHorizontalIcon}
                className="size-3.5 text-muted-foreground"
              />
            </div>
          </div>

          {canResizeWidth ? (
            <>
              <button
                type="button"
                disabled={normalizedSpan <= 1}
                aria-label={zh ? "缩小指标宽度" : "Shrink widget"}
                className="absolute left-1 top-1/2 z-20 flex size-6 -translate-y-1/2 items-center justify-center rounded-control bg-popover opacity-0 shadow-popover transition-opacity hover:bg-muted focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-0 group-hover/widget:opacity-100"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSpanChange(1);
                }}
              >
                <HugeIcon icon={Remove01Icon} className="size-3.5" />
              </button>
              <button
                type="button"
                disabled={normalizedSpan >= 2}
                aria-label={zh ? "放大指标宽度" : "Expand widget"}
                className="absolute right-1 top-1/2 z-20 flex size-6 -translate-y-1/2 items-center justify-center rounded-control bg-popover opacity-0 shadow-popover transition-opacity hover:bg-muted focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-0 group-hover/widget:opacity-100"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSpanChange(2);
                }}
              >
                <HugeIcon icon={Add01Icon} className="size-3.5" />
              </button>
            </>
          ) : null}

          <button
            type="button"
            aria-label={zh ? "移除指标" : "Remove widget"}
            className="absolute right-2 top-2 z-30 flex size-6 items-center justify-center rounded-control bg-destructive-soft text-destructive opacity-0 shadow-popover transition-opacity hover:bg-destructive/15 focus-visible:opacity-100 group-hover/widget:opacity-100"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
          >
            <HugeIcon icon={Cancel01Icon} className="size-3.5 text-destructive" />
          </button>
        </>
      ) : null}

      <HomeEditModeContentGuard isEditing draggable={draggable}>
        {children}
      </HomeEditModeContentGuard>
    </div>
  );
}

function SortableWorkbenchSection({
  section,
  displayTitle,
  column,
  singleColumn,
  zh,
  workbench,
  onOpenAddDialog,
  renderWidget,
}: {
  section: HomeWorkbenchSection;
  displayTitle: string;
  column: HomeWorkbenchColumn;
  singleColumn: boolean;
  zh: boolean;
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
  onOpenAddDialog: (sectionId: string) => void;
  renderWidget: (widget: HomeWidgetItem) => React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: section.id, disabled: false });

  const widgetSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const transformWithoutScale = transform
    ? { ...transform, scaleX: 1, scaleY: 1 }
    : null;

  const sectionSpan: HomeSectionSpan = section.lockedPreset
    ? 2
    : normalizeHomeSectionSpan(section.span);

  const handleWidgetDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    workbench.reorderWidgets(
      column,
      section.id,
      String(active.id),
      String(over.id),
    );
  };

  return (
    <section
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transformWithoutScale),
        transition: isDragging ? undefined : transition,
      }}
      className={cn(
        "group/section relative flex min-w-0 flex-col gap-3 overflow-visible rounded-surface bg-surface p-4",
        column === "left" && !singleColumn && sectionSpanClass(sectionSpan),
        isDragging && "z-30 opacity-75 shadow-lg",
      )}
    >
      {column === "left" && !section.lockedPreset ? (
        <>
          <button
            type="button"
            disabled={sectionSpan <= 1}
            aria-label={zh ? "缩小区块至半宽" : "Shrink section to half width"}
            className="absolute left-1 top-1/2 z-20 flex size-6 -translate-y-1/2 items-center justify-center rounded-control bg-popover opacity-0 shadow-popover transition-opacity hover:bg-muted focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-0 group-hover/section:opacity-100"
            onClick={() => workbench.setSectionSpan(column, section.id, 1)}
          >
            <HugeIcon icon={Remove01Icon} className="size-3.5" />
          </button>
          <button
            type="button"
            disabled={sectionSpan >= 2}
            aria-label={zh ? "放大区块至满宽" : "Expand section to full width"}
            className="absolute right-1 top-1/2 z-20 flex size-6 -translate-y-1/2 items-center justify-center rounded-control bg-popover opacity-0 shadow-popover transition-opacity hover:bg-muted focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-0 group-hover/section:opacity-100"
            onClick={() => workbench.setSectionSpan(column, section.id, 2)}
          >
            <HugeIcon icon={Add01Icon} className="size-3.5" />
          </button>
        </>
      ) : null}

      {!section.lockedPreset ? (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={zh ? "拖拽排序区块" : "Drag to reorder section"}
            className="flex size-7 shrink-0 cursor-grab items-center justify-center rounded-control bg-popover text-muted-foreground shadow-card transition-colors hover:text-foreground active:cursor-grabbing"
          >
            <HugeIcon icon={DragDropHorizontalIcon} className="size-3.5" aria-hidden />
          </button>
          <input
            type="text"
            value={displayTitle}
            placeholder={zh ? "区块标题" : "Section title"}
            onChange={(e) =>
              workbench.renameSection(column, section.id, e.target.value)
            }
            className="h-8 min-w-0 flex-1 rounded-control bg-transparent px-2 text-base pc:text-body font-semibold text-foreground transition-colors hover:bg-muted focus:bg-input-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button
            type="button"
            size="compact"
            variant="ghost"
            className="h-7 shrink-0 gap-1 rounded-control bg-muted/60 px-2 text-caption font-medium text-muted-foreground hover:bg-muted hover:text-foreground [&_svg]:size-3.5"
            onClick={() => onOpenAddDialog(section.id)}
          >
            <HugeIcon icon={Add01Icon} className="size-3.5" aria-hidden />
            {zh ? "添加指标" : "Add metric"}
          </Button>
          <button
            type="button"
            aria-label={zh ? "删除区块" : "Delete section"}
            className="flex size-7 shrink-0 items-center justify-center rounded-control bg-destructive-soft text-destructive transition-colors hover:bg-destructive/15"
            onClick={() => workbench.removeSection(column, section.id)}
          >
            <HugeIcon icon={Cancel01Icon} className="size-3.5" />
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-center">
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={zh ? "拖拽排序区块" : "Drag to reorder section"}
            className="flex h-6 cursor-grab items-center rounded-control bg-popover px-2 text-muted-foreground shadow-card transition-colors hover:text-foreground active:cursor-grabbing"
          >
            <HugeIcon icon={DragDropHorizontalIcon} className="size-3.5" aria-hidden />
          </button>
        </div>
      )}

      {section.widgets.length > 0 ? (
        <DndContext
          id={`home-workbench-sec-${column}-${section.id}`}
          sensors={widgetSensors}
          collisionDetection={closestCenter}
          modifiers={
            column === "left" && !singleColumn && sectionSpan !== 1
              ? [restrictToParentElement]
              : [restrictToVerticalAxis, restrictToParentElement]
          }
          autoScroll={{ threshold: { x: 0, y: 0.2 } }}
          onDragEnd={handleWidgetDragEnd}
        >
          <SortableContext
            items={section.widgets.map((w) => w.id)}
            strategy={
              column === "left" && !singleColumn
                ? rectSortingStrategy
                : verticalListSortingStrategy
            }
          >
            <div
              className={cn(
                column === "left" && !singleColumn
                  ? sectionSpan === 1
                    ? "grid grid-cols-1 items-stretch gap-3"
                    : "grid grid-cols-1 items-stretch gap-3 @min-[580px]/home-col:grid-cols-2"
                  : "flex flex-col gap-3",
              )}
            >
              {section.widgets.map((widget) => (
                <SortableWidgetCard
                  key={widget.id}
                  widget={widget}
                  column={column}
                  sectionSpan={sectionSpan}
                  widgetCount={section.widgets.length}
                  singleColumn={singleColumn}
                  locked={Boolean(section.lockedPreset)}
                  zh={zh}
                  onRemove={() =>
                    workbench.removeWidget(column, section.id, widget.id)
                  }
                  onSpanChange={(span) =>
                    workbench.setWidgetSpan(column, section.id, widget.id, span)
                  }
                >
                  {renderWidget(widget)}
                </SortableWidgetCard>
              ))}
            </div>
          </SortableContext>
        </DndContext>
      ) : !section.lockedPreset ? (
        <div className="rounded-card bg-surface py-6 text-center text-caption text-muted-foreground">
          {zh
            ? "点击右上角「添加指标」向该区块添加指标卡"
            : "Click Add metric to add widgets"}
        </div>
      ) : null}
    </section>
  );
}

export function HomeWorkbenchEditableSections({
  column,
  sections,
  singleColumn,
  zh,
  workbench,
  resolveDisplayTitle,
  renderWidget,
}: {
  column: HomeWorkbenchColumn;
  sections: HomeWorkbenchSection[];
  singleColumn: boolean;
  zh: boolean;
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
  resolveDisplayTitle: (section: HomeWorkbenchSection) => string;
  renderWidget: (widget: HomeWidgetItem) => React.ReactNode;
}) {
  const [newTitle, setNewTitle] = useState("");
  const [addDialogSectionId, setAddDialogSectionId] = useState<string | null>(
    null,
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    workbench.reorderSections(column, String(active.id), String(over.id));
  };

  return (
    <>
      <DndContext
        id={`home-workbench-col-${column}`}
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={
          column === "left" && !singleColumn
            ? [restrictToParentElement]
            : [restrictToVerticalAxis, restrictToParentElement]
        }
        autoScroll={{ threshold: { x: 0, y: 0.2 } }}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={sections.map((s) => s.id)}
          strategy={
            column === "left" && !singleColumn
              ? rectSortingStrategy
              : verticalListSortingStrategy
          }
        >
          <div
            className={cn(
              column === "left" && !singleColumn
                ? "grid grid-cols-1 gap-3 @min-[580px]/home-col:grid-cols-2"
                : "flex flex-col gap-3",
            )}
          >
            {sections.map((section) => (
              <SortableWorkbenchSection
                key={section.id}
                section={section}
                displayTitle={resolveDisplayTitle(section)}
                column={column}
                singleColumn={singleColumn}
                zh={zh}
                workbench={workbench}
                onOpenAddDialog={(sectionId) => setAddDialogSectionId(sectionId)}
                renderWidget={renderWidget}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <form
        className="flex items-center gap-2 rounded-surface bg-surface p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!newTitle.trim()) return;
          workbench.addSection(column, newTitle);
          setNewTitle("");
        }}
      >
        <input
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder={
            column === "left"
              ? zh
                ? "新建左栏区块标题..."
                : "New left section title..."
              : zh
                ? "新建右栏区块标题..."
                : "New right section title..."
          }
          className="h-9 min-w-0 flex-1 rounded-control bg-input-surface px-3 text-base pc:text-body text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button
          type="submit"
          size="compact"
          variant="ghost"
          className="h-7 shrink-0 gap-1 rounded-control bg-muted/60 px-2 text-caption font-medium text-muted-foreground hover:bg-muted hover:text-foreground [&_svg]:size-3.5"
        >
          <HugeIcon icon={Add01Icon} className="size-3.5" aria-hidden />
          {zh ? "添加区块" : "Add Section"}
        </Button>
      </form>

      {addDialogSectionId !== null ? (
        <HomeWorkbenchWidgetPickerDialog
          open
          onOpenChange={(open) => {
            if (!open) setAddDialogSectionId(null);
          }}
          column={column}
          currentSectionWidgets={
            sections.find((s) => s.id === addDialogSectionId)?.widgets ?? []
          }
          existingWidgets={[
            ...workbench.config.leftSections.flatMap((s) => s.widgets),
            ...workbench.config.rightSections.flatMap((s) => s.widgets),
          ]}
          onSelectWidget={(widget) => {
            if (!addDialogSectionId) return;
            workbench.addWidgetToSection(column, addDialogSectionId, widget);
          }}
          onRemoveWidget={(widgetId) => {
            if (!addDialogSectionId) return;
            workbench.removeWidget(column, addDialogSectionId, widgetId);
          }}
        />
      ) : null}
    </>
  );
}

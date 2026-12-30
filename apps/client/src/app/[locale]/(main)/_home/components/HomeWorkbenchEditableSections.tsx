"use client";

import {
  finishWorkbenchDrag,
  SectionLanding,
  restrictSection,
  useWidgetDrag,
  WidgetDragList,
  WidgetInsertion,
  workbenchCollision,
  workbenchKeyboardCoordinates,
} from "./HomeWidgetDrag";
import { HomeEditChartSettings } from "./HomeEditChartSettings";
import { HomeSectionToggle, useSortableSection } from "./HomeSectionToggle";
import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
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
import { DeferredMount } from "@/components/deferred-mount";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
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
  workbench,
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
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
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
    isDragging,
    shifting,
    setActivatorNodeRef,
  } = useWidgetDrag(widget, !draggable);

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
      data-widget-id={widget.id}
      data-widget-lifted={isDragging || undefined}
      style={{
        transform: CSS.Transform.toString(transformWithoutScale),
      }}
      className={cn(
        "group/widget relative h-full min-w-0 overflow-visible",
        column === "left" &&
          !singleColumn &&
          widgetSpanClass(normalizedSpan, sectionSpan),
        draggable && "select-none",
        shifting && "motion-safe:transition-transform motion-safe:duration-150",
        isDragging && "pointer-events-none z-30 rounded-card bg-card shadow-xl ring-1 ring-brand/50",
      )}
      onPointerDown={draggable ? (event) => {
        if (!event.currentTarget.contains(event.target as Node)) return;
        if (event.target instanceof Element && event.target.closest("button:disabled")) return;
        listeners?.onPointerDown?.(event);
      } : undefined}
    >
      {draggable ? (
        <>
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            onKeyDown={event => listeners?.onKeyDown?.(event)}
            aria-label={zh ? "拖拽排序指标" : "Drag to reorder widget"}
            data-tap-feedback="false"
            className="absolute left-1/2 top-0.5 z-30 flex h-8 w-10 -translate-x-1/2 cursor-grab touch-none items-center justify-center rounded-control focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing pointer-coarse:top-0 pointer-coarse:h-10"
          >
            <span className="pointer-events-none flex h-5 items-center rounded-control bg-popover px-2 shadow-popover">
              <HugeIcon icon={DragDropHorizontalIcon} className="size-3.5 text-muted-foreground" aria-hidden />
            </span>
          </button>

          {canResizeWidth ? (
            <>
              <button
                type="button"
                disabled={normalizedSpan <= 1}
                aria-label={zh ? "缩小指标宽度" : "Shrink widget"}
                className="absolute left-0 top-1/2 z-20 flex size-8 -translate-y-1/2 items-center justify-center rounded-control enabled:hover:[&>span]:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:size-10"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSpanChange(1);
                }}
              >
                <span className="pointer-events-none flex size-6 items-center justify-center rounded-control bg-popover shadow-popover">
                  <HugeIcon icon={Remove01Icon} className="size-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={normalizedSpan >= 2}
                aria-label={zh ? "放大指标宽度" : "Expand widget"}
                className="absolute right-0 top-1/2 z-20 flex size-8 -translate-y-1/2 items-center justify-center rounded-control enabled:hover:[&>span]:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:size-10"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSpanChange(2);
                }}
              >
                <span className="pointer-events-none flex size-6 items-center justify-center rounded-control bg-popover shadow-popover">
                  <HugeIcon icon={Add01Icon} className="size-3.5" />
                </span>
              </button>
            </>
          ) : null}

          <div className="absolute right-1 top-1 z-30 flex items-center gap-1 pointer-coarse:right-0 pointer-coarse:top-0">
            <HomeEditChartSettings widget={widget} column={column} workbench={workbench} />
            <button
              type="button"
              aria-label={zh ? "移除指标" : "Remove widget"}
              className="flex size-8 items-center justify-center rounded-control hover:[&>span]:bg-destructive/15 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-10"
              onPointerDown={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                onRemove();
              }}
            >
              <span className="pointer-events-none flex size-6 items-center justify-center rounded-control bg-destructive-soft text-destructive shadow-popover">
                <HugeIcon icon={Cancel01Icon} className="size-3.5" aria-hidden />
              </span>
            </button>
          </div>
        </>
      ) : null}

      <HomeEditModeContentGuard isEditing frost draggable={draggable}>
        {children}
      </HomeEditModeContentGuard>
    </div>
  );
}

function SortableWorkbenchSection({
  section,
  initialPreviewIds,
  displayTitle,
  column,
  singleColumn,
  zh,
  workbench,
  onOpenAddDialog,
  renderWidget,
  widgetTitle,
}: {
  section: HomeWorkbenchSection;
  initialPreviewIds: ReadonlySet<string>;
  displayTitle: string;
  column: HomeWorkbenchColumn;
  singleColumn: boolean;
  zh: boolean;
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
  onOpenAddDialog: (sectionId: string) => void;
  widgetTitle: (widget: HomeWidgetItem) => string;
  renderWidget: (widget: HomeWidgetItem) => React.ReactNode;
}) {
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    setActivatorNodeRef,
    listRef,
    collapsed,
    toggle,
  } = useSortableSection(section);

  const transformWithoutScale = transform
    ? { ...transform, scaleX: 1, scaleY: 1 }
    : null;

  const sectionSpan: HomeSectionSpan = section.lockedPreset
    ? 2
    : normalizeHomeSectionSpan(section.span);

  const widthAction = t(sectionSpan === 2 ? "shrinkSectionAria" : "widenSectionAria");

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
        collapsed && "w-full self-start",
        isDragging && "pointer-events-none z-30 shadow-xl ring-1 ring-brand/50",
      )}
    >
      {!section.lockedPreset ? (
        <div className="@container/section relative flex items-center gap-1">
          {collapsed && <WidgetInsertion id={section.id} />}
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={zh ? "拖拽排序区块" : "Drag to reorder section"}
            data-tap-feedback="false"
            className="flex size-7 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-control bg-popover text-muted-foreground shadow-card transition-colors hover:text-foreground active:cursor-grabbing pointer-coarse:size-11"
          >
            <HugeIcon icon={DragDropHorizontalIcon} className="size-3.5" aria-hidden />
          </button>
          {column === "left" && !singleColumn && (
            <button
              type="button"
              aria-label={widthAction}
              title={widthAction}
              className="hidden size-7 shrink-0 items-center justify-center rounded-control bg-popover text-foreground shadow-card transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11 @min-[580px]/home-col:flex"
              onClick={() => workbench.setSectionSpan(column, section.id, sectionSpan === 2 ? 1 : 2)}
            >
              <HugeIcon icon={sectionSpan === 2 ? Remove01Icon : Add01Icon} className="size-3.5" aria-hidden />
            </button>
          )}
          <input
            type="text"
            value={displayTitle}
            aria-label={t("sectionTitlePlaceholder")}
            placeholder={t("sectionTitlePlaceholder")}
            onChange={(e) =>
              workbench.renameSection(column, section.id, e.target.value)
            }
            className="h-8 min-w-0 flex-1 truncate rounded-control bg-transparent px-1 text-base pc:text-body font-semibold text-foreground transition-colors hover:bg-muted focus:bg-input-surface focus:text-clip focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <HomeSectionToggle title={displayTitle} collapsed={collapsed} onToggle={toggle} />
          <Button
            type="button"
            size="compact"
            variant="ghost"
            className="h-7 shrink-0 gap-1 rounded-control bg-muted/60 px-2 text-caption font-medium text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:ms-0.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11 [&_svg]:size-3.5"
            aria-label={t("addMetricAria", { title: displayTitle.trim() || t("sectionTitlePlaceholder") })}
            title={t("addMetricAction")}
            onClick={() => onOpenAddDialog(section.id)}
          >
            <HugeIcon icon={Add01Icon} className="size-3.5" aria-hidden />
            <span className="max-w-[34cqi] truncate">
              {t("addMetricShort")}
            </span>
          </Button>
          <button
            type="button"
            aria-label={t("deleteSectionAria", { title: displayTitle.trim() || t("sectionTitlePlaceholder") })}
            className="ms-1 flex size-7 shrink-0 items-center justify-center rounded-control bg-destructive-soft text-destructive transition-colors hover:bg-destructive/15 pointer-coarse:ms-2 pointer-coarse:size-11"
            onClick={() => workbench.removeSection(column, section.id)}
          >
            <HugeIcon icon={Cancel01Icon} className="size-3.5" aria-hidden />
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-center">
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={zh ? "拖拽排序区块" : "Drag to reorder section"}
            data-tap-feedback="false"
            className="flex h-6 cursor-grab touch-none items-center rounded-control bg-popover px-2 text-muted-foreground shadow-card transition-colors hover:text-foreground active:cursor-grabbing"
          >
            <HugeIcon icon={DragDropHorizontalIcon} className="size-3.5" aria-hidden />
          </button>
        </div>
      )}

      {collapsed ? null : section.widgets.length > 0 ? (
        <WidgetDragList
          listRef={listRef}
          section={section}
          grid={column === "left" && !singleColumn && sectionSpan === 2}
        >
          {section.widgets.map((widget) => (
            <SortableWidgetCard
              key={widget.id}
              workbench={workbench}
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
              {/* Keep every drag target and title available. Only charts near the
                  viewport need to mount their data subscriptions. */}
              {initialPreviewIds.has(widget.id) ? (
                renderWidget(widget)
              ) : (
                <DeferredMount
                  className="h-full"
                  fallback={
                    <div
                      data-edit-preview
                      className={cn(
                        "rounded-card bg-card p-3 shadow-card",
                        column === "left" ? "h-[288px]" : "h-32",
                      )}
                    >
                      <span data-home-widget-title className="text-sm text-foreground">
                        {widgetTitle(widget)}
                      </span>
                    </div>
                  }
                >
                  {renderWidget(widget)}
                </DeferredMount>
              )}
            </SortableWidgetCard>
          ))}
        </WidgetDragList>
      ) : !section.lockedPreset ? (
        <div className="relative rounded-card bg-surface py-6 text-center text-caption text-muted-foreground">
          <WidgetInsertion id={section.id} />
          {t("emptySectionHint")}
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
  widgetTitle,
}: {
  column: HomeWorkbenchColumn;
  sections: HomeWorkbenchSection[];
  singleColumn: boolean;
  zh: boolean;
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
  resolveDisplayTitle: (section: HomeWorkbenchSection) => string;
  widgetTitle: (widget: HomeWidgetItem) => string;
  renderWidget: (widget: HomeWidgetItem) => React.ReactNode;
}) {
  // Keep the first screen's previews keyed by ID for the entire edit session.
  // Reordering a card must not swap its tree or reset its local chart state.
  const [initialPreviewIds] = useState(() => new Set(
    sections
      .flatMap((section) => section.widgets)
      .slice(0, column === "left" ? 3 : 6)
      .map((widget) => widget.id),
  ));
  const [newTitle, setNewTitle] = useState("");
  const [addDialogSectionId, setAddDialogSectionId] = useState<string | null>(
    null,
  );

  const sensors = useSensors(
    useSensor(KeyboardSensor, { coordinateGetter: workbenchKeyboardCoordinates }),
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  return (
    <>
      <DndContext
        id={`home-workbench-col-${column}`}
        sensors={sensors}
        collisionDetection={workbenchCollision}
        modifiers={
          column === "left" && !singleColumn
            ? [restrictSection]
            : [restrictToVerticalAxis, restrictSection]
        }
        autoScroll={{ threshold: { x: 0, y: 0.2 } }}
        onDragEnd={(event) => finishWorkbenchDrag(event, column, workbench)}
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
              "relative",
              column === "left" && !singleColumn
                ? "grid grid-cols-1 gap-3 @min-[580px]/home-col:grid-cols-2"
                : "flex flex-col gap-3",
            )}
          >
            {sections.map((section) => (
              <SortableWorkbenchSection
                key={section.id}
                section={section}
                initialPreviewIds={initialPreviewIds}
                widgetTitle={widgetTitle}
                displayTitle={resolveDisplayTitle(section)}
                column={column}
                singleColumn={singleColumn}
                zh={zh}
                workbench={workbench}
                onOpenAddDialog={(sectionId) => setAddDialogSectionId(sectionId)}
                renderWidget={renderWidget}
              />
            ))}
            <SectionLanding sections={sections} />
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

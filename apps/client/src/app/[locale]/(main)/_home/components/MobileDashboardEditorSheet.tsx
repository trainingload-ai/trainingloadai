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
import { memo, useCallback, useDeferredValue, useId, useRef, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Add01Icon,
  Cancel01Icon,
  DragDropHorizontalIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import type { HomeWidgetItem, HomeWorkbenchSection } from "@shared/home-workbench";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MOBILE_MEDIA_QUERY, useMobileOnlyOpen } from "@/hooks/use-mobile";
import type {
  HomeWorkbenchColumn,
  useHomeWorkbenchConfig,
} from "@/hooks/useHomeWorkbenchConfig";
import {
  restrictToVerticalAxis,
} from "@/lib/dnd-modifiers";
import { cn } from "@/lib/utils";
import {
  HomeWorkbenchWidgetPickerDialog,
  resolveHomeSectionDisplayTitle,
  resolveHomeWidgetTitle,
} from "./HomeWorkbenchWidgetPickerDialog";

type WorkbenchHook = ReturnType<typeof useHomeWorkbenchConfig>;

const SWIPE_HORIZONTAL_THRESHOLD_PX = 48;
const SWIPE_HORIZONTAL_RATIO = 1.4;
const SWIPE_AXIS_LOCK_PX = 10;

export function shouldSwitchTabOnSwipe({
  dx,
  dy,
  activeColumn,
}: {
  dx: number;
  dy: number;
  activeColumn: HomeWorkbenchColumn;
}): HomeWorkbenchColumn | null {
  if (Math.abs(dx) <= SWIPE_HORIZONTAL_THRESHOLD_PX) return null;
  if (Math.abs(dx) <= Math.abs(dy) * SWIPE_HORIZONTAL_RATIO) return null;
  if (dx < 0 && activeColumn === "left") return "right";
  if (dx > 0 && activeColumn === "right") return "left";
  return null;
}

export function isTouchFromDndHandle(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") {
    return false;
  }
  return Boolean((target as Element).closest('[data-dnd-handle="true"]'));
}

function isTouchFromEditableControl(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") {
    return false;
  }
  return Boolean(
    (target as Element).closest('input, textarea, [contenteditable="true"]'),
  );
}

function useMobileVerticalDndSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: workbenchKeyboardCoordinates,
    }),
  );
}

function CompactSortableWidgetRow({
  column,
  workbench,
  widget,
  title,
  onRemove,
}: {
  widget: HomeWidgetItem;
  column: HomeWorkbenchColumn;
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
  title: string;
  onRemove: () => void;
}) {
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    isDragging,
    shifting,
    setActivatorNodeRef,
  } = useWidgetDrag(widget);

  const transformWithoutScale = transform
    ? { ...transform, x: 0, scaleX: 1, scaleY: 1 }
    : null;

  return (
    <div
      ref={setNodeRef}
      data-mobile-editor-widget-row={widget.id}
      style={{
        transform: CSS.Transform.toString(transformWithoutScale),
      }}
      className={cn(
        "relative flex min-h-12 items-center gap-2 rounded-control bg-card px-2 py-1 shadow-card transition-shadow",
        shifting && "motion-safe:transition-transform motion-safe:duration-150",
        isDragging && "pointer-events-none z-30 shadow-lg ring-1 ring-brand/50",
      )}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        data-dnd-handle="true"
        aria-label={t("dragWidgetAria", { title })}
        style={{ WebkitUserSelect: "none" }}
        data-tap-feedback="false"
        className="flex size-11 -ml-1 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        {...attributes}
        {...listeners}
      >
        <HugeIcon icon={DragDropHorizontalIcon} className="size-4" aria-hidden="true" />
      </button>

      <span className="min-w-0 flex-1 truncate text-body font-medium text-foreground">
        {title}
      </span>

      <HomeEditChartSettings widget={widget} column={column} workbench={workbench} />
      <button
        type="button"
        aria-label={t("removeWidgetAria", { title })}
        title={t("removeWidgetAria", { title })}
        onClick={onRemove}
        className="tap-feedback flex size-8 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-destructive-soft hover:text-destructive active:bg-destructive-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <HugeIcon icon={Cancel01Icon} className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function CompactSortableSectionCard({
  section,
  displayTitle,
  column,
  zh,
  workbench,
  onOpenAddMetric,
}: {
  section: HomeWorkbenchSection;
  displayTitle: string;
  column: HomeWorkbenchColumn;
  zh: boolean;
  workbench: WorkbenchHook;
  onOpenAddMetric: (column: HomeWorkbenchColumn, sectionId: string) => void;
}) {
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  const tWidgets = useTranslations("V2HomePage.workbenchWidgets");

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
    ? { ...transform, x: 0, scaleX: 1, scaleY: 1 }
    : null;

  const isLocked = Boolean(section.lockedPreset);
  const lockedLabel =
    isLocked && section.widgets[0]
      ? resolveHomeWidgetTitle(section.widgets[0], tWidgets, zh)
      : displayTitle;
  const accessibleTitle = (isLocked ? lockedLabel : displayTitle) || section.id;

  return (
    <section
      ref={setNodeRef}
      data-mobile-editor-section={section.id}
      style={{
        transform: CSS.Transform.toString(transformWithoutScale),
        transition: isDragging ? undefined : transition,
      }}
      className={cn(
        "space-y-2 rounded-surface bg-surface p-2 transition-shadow",
        isDragging && "pointer-events-none z-30 shadow-lg ring-1 ring-brand/50",
      )}
    >
      {isLocked ? (
        <div className="flex min-h-12 items-center gap-2 rounded-control bg-card px-2 py-1 shadow-card">
          <button
            type="button"
            ref={setActivatorNodeRef}
            data-dnd-handle="true"
            aria-label={t("dragSectionAria", { title: accessibleTitle })}
            style={{ WebkitUserSelect: "none" }}
            data-tap-feedback="false"
            className="flex size-11 -ml-1 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            {...attributes}
            {...listeners}
          >
            <HugeIcon icon={DragDropHorizontalIcon} className="size-4" aria-hidden="true" />
          </button>
          <span className="min-w-0 flex-1 truncate text-body font-semibold text-foreground">
            {lockedLabel}
          </span>
          <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-caption text-muted-foreground">
            {t("lockedSectionBadge")}
          </span>
        </div>
      ) : (
        <>
          <div className="@container/editor-row relative -mx-2 flex min-h-11 items-center max-[352px]:-mx-3 [&_button]:ring-inset">
            {collapsed && <WidgetInsertion id={section.id} />}
            <button
              type="button"
              ref={setActivatorNodeRef}
              data-dnd-handle="true"
              aria-label={t("dragSectionAria", { title: accessibleTitle })}
              style={{ WebkitUserSelect: "none" }}
              data-tap-feedback="false"
              className="flex size-11 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...attributes}
              {...listeners}
            >
              <span className="pointer-events-none flex h-6 w-7 items-center justify-center rounded-control bg-popover shadow-card">
                <HugeIcon icon={DragDropHorizontalIcon} className="size-3.5" aria-hidden />
              </span>
            </button>

            <input
              type="text"
              value={displayTitle}
              placeholder={t("sectionTitlePlaceholder")}
              aria-label={t("sectionTitlePlaceholder")}
              onChange={(event) =>
                workbench.renameSection(column, section.id, event.target.value)
              }
              className="h-11 min-w-0 flex-1 truncate rounded-control bg-transparent px-0 text-base pc:h-9 pc:text-body font-semibold text-foreground placeholder:text-muted-foreground transition-colors hover:bg-card/60 focus:bg-card focus:text-clip focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />

            <div className="flex shrink-0 items-center">
              <HomeSectionToggle mobile title={displayTitle} collapsed={collapsed} onToggle={toggle} />
              <button
                type="button"
                aria-label={t("addMetricAria", { title: accessibleTitle })}
                title={t("addMetricAria", { title: accessibleTitle })}
                onClick={() => onOpenAddMetric(column, section.id)}
                className="tap-feedback ms-0.5 flex h-11 min-w-11 shrink-0 items-center justify-center rounded-control text-caption font-medium text-muted-foreground transition-colors hover:bg-card hover:text-foreground active:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring @min-[320px]/editor-row:ms-1.5"
              >
                <span aria-hidden="true" className="pointer-events-none flex h-8 min-w-8 items-center justify-center gap-0.5 rounded-control bg-popover px-0.5 text-foreground shadow-card @min-[320px]/editor-row:gap-1 @min-[320px]/editor-row:px-1.5 @min-[320px]/editor-row:text-sm @min-[352px]/editor-row:px-2">
                  <HugeIcon icon={Add01Icon} className="size-3.5 @min-[320px]/editor-row:size-4" />
                  <span className={cn("max-w-[23cqi] truncate", !zh && "hidden @min-[320px]/editor-row:block")}>
                    {t("addMetricShort")}
                  </span>
                </span>
              </button>

              <button
                type="button"
                aria-label={t("deleteSectionAria", { title: accessibleTitle })}
                title={t("deleteSectionAria", { title: accessibleTitle })}
                onClick={() => workbench.removeSection(column, section.id)}
                className="tap-feedback ms-1.5 flex size-11 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-destructive-soft hover:text-destructive active:bg-destructive-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring @min-[320px]/editor-row:ms-3"
              >
                <span className="pointer-events-none flex size-8 items-center justify-center rounded-control bg-destructive-soft text-destructive shadow-card">
                  <HugeIcon icon={Cancel01Icon} className="size-4" aria-hidden />
                </span>
              </button>
            </div>
          </div>

          {collapsed ? null : section.widgets.length > 0 ? (
            <WidgetDragList section={section} listRef={listRef} compact>
              {section.widgets.map((widget) => (
                <CompactSortableWidgetRow
                  column={column}
                  workbench={workbench}
                  key={widget.id}
                  widget={widget}
                  title={resolveHomeWidgetTitle(widget, tWidgets, zh)}
                  onRemove={() =>
                    workbench.removeWidget(column, section.id, widget.id)
                  }
                />
              ))}
            </WidgetDragList>
          ) : (
            <p className="relative rounded-control bg-card/60 px-3 py-3 text-center text-caption text-muted-foreground">
              <WidgetInsertion id={section.id} />
              {t("emptySectionHint")}
            </p>
          )}
        </>
      )}
    </section>
  );
}

const MobileEditorColumnPane = memo(function MobileEditorColumnPane({
  column,
  sections,
  zh,
  workbench,
  onOpenAddMetric,
}: {
  column: HomeWorkbenchColumn;
  sections: HomeWorkbenchSection[];
  zh: boolean;
  workbench: WorkbenchHook;
  onOpenAddMetric: (column: HomeWorkbenchColumn, sectionId: string) => void;
}) {
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  const tSections = useTranslations("V2HomePage.workbenchSections");
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const sectionSensors = useMobileVerticalDndSensors();

  return (
    <div className="flex flex-col gap-3 pb-6">
      <DndContext
        id={`mobile-home-editor-col-${column}`}
        sensors={sectionSensors}
        collisionDetection={workbenchCollision}
        modifiers={[restrictToVerticalAxis, restrictSection]}
        autoScroll={{ threshold: { x: 0, y: 0.2 } }}
        onDragEnd={(event) => finishWorkbenchDrag(event, column, workbench)}
      >
        <SortableContext
          items={sections.map((section) => section.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="relative flex flex-col gap-3">
            {sections.map((section) => (
              <CompactSortableSectionCard
                key={section.id}
                section={section}
                displayTitle={resolveHomeSectionDisplayTitle(
                  section,
                  tSections,
                )}
                column={column}
                zh={zh}
                workbench={workbench}
                onOpenAddMetric={onOpenAddMetric}
              />
            ))}
            <SectionLanding sections={sections} />
          </div>
        </SortableContext>
      </DndContext>

      <form
        className="flex items-center gap-2 rounded-surface bg-surface p-2"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = newSectionTitle.trim();
          if (!trimmed) return;
          workbench.addSection(column, trimmed);
          setNewSectionTitle("");
        }}
      >
        <input
          type="text"
          value={newSectionTitle}
          onChange={(event) => setNewSectionTitle(event.target.value)}
          placeholder={t("newSectionPlaceholder")}
          aria-label={t("newSectionPlaceholder")}
          className="h-11 min-w-0 flex-1 rounded-control bg-card px-3 text-base pc:h-10 pc:text-body text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button
          type="submit"
          size="touch-sm"
          variant="default"
          disabled={!newSectionTitle.trim()}
          className="shrink-0 gap-1 font-medium"
        >
          <HugeIcon icon={Add01Icon} className="size-4" aria-hidden="true" />
          <span>{t("addSection")}</span>
        </Button>
      </form>
    </div>
  );
});

// Let the visible list paint before preparing the second set of drag sensors.
// A tab press or a swipe can reveal the right column immediately.
function StatusPane({ visible, children }: { visible: boolean; children: React.ReactNode }) {
  const ready = useDeferredValue(true, false);
  return visible || ready ? children : null;
}

type SwipeTrackingState = {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  lockedAxis: "x" | "y" | null;
};

export function MobileDashboardEditorSheet({
  open,
  onCancel,
  onSave,
  workbench,
}: {
  open: boolean;
  onCancel: () => void;
  onSave: () => void;
  workbench: WorkbenchHook;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  const [activeColumn, setActiveColumn] = useState<HomeWorkbenchColumn>("left");
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [pickerTarget, setPickerTarget] = useState<{
    column: HomeWorkbenchColumn;
    sectionId: string;
  } | null>(null);
  const openPicker = useCallback((column: HomeWorkbenchColumn, sectionId: string) => {
    setPickerTarget({ column, sectionId });
  }, []);
  const editorTrack = useRef<HTMLDivElement>(null);
  const swipeStateRef = useRef<SwipeTrackingState | null>(null);
  const baseId = useId();
  const leftTabId = `${baseId}-tab-left`;
  const rightTabId = `${baseId}-tab-right`;

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setPickerTarget(null);
      setSwipeOffsetX(0);
      swipeStateRef.current = null;
      onCancel();
    }
  };

  const mobileOpen = useMobileOnlyOpen(
    open,
    handleOpenChange,
    MOBILE_MEDIA_QUERY,
  );

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) {
      swipeStateRef.current = null;
      setSwipeOffsetX(0);
      return;
    }
    if (
      isTouchFromDndHandle(event.target) ||
      isTouchFromEditableControl(event.target)
    ) {
      swipeStateRef.current = null;
      setSwipeOffsetX(0);
      return;
    }
    const touch = event.touches[0];
    swipeStateRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      lastY: touch.clientY,
      lockedAxis: null,
    };
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const state = swipeStateRef.current;
    if (!state || event.touches.length !== 1) return;

    const touch = event.touches[0];
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    state.lastX = touch.clientX;
    state.lastY = touch.clientY;

    if (!state.lockedAxis) {
      if (Math.abs(dx) < SWIPE_AXIS_LOCK_PX && Math.abs(dy) < SWIPE_AXIS_LOCK_PX) {
        return;
      }
      if (Math.abs(dx) > Math.abs(dy) * SWIPE_HORIZONTAL_RATIO) {
        state.lockedAxis = "x";
      } else {
        state.lockedAxis = "y";
        setSwipeOffsetX(0);
        return;
      }
    }

    if (state.lockedAxis !== "x") return;

    const draggingPastEdge =
      (activeColumn === "left" && dx > 0) ||
      (activeColumn === "right" && dx < 0);
    const damped = draggingPastEdge ? dx * 0.2 : dx;
    setSwipeOffsetX(Math.max(-140, Math.min(140, damped)));
  };

  const finishSwipe = (cancelled: boolean) => {
    const state = swipeStateRef.current;
    swipeStateRef.current = null;
    setSwipeOffsetX(0);

    if (cancelled || !state || state.lockedAxis === "y") return;
    const dx = state.lastX - state.startX;
    const dy = state.lastY - state.startY;
    const nextColumn = shouldSwitchTabOnSwipe({ dx, dy, activeColumn });
    if (nextColumn) {
      setActiveColumn(nextColumn);
    }
  };

  const handleSave = () => {
    setPickerTarget(null);
    setSwipeOffsetX(0);
    swipeStateRef.current = null;
    onSave();
  };

  return (
    <>
      <Dialog open={mobileOpen} onOpenChange={handleOpenChange}>
        <DialogContent
          onEscapeKeyDown={(event) => {
            // Escape cancels the active dnd-kit gesture before it can dismiss the draft.
            if (editorTrack.current?.querySelector('[data-dnd-handle][aria-pressed="true"]')) {
              event.preventDefault();
            }
          }}
          showCloseButton={false}
          showFallbackTitle={false}
          className="fixed inset-0 top-0 right-0 bottom-0 left-0 flex h-[100dvh] max-h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none bg-background p-0 text-foreground shadow-none overscroll-contain tablet:hidden pc:inset-0 pc:max-h-[100dvh] pc:max-w-none pc:translate-x-0 pc:translate-y-0 pc:rounded-none pc:p-0"
        >
          <header className="shrink-0 border-b border-divider bg-background pt-[env(safe-area-inset-top,0px)]">
            <div className="grid h-12 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-4">
              <div className="flex items-center justify-start">
                <button
                  type="button"
                  aria-label={t("cancel")}
                  title={t("cancel")}
                  onClick={() => handleOpenChange(false)}
                  className="tap-feedback flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface hover:text-foreground active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <HugeIcon icon={Cancel01Icon} className="size-5" aria-hidden="true" />
                </button>
              </div>

              <div className="min-w-0 px-2 text-center">
                <DialogTitle className="truncate text-mobile-headline font-semibold leading-tight text-foreground">
                  {t("editDashboard")}
                </DialogTitle>
                <p className="truncate text-caption leading-tight text-muted-foreground">
                  {t(`presetNames.${workbench.config.presetId}`)}
                </p>
                <DialogDescription className="sr-only">
                  {t("editDashboardAria")}
                </DialogDescription>
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  aria-label={t("done")}
                  title={t("done")}
                  onClick={handleSave}
                  className="tap-feedback flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary/90 active:bg-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <HugeIcon icon={Tick02Icon} className="size-[18px]" strokeWidth={2.25} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="px-4 pb-3 pt-1">
              <Tabs
                value={activeColumn}
                onValueChange={(value) => {
                  setSwipeOffsetX(0);
                  setActiveColumn(value as HomeWorkbenchColumn);
                }}
              >
                <TabsList
                  aria-label={t("columnTabsAria")}
                  className="grid h-10 w-full grid-cols-2 rounded-control bg-muted p-1"
                >
                  <TabsTrigger
                    id={leftTabId}
                    value="left"
                    className="h-8 rounded-compact text-body"
                  >
                    {t("mainChartsTab")}
                  </TabsTrigger>
                  <TabsTrigger
                    id={rightTabId}
                    value="right"
                    className="h-8 rounded-compact text-body"
                  >
                    {t("statusMetricsTab")}
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </header>

          <div
            data-mobile-editor-swipe-area="true"
            className="relative min-h-0 flex-1 overflow-hidden"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={() => finishSwipe(false)}
            onTouchCancel={() => finishSwipe(true)}
          >
            <div
              ref={editorTrack}
              data-mobile-editor-track="true"
              data-active-column={activeColumn}
              style={{
                transform: `translateX(calc(${activeColumn === "left" ? "0%" : "-50%"} + ${swipeOffsetX}px))`,
              }}
              className={cn(
                "flex h-full w-[200%]",
                swipeOffsetX === 0 &&
                  "transition-transform duration-200 ease-out motion-reduce:transition-none",
              )}
            >
              <div
                role="tabpanel"
                aria-labelledby={leftTabId}
                aria-hidden={activeColumn !== "left"}
                inert={activeColumn !== "left" || undefined}
                className="h-full w-1/2 shrink-0 overflow-y-auto overscroll-y-contain px-4 pt-3 pb-safe"
              >
                <MobileEditorColumnPane
                  column="left"
                  sections={workbench.config.leftSections}
                  zh={zh}
                  workbench={workbench}
                  onOpenAddMetric={openPicker}
                />
              </div>

              <div
                role="tabpanel"
                aria-labelledby={rightTabId}
                aria-hidden={activeColumn !== "right"}
                inert={activeColumn !== "right" || undefined}
                className="h-full w-1/2 shrink-0 overflow-y-auto overscroll-y-contain px-4 pt-3 pb-safe"
              >
                <StatusPane visible={activeColumn === "right" || swipeOffsetX !== 0}>
                  <MobileEditorColumnPane
                    column="right"
                    sections={workbench.config.rightSections}
                    zh={zh}
                    workbench={workbench}
                    onOpenAddMetric={openPicker}
                  />
                </StatusPane>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <HomeWorkbenchWidgetPickerDialog
        open={pickerTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPickerTarget(null);
        }}
        column={pickerTarget?.column ?? activeColumn}
        currentSectionWidgets={
          pickerTarget
            ? ((pickerTarget.column === "left"
                ? workbench.config.leftSections
                : workbench.config.rightSections
              ).find((section) => section.id === pickerTarget.sectionId)?.widgets ??
              [])
            : []
        }
        existingWidgets={[
          ...workbench.config.leftSections.flatMap((s) => s.widgets),
          ...workbench.config.rightSections.flatMap((s) => s.widgets),
        ]}
        onSelectWidget={(widget) => {
          if (!pickerTarget) return;
          workbench.addWidgetToSection(
            pickerTarget.column,
            pickerTarget.sectionId,
            widget,
          );
        }}
        onRemoveWidget={(widgetId) => {
          if (!pickerTarget) return;
          workbench.removeWidget(
            pickerTarget.column,
            pickerTarget.sectionId,
            widgetId,
          );
        }}
      />
    </>
  );
}

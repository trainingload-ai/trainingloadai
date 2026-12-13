"use client";

import React from "react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import {
  restrictToParentElement,
  restrictToVerticalAxis,
} from "@/lib/dnd-modifiers";
import type {
  FitnessStatusLayoutItem,
  FitnessStatusMetricKey,
} from "@/hooks/useFitnessStatusConfig";
import { FitnessStatusStatCard } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/components/FitnessStatusStatCard";
import {
  SortableFitnessStatCard,
  getSpanClass,
  type FitnessStatCard,
} from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/components/SortableFitnessStatCard";
import { FitnessStatusAddMetricDialog } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/components/FitnessStatusAddMetricDialog";
import { FITNESS_STATUS_METRIC_KEYS } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/fitness-status-model";
import { MAX_HOME_METRICS } from "@/hooks/useHomeCurrentStateLayout";

export function FitnessStateMiniCardsEditor({
  draftLayout,
  setDraftLayout,
  statsByKey,
  emptyLabel,
  headerBadge,
  subContent,
  valueAccessory,
  addDialogOpen,
  onAddDialogOpenChange,
}: {
  draftLayout: FitnessStatusLayoutItem[];
  setDraftLayout: (next: FitnessStatusLayoutItem[]) => void;
  statsByKey: Map<FitnessStatusMetricKey, FitnessStatCard>;
  emptyLabel: string;
  headerBadge: (stat: FitnessStatCard) => React.ReactNode;
  subContent: (stat: FitnessStatCard) => React.ReactNode;
  valueAccessory: (stat: FitnessStatCard) => React.ReactNode;
  addDialogOpen: boolean;
  onAddDialogOpenChange: (open: boolean) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );
  const [activeDragKey, setActiveDragKey] =
    React.useState<FitnessStatusMetricKey | null>(null);

  const selectedMetricKeys = React.useMemo(
    () => new Set(draftLayout.map((item) => item.key)),
    [draftLayout],
  );

  const handleDragEnd = React.useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const oldIndex = draftLayout.findIndex((i) => i.key === active.id);
      const newIndex = draftLayout.findIndex((i) => i.key === over.id);
      if (oldIndex === -1 || newIndex === -1) return;
      setDraftLayout(arrayMove(draftLayout, oldIndex, newIndex));
    },
    [draftLayout, setDraftLayout],
  );

  const handleDragStart = React.useCallback((event: DragStartEvent) => {
    setActiveDragKey(event.active.id as FitnessStatusMetricKey);
  }, []);

  const handleDragCancel = React.useCallback(() => {
    setActiveDragKey(null);
  }, []);

  const activeDragItem = React.useMemo(() => {
    if (!activeDragKey) return null;
    const item = draftLayout.find((x) => x.key === activeDragKey);
    if (!item) return null;
    const stat = statsByKey.get(item.key);
    if (!stat) return null;
    return { item, stat };
  }, [activeDragKey, draftLayout, statsByKey]);

  return (
    <>
      <DndContext
        id="fitness-state-mini-cards-dnd"
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis, restrictToParentElement]}
        autoScroll={{ threshold: { x: 0, y: 0.2 } }}
        onDragStart={handleDragStart}
        onDragEnd={(e) => {
          handleDragEnd(e);
          setActiveDragKey(null);
        }}
        onDragCancel={() => {
          handleDragCancel();
          setActiveDragKey(null);
        }}
      >
        <SortableContext
          items={draftLayout.map((i) => i.key)}
          strategy={verticalListSortingStrategy}
        >
          <div className="flex flex-col gap-4">
            {draftLayout.length === 0 ? (
              <div className="rounded-card bg-surface px-4 py-8 text-center text-caption text-muted-foreground">
                {emptyLabel}
              </div>
            ) : null}
            {draftLayout.map((item) => {
              const stat = statsByKey.get(item.key);
              if (!stat) return null;
              return (
                <SortableFitnessStatCard
                  key={item.key}
                  stat={stat}
                  span={1}
                  showSpanControls={false}
                  headerBadge={headerBadge(stat)}
                  subContent={subContent(stat)}
                  valueAccessory={valueAccessory(stat)}
                  onSpanChange={() => {}}
                  onRemove={() => {
                    setDraftLayout(
                      draftLayout.filter((x) => x.key !== item.key),
                    );
                  }}
                />
              );
            })}
          </div>
        </SortableContext>
        <DragOverlay adjustScale={false}>
          {activeDragItem ? (
            <div className={getSpanClass(1)}>
              <FitnessStatusStatCard
                stat={activeDragItem.stat}
                headerBadge={headerBadge(activeDragItem.stat)}
                subContent={subContent(activeDragItem.stat)}
                valueAccessory={valueAccessory(activeDragItem.stat)}
                rightAccessory={
                  <span
                    aria-hidden="true"
                    className="pointer-events-none inline-flex rounded-full p-1 text-muted-foreground opacity-0"
                  >
                    <HugeIcon icon={ArrowRight01Icon} className="h-3.5 w-3.5" />
                  </span>
                }
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {addDialogOpen ? (
        <FitnessStatusAddMetricDialog
          open={addDialogOpen}
          onOpenChange={onAddDialogOpenChange}
          showTrigger={false}
          mobileSheet
          metricKeys={FITNESS_STATUS_METRIC_KEYS}
          statsByKey={statsByKey}
          selectedMetricKeys={selectedMetricKeys}
          onAddMetric={(key) => {
            if (draftLayout.some((x) => x.key === key)) return;
            if (draftLayout.length >= MAX_HOME_METRICS) return;
            setDraftLayout([...draftLayout, { key, span: 1 }]);
          }}
          renderSubContent={subContent}
        />
      ) : null}
    </>
  );
}

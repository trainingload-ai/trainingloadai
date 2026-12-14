"use client";

import {
  DndContext,
  closestCenter,
  type DragEndEvent,
  type SensorDescriptor,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { ZoneEditorSortableRow } from "./ZoneEditorSortableRow";

type ZoneRow = {
  color?: string;
  id?: string;
  max: number;
  min: number;
  name: string;
};

export function ZoneEditorTable({
  duplicateByName,
  errorId,
  formatInputValue,
  formatRangeHint,
  getAbs,
  invalidRowIndex,
  isCustom,
  onDragEnd,
  parseInputValue,
  removeZone,
  sensors,
  showCustomRefColumn,
  t,
  updateZone,
  zoneUnit,
  zones,
}: {
  duplicateByName: (zoneName: string) => boolean;
  errorId?: string;
  formatInputValue?: (value: number) => number;
  formatRangeHint?: (min: number, max: number) => string | null;
  getAbs: (pct: number) => string | number | null;
  invalidRowIndex?: number | null;
  isCustom: boolean;
  onDragEnd: (event: DragEndEvent) => void;
  parseInputValue?: (value: number) => number;
  removeZone: (index: number) => void;
  sensors: SensorDescriptor<any>[];
  showCustomRefColumn?: boolean;
  t: (key: string, values?: Record<string, string | number>) => string;
  updateZone: (
    index: number,
    field: "name" | "min" | "max" | "color",
    value: string | number,
  ) => void;
  zoneUnit: string;
  zones: ZoneRow[];
}) {
  const showRefColumn = !isCustom || Boolean(showCustomRefColumn);
  const valueColSpan = showRefColumn ? "col-span-2" : "col-span-3";
  return (
    <div className="overflow-x-auto rounded-card bg-card shadow-card">
      <div className="min-w-[600px]">
        <div className="grid grid-cols-12 gap-2 sm:gap-4 items-center bg-surface px-2 sm:px-4 py-3 text-caption font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
          <div className="col-span-1 text-center">{t("columns.order")}</div>
          <div className="col-span-4">{t("columns.name")}</div>
          <div className={valueColSpan}>
            {isCustom
              ? t("columns.minAbsolute", { unit: zoneUnit })
              : t("columns.minPercent")}
          </div>
          <div className={valueColSpan}>
            {isCustom
              ? t("columns.maxAbsolute", { unit: zoneUnit })
              : t("columns.maxPercent")}
          </div>
          {showRefColumn && (
            <div className="col-span-2 whitespace-nowrap">{t("columns.ref")}</div>
          )}
          <div className="col-span-1"></div>
        </div>

        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
        >
          <SortableContext
            items={zones.map((zone) => zone.id!)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-1 p-1">
              {zones.map((zone, index) => (
                <ZoneEditorSortableRow
                  key={zone.id}
                  id={zone.id!}
                  index={index}
                  zone={zone}
                  isCustom={isCustom}
                  isDuplicate={duplicateByName(zone.name)}
                  isInvalid={invalidRowIndex === index || invalidRowIndex === -1}
                  errorId={errorId}
                  formatInputValue={formatInputValue}
                  parseInputValue={parseInputValue}
                  formatRangeHint={showCustomRefColumn ? formatRangeHint : undefined}
                  updateZone={updateZone}
                  removeZone={removeZone}
                  getAbs={getAbs}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </div>
    </div>
  );
}

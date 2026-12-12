"use client";
import { palette as tokenPalette } from '@trainingloadai/design-tokens/colors';


import { useTranslations } from "next-intl";
import { CSS } from "@dnd-kit/utilities";
import { useSortable } from "@dnd-kit/sortable";
import { Delete02Icon, DragDropVerticalIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ColorPicker } from "@/components/ui/colorPicker";
import { DEFAULT_ZONE_COLORS } from "./zone-editor-model";

type ZoneRow = {
  color?: string;
  max: number;
  min: number;
  name: string;
};

export function ZoneEditorSortableRow({
  errorId,
  formatInputValue,
  formatRangeHint,
  getAbs,
  id,
  index,
  isCustom,
  isDuplicate,
  isInvalid,
  parseInputValue,
  removeZone,
  updateZone,
  zone,
}: {
  errorId?: string;
  formatInputValue?: (value: number) => number;
  formatRangeHint?: (min: number, max: number) => string | null;
  getAbs: (pct: number) => string | number | null;
  id: string;
  index: number;
  isCustom: boolean;
  isDuplicate?: boolean;
  isInvalid?: boolean;
  parseInputValue?: (value: number) => number;
  removeZone: (index: number) => void;
  updateZone: (
    index: number,
    field: "name" | "min" | "max" | "color",
    value: string | number,
  ) => void;
  zone: ZoneRow;
}) {
  const t = useTranslations("ZoneSettings.editor");
  const tCalendarDialogs = useTranslations("CalendarDialogs");
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 1 : 0,
    opacity: isDragging ? 0.5 : 1,
    position: "relative" as const,
  };

  const currentColor = zone.color || DEFAULT_ZONE_COLORS[index] || tokenPalette["slate-500"];
  const rowInputClassName =
    "h-8 bg-input-surface px-2 shadow-[inset_0_0_0_1px_hsl(var(--foreground)/0.08)] transition-[background-color,box-shadow] hover:bg-muted group-hover:shadow-[inset_0_0_0_1px_hsl(var(--foreground)/0.12)] focus-visible:bg-input-surface focus-visible:ring-2 focus-visible:ring-ring dark:shadow-[inset_0_0_0_1px_hsl(var(--foreground)/0.14)] dark:group-hover:shadow-[inset_0_0_0_1px_hsl(var(--foreground)/0.2)]";

  const displayMin = formatInputValue ? formatInputValue(zone.min) : zone.min;
  const displayMax = formatInputValue ? formatInputValue(zone.max) : zone.max;
  const rangeHint = isCustom && formatRangeHint ? formatRangeHint(zone.min, zone.max) : null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-zone-editor-row=""
      className="group grid grid-cols-12 gap-2 sm:gap-4 items-center px-2 sm:px-4 py-2 rounded-control hover:bg-surface/50 transition-colors"
    >
      <div
        className="col-span-1 flex justify-center cursor-grab active:cursor-grabbing touch-none text-muted-foreground/30 group-hover:text-muted-foreground transition-colors"
        {...attributes}
        {...listeners}
      >
        <HugeIcon icon={DragDropVerticalIcon} className="h-4 w-4" />
      </div>
      <div className="col-span-4 flex min-w-0 items-center gap-2">
        <ColorPicker
          value={currentColor}
          onChange={(color) => updateZone(index, "color", color)}
          className="shrink-0"
        />
        <Input
          value={zone.name}
          onChange={(event) => updateZone(index, "name", event.target.value)}
          placeholder={t("placeholders.name")}
          aria-invalid={isDuplicate ? "true" : "false"}
          className={cn(
            rowInputClassName,
            "min-w-0 flex-1 font-medium",
            isDuplicate &&
              "ring-2 ring-destructive text-destructive",
          )}
        />
      </div>
      <div className={isCustom ? (rangeHint ? "col-span-2" : "col-span-3") : "col-span-2"}>
        <Input
          type="number"
          value={Number.isFinite(displayMin) ? displayMin : ""}
          onChange={(event) => {
            const parsed = parseFloat(event.target.value);
            updateZone(
              index,
              "min",
              parseInputValue ? parseInputValue(parsed) : parsed,
            );
          }}
          placeholder={
            isCustom ? t("placeholders.min") : t("placeholders.minPercent")
          }
          aria-invalid={isInvalid ? "true" : "false"}
          aria-describedby={isInvalid && errorId ? errorId : undefined}
          className={cn(
            rowInputClassName,
            "tabular-nums",
            isInvalid && "ring-2 ring-destructive text-destructive",
          )}
        />
      </div>
      <div className={isCustom ? (rangeHint ? "col-span-2" : "col-span-3") : "col-span-2"}>
        <Input
          type="number"
          value={Number.isFinite(displayMax) ? displayMax : ""}
          onChange={(event) => {
            const parsed = parseFloat(event.target.value);
            updateZone(
              index,
              "max",
              parseInputValue ? parseInputValue(parsed) : parsed,
            );
          }}
          placeholder={
            isCustom ? t("placeholders.max") : t("placeholders.maxPercent")
          }
          aria-invalid={isInvalid ? "true" : "false"}
          aria-describedby={isInvalid && errorId ? errorId : undefined}
          className={cn(
            rowInputClassName,
            "tabular-nums",
            isInvalid && "ring-2 ring-destructive text-destructive",
          )}
        />
      </div>
      {!isCustom ? (
        <div className="col-span-2 whitespace-nowrap text-sm tabular-nums text-muted-foreground font-medium">
          {getAbs(zone.min)} - {getAbs(zone.max)}
        </div>
      ) : rangeHint ? (
        <div className="col-span-2 whitespace-nowrap text-sm tabular-nums text-muted-foreground font-medium">
          {rangeHint}
        </div>
      ) : null}
      <div className="col-span-1 flex justify-end">
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground/70 hover:text-destructive opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-all"
          onClick={() => removeZone(index)}
          aria-label={tCalendarDialogs("delete")}
        >
          <HugeIcon icon={Delete02Icon} className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

"use client";

import { sectionHeaderClassName } from "@/components/ui/section-header";

import { palette as tokenPalette } from '@trainingloadai/design-tokens/colors';


import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  AddCircleIcon,
  ArrowRight01Icon,
  Delete02Icon,
  DragDropHorizontalIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { toast } from "sonner";
import {
  ZONE_PERCENT_BOUNDS,
  convertZonesOnBenchmarkSwitch,
  createDefaultZoneTemplate,
  validateZoneSettingInput,
} from "@shared/zone-validation";
import { BenchmarkType, type ZoneBenchmark, type ZoneSetting } from "@/api/settings";
import { useUpdateUserZone, useUserZones } from "@/hooks/useUserZones";
import { WheelColumn } from "@/components/ui/wheel-column";
import { cn } from "@/lib/utils";
import { MobileFieldSheet } from "./MobileFieldSheet";
import { MobileGroupedList } from "./MobileGroupedList";
import { MobileSegmentedControl } from "./MobileSegmentedControl";
import { MobileSheet } from "./MobileSheet";

type ZoneType = "POWER" | "HEART_RATE" | "PACE";
type Sport = "UNKNOWN" | "RUN" | "CYCLING" | "SWIM";
type ZoneRow = ZoneSetting & { id: string };
type Selector = "sport" | "benchmark" | null;

const COLORS = [tokenPalette["slate-400"], tokenPalette["emerald-500"], tokenPalette["yellow-500"], tokenPalette["orange-500"], tokenPalette["red-500"], tokenPalette["purple-500"], tokenPalette["slate-900"]];

const BENCHMARKS: Record<ZoneType, ZoneBenchmark[]> = {
  POWER: [BenchmarkType.FTP, BenchmarkType.CP, BenchmarkType.CUSTOM],
  HEART_RATE: [BenchmarkType.LTHR, BenchmarkType.MHR, BenchmarkType.HRR, BenchmarkType.CUSTOM],
  PACE: [BenchmarkType.CS, BenchmarkType.TP, BenchmarkType.CUSTOM],
};

function defaultBenchmark(type: ZoneType): ZoneBenchmark {
  return type === "POWER" ? BenchmarkType.FTP : type === "HEART_RATE" ? BenchmarkType.LTHR : BenchmarkType.CS;
}

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function withIds(
  zones: ZoneSetting[] | undefined,
  fallback: {
    zoneType: ZoneType;
    benchmark: ZoneBenchmark;
    sportType: Sport;
  },
): ZoneRow[] {
  const source: ZoneSetting[] = zones?.length
    ? zones
    : createDefaultZoneTemplate({
        zoneType: fallback.zoneType,
        benchmark: fallback.benchmark,
        sportType: fallback.sportType,
      });
  return source.map((row, index) => ({
    ...row,
    id: newId(),
    color: row.color || COLORS[index % COLORS.length],
    name: row.name || `Z${index + 1}`,
  }));
}

function serialize(benchmark: ZoneBenchmark, rows: ZoneRow[]) {
  return JSON.stringify({ benchmark, rows: rows.map(({ id: _id, ...row }) => row) });
}

function zoneBoundRange(zoneType: ZoneType, benchmark: ZoneBenchmark, row: ZoneRow) {
  const base =
    benchmark === BenchmarkType.CUSTOM
      ? zoneType === "HEART_RATE"
        ? { min: 30, max: 240, step: 1, unit: "bpm" }
        : zoneType === "POWER"
          ? { min: 0, max: 2000, step: 5, unit: "W" }
          : { min: 0, max: 3600, step: 5, unit: "s" }
      : {
          ...(zoneType === "POWER"
            ? ZONE_PERCENT_BOUNDS.POWER
            : zoneType === "HEART_RATE"
              ? ZONE_PERCENT_BOUNDS.HEART_RATE
              : ZONE_PERCENT_BOUNDS.PACE),
          step: 1,
          unit: "%",
        };
  const safeMin = Number.isFinite(row.min) ? Math.floor(row.min) : base.min;
  const safeMax = Number.isFinite(row.max) ? Math.ceil(row.max) : base.max;
  return {
    min: Math.min(base.min, safeMin),
    max: Math.max(base.max, safeMax),
    step: base.step,
    unit: base.unit,
  };
}

function rangeValues(min: number, max: number, step = 1, include?: number) {
  const values: number[] = [];
  for (let v = min; v <= max; v += step) values.push(v);
  if (include !== undefined && Number.isFinite(include) && !values.includes(include)) {
    values.push(include);
    values.sort((a, b) => a - b);
  }
  return values;
}

function ZoneRowEditor({
  row,
  trigger,
  zoneType,
  benchmark,
  labels,
  zh,
  onCancel,
  onSave,
  onDelete,
}: {
  row: ZoneRow;
  trigger: HTMLButtonElement;
  zoneType: ZoneType;
  benchmark: ZoneBenchmark;
  labels: {
    edit: string;
    name: string;
    color: string;
    min: string;
    max: string;
    delete: string;
    custom: string;
  };
  zh: boolean;
  onCancel: () => void;
  onSave: (next: ZoneRow) => void;
  onDelete: () => void;
}) {
  const nameId = useId();
  const minId = useId();
  const maxId = useId();
  const colorId = useId();
  const [draft, setDraft] = useState<ZoneRow>(() => ({ ...row }));
  const [manual, setManual] = useState(false);
  const bounds = useMemo(() => zoneBoundRange(zoneType, benchmark, draft), [benchmark, draft, zoneType]);
  const valid =
    Boolean(draft.name.trim()) &&
    Number.isFinite(draft.min) &&
    Number.isFinite(draft.max) &&
    draft.min <= draft.max;
  const minOptions = useMemo(
    () => rangeValues(bounds.min, bounds.max, bounds.step, Math.round(draft.min)),
    [bounds.max, bounds.min, bounds.step, draft.min],
  );
  const maxOptions = useMemo(
    () => rangeValues(bounds.min, bounds.max, bounds.step, Math.round(draft.max)),
    [bounds.max, bounds.min, bounds.step, draft.max],
  );
  const updateMin = (nextMin: number) => {
    const clamped = Math.max(bounds.min, Math.min(bounds.max, nextMin));
    setDraft((current) => ({
      ...current,
      min: clamped,
      max: Math.max(current.max, clamped),
    }));
  };
  const updateMax = (nextMax: number) => {
    const clamped = Math.max(bounds.min, Math.min(bounds.max, nextMax));
    setDraft((current) => ({
      ...current,
      min: Math.min(current.min, clamped),
      max: clamped,
    }));
  };
  const selectedColor = draft.color ?? COLORS[0];

  return (
    <MobileFieldSheet
      title={labels.edit}
      trigger={trigger}
      pending={false}
      valid={valid}
      onCancel={onCancel}
      onSave={() => onSave(draft)}
    >
      <div className="rounded-surface bg-card px-4 py-2">
        <label htmlFor={nameId} className="block text-mobile-caption font-medium text-muted-foreground">
          {labels.name}
        </label>
        <input
          id={nameId}
          type="text"
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          className="h-11 w-full bg-transparent text-base font-medium text-foreground focus-visible:outline-none"
        />
      </div>

      <div className="space-y-2 rounded-surface bg-card px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-mobile-caption font-medium text-muted-foreground">{labels.color}</span>
          <label
            htmlFor={colorId}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control bg-muted px-3 text-mobile-control font-medium text-foreground"
          >
            <span className="size-4 rounded-full" style={{ backgroundColor: selectedColor }} />
            <span>{labels.custom}</span>
            <input
              id={colorId}
              type="color"
              aria-label={`${labels.color} ${labels.custom}`}
              value={selectedColor}
              onChange={(event) => setDraft({ ...draft, color: event.target.value })}
              className="sr-only"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={labels.color}>
          {COLORS.map((swatch, index) => {
            const active = selectedColor.toLowerCase() === swatch.toLowerCase();
            return (
              <button
                key={swatch}
                type="button"
                data-tap-feedback="false"
                aria-pressed={active}
                aria-label={`${labels.color} ${index + 1}`}
                onClick={() => setDraft({ ...draft, color: swatch })}
                className={cn(
                  "grid size-11 place-items-center rounded-full transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active && "ring-2 ring-ring ring-offset-2 ring-offset-card",
                )}
              >
                <span className="size-7 rounded-full" style={{ backgroundColor: swatch }} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-3 rounded-surface bg-card px-3 py-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-mobile-body font-medium tabular-nums text-foreground">
            {draft.min} – {draft.max} {bounds.unit}
          </span>
          <button
            type="button"
            onClick={() => setManual((current) => !current)}
            className="min-h-11 rounded-control px-3 text-mobile-control font-medium text-foreground active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {manual ? (zh ? "使用滚轮" : "Use wheel") : (zh ? "手动输入" : "Manual input")}
          </button>
        </div>

        {manual ? (
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor={minId} className="space-y-1">
              <span className="block px-1 text-mobile-caption text-muted-foreground">{labels.min}</span>
              <input
                id={minId}
                type="number"
                inputMode="numeric"
                value={Number.isFinite(draft.min) ? draft.min : ""}
                onChange={(event) =>
                  setDraft({ ...draft, min: Number(event.target.value) })
                }
                className="h-12 w-full rounded-control bg-muted px-3 text-base tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            <label htmlFor={maxId} className="space-y-1">
              <span className="block px-1 text-mobile-caption text-muted-foreground">{labels.max}</span>
              <input
                id={maxId}
                type="number"
                inputMode="numeric"
                value={Number.isFinite(draft.max) ? draft.max : ""}
                onChange={(event) =>
                  setDraft({ ...draft, max: Number(event.target.value) })
                }
                className="h-12 w-full rounded-control bg-muted px-3 text-base tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <div className="text-center text-mobile-caption text-muted-foreground">{labels.min}</div>
              <WheelColumn
                key={`min-${bounds.min}-${bounds.max}-${bounds.step}`}
                label={labels.min}
                value={Math.round(draft.min)}
                options={minOptions}
                format={(v) => `${v}${bounds.unit}`}
                onChange={updateMin}
              />
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  aria-label={`-1 ${labels.min}`}
                  disabled={draft.min <= bounds.min}
                  onClick={() => updateMin(draft.min - 1)}
                  className="min-h-11 min-w-11 rounded-control bg-muted px-3 text-mobile-body font-medium active:bg-primary active:text-primary-foreground disabled:opacity-45"
                >
                  −1
                </button>
                <button
                  type="button"
                  aria-label={`+1 ${labels.min}`}
                  disabled={draft.min >= bounds.max}
                  onClick={() => updateMin(draft.min + 1)}
                  className="min-h-11 min-w-11 rounded-control bg-muted px-3 text-mobile-body font-medium active:bg-primary active:text-primary-foreground disabled:opacity-45"
                >
                  +1
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <div className="text-center text-mobile-caption text-muted-foreground">{labels.max}</div>
              <WheelColumn
                key={`max-${bounds.min}-${bounds.max}-${bounds.step}`}
                label={labels.max}
                value={Math.round(draft.max)}
                options={maxOptions}
                format={(v) => `${v}${bounds.unit}`}
                onChange={updateMax}
              />
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  aria-label={`-1 ${labels.max}`}
                  disabled={draft.max <= bounds.min}
                  onClick={() => updateMax(draft.max - 1)}
                  className="min-h-11 min-w-11 rounded-control bg-muted px-3 text-mobile-body font-medium active:bg-primary active:text-primary-foreground disabled:opacity-45"
                >
                  −1
                </button>
                <button
                  type="button"
                  aria-label={`+1 ${labels.max}`}
                  disabled={draft.max >= bounds.max}
                  onClick={() => updateMax(draft.max + 1)}
                  className="min-h-11 min-w-11 rounded-control bg-muted px-3 text-mobile-body font-medium active:bg-primary active:text-primary-foreground disabled:opacity-45"
                >
                  +1
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onDelete}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-control-lg bg-destructive-soft text-mobile-subtitle font-medium text-destructive active:opacity-80"
      >
        <HugeIcon icon={Delete02Icon} className="size-[18px]" aria-hidden />
        {labels.delete}
      </button>
    </MobileFieldSheet>
  );
}

function ZoneRowItem({ row, index, description, deleteLabel, onEdit, onDelete, onMove }: { row: ZoneRow; index: number; description: string; deleteLabel: string; onEdit: (trigger: HTMLButtonElement) => void; onDelete: () => void; onMove: (from: number, to: number) => void }) {
  const [offset, setOffset] = useState(0);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const gesture = useRef<{ x: number; y: number } | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressActive = useRef(false);
  const suppressClick = useRef(false);

  const clearLongPress = () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = null;
  };

  return (
    <div className={cn("relative overflow-hidden", dragging && "z-20 overflow-visible")}>
      <button type="button" onClick={onDelete} className="absolute inset-y-0 right-0 w-[76px] bg-destructive text-mobile-body font-semibold text-destructive-foreground">{deleteLabel}</button>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={(event) => {
          if (suppressClick.current) { suppressClick.current = false; return; }
          if (offset === 0) onEdit(event.currentTarget); else setOffset(0);
        }}
        onPointerDown={(event) => {
          gesture.current = { x: event.clientX, y: event.clientY };
          longPressActive.current = false;
          clearLongPress();
          longPressTimer.current = setTimeout(() => {
            longPressActive.current = true;
            suppressClick.current = true;
            setDragging(true);
            navigator.vibrate?.(12);
          }, 220);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const start = gesture.current;
          if (!start) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (longPressActive.current) {
            setDragY(dy);
            return;
          }
          if (Math.abs(dx) > Math.abs(dy) + 4) {
            clearLongPress();
            setOffset(Math.max(-76, Math.min(0, dx)));
          } else if (Math.abs(dy) > 8) {
            clearLongPress();
          }
        }}
        onPointerUp={(event) => {
          clearLongPress();
          const start = gesture.current;
          if (start && longPressActive.current) {
            const target = Math.max(0, Math.min(index + Math.round((event.clientY - start.y) / 58), Number.MAX_SAFE_INTEGER));
            onMove(index, target);
          } else {
            setOffset((value) => value < -34 ? -76 : 0);
          }
          gesture.current = null;
          longPressActive.current = false;
          setDragging(false);
          setDragY(0);
        }}
        onPointerCancel={() => {
          clearLongPress();
          gesture.current = null;
          longPressActive.current = false;
          setDragging(false);
          setDragY(0);
        }}
        style={{ transform: dragging ? `translateY(${dragY}px) scale(1.015)` : `translateX(${offset}px)` }}
        className={cn("relative z-10 flex min-h-[58px] w-full touch-pan-y items-center gap-2 bg-card px-3 text-left transition-transform", dragging && "touch-none rounded-lg shadow-xl")}
      >
        <span className="grid h-10 w-8 shrink-0 place-items-center text-muted-foreground"><HugeIcon icon={DragDropHorizontalIcon} className="size-[18px]" /></span>
        <span className="grid h-9 w-7 shrink-0 place-items-center"><span className="size-[18px] rounded-full" style={{ backgroundColor: row.color }} /></span>
        <span className="min-w-0 flex-1">
          <strong className="block truncate text-mobile-subtitle font-medium">{row.name || `Z${index + 1}`}</strong>
          <span className="mt-1 block truncate text-mobile-caption text-muted-foreground">{description}</span>
        </span>
        <span className="w-[46px] text-right text-mobile-body tabular-nums text-muted-foreground">{row.min}</span>
        <span className="w-[46px] text-right text-mobile-body tabular-nums text-muted-foreground">{row.max}</span>
        <HugeIcon icon={ArrowRight01Icon} className="size-[13px] text-muted-foreground/45" />
      </button>
    </div>
  );
}

export function MobileZonesPanel() {
  const locale = useLocale();
  const t = useTranslations("ZoneSettings");
  const zonesQuery = useUserZones();
  const update = useUpdateUserZone();
  const [zoneType, setZoneType] = useState<ZoneType>("POWER");
  const [sport, setSport] = useState<Sport>("CYCLING");
  const [benchmark, setBenchmark] = useState<ZoneBenchmark>(BenchmarkType.FTP);
  const [rows, setRows] = useState<ZoneRow[]>(() =>
    withIds(undefined, {
      zoneType: "POWER",
      benchmark: BenchmarkType.FTP,
      sportType: "CYCLING",
    }),
  );
  const [loadedSignature, setLoadedSignature] = useState("");
  const [selector, setSelector] = useState<Selector>(null);
  const [editing, setEditing] = useState<{ id: string; trigger: HTMLButtonElement } | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const zh = locale === "zh" || locale === "zh-hant";
  const labels = {
    benchmarkSection: zh ? "基准" : "Benchmark",
    sport: zh ? "运动类型" : "Sport",
    benchmark: zh ? "基准值" : "Benchmark",
    ranges: zh ? "区间范围" : "Zone ranges",
    order: zh ? "排序" : "Order",
    color: zh ? "颜色" : "Color",
    name: zh ? "名称" : "Name",
    min: zh ? "最小" : "Min",
    max: zh ? "最大" : "Max",
    add: zh ? "添加区间" : "Add zone",
    save: zh ? "保存" : "Save",
    saving: zh ? "保存中…" : "Saving…",
    hint: zh ? "长按排序；向左滑动可删除区间。" : "Long press to reorder; swipe left to delete a zone.",
    custom: zh ? "自定义" : "Custom",
    edit: zh ? "编辑区间" : "Edit zone",
    delete: zh ? "删除区间" : "Delete zone",
    invalid: zh ? "请检查区间名称和最小/最大值。" : "Check the zone name and min/max values.",
    saved: zh ? "区间已保存" : "Zones saved",
  };
  const currentSetting = useMemo(
    () =>
      zonesQuery.data?.find(
        (item) => item.sportType === sport && item.zoneType === zoneType,
      ),
    [sport, zoneType, zonesQuery.data],
  );
  const inheritedGeneralHrSetting = useMemo(
    () =>
      zoneType === "HEART_RATE" && sport !== "UNKNOWN" && !currentSetting
        ? zonesQuery.data?.find(
            (item) =>
              item.sportType === "UNKNOWN" && item.zoneType === "HEART_RATE",
          )
        : undefined,
    [currentSetting, sport, zoneType, zonesQuery.data],
  );
  const effectiveSetting = currentSetting ?? inheritedGeneralHrSetting;
  const isInheritingGeneralHr =
    zoneType === "HEART_RATE" && sport !== "UNKNOWN" && !currentSetting;
  const dirty = serialize(benchmark, rows) !== loadedSignature;

  useEffect(() => {
    if (zonesQuery.isLoading) return;
    const nextBenchmark = effectiveSetting?.benchmark && BENCHMARKS[zoneType].includes(effectiveSetting.benchmark)
      ? effectiveSetting.benchmark
      : defaultBenchmark(zoneType);
    const nextRows = withIds(effectiveSetting?.zones, {
      zoneType,
      benchmark: nextBenchmark,
      sportType: sport,
    });
    const timer = setTimeout(() => {
      setBenchmark(nextBenchmark);
      setRows(nextRows);
      setLoadedSignature(serialize(nextBenchmark, nextRows));
      setEditing(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [effectiveSetting, sport, zoneType, zonesQuery.isLoading]);

  const changeWithGuard = (action: () => void) => {
    if (!dirty || window.confirm(t("unsavedChanges.description"))) action();
  };
  const sportOptions: Sport[] =
    zoneType === "HEART_RATE"
      ? ["UNKNOWN", "RUN", "CYCLING", "SWIM"]
      : zoneType === "POWER"
        ? ["CYCLING", "RUN"]
        : ["CYCLING", "RUN", "SWIM"];
  const sportLabel = (value: Sport) =>
    value === "UNKNOWN"
      ? t("editor.sports.general")
      : t(`editor.sports.${value.toLowerCase()}`);
  const benchmarkLabel = (value: ZoneBenchmark) => value === BenchmarkType.CUSTOM ? labels.custom : value === BenchmarkType.MHR ? t("benchmark.maxHr") : value === BenchmarkType.HRR ? t("benchmark.hrr") : value;
  const description = zoneType === "POWER" ? t("power") : zoneType === "HEART_RATE" ? t("heartRate") : t("pace");
  const addRow = (trigger: HTMLButtonElement) => {
    const last = rows.at(-1)?.max ?? rows.length * 10;
    const row: ZoneRow = { id: newId(), name: `Z${rows.length + 1}`, color: COLORS[rows.length % COLORS.length], min: last, max: last + 10 };
    setRows((current) => [...current, row]);
    setEditing({ id: row.id, trigger });
  };
  const saveZones = async () => {
    const cleanRows = rows.map(({ id: _id, ...row }) => row);
    if (!cleanRows.length || cleanRows.some((row) => !row.name.trim() || !Number.isFinite(row.min) || !Number.isFinite(row.max) || row.min > row.max)) {
      toast.error(labels.invalid);
      return;
    }
    const validation = validateZoneSettingInput({
      sportType: sport,
      zoneType,
      benchmark,
      valueUnit: "DISPLAY",
      zones: cleanRows,
    });
    if (!validation.valid) {
      if (validation.code === "INVALID_ZONE_PERCENT_RANGE") {
        const bounds =
          zoneType === "POWER"
            ? ZONE_PERCENT_BOUNDS.POWER
            : zoneType === "HEART_RATE"
              ? ZONE_PERCENT_BOUNDS.HEART_RATE
              : ZONE_PERCENT_BOUNDS.PACE;
        toast.error(
          t("editor.validation.percentRange", {
            min: bounds.min,
            max: bounds.max,
          }),
        );
      } else if (validation.code === "INVALID_ZONE_MONOTONICITY") {
        toast.error(t("editor.validation.monotonicity"));
      } else {
        toast.error(t("editor.validation.invalidBounds"));
      }
      return;
    }
    await update.mutateAsync({ sportType: sport, zoneType, benchmark, zones: cleanRows });
    setLoadedSignature(serialize(benchmark, rows));
    toast.success(labels.saved);
  };
  const saveEdit = (next: ZoneRow) => {
    if (!next.name.trim() || next.min > next.max) return;
    setRows((current) => current.map((row) => row.id === next.id ? next : row));
    setEditing(null);
  };
  const editingRow = editing ? rows.find((item) => item.id === editing.id) ?? null : null;
  const moveRow = (from: number, requestedTo: number) => {
    setRows((current) => {
      const to = Math.max(0, Math.min(requestedTo, current.length - 1));
      if (from === to) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  if (zonesQuery.isLoading) return <div className="mx-4 h-[360px] animate-pulse rounded-surface bg-muted" />;
  if (zonesQuery.isError) return <button type="button" onClick={() => void zonesQuery.refetch()} className="min-h-[260px] w-full px-6 text-mobile-body text-destructive">{t("editor.loadError")}</button>;

  return (
    <>
      <div>
        <div className="flex flex-col space-y-4">
          <MobileSegmentedControl<ZoneType>
            label={labels.ranges}
            value={zoneType}
            onChange={(value) =>
              changeWithGuard(() => {
                setZoneType(value);
                if (value !== "HEART_RATE" && sport === "UNKNOWN") {
                  setSport("CYCLING");
                } else if (value === "POWER" && sport === "SWIM") {
                  setSport("CYCLING");
                }
              })
            }
            options={[
              { value: "POWER", label: t("power") },
              { value: "HEART_RATE", label: t("heartRate") },
              { value: "PACE", label: t("pace") },
            ]}
          />
        </div>
        <section>
          <header className={`${sectionHeaderClassName} px-1`}>
            <h2 className="px-1 text-mobile-caption font-medium text-muted-foreground">{labels.benchmarkSection}</h2>
          </header>
          <MobileGroupedList>
            <button type="button" onClick={() => setSelector("sport")} className="flex min-h-[50px] w-full items-center px-4 text-left"><span className="flex-1 text-mobile-subtitle">{labels.sport}</span><span className="text-mobile-body text-muted-foreground">{sportLabel(sport)}</span><HugeIcon icon={ArrowRight01Icon} className="ml-2 size-[13px] text-muted-foreground/45" /></button>
            <button type="button" onClick={() => setSelector("benchmark")} className="flex min-h-[50px] w-full items-center px-4 text-left"><span className="flex-1 text-mobile-subtitle">{labels.benchmark}</span><span className="text-mobile-body text-muted-foreground">{benchmarkLabel(benchmark)}</span><HugeIcon icon={ArrowRight01Icon} className="ml-2 size-[13px] text-muted-foreground/45" /></button>
          </MobileGroupedList>
          {isInheritingGeneralHr ? (
            <p className="mt-2 px-1 text-mobile-caption leading-5 text-muted-foreground">
              {t("editor.inheritedFromGeneralHrNotice")}
            </p>
          ) : null}
        </section>
        <section>
          <header className={`${sectionHeaderClassName} px-1`}>
            <h2 className="px-1 text-mobile-caption font-medium text-muted-foreground">{labels.ranges}</h2>
          </header>
          <div className="flex flex-col space-y-2">
            <div className="flex items-center gap-2 px-3 text-mobile-caption font-medium text-muted-foreground">
              <span className="w-8 text-center">{labels.order}</span><span className="w-7 text-center">{labels.color}</span><span className="flex-1">{labels.name}</span><span className="w-[46px] text-right">{labels.min}</span><span className="w-[46px] text-right">{labels.max}</span><span className="w-[13px]" />
            </div>
            <MobileGroupedList>
              {rows.map((row, index) => <ZoneRowItem key={row.id} row={row} index={index} description={description} deleteLabel={labels.delete} onEdit={(trigger) => setEditing({ id: row.id, trigger })} onDelete={() => setRows((current) => current.filter((item) => item.id !== row.id))} onMove={moveRow} />)}
            </MobileGroupedList>
            <button ref={addButtonRef} type="button" onClick={(event) => addRow(event.currentTarget)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-control-lg bg-card text-mobile-subtitle font-medium active:bg-muted"><HugeIcon icon={AddCircleIcon} className="size-[18px] text-muted-foreground" />{labels.add}</button>
                    </div>
        </section>
        <div className="flex flex-col space-y-4 mt-4">
          <p className="px-1 text-mobile-control leading-5 text-muted-foreground">{labels.hint}</p>
          <button type="button" disabled={!dirty || update.isPending} onClick={() => void saveZones()} className="min-h-12 w-full rounded-control-lg bg-primary text-mobile-subtitle font-semibold text-primary-foreground active:opacity-80 disabled:opacity-45">{update.isPending ? labels.saving : labels.save}</button>
        </div>
      </div>

      <MobileSheet
        open={selector != null}
        onOpenChange={(open) => { if (!open) setSelector(null); }}
        backgroundVariant="grouped"
        title={selector === "sport" ? labels.sport : labels.benchmark}
      >
        <MobileGroupedList>
          {(selector === "sport" ? sportOptions : BENCHMARKS[zoneType]).map((value) => {
            const selected = selector === "sport" ? sport === value : benchmark === value;
            return <button key={value} type="button" onClick={() => {
              if (selector === "sport") {
                changeWithGuard(() => setSport(value as Sport));
              } else {
                const nextBenchmark = value as ZoneBenchmark;
                if (nextBenchmark !== benchmark) {
                  if (!effectiveSetting && !dirty) {
                    setRows(
                      withIds(undefined, {
                        zoneType,
                        benchmark: nextBenchmark,
                        sportType: sport,
                      }),
                    );
                  } else {
                    const switched = convertZonesOnBenchmarkSwitch({
                      zones: rows,
                      fromBenchmark: benchmark,
                      toBenchmark: nextBenchmark,
                      zoneType,
                      sportType: sport,
                    });
                    setRows(
                      switched.zones.map((row, index) => ({
                        ...row,
                        id: row.id || newId(),
                        color: row.color || COLORS[index % COLORS.length],
                      })),
                    );
                  }
                }
                setBenchmark(nextBenchmark);
              }
              setSelector(null);
            }} className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left"><span className="flex-1 text-mobile-subtitle">{selector === "sport" ? sportLabel(value as Sport) : benchmarkLabel(value as ZoneBenchmark)}</span>{selected ? <HugeIcon icon={Tick02Icon} className="size-4 text-primary" /> : <span className="size-4" />}</button>;
          })}
        </MobileGroupedList>
      </MobileSheet>

      {editing && editingRow ? (
        <ZoneRowEditor
          row={editingRow}
          trigger={editing.trigger}
          zoneType={zoneType}
          benchmark={benchmark}
          labels={labels}
          zh={zh}
          onCancel={() => setEditing(null)}
          onSave={saveEdit}
          onDelete={() => {
            setRows((current) => current.filter((row) => row.id !== editingRow.id));
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}

import dayjs from "dayjs";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";
import { formatValue } from "@/hooks/useFormatterBySettings";
import type { SummaryMetricKey } from "@/api/charts";
import type {
  HistoryItem,
  MetricKey,
  RangeDays,
} from "./metric-history-chart-types";

type TranslateFn = (key: string) => string;

export type MetricZone = {
  y1: number;
  y2: number;
  fill: string;
  fillOpacity: number;
  label: string;
  labelFill: string;
  labelPosition: "insideTopRight" | "insideBottomRight";
};

export function getWeeklySummaryMetricKey(metricKey: MetricKey): SummaryMetricKey {
  switch (metricKey) {
    case "weekCount":
      return "count";
    case "weekDuration":
      return "duration";
    case "weekDistance":
      return "distance";
    case "weekSpeed":
      return "speed";
    case "weekPower":
      return "power";
    case "weekHeartRate":
      return "heartRate";
    case "weekClimb":
      return "climb";
    default:
      return "calories";
  }
}

export function formatWeeklyMetricValue(args: {
  integerFormatter: Intl.NumberFormat;
  metricKey: MetricKey;
  systemUnit: "metric" | "imperial";
  value: number;
  sportType?: "all" | "RUN" | "CYCLING" | "SWIM";
}) {
  if (!Number.isFinite(args.value)) return "--";
  if (args.metricKey === "weekPressure") {
    return args.integerFormatter.format(Math.round(args.value));
  }
  if (args.metricKey === "weekDistance" && args.sportType === "SWIM") {
    const display =
      args.systemUnit === "imperial"
        ? Math.round(args.value / 0.9144)
        : Math.round(args.value);
    return args.integerFormatter.format(display);
  }
  if (args.metricKey === "weekSpeed") {
    if (args.sportType === "RUN") {
      return args.value > 0
        ? formatValue(args.value, "pace", args.systemUnit)
        : "--";
    }
    if (args.sportType === "SWIM") {
      if (args.value <= 0) return "--";
      const dist = args.systemUnit === "imperial" ? 91.44 : 100;
      const totalSec = Math.round(dist / args.value);
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
    }
  }
  return formatValue(
    args.value,
    getWeeklySummaryMetricKey(args.metricKey),
    args.systemUnit,
  );
}

export const METRIC_HISTORY_CANVAS_Y_AXIS_SIZE = 0;

/**
 * Horizontal/vertical padding for uPlot metric history charts so first/last
 * centered date labels (e.g. "11月23日", "12月10日", "Nov 23") are never
 * clipped at the canvas edges.
 */
export function resolveMetricHistoryChartPadding(
  isCanvasAppearance: boolean,
): [number, number, number, number] {
  return isCanvasAppearance ? [12, 28, 6, 26] : [8, 28, 8, 24];
}

export function formatMetricRangeLabel(args: {
  days: RangeDays;
  isWeeklyMetric: boolean;
  locale: string;
  t: TranslateFn;
}) {
  if (args.isWeeklyMetric) {
    if (args.locale.startsWith("zh")) return `${args.days}周`;
    return `${args.days} wk`;
  }

  if (args.days === "365") {
    const yearLabel = args.t("rangeYear");
    if (yearLabel && yearLabel !== "rangeYear") return yearLabel;
    if (args.locale.startsWith("zh") || args.locale.startsWith("ja")) {
      return "1年";
    }
    if (args.locale.startsWith("ko")) return "1년";
    return "1y";
  }

  const unit = args.t("restDays.unit");
  if (args.locale.startsWith("zh")) return `${args.days}${unit}`;
  return `${args.days} ${unit}`;
}

export interface DailyAggregatedPoint {
  dayKey: string;
  /** UTC midnight timestamp in seconds for stable daily X-axis plotting. */
  xSec: number;
  value: number | null;
}

function toCalendarDayKey(rawDate: string): string | null {
  const trimmed = rawDate.trim();
  const ymdMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (ymdMatch) return ymdMatch[1];
  const parsed = dayjs(trimmed);
  if (!parsed.isValid()) return null;
  return parsed.format("YYYY-MM-DD");
}

export function dayKeyToUtcEpochSec(dayKey: string): number {
  return Date.parse(`${dayKey}T00:00:00Z`) / 1000;
}

/**
 * Collapse multiple observations recorded on the same natural calendar day into
 * a single daily point (keeping the latest observation of that day) so time
 * series never render multiple X points or repeated ticks for one date.
 */
export function aggregateHistoryByDay(
  history: readonly HistoryItem[] | undefined,
  dataKey: keyof HistoryItem,
): DailyAggregatedPoint[] {
  if (!history || history.length === 0) return [];

  const byDay = new Map<
    string,
    { timestampMs: number; value: number | null; order: number }
  >();

  history.forEach((row, index) => {
    if (!row?.date) return;
    const dayKey = toCalendarDayKey(row.date);
    if (!dayKey) return;
    const parsedMs = dayjs(row.date).valueOf();
    const timestampMs = Number.isFinite(parsedMs)
      ? parsedMs
      : dayKeyToUtcEpochSec(dayKey) * 1000;
    const raw = row[dataKey];
    const value =
      typeof raw === "number" && Number.isFinite(raw) ? raw : null;

    const existing = byDay.get(dayKey);
    if (
      !existing ||
      timestampMs > existing.timestampMs ||
      (timestampMs === existing.timestampMs &&
        (value !== null || existing.value === null) &&
        index >= existing.order)
    ) {
      byDay.set(dayKey, { timestampMs, value, order: index });
    }
  });

  return Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dayKey, entry]) => ({
      dayKey,
      xSec: dayKeyToUtcEpochSec(dayKey),
      value: entry.value,
    }));
}

/**
 * Choose up to `maxTicks` unique X-axis split timestamps from plotted daily X
 * values so sparse (1-2 points) and dense (7-365 days) series never emit
 * sub-day or repeated date ticks.
 */
export function computeUniqueDateAxisSplits(
  xValues: readonly number[],
  maxTicks = 5,
): number[] {
  const uniqueDays: number[] = [];
  const seenDayKeys = new Set<number>();
  for (const x of xValues) {
    if (!Number.isFinite(x)) continue;
    const dayBucket = Math.floor(x / 86400);
    if (seenDayKeys.has(dayBucket)) continue;
    seenDayKeys.add(dayBucket);
    uniqueDays.push(x);
  }

  if (uniqueDays.length === 0) return [];
  const cap = Math.max(2, Math.floor(maxTicks));
  if (uniqueDays.length <= cap) return uniqueDays;

  const picked: number[] = [];
  const lastIndex = uniqueDays.length - 1;
  for (let i = 0; i < cap; i += 1) {
    const idx = Math.round((i * lastIndex) / (cap - 1));
    const candidate = uniqueDays[idx];
    if (picked.length === 0 || picked[picked.length - 1] !== candidate) {
      picked.push(candidate);
    }
  }
  return picked;
}

/**
 * Format axis tick timestamps while guaranteeing no repeated labels ever appear
 * on the same axis.
 */
export function formatUniqueAxisTickLabels(
  splits: readonly number[],
  formatValueFn: (v: number) => string,
): string[] {
  const seen = new Set<string>();
  return splits.map((value) => {
    const formatted = formatValueFn(value).trim();
    if (!formatted || seen.has(formatted)) return "";
    seen.add(formatted);
    return formatted;
  });
}

/** Space ticks by elapsed time, independent of how densely the forecast is sampled. */
export function vo2TimeAxis(start: number, end: number, count: number) {
  return Array.from({ length: count }, (_, i) =>
    i === count - 1 ? end : start + ((end - start) * i) / (count - 1),
  );
}

export interface ZoneLabelLayoutInput {
  id: string;
  yTop: number;
  yBottom: number;
  preferred: "insideTopRight" | "insideBottomRight";
}

export interface ZoneLabelLayoutResult {
  id: string;
  y: number;
  baseline: "top" | "bottom";
}

/**
 * Place right-aligned zone band labels without vertical overlap. Narrow bands
 * (such as ACWR 1.3-1.5 when peaks exceed 3.0) adjust within their band or yield
 * when insufficient height remains so labels stay crisp and legible.
 */
export function computeNonOverlappingZoneLabelPositions(
  bands: readonly ZoneLabelLayoutInput[],
  options: {
    minBandHeightPx: number;
    minLabelGapPx: number;
    paddingPx: number;
  },
): ZoneLabelLayoutResult[] {
  const { minBandHeightPx, minLabelGapPx, paddingPx } = options;
  const placedYs: number[] = [];
  const results: ZoneLabelLayoutResult[] = [];

  const sorted = [...bands].sort((a, b) => a.yTop - b.yTop);

  for (const band of sorted) {
    const height = band.yBottom - band.yTop;
    if (height < minBandHeightPx) continue;

    const topY = band.yTop + paddingPx;
    const bottomY = band.yBottom - paddingPx;
    const primary =
      band.preferred === "insideBottomRight"
        ? { y: bottomY, baseline: "bottom" as const, anchorY: bottomY - minLabelGapPx * 0.5 }
        : { y: topY, baseline: "top" as const, anchorY: topY + minLabelGapPx * 0.5 };
    const secondary =
      band.preferred === "insideBottomRight"
        ? { y: topY, baseline: "top" as const, anchorY: topY + minLabelGapPx * 0.5 }
        : { y: bottomY, baseline: "bottom" as const, anchorY: bottomY - minLabelGapPx * 0.5 };

    const collides = (anchorY: number) =>
      placedYs.some((existing) => Math.abs(existing - anchorY) < minLabelGapPx);

    if (!collides(primary.anchorY)) {
      placedYs.push(primary.anchorY);
      results.push({ id: band.id, y: primary.y, baseline: primary.baseline });
    } else if (!collides(secondary.anchorY)) {
      placedYs.push(secondary.anchorY);
      results.push({ id: band.id, y: secondary.y, baseline: secondary.baseline });
    }
  }

  return results;
}

export function buildMetricZones(args: {
  dataMax: number;
  dataMin: number;
  metricKey: MetricKey;
  t: TranslateFn;
}): MetricZone[] {
  const { dataMax, dataMin, metricKey, t } = args;

  if (metricKey === "acRatio") {
    return [
      {
        y1: 0,
        y2: 0.8,
        fill: tokenPalette["sky-500"],
        fillOpacity: 0.1,
        label: t("acRatio.status.low"),
        labelFill: tokenPalette["sky-500"],
        labelPosition: "insideBottomRight",
      },
      {
        y1: 0.8,
        y2: 1.3,
        fill: tokenPalette["emerald-500"],
        fillOpacity: 0.1,
        label: t("acRatio.status.optimal"),
        labelFill: tokenPalette["emerald-500"],
        labelPosition: "insideBottomRight",
      },
      {
        y1: 1.3,
        y2: 1.5,
        fill: tokenPalette["amber-500"],
        fillOpacity: 0.1,
        label: t("acRatio.status.high"),
        labelFill: tokenPalette["amber-500"],
        labelPosition: "insideTopRight",
      },
      {
        y1: 1.5,
        y2: Math.max(dataMax * 1.1, 2.0),
        fill: tokenPalette["red-500"],
        fillOpacity: 0.1,
        label: t("acRatio.status.danger"),
        labelFill: tokenPalette["red-500"],
        labelPosition: "insideTopRight",
      },
    ];
  }

  if (metricKey === "tsb") {
    return [
      {
        y1: 25,
        y2: Math.max(dataMax * 1.1, 40),
        fill: tokenPalette["amber-500"],
        fillOpacity: 0.1,
        label: t("tsb.status.transition"),
        labelFill: tokenPalette["amber-500"],
        labelPosition: "insideTopRight",
      },
      {
        y1: 15,
        y2: 25,
        fill: tokenPalette["violet-500"],
        fillOpacity: 0.1,
        label: t("tsb.status.peak"),
        labelFill: tokenPalette["violet-500"],
        labelPosition: "insideTopRight",
      },
      {
        y1: 5,
        y2: 15,
        fill: tokenPalette["sky-500"],
        fillOpacity: 0.1,
        label: t("tsb.status.fresh"),
        labelFill: tokenPalette["sky-500"],
        labelPosition: "insideTopRight",
      },
      {
        y1: -10,
        y2: 5,
        fill: tokenPalette["slate-300"],
        fillOpacity: 0.1,
        label: t("tsb.status.neutral"),
        labelFill: tokenPalette["slate-400"],
        labelPosition: "insideTopRight",
      },
      {
        y1: -30,
        y2: -10,
        fill: tokenPalette["emerald-500"],
        fillOpacity: 0.1,
        label: t("tsb.status.optimal"),
        labelFill: tokenPalette["emerald-500"],
        labelPosition: "insideBottomRight",
      },
      {
        y1: Math.min(dataMin * 1.1, -50),
        y2: -30,
        fill: tokenPalette["red-500"],
        fillOpacity: 0.1,
        label: t("tsb.status.highRisk"),
        labelFill: tokenPalette["red-500"],
        labelPosition: "insideBottomRight",
      },
    ];
  }

  if (metricKey === "monotony") {
    return [
      {
        y1: 0,
        y2: 0.6,
        fill: tokenPalette["emerald-500"],
        fillOpacity: 0.1,
        label: t("monotony.status.low"),
        labelFill: tokenPalette["emerald-500"],
        labelPosition: "insideBottomRight",
      },
      {
        y1: 0.6,
        y2: 0.8,
        fill: tokenPalette["amber-500"],
        fillOpacity: 0.1,
        label: t("monotony.status.moderate"),
        labelFill: tokenPalette["amber-500"],
        labelPosition: "insideTopRight",
      },
      {
        y1: 0.8,
        y2: Math.max(dataMax * 1.1, 1.2),
        fill: tokenPalette["red-500"],
        fillOpacity: 0.1,
        label: t("monotony.status.high"),
        labelFill: tokenPalette["red-500"],
        labelPosition: "insideTopRight",
      },
    ];
  }

  if (metricKey === "intensity") {
    return [
      {
        y1: 0,
        y2: 600,
        fill: tokenPalette["sky-500"],
        fillOpacity: 0.1,
        label: t("intensity.status.low"),
        labelFill: tokenPalette["sky-500"],
        labelPosition: "insideBottomRight",
      },
      {
        y1: 600,
        y2: 1000,
        fill: tokenPalette["emerald-500"],
        fillOpacity: 0.1,
        label: t("intensity.status.optimal"),
        labelFill: tokenPalette["emerald-500"],
        labelPosition: "insideTopRight",
      },
      {
        y1: 1000,
        y2: Math.max(dataMax * 1.1, 1500),
        fill: tokenPalette["red-500"],
        fillOpacity: 0.1,
        label: t("intensity.status.high"),
        labelFill: tokenPalette["red-500"],
        labelPosition: "insideTopRight",
      },
    ];
  }

  return [];
}

export function getMetricYRange(args: {
  max: number;
  metricKey: MetricKey;
  min: number;
}): [number, number] {
  const { max, metricKey, min } = args;
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];

  const rawSpan = max - min;
  const isFlat = rawSpan < 1e-4;
  const span = Math.max(1e-6, rawSpan);
  switch (metricKey) {
    case "tsb":
      return [Math.min(-30, min - 5), Math.max(25, max + 5)];
    case "monotony":
      // This normalized metric is bounded by 1. Keep outliers visible.
      return [Math.min(0, min), Math.max(1, max)];
    case "acRatio":
      return [Math.min(0, min), Math.max(max + Math.max(span * 0.12, 0.2), 2.0)];
    case "intensity":
      return [0, Math.max(max + Math.max(span * 0.12, 120), 1500)];
    case "tp":
    case "cs":
    case "aetPace":
      return [Math.max(0, min - 20), max + 20];
    case "maxHr":
    case "restingHr":
    case "lthr":
      return [Math.max(0, Math.floor(min) - 5), Math.ceil(max) + 5];
    case "vo2Max": {
      const pad = Math.max(0.2, span * 0.12);
      return [Math.max(0, min - pad), max + pad];
    }
    case "weight": {
      const pad = isFlat ? 1.5 : Math.max(0.8, span * 0.25);
      return [Math.max(0, Number((min - pad).toFixed(1))), Number((max + pad).toFixed(1))];
    }
    case "wPrime": {
      const pad = isFlat
        ? Math.max(0.5, Math.abs(min) * 0.1)
        : Math.max(span * 0.18, min >= 100 ? 500 : 0.4);
      return [Math.max(0, min - pad), max + pad];
    }
    case "dPrime": {
      const pad = isFlat ? Math.max(15, Math.abs(min) * 0.1) : Math.max(10, span * 0.18);
      return [Math.max(0, min - pad), max + pad];
    }
    case "ftp":
    case "cp":
    case "pMax": {
      const pad = isFlat ? Math.max(10, Math.round(Math.abs(min) * 0.06)) : Math.max(5, span * 0.15);
      return [Math.max(0, min - pad), max + pad];
    }
    case "weekPressure":
    case "weekCount":
    case "weekDuration":
    case "weekDistance":
    case "weekSpeed":
    case "weekPower":
    case "weekHeartRate":
    case "weekClimb":
    case "weekCalories":
      return [0, Math.max(1, max + span * 0.1)];
    default: {
      const pad = isFlat ? Math.max(1, Math.abs(min) * 0.1) : span * 0.12;
      return [Math.max(0, min - pad), max + pad];
    }
  }
}

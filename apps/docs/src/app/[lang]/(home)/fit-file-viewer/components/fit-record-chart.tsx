"use client";

import { useMemo, useState, useRef, useEffect } from "react";
import { formatPaceSecPerKm } from "@/lib/route-terrain/format";
import { cn } from "@/lib/cn";
import type { FitFileViewerPageMessages } from "../fit-view-copy";
import {
  metersPerSecondToKilometersPerHour,
  metersPerSecondToPaceSecondsPerKilometer,
} from "../fit-value-format";
import type {
  ChartLoader,
  FitRecordTrendPoint,
  FitViewModel,
} from "../fit-view-model";

import { ChevronDown, ZoomIn, RotateCcw } from "lucide-react";
import { SampleTooltip } from "@/components/tools/sample-tooltip";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Toggle } from "@/components/ui/toggle";
import { useChartZoom } from "./use-chart-zoom";
import { axisValue, axisTicks, type AxisKey } from "../fit-chart-axis";
import {
  bucketPointCount,
  createEpisodeGuard,
  trackFitViewerEvent,
  type FitEntrySource,
} from "@/lib/fit-viewer-telemetry";

type MetricKey =
  | "pace"
  | "speed"
  | "altitude"
  | "heartRate"
  | "power"
  | "cadence"
  | "grade"
  | "temperature";

type MetricDefinition = {
  key: MetricKey;
  label: string;
  unit: string;
  color: string;
  reversed?: boolean;
  value: (point: FitRecordTrendPoint) => number | undefined;
  format: (value: number) => string;
  tick: (value: number) => string;
};

function finite(value: number | undefined) {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function formatClock(seconds: number) {
  const rounded = Math.max(0, Math.round(seconds));
  const hours = Math.floor(rounded / 3_600);
  const minutes = Math.floor((rounded % 3_600) / 60);
  const remainder = rounded % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`;
}

type UnitSystem = "km" | "mi";

const METERS_PER_MILE = 1_609.344;
const KM_PER_MILE = 1.609344;
const FEET_PER_METER = 3.280839895;

function formatPaceByUnit(secondsPerUnit: number, unitSystem: UnitSystem) {
  const formatted = formatPaceSecPerKm(secondsPerUnit);
  return unitSystem === "mi" ? formatted.replace("/km", "/mi") : formatted;
}

function metricDefinitions(
  r: FitFileViewerPageMessages["results"],
  unitSystem: UnitSystem,
): MetricDefinition[] {
  const isImperial = unitSystem === "mi";
  return [
    {
      key: "pace",
      label: r.paceMetric,
      unit: isImperial ? "min/mi" : "min/km",
      color: "var(--chart-recovery)",
      reversed: true,
      value: (point) =>
        point.speedMps === undefined || point.speedMps <= 0
          ? undefined
          : isImperial
            ? METERS_PER_MILE / point.speedMps
            : metersPerSecondToPaceSecondsPerKilometer(point.speedMps),
      format: (value) => formatPaceByUnit(value, unitSystem),
      tick: (value) =>
        formatPaceByUnit(value, unitSystem).replace(/\/(?:km|mi)$/, ""),
    },
    {
      key: "speed",
      label: r.speedMetric,
      unit: isImperial ? "mph" : "km/h",
      color: "var(--chart-warning)",
      value: (point) =>
        point.speedMps === undefined
          ? undefined
          : isImperial
            ? (point.speedMps * 3_600) / METERS_PER_MILE
            : metersPerSecondToKilometersPerHour(point.speedMps),
      format: (value) => `${value.toFixed(1)} ${isImperial ? "mph" : "km/h"}`,
      tick: (value) => Number(value.toFixed(1)).toString(),
    },
    {
      key: "altitude",
      label: r.elevationMetric,
      unit: isImperial ? "ft" : "m",
      color: "var(--chart-fitness)",
      value: (point) =>
        point.altitudeM === undefined
          ? undefined
          : isImperial
            ? point.altitudeM * FEET_PER_METER
            : point.altitudeM,
      format: (value) => `${Math.round(value)} ${isImperial ? "ft" : "m"}`,
      tick: (value) => Math.round(value).toString(),
    },
    {
      key: "heartRate",
      label: r.heartRateMetric,
      unit: "bpm",
      color: "var(--chart-danger)",
      value: (point) => point.heartRateBpm,
      format: (value) => `${Math.round(value)} bpm`,
      tick: (value) => Math.round(value).toString(),
    },
    {
      key: "power",
      label: r.powerMetric,
      unit: "W",
      color: "var(--chart-form)",
      value: (point) => point.powerW,
      format: (value) => `${Math.round(value)} W`,
      tick: (value) => Math.round(value).toString(),
    },
    {
      key: "cadence",
      label: r.cadenceMetric,
      unit: "rpm",
      color: "var(--chart-actual)",
      value: (point) => point.cadenceRpm,
      format: (value) => `${Math.round(value)} rpm`,
      tick: (value) => Math.round(value).toString(),
    },
    {
      key: "grade",
      label: r.gradeMetric,
      unit: "%",
      color: "var(--chart-planned)",
      value: (point) => point.gradePercent,
      format: (value) => `${value.toFixed(1)}%`,
      tick: (value) => Number(value.toFixed(1)).toString(),
    },
    {
      key: "temperature",
      label: r.temperatureMetric,
      unit: "°C",
      color: "var(--chart-fatigue)",
      value: (point) => point.temperatureC,
      format: (value) => `${value.toFixed(1)} °C`,
      tick: (value) => Math.round(value).toString(),
    },
  ];
}

function availableAxes(points: FitRecordTrendPoint[]): AxisKey[] {
  const varying = (values: Array<number | undefined>) => {
    const valid = values.filter(
      (value): value is number => finite(value) !== undefined,
    );
    return valid.length >= 2 && Math.max(...valid) > Math.min(...valid);
  };
  const axes: AxisKey[] = [];
  if (varying(points.map((point) => point.elapsedSec))) axes.push("elapsed");
  if (varying(points.map((point) => point.distanceM))) axes.push("distance");
  return axes.length > 0 ? axes : ["index"];
}

function axisLabel(axis: AxisKey, r: FitFileViewerPageMessages["results"]) {
  if (axis === "elapsed") return r.elapsedAxis;
  if (axis === "distance") return r.distanceAxis;
  return r.recordIndex;
}

function formatAxisValue(
  axis: AxisKey,
  value: number,
  unitSystem: UnitSystem,
) {
  if (axis === "elapsed") return formatClock(value);
  if (axis === "distance") {
    if (unitSystem === "mi") {
      const miles = value / KM_PER_MILE;
      return `${miles.toFixed(2)} mi`;
    }
    return value < 1
      ? `${Number((value * 1000).toFixed(2))} m`
      : `${value.toFixed(2)} km`;
  }
  return Math.round(value).toString();
}

function axisTickLabel(
  axis: AxisKey,
  value: number,
  end: number,
  unitSystem: UnitSystem,
) {
  if (axis === "elapsed") {
    if (end >= 3600 && value % 3600 === 0) return `${value / 3600} h`;
    return formatClock(value);
  }
  if (axis === "distance") {
    if (unitSystem === "mi") return String(Number(value.toFixed(2)));
    return String(Number((end < 1 ? value * 1000 : value).toFixed(2)));
  }
  return String(value);
}

// Endpoints are aligned inward. Keep their complete labels and omit any
// interior tick whose tabular text would touch an endpoint or its neighbour.
function filterNonCollidingTicks(
  axis: AxisKey,
  start: number,
  end: number,
  width: number,
  effectiveWidth: number,
  unitSystem: UnitSystem,
) {
  const ticks = axisTicks(axis, start, end, effectiveWidth).map((value) => {
    const meters = axis === "distance" && unitSystem === "km" && end - start < 1;
    let label = meters
      ? String(Number((value * 1000).toFixed(2)))
      : axisTickLabel(axis, value, end, unitSystem);
    if (axis === "distance" && value === end) {
      label += unitSystem === "mi" ? " mi" : meters ? " m" : " km";
    }
    return { value, label };
  });
  const size = (label: string) => label.length * 6.5 + 8;
  let previous = size(ticks[0].label);
  const limit = width - size(ticks[ticks.length - 1].label);
  const kept = ticks.filter(({ value, label }) => {
    if (value === start || value === end) return true;
    const x = ((value - start) * width) / (end - start),
      half = size(label) / 2;
    if (x - half < previous || x + half > limit) return false;
    previous = x + half;
    return true;
  });
  return { kept, dropped: kept.length < ticks.length };
}

function visibleTicks(
  axis: AxisKey,
  start: number,
  end: number,
  width: number,
  unitSystem: UnitSystem,
) {
  const primary = filterNonCollidingTicks(
    axis,
    start,
    end,
    width,
    width,
    unitSystem,
  );
  if (!primary.dropped || primary.kept.length < 3) return primary.kept;
  // If collision dropped the penultimate tick and left a lopsided trailing gap,
  // step up to the next coarser clean interval so labels stay evenly balanced.
  const span = end - start;
  const lastGap = end - primary.kept[primary.kept.length - 2].value;
  const firstGap = primary.kept[1].value - start;
  if (span > 0 && lastGap > firstGap * 1.55) {
    for (const scale of [0.8, 0.65]) {
      const candidate = filterNonCollidingTicks(
        axis,
        start,
        end,
        width,
        width * scale,
        unitSystem,
      );
      if (candidate.kept.length >= 3) {
        const candidateLastGap =
          end - candidate.kept[candidate.kept.length - 2].value;
        if (candidateLastGap < lastGap) return candidate.kept;
      }
    }
  }
  return primary.kept;
}

function MetricMark({ metric }: { metric: MetricDefinition }) {
  return (
    <svg
      className="h-3 w-4 shrink-0"
      viewBox="0 0 16 12"
      aria-hidden="true"
      style={{ color: metric.color }}
    >
      {metric.key === "altitude" && (
        <rect y="5" width="16" height="6" fill="currentColor" opacity=".20" />
      )}
      <line
        y1="5"
        y2="5"
        x2="16"
        stroke="currentColor"
        strokeWidth="2"
        strokeDasharray={metric.key === "speed" ? "6 4" : undefined}
      />
    </svg>
  );
}

// Compare the real translated labels against available space, including after font loading.
function SelectedMetrics({
  selected,
  placeholder,
}: {
  selected: MetricDefinition[];
  placeholder: string;
}) {
  const slot = useRef<HTMLSpanElement>(null);
  const measure = useRef<HTMLSpanElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const box = slot.current!,
      full = measure.current!;
    const observer = new ResizeObserver(() =>
      setCompact(full.offsetWidth > box.clientWidth),
    );
    observer.observe(box);
    observer.observe(full);
    return () => observer.disconnect();
  }, []);
  const collapsed = compact && selected.length > 1;
  return (
    <span
      ref={slot}
      className="relative flex min-w-0 flex-1 items-center gap-1 overflow-hidden"
    >
      <span
        ref={measure}
        aria-hidden={collapsed}
        className={cn(
          "inline-flex w-max shrink-0 items-center gap-2",
          collapsed && "invisible absolute",
        )}
      >
        {selected.map((m) => (
          <span className="inline-flex items-center gap-1" key={m.key}>
            <MetricMark metric={m} />
            {m.label}
          </span>
        ))}
        {!selected.length && placeholder}
      </span>
      {collapsed && (
        <>
          <MetricMark metric={selected[0]} />
          <span className="truncate">{selected[0].label}</span>
          <span>+{selected.length - 1}</span>
        </>
      )}
    </span>
  );
}

const fields = {
  pace: "speedMps",
  speed: "speedMps",
  altitude: "altitudeM",
  heartRate: "heartRateBpm",
  power: "powerW",
  cadence: "cadenceRpm",
  grade: "gradePercent",
  temperature: "temperatureC",
} as const;

function sortedQuantile(sorted: number[], q: number) {
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const lower = sorted[base];
  const upper = sorted[Math.min(base + 1, sorted.length - 1)];
  return lower + rest * (upper - lower);
}

// Segment-aware centered triangular moving average purely for display rendering.
// Never mutates source points or tooltip/export values, and automatically tapers
// back to exact raw samples when zoomed in so adjacent points are spaced out.
function smoothSeriesForDisplay(
  points: FitRecordTrendPoint[],
  xValues: Array<number | undefined>,
  rawValues: Array<number | undefined>,
  metric: MetricDefinition,
  axis: AxisKey,
  span: number,
  width: number,
  unitSystem: UnitSystem,
): Array<number | undefined> {
  if (metric.key === "altitude" || span <= 0 || points.length < 6) {
    return rawValues;
  }

  const targetHalfPx =
    metric.key === "pace" || metric.key === "speed" ? 8 : 5;
  const ratio = Math.min(0.018, targetHalfPx / Math.max(width, 280));
  const halfWindow = span * ratio;

  // Estimate median x spacing to turn off smoothing automatically when zoomed in.
  const deltas: number[] = [];
  let prevX: number | undefined;
  for (let i = 0; i < points.length; i++) {
    const xv = xValues[i];
    if (xv == null || rawValues[i] == null) {
      prevX = undefined;
      continue;
    }
    if (prevX != null && xv > prevX) deltas.push(xv - prevX);
    prevX = xv;
  }
  if (deltas.length === 0) return rawValues;
  deltas.sort((a, b) => a - b);
  const medianDx = deltas[Math.floor(deltas.length / 2)];
  if (halfWindow <= medianDx * 1.15) return rawValues;

  // For pace, smooth in speed space (m/s) before converting to sec/km so brief
  // stationary dips do not explode the arithmetic average.
  const workValues =
    metric.key === "pace"
      ? points.map((p) =>
          p.speedMps !== undefined && p.speedMps > 0.25 ? p.speedMps : undefined,
        )
      : rawValues;

  const isBreak = (i: number) => {
    const p = points[i];
    const gaps = p.gaps;
    return Boolean(
      p.breakBefore ||
        gaps?.includes(fields[metric.key]) ||
        gaps?.includes(metric.key) ||
        (axis !== "index" &&
          gaps?.includes(axis === "elapsed" ? "elapsedSec" : "distanceM")),
    );
  };

  const out: Array<number | undefined> = new Array(points.length);
  let segStart = 0;
  const flushSegment = (segEnd: number) => {
    if (segEnd - segStart <= 1) {
      for (let i = segStart; i < segEnd; i++) out[i] = rawValues[i];
      return;
    }
    let left = segStart;
    let right = segStart;
    for (let i = segStart; i < segEnd; i++) {
      const xi = xValues[i]!;
      while (left < i && xi - xValues[left]! > halfWindow) left++;
      if (right < i) right = i;
      while (right + 1 < segEnd && xValues[right + 1]! - xi <= halfWindow)
        right++;
      let weightedSum = 0;
      let weightTotal = 0;
      for (let j = left; j <= right; j++) {
        const vj = workValues[j];
        if (vj == null) continue;
        const w = 1 - Math.abs(xValues[j]! - xi) / (halfWindow * 1.15);
        weightedSum += vj * w;
        weightTotal += w;
      }
      if (weightTotal <= 0) {
        out[i] = rawValues[i];
      } else {
        const avg = weightedSum / weightTotal;
        out[i] =
          metric.key === "pace"
            ? unitSystem === "mi"
              ? avg > 0
                ? METERS_PER_MILE / avg
                : undefined
              : metersPerSecondToPaceSecondsPerKilometer(avg)
            : avg;
      }
    }
  };

  for (let i = 0; i < points.length; i++) {
    const valid = xValues[i] != null && workValues[i] != null;
    if (!valid) {
      if (i > segStart) flushSegment(i);
      out[i] = undefined;
      segStart = i + 1;
      continue;
    }
    if (i > segStart && isBreak(i)) {
      flushSegment(i);
      segStart = i;
    }
  }
  if (segStart < points.length) flushSegment(points.length);
  return out;
}

function topTickLabel(
  metric: MetricDefinition,
  rawTick: string,
  fastLabel: string,
) {
  if (metric.key === "pace") {
    const suffix = metric.unit === "min/mi" ? "/mi" : "/km";
    return `${rawTick}${suffix} ↑${fastLabel}`;
  }
  if (metric.key === "grade") return `${rawTick}%`;
  return `${rawTick} ${metric.unit}`;
}

// Keep x positions proportional to elapsed time/distance. Build each path in
// recording order, using the same row indices for all readouts (including stops).
function buildPlot(
  points: FitRecordTrendPoint[],
  axis: AxisKey,
  metrics: MetricDefinition[],
  width: number,
  unitSystem: UnitSystem,
) {
  const xValues = points.map((p) => axisValue(p, axis));
  const indices = points.flatMap((_, i) => (xValues[i] == null ? [] : [i]));
  const start = Math.min(...indices.map((i) => xValues[i]!));
  const end = Math.max(...indices.map((i) => xValues[i]!));
  const spanX = end - start;
  const x = (i: number) => (1000 * (xValues[i]! - start)) / (spanX || 1);
  const series = metrics.map((metric) => {
    const values = points.map((p) => finite(metric.value(p)));
    const displayValues = smoothSeriesForDisplay(
      points,
      xValues,
      values,
      metric,
      axis,
      spanX,
      width,
      unitSystem,
    );
    const validRaw = indices.flatMap((i) => values[i] ?? []);
    const validDisplay = indices.flatMap((i) => displayValues[i] ?? []);
    const domainSource = validDisplay.length ? validDisplay : validRaw;

    let min = domainSource.length ? Math.min(...domainSource) : 0;
    let max = domainSource.length ? Math.max(...domainSource) : 1;
    // Use P2-P98 percentile bounds for pace/speed so isolated stationary dips
    // or GPS spikes do not flatten the main trend into the top edge.
    if (
      (metric.key === "pace" || metric.key === "speed") &&
      domainSource.length >= 20
    ) {
      const sorted = [...domainSource].sort((a, b) => a - b);
      const pLow = sortedQuantile(sorted, 0.02);
      const pHigh = sortedQuantile(sorted, 0.98);
      if (pHigh > pLow) {
        min = pLow;
        max = pHigh;
      }
      if (metric.key === "pace") {
        const paceCap = unitSystem === "mi" ? 1920 : 1200;
        max = Math.min(max, paceCap);
        if (min >= max) min = Math.max(0, max - 60);
      }
    }

    // Five shared grid lines, with independently rounded intervals in each unit.
    const span = max - min;
    const quantum =
      metric.key === "pace" && span >= 120
        ? 30
        : metric.key === "speed" || metric.key === "grade"
          ? 0.1
          : span >= 1000
            ? 50
            : span >= 100
              ? 5
              : 1;
    const pad = Math.max(span * 0.06, quantum);
    const lowerBound = Math.floor((min - pad) / quantum) * quantum;
    const low =
      metric.key === "speed" || metric.key === "pace"
        ? Math.max(0, lowerBound)
        : lowerBound;
    const step = Math.max(
      quantum,
      Math.ceil((max + pad - low) / (4 * quantum)) * quantum,
    );
    const high = low + 4 * step;
    const tick = (t: number) =>
      metric.tick(low + (high - low) * (metric.reversed ? t : 1 - t));
    const projectY = (val: number) => {
      const fraction = (val - low) / (high - low || 1);
      const rawY = 300 * (metric.reversed ? fraction : 1 - fraction);
      return Math.min(298, Math.max(2, rawY));
    };
    const y = (i: number) =>
      projectY(displayValues[i] ?? values[i] ?? low);
    let path = "",
      area = "",
      last = -1,
      first = -1;
    const finish = () => {
      if (last < 0) return;
      // A lone measurement between gaps needs a round cap to remain visible.
      if (first === last) path += "h0";
      if (metric.key === "altitude")
        area += " L" + x(last) + ",300 L" + x(first) + ",300 Z";
      last = -1;
    };
    points.forEach((p, i) => {
      if (xValues[i] == null || displayValues[i] == null) {
        finish();
        return;
      }
      const gaps = p.gaps;
      if (
        p.breakBefore ||
        gaps?.includes(fields[metric.key]) ||
        gaps?.includes(metric.key) ||
        (axis !== "index" &&
          gaps?.includes(axis === "elapsed" ? "elapsedSec" : "distanceM"))
      )
        finish();
      if (last < 0) first = i;
      const xy =
        (last < 0 ? "M" : "L") + x(i).toFixed(2) + "," + y(i).toFixed(2);
      path += xy;
      if (metric.key === "altitude") area += xy;
      last = i;
    });
    finish();
    return {
      metric,
      path,
      area,
      tick,
      values,
      y,
      hasValues: validRaw.length > 0,
    };
  });
  return { series, x, indices, start, end, xValues };
}

export function FitRecordChart({
  model,
  copy,
  loadChart,
  lang,
  entrySource = "inspect_file",
  fileVersion = 0,
  claimOnce,
}: {
  loadChart: ChartLoader;
  model: FitViewModel;
  copy: FitFileViewerPageMessages;
  lang?: string;
  entrySource?: FitEntrySource;
  fileVersion?: number;
  claimOnce?: (key: string) => boolean;
}) {
  const r = copy.results;
  const full = model.visualization.trends;
  const [unitSystem, setUnitSystem] = useState<UnitSystem>("km");
  const metrics = useMemo(
    () =>
      metricDefinitions(r, unitSystem).filter(
        (m) => full.filter((p) => finite(m.value(p)) != null).length >= 2,
      ),
    [full, r, unitSystem],
  );
  const axes = useMemo(() => availableAxes(full), [full]);
  const [axis, setAxis] = useState(axes[0]);
  const zoomCallbacks = useMemo(
    () => ({
      onZoomApplied: ({
        axis: appliedAxis,
        method,
      }: {
        axis: AxisKey;
        method: "drag" | "keyboard";
      }) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          lang,
          locale: lang,
          entry_source: entrySource,
          viz_type: "multi_metric_chart",
          renderer: "svg",
          action: "chart_zoom_applied",
          interaction_type: "chart_zoom_applied",
          axis: appliedAxis,
          zoom_method: method,
        });
      },
      onZoomFailed: ({ axis: failedAxis }: { axis: AxisKey }) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          lang,
          locale: lang,
          entry_source: entrySource,
          viz_type: "multi_metric_chart",
          renderer: "svg",
          action: "chart_zoom_failed",
          interaction_type: "chart_zoom_failed",
          axis: failedAxis,
        });
      },
    }),
    [entrySource, lang],
  );
  const zoom = useChartZoom(loadChart, axis, zoomCallbacks);
  const points = zoom.windowPoints ?? full;
  const [anchor, setAnchor] = useState<number | null>(null);
  const [keys, setKeys] = useState<MetricKey[]>(() => {
    const preferred = model.identity.sport === "cycling" ? "speed" : "pace";
    const primary =
      metrics.find((m) => m.key === preferred) ??
      metrics.find((m) => m.key !== "altitude") ??
      metrics[0];
    return metrics
      .filter((m) => m === primary || m.key === "altitude")
      .map((m) => m.key);
  });
  const [cursor, setCursor] = useState<number | null>(null);
  const [width, setWidth] = useState(232);
  const plotRef = useRef<HTMLDivElement>(null);
  const pointerInteractingRef = useRef(false);
  const scrubGuardRef = useRef(
    createEpisodeGuard<"mouse" | "touch" | "keyboard">(),
  );
  const [keyboardFocused, setKeyboardFocused] = useState(false);
  const hasElevation = useMemo(
    () => full.some((point) => point.altitudeM != null),
    [full],
  );
  const plot = useMemo(
    () =>
      buildPlot(
        points,
        axis,
        metrics.filter((m) => keys.includes(m.key)),
        width,
        unitSystem,
      ),
    [axis, points, keys, metrics, width, unitSystem],
  );
  const hasSeries = plot.series.length > 0;
  const isZoomed = Boolean(zoom.windowPoints || zoom.busy);
  useEffect(() => {
    if (claimOnce && !claimOnce(`viz:${fileVersion}:multi_metric_chart`)) {
      return;
    }
    trackFitViewerEvent("tool_visualization_rendered", {
      lang,
      locale: lang,
      entry_source: entrySource,
      viz_type: "multi_metric_chart",
      renderer: metrics.length > 0 ? "svg" : "fallback",
      visualization_status: metrics.length > 0 ? "ready" : "unavailable",
      metric_count: keys.length,
      has_elevation: hasElevation,
      point_count_bucket: bucketPointCount(full.length),
    });
  }, [
    claimOnce,
    entrySource,
    fileVersion,
    full.length,
    hasElevation,
    keys.length,
    lang,
    metrics.length,
  ]);
  useEffect(() => {
    if (!plotRef.current) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(plotRef.current);
    return () => observer.disconnect();
  }, [hasSeries]);
  if (!metrics.length)
    return (
      <p className="py-20 text-center text-body text-muted-foreground">
        {r.chartUnavailable}
      </p>
    );
  const valueText = (i: number) => [
    formatAxisValue(axis, plot.xValues[i]!, unitSystem),
    ...plot.series.map(
      ({ metric, values }) =>
        metric.label +
        " " +
        (values[i] == null ? "—" : metric.format(values[i])),
    ),
  ];
  const active =
    cursor != null && plot.xValues[cursor] != null ? cursor : plot.indices[0];
  const selection =
    anchor !== null
      ? { from: plot.x(anchor) / 1000, to: plot.x(active) / 1000 }
      : zoom.selection;
  function emitScrub(modality: "mouse" | "touch" | "keyboard") {
    if (!scrubGuardRef.current.enter(modality)) return;
    trackFitViewerEvent("tool_visualization_interacted", {
      lang,
      locale: lang,
      entry_source: entrySource,
      viz_type: "multi_metric_chart",
      renderer: "svg",
      action: "chart_scrub",
      interaction_type: "chart_scrub",
      input_modality: modality,
      axis,
    });
  }
  function dismiss() {
    setCursor(null);
    setAnchor(null);
    scrubGuardRef.current.clear();
    zoom.cancel();
  }
  function reset(
    resetSource: "button" | "double_click" | "escape" = "button",
    silent = false,
  ) {
    const wasZoomed = Boolean(zoom.windowPoints);
    dismiss();
    zoom.reset();
    if (!silent && wasZoomed) {
      trackFitViewerEvent("tool_visualization_interacted", {
        lang,
        locale: lang,
        entry_source: entrySource,
        viz_type: "multi_metric_chart",
        renderer: "svg",
        action: "chart_zoom_reset",
        interaction_type: "chart_zoom_reset",
        reset_source: resetSource,
        axis,
      });
    }
  }
  function enter() {
    if (anchor == null) {
      setAnchor(active);
      setCursor(active);
    } else {
      dismiss();
      void zoom.zoom(
        plot.xValues[anchor]!,
        plot.xValues[active]!,
        "keyboard",
      );
    }
  }
  const texts = valueText(active);
  const paired = keys.includes("pace") && keys.includes("speed");
  const thirdSeries = plot.series[2];
  function move(e: React.PointerEvent<HTMLDivElement>) {
    if (zoom.busy || anchor != null) return;
    const rect = e.currentTarget.getBoundingClientRect();
    // Sub-pixel samples otherwise make the first and last records unreachable by touch.
    const edge = e.pointerType === "touch" ? 4 : 1;
    const target =
      e.clientX <= rect.left + edge
        ? 0
        : e.clientX >= rect.right - edge
          ? 1000
          : ((e.clientX - rect.left) * 1000) / rect.width;
    const nearest = plot.indices.reduce((a, b) =>
      Math.abs(plot.x(b) - target) < Math.abs(plot.x(a) - target) ? b : a,
    );
    setCursor(nearest);
    emitScrub(e.pointerType === "touch" ? "touch" : "mouse");
  }
  const axisDisplayStart =
    axis === "distance" && unitSystem === "mi"
      ? plot.start / KM_PER_MILE
      : plot.start;
  const axisDisplayEnd =
    axis === "distance" && unitSystem === "mi"
      ? plot.end / KM_PER_MILE
      : plot.end;
  return (
    <section aria-label={r.chart} className="space-y-2 sm:space-y-3">
      <div className="flex flex-col gap-2 px-3 sm:flex-row sm:items-center sm:justify-between sm:px-0">
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <ToggleGroup
            type="single"
            size="sm"
            spacing={1}
            value={unitSystem}
            className="shrink-0 rounded-control bg-surface p-1"
            aria-label="km / mi"
            onValueChange={(value) => {
              if ((value === "km" || value === "mi") && value !== unitSystem) {
                setUnitSystem(value);
                trackFitViewerEvent("tool_visualization_interacted", {
                  lang,
                  locale: lang,
                  entry_source: entrySource,
                  viz_type: "multi_metric_chart",
                  renderer: "svg",
                  action: "unit_changed",
                  interaction_type: "unit_changed",
                  unit_system: value,
                });
              }
            }}
          >
            {(["km", "mi"] as const).map((unit) => (
              <ToggleGroupItem
                key={unit}
                value={unit}
                className="h-7 min-h-7 rounded-compact px-3 text-xs font-medium text-muted-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-card dark:data-[state=on]:bg-surface-strong dark:data-[state=on]:text-foreground pointer-coarse:h-9 pointer-coarse:min-h-9"
              >
                {unit}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                variant="secondary"
                className="min-h-9 min-w-0 flex-1 justify-between px-3 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 sm:w-auto sm:flex-initial sm:min-w-44 sm:max-w-xs pointer-coarse:min-h-11"
                aria-label={[
                  r.metric,
                  ...plot.series.map(({ metric }) => metric.label),
                ].join(" · ")}
              >
                <SelectedMetrics
                  selected={plot.series.map(({ metric }) => metric)}
                  placeholder={r.metric}
                />
                <ChevronDown aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              side="bottom"
              collisionPadding={{ top: 68, right: 8, bottom: 8, left: 8 }}
              className="w-(--radix-dropdown-menu-trigger-width) max-w-[calc(100vw-1rem)]"
            >
              {metrics.length > 3 && (
                <DropdownMenuLabel className="text-muted-foreground">
                  {copy.viewer.metricLimit}
                </DropdownMenuLabel>
              )}
              <DropdownMenuGroup>
                {metrics.map((m) => {
                  const enabled = keys.includes(m.key);
                  return (
                    <DropdownMenuCheckboxItem
                      key={m.key}
                      className="gap-2 px-2 pl-8 text-xs pointer-coarse:min-h-11 sm:text-sm"
                      checked={enabled}
                      disabled={!enabled && keys.length >= 3}
                      onSelect={(event) => event.preventDefault()}
                      onCheckedChange={(checked) => {
                        const isAdded = Boolean(checked);
                        const nextKeys = isAdded
                          ? [...keys, m.key].slice(0, 3)
                          : keys.filter((key) => key !== m.key);
                        setKeys(nextKeys);
                        setCursor(null);
                        trackFitViewerEvent("tool_visualization_interacted", {
                          lang,
                          locale: lang,
                          entry_source: entrySource,
                          viz_type: "multi_metric_chart",
                          renderer: "svg",
                          action: "metric_toggled",
                          interaction_type: "metric_toggled",
                          metric_key: m.key,
                          state: isAdded ? "added" : "removed",
                          metric_count: nextKeys.length,
                        });
                      }}
                    >
                      <MetricMark metric={m} />
                      <span>{m.label}</span>
                    </DropdownMenuCheckboxItem>
                  );
                })}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
          {isZoomed && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="hidden h-9 gap-1 px-3 text-xs focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 sm:inline-flex"
              aria-label={copy.viewer.resetZoom}
              title={copy.viewer.resetZoom}
              onClick={() => reset("button")}
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              <span>{copy.viewer.resetZoom}</span>
            </Button>
          )}
          <ToggleGroup
            type="single"
            size="sm"
            spacing={1}
            value={axis}
            className="max-w-full rounded-control bg-surface p-1"
            aria-label={r.horizontalAxis}
            onValueChange={(value) => {
              if (value && value !== axis) {
                const nextAxis = value as AxisKey;
                setAxis(nextAxis);
                reset("button", true);
                trackFitViewerEvent("tool_visualization_interacted", {
                  lang,
                  locale: lang,
                  entry_source: entrySource,
                  viz_type: "multi_metric_chart",
                  renderer: "svg",
                  action: "axis_changed",
                  interaction_type: "axis_changed",
                  axis: nextAxis,
                });
              }
            }}
          >
            {axes.map((a) => (
              <ToggleGroupItem
                key={a}
                value={a}
                className="h-7 min-h-7 rounded-compact px-3 text-xs text-muted-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-card dark:data-[state=on]:bg-surface-strong dark:data-[state=on]:text-foreground pointer-coarse:h-9 pointer-coarse:min-h-9"
              >
                {axisLabel(a, r)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <div className="flex items-center gap-1 sm:hidden">
            {isZoomed && (
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="size-9 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 pointer-coarse:size-11"
                aria-label={copy.viewer.resetZoom}
                title={copy.viewer.resetZoom}
                onClick={() => reset("button")}
              >
                <RotateCcw aria-hidden="true" className="size-4" />
              </Button>
            )}
            <Toggle
              className="hidden size-11 rounded-control bg-surface text-muted-foreground data-[state=on]:bg-primary data-[state=on]:text-primary-foreground pointer-coarse:inline-flex"
              pressed={zoom.touchZoom}
              disabled={!hasSeries}
              aria-label={copy.viewer.zoomRange}
              title={copy.viewer.zoomRange}
              onPressedChange={(pressed) => {
                dismiss();
                zoom.setTouchZoom(pressed);
                trackFitViewerEvent("tool_visualization_interacted", {
                  lang,
                  locale: lang,
                  entry_source: entrySource,
                  viz_type: "multi_metric_chart",
                  renderer: "svg",
                  action: "touch_zoom_toggled",
                  interaction_type: "touch_zoom_toggled",
                  state: pressed ? "enabled" : "disabled",
                });
              }}
            >
              <ZoomIn aria-hidden="true" />
            </Toggle>
          </div>
        </div>
      </div>
      {zoom.failed && (
        <p role="alert" className="px-3 text-sm text-destructive sm:px-0">
          {copy.errors.worker}
        </p>
      )}
      {keys.length === 0 ? (
        <p className="py-20 text-center text-body text-muted-foreground">
          {copy.viewer.choose}
        </p>
      ) : (
        <div className="px-2 pt-16 pb-8 sm:px-0 sm:pt-12">
          <div
            ref={plotRef}
            role="slider"
            tabIndex={0}
            aria-label={r.chart}
            aria-busy={zoom.busy}
            aria-keyshortcuts="Enter Escape Home End ArrowRight ArrowLeft"
            aria-valuemin={points[plot.indices[0]].index + 1}
            aria-valuemax={
              points[plot.indices[plot.indices.length - 1]].index + 1
            }
            aria-valuenow={points[active].index + 1}
            aria-valuetext={texts.join(" · ")}
            data-keyboard-focus={keyboardFocused ? "true" : undefined}
            className="relative h-64 touch-pan-y cursor-crosshair select-none rounded-control text-xs tabular-nums outline-none data-[keyboard-focus=true]:ring-2 data-[keyboard-focus=true]:ring-foreground/35 data-[keyboard-focus=true]:ring-offset-2 data-[keyboard-focus=true]:ring-offset-card sm:h-[22rem]"
            onPointerDown={(e) => {
              if (!e.isPrimary || e.button !== 0) return;
              pointerInteractingRef.current = true;
              setKeyboardFocused(false);
              setAnchor(null);
              zoom.begin(e);
              if (e.pointerType === "touch" && zoom.touchZoom) setCursor(null);
              else move(e);
            }}
            onPointerMove={(e) => {
              if (!e.isPrimary) return;
              if (zoom.update(e)) setCursor(null);
              else if (
                (e.pointerType === "mouse" && !e.buttons) ||
                (e.currentTarget.hasPointerCapture(e.pointerId) &&
                  e.pointerType === "touch" &&
                  !zoom.touchZoom)
              )
                move(e);
            }}
            onPointerUp={(e) => {
              if (zoom.finish(e, plot.start, plot.end) === "tap") move(e);
              if (e.pointerType === "touch") {
                scrubGuardRef.current.clear("touch");
              }
            }}
            onLostPointerCapture={zoom.cancel}
            onDoubleClick={() => reset("double_click")}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse" && anchor === null) dismiss();
            }}
            onPointerCancel={dismiss}
            onFocus={() => {
              if (!pointerInteractingRef.current) setKeyboardFocused(true);
            }}
            onBlur={() => {
              pointerInteractingRef.current = false;
              setKeyboardFocused(false);
              dismiss();
            }}
            onKeyDown={(e) => {
              setKeyboardFocused(true);
              const i = plot.indices.indexOf(active);
              const last = plot.indices.length - 1;
              if (e.key === "Escape") {
                if (selection) dismiss();
                else reset("escape");
              } else if (zoom.busy) return;
              else if (e.key === "Enter" && !e.repeat) enter();
              else if (e.key === "Home") {
                setCursor(plot.indices[0]);
                emitScrub("keyboard");
              } else if (e.key === "End") {
                setCursor(plot.indices[last]);
                emitScrub("keyboard");
              } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                setCursor(plot.indices[Math.max(0, i - 1)]);
                emitScrub("keyboard");
              } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                setCursor(plot.indices[Math.min(last, i + 1)]);
                emitScrub("keyboard");
              } else return;
              e.preventDefault();
            }}
          >
            {(zoom.touchZoom || anchor != null) && cursor == null && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-full mb-2 text-center font-medium text-muted-foreground"
              >
                {copy.viewer.zoomRange}
              </span>
            )}
            <svg
              aria-hidden="true"
              className="size-full overflow-hidden"
              viewBox="0 0 1000 300"
              preserveAspectRatio="none"
            >
              {[0, 75, 150, 225, 300].map((y) => (
                <line
                  key={y}
                  x2="1000"
                  y1={y}
                  y2={y}
                  stroke="var(--chart-grid)"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {plot.series.map(
                ({ area, metric }) =>
                  area && (
                    <path
                      key={metric.key}
                      d={area}
                      fill={metric.color}
                      fillOpacity={0.1}
                    />
                  ),
              )}
              {plot.series.map(({ path, metric }, index) => {
                const dashed = metric.key === "speed";
                return (
                  <path
                    key={metric.key}
                    d={path}
                    stroke={metric.color}
                    vectorEffect="non-scaling-stroke"
                    fill="none"
                    strokeWidth={
                      metric.key === "altitude"
                        ? 1.75
                        : dashed && paired
                          ? 1.45
                          : index === 0
                            ? 1.75
                            : 1.6
                    }
                    strokeOpacity={dashed && paired ? 0.85 : 0.94}
                    strokeDasharray={dashed ? "5 4" : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}
            </svg>
            {plot.series.slice(0, 2).map(
              ({ metric, tick, hasValues }, axisIndex) =>
                hasValues &&
                [0, 0.25, 0.5, 0.75, 1].map((t) => (
                  <span
                    key={metric.key + t}
                    aria-hidden="true"
                    data-chart-y={metric.key}
                    className={cn(
                      "pointer-events-none absolute z-10 rounded-xs bg-card/90 px-1 text-caption font-medium leading-4 shadow-xs backdrop-blur-[2px] dark:bg-card/85",
                      axisIndex ? "right-2" : "left-2",
                      t === 0
                        ? "translate-y-1"
                        : "-translate-y-[calc(100%+4px)]",
                    )}
                    style={{ top: t * 100 + "%", color: metric.color }}
                  >
                    {t === 0
                      ? topTickLabel(metric, tick(t), r.fast)
                      : tick(t)}
                  </span>
                )),
            )}
            {thirdSeries?.hasValues && (
              <span
                aria-hidden="true"
                data-chart-y={thirdSeries.metric.key}
                className="pointer-events-none absolute top-1 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-xs bg-card/90 px-2 text-caption font-medium leading-4 text-muted-foreground shadow-xs backdrop-blur-[2px] dark:bg-card/85"
              >
                <MetricMark metric={thirdSeries.metric} />
                <span className="tabular-nums text-foreground">
                  {thirdSeries.tick(1)}–{thirdSeries.tick(0)}{" "}
                  {thirdSeries.metric.unit}
                </span>
              </span>
            )}
            {visibleTicks(
              axis,
              axisDisplayStart,
              axisDisplayEnd,
              width,
              unitSystem,
            ).map(({ value, label }) => (
              <span
                key={value}
                aria-hidden="true"
                className={cn(
                  "absolute top-full mt-3 whitespace-nowrap text-xs text-muted-foreground",
                  value === axisDisplayEnd
                    ? "-translate-x-full"
                    : value !== axisDisplayStart && "-translate-x-1/2",
                )}
                style={{
                  left:
                    ((value - axisDisplayStart) * 100) /
                      (axisDisplayEnd - axisDisplayStart || 1) +
                    "%",
                }}
              >
                {label}
              </span>
            ))}
            {selection && (
              <div
                data-chart-selection=""
                className="pointer-events-none absolute inset-y-0 bg-foreground/8 ring-1 ring-inset ring-foreground/20"
                style={{
                  left: Math.min(selection.from, selection.to) * 100 + "%",
                  width: Math.abs(selection.from - selection.to) * 100 + "%",
                }}
              />
            )}
            {cursor != null && (
              <>
                <SampleTooltip
                  percent={plot.x(active) / 10}
                  onDismiss={dismiss}
                >
                  <span>{texts[0]}</span>
                  {plot.series.map(({ metric, values }) => (
                    <span
                      key={metric.key}
                      className="inline-flex items-center gap-1"
                    >
                      <MetricMark metric={metric} />
                      <span className="max-sm:sr-only">{metric.label}</span>
                      <span>
                        {values[active] == null
                          ? "—"
                          : metric.format(values[active])}
                      </span>
                    </span>
                  ))}
                </SampleTooltip>
                <div
                  className="pointer-events-none absolute inset-y-0 z-10 w-px bg-foreground/40"
                  style={{ left: plot.x(active) / 10 + "%" }}
                >
                  {plot.series.map(
                    ({ metric, y, values }) =>
                      values[active] != null && (
                        <span
                          key={metric.key}
                          className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
                          style={{
                            top: y(active) / 3 + "%",
                            backgroundColor: metric.color,
                          }}
                        />
                      ),
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

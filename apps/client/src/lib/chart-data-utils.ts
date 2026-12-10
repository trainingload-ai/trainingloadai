import {
  chartColorsByScheme,
  metricProgressColorsByScheme,
  type MetricProgressColorRole,
  type ProgressColorPair,
} from "@trainingloadai/design-tokens/charts";
import {
  palette as tokenPalette,
  visualColors as tokenVisual,
} from "@trainingloadai/design-tokens/colors";
import uPlot from "uplot";

export type ChartColorScheme = keyof typeof chartColorsByScheme;
export type ChartPalette = (typeof chartColorsByScheme)[ChartColorScheme];

export type SemanticDeltaTone = "positive" | "warning" | "danger" | "neutral";

export const getSemanticDeltaTone = (
  delta: number | null | undefined,
  options?: {
    /** When true (default), positive delta is good. Set false for pace/HR where lower is faster/better. */
    higherIsBetter?: boolean;
    /** Absolute delta below this threshold is treated as neutral. */
    neutralTolerance?: number;
    /** Optional upper-bound warning/danger thresholds (e.g. weekly overload). */
    dangerDelta?: number;
  },
): SemanticDeltaTone => {
  if (delta == null || !Number.isFinite(delta)) return "neutral";
  const tolerance = options?.neutralTolerance ?? 0.001;
  if (Math.abs(delta) <= tolerance) return "neutral";

  if (options?.dangerDelta != null && delta >= options.dangerDelta) {
    return "danger";
  }

  const higherIsBetter = options?.higherIsBetter ?? true;
  const isFavorable = higherIsBetter ? delta > 0 : delta < 0;
  return isFavorable ? "positive" : "warning";
};

export const getSemanticDeltaTextClass = (tone: SemanticDeltaTone): string => {
  switch (tone) {
    case "positive":
      return "text-success";
    case "warning":
      return "text-warning";
    case "danger":
      return "text-destructive";
    default:
      return "text-muted-foreground";
  }
};

export const getChartSeriesColors = (
  scheme: ChartColorScheme = "light",
): ChartPalette => chartColorsByScheme[scheme];

/**
 * Calculate dynamic interval based on total duration and target count.
 * Ensures the chart doesn't become too sparse or too crowded.
 *
 * @param totalDuration Total duration in seconds
 * @param targetCount Target number of bars/points (default: 60)
 * @returns Interval in seconds
 */
export const calculateDynamicInterval = (
  totalDuration: number,
  targetCount: number = 60,
): number => {
  if (totalDuration <= 0) return 60;
  // Calculate raw interval
  const rawInterval = totalDuration / targetCount;
  // Round to integer
  return Math.ceil(rawInterval);
};

/**
 * Aggregate metric data by time interval.
 * Calculates min, max, and average values for each interval.
 *
 * @param rows Array of data points containing time, distance, and metric info
 * @param interval Time interval in seconds
 * @param metric Metric key or extractor function
 * @returns Aggregated data points
 */
export const aggregateMetricData = (
  rows: Record<string, unknown>[],
  interval: number,
  metric: string | ((row: Record<string, unknown>) => number | null),
): {
  time: number;
  distance: number;
  min: number;
  max: number;
  avg: number;
}[] => {
  if (rows.length === 0) return [];

  const aggregated: {
    time: number;
    distance: number;
    min: number;
    max: number;
    avg: number;
  }[] = [];

  let currentBucketStart = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;
  let sumVal = 0;
  let count = 0;
  let firstDistance = 0;
  let hasDataInBucket = false;

  const getValue = (row: Record<string, unknown>): number | null => {
    if (typeof metric === "function") {
      return metric(row);
    }
    const val = row[metric];
    if (val === null || val === undefined) return null;
    return Number(val);
  };

  rows.forEach((row, i) => {
    const t = Number(row.time || 0);
    const dist = Number(row.distance || 0);

    if (i === 0) {
      currentBucketStart = Math.floor(t / interval) * interval;
      firstDistance = dist;
    }

    const val = getValue(row);

    // If we moved to next bucket
    if (t >= currentBucketStart + interval) {
      if (hasDataInBucket) {
        aggregated.push({
          time: currentBucketStart,
          distance: firstDistance,
          min: minVal,
          max: maxVal,
          avg: sumVal / count,
        });
      }

      // Reset for new bucket
      currentBucketStart = Math.floor(t / interval) * interval;
      minVal = Infinity;
      maxVal = -Infinity;
      sumVal = 0;
      count = 0;
      firstDistance = dist;
      hasDataInBucket = false;
    }

    if (val !== null && !isNaN(val)) {
      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
      sumVal += val;
      count++;
      hasDataInBucket = true;
    }
  });

  // Push last bucket
  if (hasDataInBucket) {
    aggregated.push({
      time: currentBucketStart,
      distance: firstDistance,
      min: minVal,
      max: maxVal,
      avg: sumVal / count,
    });
  }

  return aggregated;
};

/**
 * Draw bars for uPlot
 */
export const drawBars = (
  u: uPlot,
  seriesIdx: number,
  idx0: number,
  idx1: number,
  barColor: string,
) => {
  const { ctx } = u;
  const xData = u.data[0];
  const yMaxData = u.data[1];
  const yMinData = u.data[2];

  const valToPosY = (val: number, scaleKey: string) => {
    return u.valToPos(val, scaleKey, true);
  };

  const valToPosX = (val: number, scaleKey: string) => {
    return u.valToPos(val, scaleKey, true);
  };

  ctx.save();
  ctx.fillStyle = barColor;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1;

  // Determine bar width based on interval (approximate)
  // We can use the distance between first two points
  let barWidth = 5; // default
  if (xData.length > 1) {
    const x0 = valToPosX(xData[0], "x");
    const x1 = valToPosX(xData[1], "x");
    barWidth = Math.max(2, (x1 - x0) * 0.6); // 60% of interval width
  }

  for (let i = idx0; i <= idx1; i++) {
    const xVal = xData[i];
    const maxVal = yMaxData[i];
    const minVal = yMinData[i];

    if (
      maxVal === null ||
      minVal === null ||
      maxVal === undefined ||
      minVal === undefined
    )
      continue;

    const xPos = valToPosX(xVal, "x");
    const yPosMax = valToPosY(maxVal, "y");
    const yPosMin = valToPosY(minVal, "y");

    // Draw bar from min to max
    // If min == max, draw a small line or min height
    let height = yPosMin - yPosMax;
    if (height < 1) height = 1;

    // Rounded corners
    const radius = 2;
    ctx.beginPath();
    ctx.roundRect(xPos - barWidth / 2, yPosMax, barWidth, height, radius);
    ctx.fill();
  }

  ctx.restore();
  return null;
};

export type MetricColorGroup =
  | "volume"
  | "duration"
  | "locomotion"
  | "power"
  | "cardio"
  | "terrain"
  | "energy"
  | "load"
  | "fitness"
  | "recovery"
  | "efficiency"
  | "consistency"
  | "mechanics"
  | "environment"
  | "neutral";

type MetricColorRule = {
  color: string;
  comparisonColor: string;
};

const METRIC_COLOR_RULES_BY_SCHEME: Record<
  ChartColorScheme,
  Record<MetricColorGroup, MetricColorRule>
> = {
  light: {
    volume: {
      color: tokenPalette["blue-600"],
      comparisonColor: tokenPalette["blue-300"],
    },
    duration: {
      color: tokenPalette["teal-700"],
      comparisonColor: tokenPalette["teal-200"],
    },
    locomotion: {
      color: chartColorsByScheme.light.warning,
      comparisonColor: tokenPalette["amber-300"],
    },
    power: {
      color: tokenPalette["violet-600"],
      comparisonColor: tokenPalette["violet-300"],
    },
    cardio: {
      color: tokenPalette["rose-600"],
      comparisonColor: tokenPalette["rose-300"],
    },
    terrain: {
      color: tokenPalette["stone-600"],
      comparisonColor: tokenPalette["stone-300"],
    },
    energy: {
      color: tokenPalette["orange-600"],
      comparisonColor: tokenPalette["orange-300"],
    },
    load: {
      color: chartColorsByScheme.light.actual,
      comparisonColor: tokenPalette["violet-300"],
    },
    fitness: {
      color: chartColorsByScheme.light.fitness,
      comparisonColor: tokenPalette["sky-300"],
    },
    recovery: {
      color: chartColorsByScheme.light.form,
      comparisonColor: tokenPalette["amber-200"],
    },
    efficiency: {
      color: chartColorsByScheme.light.recovery,
      comparisonColor: tokenPalette["emerald-300"],
    },
    consistency: {
      color: chartColorsByScheme.light.warning,
      comparisonColor: tokenPalette["orange-200"],
    },
    mechanics: {
      color: tokenPalette["cyan-600"],
      comparisonColor: tokenPalette["cyan-300"],
    },
    environment: {
      color: tokenPalette["yellow-600"],
      comparisonColor: tokenPalette["amber-200"],
    },
    neutral: {
      color: tokenPalette["slate-500"],
      comparisonColor: tokenPalette["slate-300"],
    },
  },
  dark: {
    volume: {
      color: tokenPalette["blue-400"],
      comparisonColor: tokenPalette["blue-700"],
    },
    duration: {
      color: tokenPalette["teal-400"],
      comparisonColor: tokenPalette["teal-700"],
    },
    locomotion: {
      color: chartColorsByScheme.dark.warning,
      comparisonColor: tokenPalette["amber-700"],
    },
    power: {
      color: tokenPalette["violet-400"],
      comparisonColor: tokenPalette["violet-700"],
    },
    cardio: {
      color: tokenPalette["rose-400"],
      comparisonColor: tokenPalette["rose-700"],
    },
    terrain: {
      color: tokenPalette["stone-400"],
      comparisonColor: tokenPalette["stone-600"],
    },
    energy: {
      color: tokenPalette["orange-400"],
      comparisonColor: tokenPalette["orange-700"],
    },
    load: {
      color: chartColorsByScheme.dark.actual,
      comparisonColor: tokenPalette["violet-700"],
    },
    fitness: {
      color: chartColorsByScheme.dark.fitness,
      comparisonColor: tokenPalette["sky-700"],
    },
    recovery: {
      color: chartColorsByScheme.dark.form,
      comparisonColor: tokenPalette["amber-700"],
    },
    efficiency: {
      color: chartColorsByScheme.dark.recovery,
      comparisonColor: tokenPalette["emerald-700"],
    },
    consistency: {
      color: chartColorsByScheme.dark.warning,
      comparisonColor: tokenPalette["orange-700"],
    },
    mechanics: {
      color: tokenPalette["cyan-400"],
      comparisonColor: tokenPalette["cyan-700"],
    },
    environment: {
      color: tokenPalette["yellow-400"],
      comparisonColor: tokenPalette["amber-700"],
    },
    neutral: {
      color: tokenPalette["slate-400"],
      comparisonColor: tokenPalette["slate-600"],
    },
  },
};

// Keep running dynamics curves distinct while preserving scheme-appropriate contrast.
const METRIC_COLOR_OVERRIDES_BY_SCHEME: Record<
  ChartColorScheme,
  Record<string, MetricColorRule>
> = {
  light: {
    atl: {
      color: chartColorsByScheme.light.fatigue,
      comparisonColor: tokenPalette["violet-300"],
    },
    ctl: {
      color: chartColorsByScheme.light.fitness,
      comparisonColor: tokenPalette["sky-300"],
    },
    tsb: {
      color: chartColorsByScheme.light.form,
      comparisonColor: tokenPalette["amber-200"],
    },
    cadence: {
      color: tokenPalette["cyan-600"],
      comparisonColor: tokenPalette["cyan-300"],
    },
    stepLength: {
      color: tokenPalette["blue-600"],
      comparisonColor: tokenPalette["blue-300"],
    },
    strideLength: {
      color: tokenPalette["blue-600"],
      comparisonColor: tokenPalette["blue-300"],
    },
    verticalOscillation: {
      color: tokenPalette["violet-600"],
      comparisonColor: tokenPalette["violet-300"],
    },
    verticalRatio: {
      color: tokenPalette["pink-600"],
      comparisonColor: tokenPalette["pink-300"],
    },
    stanceTime: {
      color: tokenPalette["orange-600"],
      comparisonColor: tokenPalette["orange-300"],
    },
    flightTime: {
      color: tokenPalette["emerald-600"],
      comparisonColor: tokenPalette["emerald-300"],
    },
    flightRatio: {
      color: tokenPalette["lime-600"],
      comparisonColor: tokenPalette["lime-300"],
    },
    sleep: {
      color: tokenVisual.sleep.average,
      comparisonColor: tokenPalette["sky-300"],
    },
    totalVolumeKg: {
      color: chartColorsByScheme.light.warning,
      comparisonColor: tokenPalette["amber-300"],
    },
    sessions: {
      color: chartColorsByScheme.light.recovery,
      comparisonColor: tokenPalette["emerald-300"],
    },
    totalSets: {
      color: chartColorsByScheme.light.fatigue,
      comparisonColor: tokenPalette["violet-300"],
    },
  },
  dark: {
    atl: {
      color: chartColorsByScheme.dark.fatigue,
      comparisonColor: tokenPalette["violet-700"],
    },
    ctl: {
      color: chartColorsByScheme.dark.fitness,
      comparisonColor: tokenPalette["sky-700"],
    },
    tsb: {
      color: chartColorsByScheme.dark.form,
      comparisonColor: tokenPalette["amber-700"],
    },
    cadence: {
      color: tokenPalette["cyan-400"],
      comparisonColor: tokenPalette["cyan-700"],
    },
    stepLength: {
      color: tokenPalette["blue-400"],
      comparisonColor: tokenPalette["blue-700"],
    },
    strideLength: {
      color: tokenPalette["blue-400"],
      comparisonColor: tokenPalette["blue-700"],
    },
    verticalOscillation: {
      color: tokenPalette["violet-400"],
      comparisonColor: tokenPalette["violet-700"],
    },
    verticalRatio: {
      color: tokenPalette["pink-400"],
      comparisonColor: tokenPalette["pink-700"],
    },
    stanceTime: {
      color: tokenPalette["orange-400"],
      comparisonColor: tokenPalette["orange-700"],
    },
    flightTime: {
      color: tokenPalette["emerald-400"],
      comparisonColor: tokenPalette["emerald-700"],
    },
    flightRatio: {
      color: tokenPalette["lime-400"],
      comparisonColor: tokenPalette["lime-700"],
    },
    sleep: {
      color: tokenVisual.sleep.rem,
      comparisonColor: tokenPalette["sky-700"],
    },
    totalVolumeKg: {
      color: chartColorsByScheme.dark.warning,
      comparisonColor: tokenPalette["amber-700"],
    },
    sessions: {
      color: chartColorsByScheme.dark.recovery,
      comparisonColor: tokenPalette["emerald-700"],
    },
    totalSets: {
      color: chartColorsByScheme.dark.fatigue,
      comparisonColor: tokenPalette["violet-700"],
    },
  },
};

const METRIC_COLOR_GROUPS: Record<string, MetricColorGroup> = {
  count: "volume",
  weekCount: "volume",
  distance: "volume",
  weekDistance: "volume",
  strideLength: "volume",
  duration: "duration",
  weekDuration: "duration",
  speed: "locomotion",
  weekSpeed: "locomotion",
  pace: "locomotion",
  tp: "locomotion",
  cs: "locomotion",
  dPrime: "locomotion",
  aetPace: "locomotion",
  power: "power",
  weekPower: "power",
  ftp: "power",
  cp: "power",
  wPrime: "power",
  pMax: "power",
  intensity: "power",
  weight: "efficiency",
  heartRate: "cardio",
  weekHeartRate: "cardio",
  maxHr: "cardio",
  restingHr: "cardio",
  lthr: "cardio",
  vo2Max: "cardio",
  climb: "terrain",
  weekClimb: "terrain",
  elevation: "terrain",
  altitude: "terrain",
  enhancedAltitude: "terrain",
  calories: "energy",
  weekCalories: "energy",
  atl: "load",
  weekPressure: "load",
  weightedTokens: "load",
  ctl: "fitness",
  tsb: "recovery",
  restDays: "recovery",
  acRatio: "efficiency",
  monotony: "consistency",
  sleep: "recovery",
  hrv: "recovery",
  restingHeartRate: "cardio",
  stress: "load",
  bodyBattery: "energy",
  spo2: "mechanics",
  steps: "volume",
  cadence: "mechanics",
  stepLength: "mechanics",
  stanceTime: "mechanics",
  verticalOscillation: "mechanics",
  verticalRatio: "mechanics",
  flightTime: "mechanics",
  flightRatio: "mechanics",
  temperature: "environment",
};

export const getMetricColorGroup = (metric: string): MetricColorGroup => {
  return METRIC_COLOR_GROUPS[metric] || "neutral";
};

export const getMetricColorRule = (
  metric: string,
  scheme: ChartColorScheme = "light",
): MetricColorRule => {
  return (
    METRIC_COLOR_OVERRIDES_BY_SCHEME[scheme][metric] ??
    METRIC_COLOR_RULES_BY_SCHEME[scheme][getMetricColorGroup(metric)]
  );
};

/**
 * Get color for a specific metric based on a shared scheme-aware semantic rule.
 *
 * @param metric Metric name (e.g., 'speed', 'heartRate', 'power')
 * @param scheme Color scheme ('light' | 'dark')
 * @returns Hex color string
 */
export const getMetricColor = (
  metric: string,
  scheme: ChartColorScheme = "light",
): string => {
  return getMetricColorRule(metric, scheme).color;
};

export const getMetricComparisonColor = (
  metric: string,
  scheme: ChartColorScheme = "light",
): string => {
  return getMetricColorRule(metric, scheme).comparisonColor;
};

const METRIC_PROGRESS_ROLE_OVERRIDES: Record<string, MetricProgressColorRole> = {
  atl: "power",
  ctl: "fitness",
  tsb: "recovery",
  sleep: "sleep",
  totalVolumeKg: "locomotion",
  sessions: "efficiency",
  totalSets: "power",
};

export const getMetricProgressRole = (
  metric: string,
): MetricProgressColorRole => {
  return METRIC_PROGRESS_ROLE_OVERRIDES[metric] ?? getMetricColorGroup(metric);
};

/**
 * Resolve Scheme A calibrated progress bar fill & track tokens for a metric.
 * Keeps large solid-fill progress bars distinct from 2px line chart strokes so
 * light mode stays airy and dark mode stays calm without neon glare.
 */
export const getMetricProgressColors = (
  metric: string,
  scheme: ChartColorScheme = "light",
): ProgressColorPair => {
  return metricProgressColorsByScheme[scheme][getMetricProgressRole(metric)];
};

/**
 * Calculate Y-axis range (min/max) based on data range and metric type.
 *
 * @param min Minimum data value
 * @param max Maximum data value
 * @param metric Metric type (e.g., 'pace', 'heartRate', 'altitude', 'speed')
 * @returns Object containing min and max for the axis
 */
export const calculateYAxisRange = (
  min: number | null | undefined,
  max: number | null | undefined,
  metric: string,
): { min: number; max: number } => {
  // Handle invalid inputs
  if (min === null || min === undefined || max === null || max === undefined) {
    if (metric === "pace") {
      return { min: 0, max: 40 };
    }
    return { min: 0, max: 100 }; // Default range
  }

  // Default logic: add padding of 1 unit
  // This works well for altitude to avoid bars touching the edges exactly
  // Can be customized per metric in the future

  let newMin = min - 1;
  let newMax = max + 1;

  if (metric === "pace") {
    newMin = Math.max(0, newMin);
    // Ensure we don't show ridiculous pace values if data is sparse
    if (newMax > 40) newMax = 40;
  } else if (metric === "strideLength") {
    newMin = Math.max(0, min - 0.2);
    newMax = max + 0.2;
  }

  return {
    min: newMin,
    max: newMax,
  };
};

const computeSortedQuantile = (sorted: number[], q: number): number => {
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const lower = sorted[base];
  const upper = sorted[Math.min(base + 1, sorted.length - 1)];
  return lower + rest * (upper - lower);
};

/**
 * Compute a robust pace Y-axis domain using P2-P98 percentiles so isolated slow
 * stops or GPS spikes do not squash normal running pace into a flat line.
 */
export const calculatePercentilePaceYRange = (
  values: ArrayLike<number | null | undefined>,
  options?: {
    lowerQuantile?: number;
    upperQuantile?: number;
    maxClamp?: number;
  },
): { min: number; max: number } => {
  const lowerQ = options?.lowerQuantile ?? 0.02;
  const upperQ = options?.upperQuantile ?? 0.98;
  const maxClamp = options?.maxClamp ?? 20;

  const valid = Array.from(values)
    .filter(
      (value): value is number =>
        typeof value === "number" && Number.isFinite(value) && value > 0,
    )
    .sort((a, b) => a - b);

  if (valid.length === 0) {
    return { min: 0, max: Math.min(10, maxClamp) };
  }

  const pLow = computeSortedQuantile(valid, lowerQ);
  const pHigh = computeSortedQuantile(valid, upperQ);
  const span = Math.max(pHigh - pLow, 0.5);
  const padding = Math.max(span * 0.12, 0.25);

  const min = Math.max(0, Number((pLow - padding).toFixed(2)));
  const max = Math.min(
    maxClamp,
    Number(Math.max(min + 0.5, pHigh + padding).toFixed(2)),
  );

  return { min, max };
};

/**
 * Resolve the area fill baseline for inverted pace charts (dir: -1).
 * Filling to the maximum (slowest) scale value keeps the shaded area below the curve.
 */
export const resolvePaceAreaFillBaseline = (
  scaleMax: number | null | undefined,
  fallbackMax: number,
): number => {
  if (typeof scaleMax === "number" && Number.isFinite(scaleMax)) {
    return scaleMax;
  }
  return fallbackMax;
};

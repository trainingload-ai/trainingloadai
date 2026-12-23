import {
  KM_PER_MILE,
  RACE_DISTANCES_KM,
  formatClock,
  formatPaceClock,
  formatSplitTable,
  type DisplaySplitRow,
  type DistanceUnit,
  type SplitRow,
} from "./running-pace.ts";

export type MarathonTargetSlug =
  | "2-55"
  | "3-00"
  | "3-15"
  | "3-25"
  | "3-30"
  | "3-45"
  | "4-00"
  | "4-30";

export type MarathonPacingStrategy = "even" | "negative" | "buffer";

export type MarathonSummaryCheckpointKey =
  | "5k"
  | "10k"
  | "half"
  | "30k"
  | "40k"
  | "finish";

export type MarathonSplitCheckpointKey =
  | "5k"
  | "10k"
  | "half_km"
  | "30k"
  | "40k"
  | "5mi"
  | "10mi"
  | "half_mi"
  | "20mi"
  | "finish";

export type MarathonTargetConfig = {
  slug: MarathonTargetSlug;
  /** Exact target total seconds (e.g. 10799 for 2:59:59 Sub-3, 12600 for 3:30:00, 14400 for 4:00:00). */
  targetSeconds: number;
  /** Buffer preset seconds to absorb GPS drift and tangents. */
  bufferSeconds: number;
  /** Negative-split first-half elapsed seconds. */
  negativeFirstHalfSec: number;
  /** Optional total finish seconds for the negative-split preset when targeting sub-X (e.g. 14399 for 3:59:59). */
  negativeTargetSeconds?: number;
  /** Approximate Jack Daniels VDOT score. */
  vdotApprox: number;
  /** Static asset paths. */
  quickChartPng: string;
  ogImage: string;
  /** Related sibling target slugs for cross-linking. */
  siblingSlugs: readonly MarathonTargetSlug[];
};

export type MarathonSplitRowLabels = {
  mileLabel: (mile: number) => string;
  kmLabel: (km: number) => string;
  finishMiLabel: string;
  finishKmLabel: string;
};

export const MARATHON_KM = RACE_DISTANCES_KM.marathon; // 42.195
export const MARATHON_MILES = MARATHON_KM / KM_PER_MILE; // 26.218757...

export const MARATHON_SUMMARY_CHECKPOINTS: ReadonlyArray<{
  key: MarathonSummaryCheckpointKey;
  km: number;
}> = [
  { key: "5k", km: 5 },
  { key: "10k", km: 10 },
  { key: "half", km: MARATHON_KM / 2 },
  { key: "30k", km: 30 },
  { key: "40k", km: 40 },
  { key: "finish", km: MARATHON_KM },
];

export function formatExactPace(secPerUnit: number): string {
  const safe = Math.max(0, secPerUnit);
  const mins = Math.floor(safe / 60);
  const secs = safe - mins * 60;
  const formattedSecs = secs.toFixed(1).padStart(4, "0");
  if (formattedSecs === "60.0") {
    return `${mins + 1}:00.0`;
  }
  return `${mins}:${formattedSecs}`;
}

export function getMarathonTargetTotalSeconds(
  config: MarathonTargetConfig,
  strategy: MarathonPacingStrategy,
): number {
  if (strategy === "buffer") return config.bufferSeconds;
  if (strategy === "negative") {
    return config.negativeTargetSeconds ?? config.targetSeconds;
  }
  return config.targetSeconds;
}

export function getMarathonTargetHalfwaySeconds(
  config: MarathonTargetConfig,
  strategy: MarathonPacingStrategy,
): number {
  if (strategy === "negative") return config.negativeFirstHalfSec;
  return getMarathonTargetTotalSeconds(config, strategy) / 2;
}

export function getMarathonTargetMetrics(targetSeconds: number) {
  const secPerKm = targetSeconds / MARATHON_KM;
  const secPerMile = targetSeconds / MARATHON_MILES;
  const speedKph = 3600 / secPerKm;
  const speedMph = 3600 / secPerMile;
  return {
    targetSeconds,
    finishClock: formatClock(targetSeconds),
    secPerKm,
    secPerMile,
    exactPacePerKm: formatExactPace(secPerKm),
    exactPacePerMile: formatExactPace(secPerMile),
    roundedPacePerKm: formatPaceClock(secPerKm),
    roundedPacePerMile: formatPaceClock(secPerMile),
    speedKph: speedKph.toFixed(2),
    speedMph: speedMph.toFixed(2),
    halfwayClock: formatClock(targetSeconds / 2),
    checkpoints: MARATHON_SUMMARY_CHECKPOINTS.map((cp) => ({
      key: cp.key,
      km: cp.km,
      elapsed:
        cp.key === "half"
          ? formatClock(targetSeconds / 2)
          : cp.key === "finish"
            ? formatClock(targetSeconds)
            : formatClock(secPerKm * cp.km),
    })),
  };
}

export type MarathonTargetSplitRow = DisplaySplitRow & {
  checkpointKey?: MarathonSplitCheckpointKey;
};

const DEFAULT_SPLIT_ROW_LABELS: MarathonSplitRowLabels = {
  mileLabel: (mile) => `${mile} mi`,
  kmLabel: (km) => `${km} km`,
  finishMiLabel: "26.22 mi",
  finishKmLabel: "42.20 km",
};

/**
 * Build exact per-mile (1–26 + 26.22) or per-km (1–42 + 42.20) marathon splits
 * without intermediate rounding drift.
 */
export function buildMarathonTargetSplits(
  config: MarathonTargetConfig,
  unit: DistanceUnit,
  strategy: MarathonPacingStrategy,
  labels: MarathonSplitRowLabels = DEFAULT_SPLIT_ROW_LABELS,
): MarathonTargetSplitRow[] {
  const totalSeconds = getMarathonTargetTotalSeconds(config, strategy);
  const halfKm = MARATHON_KM / 2;
  const firstHalfSec = getMarathonTargetHalfwaySeconds(config, strategy);
  const secondHalfSec = totalSeconds - firstHalfSec;
  const firstHalfPaceKm = firstHalfSec / halfKm;
  const secondHalfPaceKm = secondHalfSec / halfKm;

  const elapsedAtKm = (km: number): number => {
    if (km <= halfKm) return km * firstHalfPaceKm;
    return firstHalfSec + (km - halfKm) * secondHalfPaceKm;
  };

  const stepKm = unit === "mi" ? KM_PER_MILE : 1;
  const fullSteps = Math.floor(MARATHON_KM / stepKm);
  const rawRows: SplitRow[] = [];
  let prevElapsed = 0;

  for (let i = 1; i <= fullSteps; i++) {
    const distanceKm = i * stepKm;
    const elapsedSec = elapsedAtKm(distanceKm);
    rawRows.push({
      label: unit === "mi" ? labels.mileLabel(i) : labels.kmLabel(i),
      distanceKm,
      elapsedSec,
      splitSec: elapsedSec - prevElapsed,
      isFinish: false,
    });
    prevElapsed = elapsedSec;
  }

  rawRows.push({
    label: unit === "mi" ? labels.finishMiLabel : labels.finishKmLabel,
    distanceKm: MARATHON_KM,
    elapsedSec: totalSeconds,
    splitSec: totalSeconds - prevElapsed,
    isFinish: true,
  });

  const formatted = formatSplitTable(rawRows);
  return formatted.map((row, idx) => {
    let checkpointKey: MarathonSplitCheckpointKey | undefined;
    if (row.isFinish) {
      checkpointKey = "finish";
    } else if (unit === "km") {
      const km = idx + 1;
      if (km === 5) checkpointKey = "5k";
      else if (km === 10) checkpointKey = "10k";
      else if (km === 21) checkpointKey = "half_km";
      else if (km === 30) checkpointKey = "30k";
      else if (km === 40) checkpointKey = "40k";
    } else {
      const mi = idx + 1;
      if (mi === 5) checkpointKey = "5mi";
      else if (mi === 10) checkpointKey = "10mi";
      else if (mi === 13) checkpointKey = "half_mi";
      else if (mi === 20) checkpointKey = "20mi";
    }
    return {
      ...row,
      checkpointKey,
    };
  });
}

export const MARATHON_TARGET_CONFIGS: Record<
  MarathonTargetSlug,
  MarathonTargetConfig
> = {
  "2-55": {
    slug: "2-55",
    targetSeconds: 10500, // 2:55:00
    bufferSeconds: 10464, // 2:54:24 (4:08/km safe buffer, 36s cushion)
    negativeFirstHalfSec: 5295, // 1:28:15 (4:11/km / 6:44/mi) -> second half 1:26:35 (4:06/km / 6:36/mi)
    negativeTargetSeconds: 10490, // 2:54:50 sub-2:55 finish
    vdotApprox: 55.4,
    quickChartPng: "/images/charts/2-55-marathon-pace-chart-quick.png",
    ogImage: "/og/2-55-marathon-pace-chart.png",
    siblingSlugs: ["3-00"],
  },
  "3-00": {
    slug: "3-00",
    targetSeconds: 10799, // 2:59:59
    bufferSeconds: 10770, // 2:59:30
    negativeFirstHalfSec: 5430, // 1:30:30 -> second half 1:29:29
    vdotApprox: 53.5,
    quickChartPng: "/images/charts/sub-3-marathon-pace-chart-quick.png",
    ogImage: "/og/sub-3-marathon-pace-chart.png",
    siblingSlugs: ["2-55", "3-15", "3-30"],
  },
  "3-15": {
    slug: "3-15",
    targetSeconds: 11700, // 3:15:00
    bufferSeconds: 11670, // 3:14:30 (30-second GPS cushion)
    negativeFirstHalfSec: 5895, // 1:38:15 -> second half 1:36:45 (3:15:00)
    vdotApprox: 48.7,
    quickChartPng: "/images/charts/3-15-marathon-pace-chart-quick.png",
    ogImage: "/og/3-15-marathon-pace-chart.png",
    siblingSlugs: ["3-00", "3-25", "3-30"],
  },
  "3-25": {
    slug: "3-25",
    targetSeconds: 12300, // 3:25:00
    bufferSeconds: 12270, // 3:24:30 (30-second GPS cushion)
    negativeFirstHalfSec: 6195, // 1:43:15 -> second half 1:41:45 (3:25:00)
    vdotApprox: 45.9,
    quickChartPng: "/images/charts/3-25-marathon-pace-chart-quick.png",
    ogImage: "/og/3-25-marathon-pace-chart.png",
    siblingSlugs: ["3-00", "3-30", "3-45"],
  },
  "3-30": {
    slug: "3-30",
    targetSeconds: 12600, // 3:30:00
    bufferSeconds: 12570, // 3:29:30
    negativeFirstHalfSec: 6345, // 1:45:45 -> second half 1:44:15
    vdotApprox: 44.7,
    quickChartPng: "/images/charts/3-30-marathon-pace-chart-quick.png",
    ogImage: "/og/3-30-marathon-pace-chart.png",
    siblingSlugs: ["3-00", "3-45"],
  },
  "3-45": {
    slug: "3-45",
    targetSeconds: 13500, // 3:45:00
    bufferSeconds: 13460, // 3:44:20 (5:19/km safe buffer)
    negativeFirstHalfSec: 6810, // 1:53:30 (5:23/km) -> second half 1:51:20 (5:17/km)
    negativeTargetSeconds: 13490, // 3:44:50 sub-3:45 finish
    vdotApprox: 41.1,
    quickChartPng: "/images/charts/3-45-marathon-pace-chart-quick.png",
    ogImage: "/og/3-45-marathon-pace-chart.png",
    siblingSlugs: ["3-30", "4-00"],
  },
  "4-00": {
    slug: "4-00",
    targetSeconds: 14400, // 4:00:00
    bufferSeconds: 14346, // 3:59:06 (5:40/km safe buffer)
    negativeFirstHalfSec: 7260, // 2:01:00 -> second half 1:58:59
    negativeTargetSeconds: 14399, // 3:59:59 sub-4 finish
    vdotApprox: 38.0,
    quickChartPng: "/images/charts/4-hour-marathon-pace-chart-quick.png",
    ogImage: "/og/4-hour-marathon-pace-chart.png",
    siblingSlugs: ["3-45", "4-30"],
  },
  "4-30": {
    slug: "4-30",
    targetSeconds: 16200, // 4:30:00
    bufferSeconds: 16170, // 4:29:30 (30-second GPS cushion)
    negativeFirstHalfSec: 8160, // 2:16:00 -> second half 2:14:00 (4:30:00)
    vdotApprox: 32.8,
    quickChartPng: "/images/charts/4-30-marathon-pace-chart-quick.png",
    ogImage: "/og/4-30-marathon-pace-chart.png",
    siblingSlugs: ["4-00", "3-45"],
  },
};

export const MARATHON_TARGET_SLUGS = Object.keys(
  MARATHON_TARGET_CONFIGS,
) as MarathonTargetSlug[];

export const JA_MARATHON_TARGET_SLUGS = ["3-00", "3-30", "4-00"] as const;
export type JaMarathonTargetSlug = (typeof JA_MARATHON_TARGET_SLUGS)[number];

export type MarathonMarginMode = "exact" | "margin30";
export type MarathonPacingMode = "even" | "negative";
export type MarathonSplitIntervalView = "5km" | "1km" | "mi";

export type Marathon5kCheckpointKey =
  | "5k"
  | "10k"
  | "15k"
  | "20k"
  | "half"
  | "25k"
  | "30k"
  | "35k"
  | "40k"
  | "finish";

export const MARATHON_5K_CHECKPOINTS: ReadonlyArray<{
  key: Marathon5kCheckpointKey;
  km: number;
  isHighlight: boolean;
}> = [
  { key: "5k", km: 5, isHighlight: false },
  { key: "10k", km: 10, isHighlight: false },
  { key: "15k", km: 15, isHighlight: false },
  { key: "20k", km: 20, isHighlight: false },
  { key: "half", km: MARATHON_KM / 2, isHighlight: true },
  { key: "25k", km: 25, isHighlight: false },
  { key: "30k", km: 30, isHighlight: true },
  { key: "35k", km: 35, isHighlight: false },
  { key: "40k", km: 40, isHighlight: false },
  { key: "finish", km: MARATHON_KM, isHighlight: true },
];

export type JaMarathonTargetConfig = {
  slug: JaMarathonTargetSlug;
  /** Exact finish time in seconds: 10800 (3:00:00), 12600 (3:30:00), 14400 (4:00:00). */
  exactSeconds: number;
  /** Single 30-second GPS/aid-station buffer: exactSeconds - 30. */
  marginSeconds: number;
  /** First-half negative split offset in seconds (+30s / +45s / +60s). */
  negativeHalfOffsetSec: number;
  /** Approximate Jack Daniels VDOT. */
  vdotApprox: number;
  /** Integer-second safe & trap pace checks (sec/km). */
  safePaceSecPerKm: number;
  trapPaceSecPerKm: readonly number[];
  /** ASCII-safe band label for Canvas PNG export. */
  bandAsciiLabel: string;
  ogImage: string;
  siblingSlugs: readonly JaMarathonTargetSlug[];
};

export const JA_MARATHON_TARGET_CONFIGS: Record<
  JaMarathonTargetSlug,
  JaMarathonTargetConfig
> = {
  "3-00": {
    slug: "3-00",
    exactSeconds: 10800, // 3:00:00 (4:16.0/km)
    marginSeconds: 10770, // 2:59:30 (4:15.2/km)
    negativeHalfOffsetSec: 30, // +30s first half / -30s second half
    vdotApprox: 53.5,
    safePaceSecPerKm: 255, // 4:15/km -> 2:59:20
    trapPaceSecPerKm: [256], // 4:16/km -> 3:00:02 (+2s)
    bandAsciiLabel: "Sub-3",
    ogImage: "/og/sub-3-marathon-pace-chart.png",
    siblingSlugs: ["3-30", "4-00"],
  },
  "3-30": {
    slug: "3-30",
    exactSeconds: 12600, // 3:30:00 (4:58.6/km)
    marginSeconds: 12570, // 3:29:30 (4:57.9/km)
    negativeHalfOffsetSec: 45, // +45s first half / -45s second half
    vdotApprox: 44.7,
    safePaceSecPerKm: 298, // 4:58/km -> 3:29:34
    trapPaceSecPerKm: [299, 300], // 4:59/km -> 3:30:16, 5:00/km -> 3:30:59
    bandAsciiLabel: "Sub-3.5",
    ogImage: "/og/3-30-marathon-pace-chart.png",
    siblingSlugs: ["3-00", "4-00"],
  },
  "4-00": {
    slug: "4-00",
    exactSeconds: 14400, // 4:00:00 (5:41.3/km)
    marginSeconds: 14370, // 3:59:30 (5:40.6/km)
    negativeHalfOffsetSec: 60, // +60s first half / -60s second half
    vdotApprox: 38.0,
    safePaceSecPerKm: 341, // 5:41/km -> 3:59:48
    trapPaceSecPerKm: [342], // 5:42/km -> 4:00:31 (+31s)
    bandAsciiLabel: "Sub-4",
    ogImage: "/og/4-hour-marathon-pace-chart.png",
    siblingSlugs: ["3-30", "3-00"],
  },
};

export function isJaMarathonTargetSlug(
  value: string,
): value is JaMarathonTargetSlug {
  return Object.hasOwn(JA_MARATHON_TARGET_CONFIGS, value);
}

/**
 * Derive total finish seconds directly from immutable config without ever
 * subtracting the 30-second margin more than once.
 */
export function resolveJaMarathonTotalSeconds(
  config: JaMarathonTargetConfig,
  marginMode: MarathonMarginMode,
): number {
  return marginMode === "margin30" ? config.marginSeconds : config.exactSeconds;
}

export function resolveJaMarathonHalfwaySeconds(
  config: JaMarathonTargetConfig,
  marginMode: MarathonMarginMode,
  pacingMode: MarathonPacingMode,
): number {
  const totalSeconds = resolveJaMarathonTotalSeconds(config, marginMode);
  const evenHalf = totalSeconds / 2;
  return pacingMode === "negative"
    ? evenHalf + config.negativeHalfOffsetSec
    : evenHalf;
}

export function resolveJaMarathonModeFromSearch(search: string): {
  marginMode: MarathonMarginMode;
  pacingMode: MarathonPacingMode;
  intervalView: MarathonSplitIntervalView;
} {
  const params = new URLSearchParams(search);
  const rawMargin = params.get("margin") ?? params.get("buffer");
  const marginMode: MarathonMarginMode =
    rawMargin === "30" || rawMargin === "margin30" || rawMargin === "true"
      ? "margin30"
      : "exact";
  const rawPacing = params.get("pacing") ?? params.get("strategy");
  const pacingMode: MarathonPacingMode =
    rawPacing === "negative" ? "negative" : "even";
  const rawInterval = params.get("interval") ?? params.get("unit");
  const intervalView: MarathonSplitIntervalView =
    rawInterval === "1km" || rawInterval === "km"
      ? "1km"
      : rawInterval === "mi"
        ? "mi"
        : "5km";
  return { marginMode, pacingMode, intervalView };
}

export type Marathon5kSplitRow = DisplaySplitRow & {
  checkpointKey: Marathon5kCheckpointKey;
  isHighlight: boolean;
  segmentPaceSecPerKm: number;
};

/**
 * Build 5km checkpoint splits (5k..40k + Half 21.0975km + Finish 42.195km)
 * directly from exact totalSeconds so finish time never drifts.
 */
export function buildJaMarathon5kSplits(
  config: JaMarathonTargetConfig,
  marginMode: MarathonMarginMode,
  pacingMode: MarathonPacingMode,
  checkpointLabels: Record<Marathon5kCheckpointKey, string>,
): Marathon5kSplitRow[] {
  const totalSeconds = resolveJaMarathonTotalSeconds(config, marginMode);
  const halfKm = MARATHON_KM / 2;
  const firstHalfSec = resolveJaMarathonHalfwaySeconds(
    config,
    marginMode,
    pacingMode,
  );
  const secondHalfSec = totalSeconds - firstHalfSec;
  const firstHalfPaceKm = firstHalfSec / halfKm;
  const secondHalfPaceKm = secondHalfSec / halfKm;

  const elapsedAtKm = (km: number): number => {
    if (km <= halfKm) return km * firstHalfPaceKm;
    return firstHalfSec + (km - halfKm) * secondHalfPaceKm;
  };

  let prevKm = 0;
  let prevElapsed = 0;
  const rawRows: SplitRow[] = MARATHON_5K_CHECKPOINTS.map((cp) => {
    const elapsedSec =
      cp.key === "finish"
        ? totalSeconds
        : cp.key === "half"
          ? firstHalfSec
          : elapsedAtKm(cp.km);
    const splitSec = elapsedSec - prevElapsed;
    prevElapsed = elapsedSec;
    prevKm = cp.km;
    return {
      label: checkpointLabels[cp.key],
      distanceKm: cp.km,
      elapsedSec,
      splitSec,
      isFinish: cp.key === "finish",
    };
  });
  void prevKm;

  const formatted = formatSplitTable(rawRows);
  return formatted.map((row, index) => {
    const cp = MARATHON_5K_CHECKPOINTS[index];
    const priorKm = index === 0 ? 0 : MARATHON_5K_CHECKPOINTS[index - 1].km;
    const segKm = cp.km - priorKm;
    return {
      ...row,
      checkpointKey: cp.key,
      isHighlight: cp.isHighlight,
      segmentPaceSecPerKm: row.splitSec / segKm,
    };
  });
}

/**
 * Build full 1km or 1-mile splits for JA target config with exact margin & pacing.
 */
export function buildJaMarathonUnitSplits(
  config: JaMarathonTargetConfig,
  unit: DistanceUnit,
  marginMode: MarathonMarginMode,
  pacingMode: MarathonPacingMode,
  labels: MarathonSplitRowLabels = DEFAULT_SPLIT_ROW_LABELS,
): MarathonTargetSplitRow[] {
  const totalSeconds = resolveJaMarathonTotalSeconds(config, marginMode);
  const firstHalfSec = resolveJaMarathonHalfwaySeconds(
    config,
    marginMode,
    pacingMode,
  );
  const synthetic: MarathonTargetConfig = {
    slug: config.slug,
    targetSeconds: totalSeconds,
    bufferSeconds: config.marginSeconds,
    negativeFirstHalfSec: firstHalfSec,
    negativeTargetSeconds: totalSeconds,
    vdotApprox: config.vdotApprox,
    quickChartPng: "",
    ogImage: config.ogImage,
    siblingSlugs: config.siblingSlugs,
  };
  return buildMarathonTargetSplits(
    synthetic,
    unit,
    pacingMode === "negative" ? "negative" : "even",
    labels,
  );
}

export function isMarathonTargetSlug(
  value: string,
): value is MarathonTargetSlug {
  return Object.hasOwn(MARATHON_TARGET_CONFIGS, value);
}

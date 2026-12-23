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
import {
  formatExactPace,
  type MarathonPacingStrategy,
} from "./marathon-target-paces.ts";

export type HalfMarathonTargetSlug = "1-30" | "1-40" | "1-45" | "2-00";

export type HalfMarathonCheckpointId = "5k" | "10k" | "15k" | "20k" | "finish21k";

export type HalfMarathonSplitTagId =
  | "finish"
  | "5k"
  | "10k"
  | "15k"
  | "20k"
  | "5mi"
  | "10mi";

export type HalfMarathonTargetSpec = {
  slug: HalfMarathonTargetSlug;
  /** Message namespace in packages/messages/docs/en.json. */
  messageNamespace: string;
  /** Parent pace chart row time in seconds for bidirectional linking. */
  parentRowTimeSec: number;
  /** Exact target total seconds (e.g. 7200 for 2:00:00). */
  targetSeconds: number;
  /** Safe GPS buffer preset seconds (e.g. 7173 for 1:59:33 at 5:40/km, 27s cushion). */
  bufferSeconds: number;
  /** Distance pivot (km) for the negative-split preset (e.g. 10 km). */
  negativeSplitPivotKm: number;
  /** First-segment elapsed seconds up to negativeSplitPivotKm (e.g. 3450 = 57:30). */
  negativeFirstSegmentSec: number;
  /** Target total seconds for the negative-split preset (e.g. 7199 = 1:59:59). */
  negativeTotalSec: number;
  vdotApprox: string;
  quickChartPng: string;
  ogImage: string;
  parentPath: string;
  parentPlanHref: string;
  siblingSlugs: readonly HalfMarathonTargetSlug[];
};

export type HalfMarathonTargetSplitRow = DisplaySplitRow & {
  stepNumber: number | null;
  checkpointTagId?: HalfMarathonSplitTagId;
};

export const HALF_MARATHON_KM = RACE_DISTANCES_KM.half; // 21.0975
export const HALF_MARATHON_MILES = HALF_MARATHON_KM / KM_PER_MILE; // 13.1093787...
export const HALF_MARATHON_FINISH_MILES_LABEL = "13.11";
export const HALF_MARATHON_FINISH_KM_LABEL = "21.10";

export const HALF_MARATHON_CHECKPOINT_SPECS: readonly {
  id: HalfMarathonCheckpointId;
  km: number;
  isHighlight: boolean;
}[] = [
  { id: "5k", km: 5, isHighlight: false },
  { id: "10k", km: 10, isHighlight: true },
  { id: "15k", km: 15, isHighlight: false },
  { id: "20k", km: 20, isHighlight: false },
  { id: "finish21k", km: HALF_MARATHON_KM, isHighlight: true },
];

export function getHalfMarathonTargetMetrics(totalSeconds: number) {
  const secPerKm = totalSeconds / HALF_MARATHON_KM;
  const secPerMile = totalSeconds / HALF_MARATHON_MILES;
  const speedKph = 3600 / secPerKm;
  const speedMph = 3600 / secPerMile;
  return {
    targetSeconds: totalSeconds,
    finishClock: formatClock(totalSeconds),
    secPerKm,
    secPerMile,
    exactPacePerKm: formatExactPace(secPerKm),
    exactPacePerMile: formatExactPace(secPerMile),
    roundedPacePerKm: formatPaceClock(secPerKm),
    roundedPacePerMile: formatPaceClock(secPerMile),
    speedKph: speedKph.toFixed(2),
    speedMph: speedMph.toFixed(2),
    halfwayClock: formatClock(totalSeconds / 2),
    tenKClock: formatClock(secPerKm * 10),
    checkpoints: HALF_MARATHON_CHECKPOINT_SPECS.map((cp) => ({
      id: cp.id,
      km: cp.km,
      elapsed: formatClock(cp.km === HALF_MARATHON_KM ? totalSeconds : secPerKm * cp.km),
    })),
  };
}

export function getHalfMarathonElapsedAtKm(
  config: HalfMarathonTargetSpec,
  strategy: MarathonPacingStrategy,
  km: number,
): number {
  if (strategy === "negative") {
    const pivotKm = config.negativeSplitPivotKm;
    const firstPaceKm = config.negativeFirstSegmentSec / pivotKm;
    const secondSegmentSec =
      config.negativeTotalSec - config.negativeFirstSegmentSec;
    const secondPaceKm = secondSegmentSec / (HALF_MARATHON_KM - pivotKm);
    if (km <= pivotKm) return km * firstPaceKm;
    return config.negativeFirstSegmentSec + (km - pivotKm) * secondPaceKm;
  }

  const totalSeconds =
    strategy === "buffer" ? config.bufferSeconds : config.targetSeconds;
  return (totalSeconds / HALF_MARATHON_KM) * km;
}

/**
 * Build exact per-mile (1–13 + 13.11) or per-km (1–21 + 21.10) half marathon
 * splits without intermediate rounding drift.
 */
export function buildHalfMarathonTargetSplits(
  config: HalfMarathonTargetSpec,
  unit: DistanceUnit,
  strategy: MarathonPacingStrategy,
): HalfMarathonTargetSplitRow[] {
  const totalSeconds =
    strategy === "buffer"
      ? config.bufferSeconds
      : strategy === "negative"
        ? config.negativeTotalSec
        : config.targetSeconds;

  const stepKm = unit === "mi" ? KM_PER_MILE : 1;
  const fullSteps = Math.floor(HALF_MARATHON_KM / stepKm);
  const rawRows: SplitRow[] = [];
  let prevElapsed = 0;

  for (let i = 1; i <= fullSteps; i++) {
    const distanceKm = i * stepKm;
    const elapsedSec = getHalfMarathonElapsedAtKm(config, strategy, distanceKm);
    rawRows.push({
      label: unit === "mi" ? `${i} mi` : `${i} km`,
      distanceKm,
      elapsedSec,
      splitSec: elapsedSec - prevElapsed,
      isFinish: false,
    });
    prevElapsed = elapsedSec;
  }

  rawRows.push({
    label:
      unit === "mi"
        ? `${HALF_MARATHON_FINISH_MILES_LABEL} mi`
        : `${HALF_MARATHON_FINISH_KM_LABEL} km`,
    distanceKm: HALF_MARATHON_KM,
    elapsedSec: totalSeconds,
    splitSec: totalSeconds - prevElapsed,
    isFinish: true,
  });

  const formatted: DisplaySplitRow[] = formatSplitTable(rawRows);
  return formatted.map((row, idx) => {
    let checkpointTagId: HalfMarathonSplitTagId | undefined;
    if (row.isFinish) {
      checkpointTagId = "finish";
    } else if (unit === "km") {
      const km = idx + 1;
      if (km === 5) checkpointTagId = "5k";
      else if (km === 10) checkpointTagId = "10k";
      else if (km === 15) checkpointTagId = "15k";
      else if (km === 20) checkpointTagId = "20k";
    } else {
      const mi = idx + 1;
      if (mi === 5) checkpointTagId = "5mi";
      else if (mi === 10) checkpointTagId = "10mi";
    }
    return {
      ...row,
      stepNumber: row.isFinish ? null : idx + 1,
      checkpointTagId,
    };
  });
}

export const HALF_MARATHON_TARGET_CONFIGS: Record<
  HalfMarathonTargetSlug,
  HalfMarathonTargetSpec
> = {
  "1-30": {
    slug: "1-30",
    messageNamespace: "paceChartHalfMarathon130",
    parentRowTimeSec: 90 * 60,
    targetSeconds: 5400,
    bufferSeconds: 5380,
    negativeSplitPivotKm: 10,
    negativeFirstSegmentSec: 2580,
    negativeTotalSec: 5390,
    vdotApprox: "~51.0",
    quickChartPng: "/images/charts/1-30-half-marathon-pace-chart-quick.png",
    ogImage: "/og/1-30-half-marathon-pace-chart.png",
    parentPath: "/pace-charts/half-marathon",
    parentPlanHref: "/half-marathon-training-plan",
    siblingSlugs: ["1-40", "1-45", "2-00"],
  },
  "1-40": {
    slug: "1-40",
    messageNamespace: "paceChartHalfMarathon140",
    parentRowTimeSec: 100 * 60,
    targetSeconds: 6000,
    bufferSeconds: 5980,
    negativeSplitPivotKm: 10,
    negativeFirstSegmentSec: 2865,
    negativeTotalSec: 5990,
    vdotApprox: "~45.1",
    quickChartPng: "/images/charts/1-40-half-marathon-pace-chart-quick.png",
    ogImage: "/og/1-40-half-marathon-pace-chart.png",
    parentPath: "/pace-charts/half-marathon",
    parentPlanHref: "/half-marathon-training-plan",
    siblingSlugs: ["1-30", "1-45", "2-00"],
  },
  "1-45": {
    slug: "1-45",
    messageNamespace: "paceChartHalfMarathon145",
    parentRowTimeSec: 105 * 60,
    targetSeconds: 6300,
    bufferSeconds: 6287,
    negativeSplitPivotKm: 10,
    negativeFirstSegmentSec: 3015,
    negativeTotalSec: 6290,
    vdotApprox: "~42.5",
    quickChartPng: "/images/charts/1-45-half-marathon-pace-chart-quick.png",
    ogImage: "/og/1-45-half-marathon-pace-chart.png",
    parentPath: "/pace-charts/half-marathon",
    parentPlanHref: "/half-marathon-training-plan",
    siblingSlugs: ["2-00"],
  },
  "2-00": {
    slug: "2-00",
    messageNamespace: "paceChartHalfMarathon200",
    parentRowTimeSec: 120 * 60,
    targetSeconds: 7200,
    bufferSeconds: 7173,
    negativeSplitPivotKm: 10,
    negativeFirstSegmentSec: 3450,
    negativeTotalSec: 7199,
    vdotApprox: "~35.6",
    quickChartPng: "/images/charts/2-hour-half-marathon-pace-chart-quick.png",
    ogImage: "/og/2-hour-half-marathon-pace-chart.png",
    parentPath: "/pace-charts/half-marathon",
    parentPlanHref: "/half-marathon-training-plan",
    siblingSlugs: ["1-45"],
  },
};

export const HALF_MARATHON_TARGET_SLUGS = Object.keys(
  HALF_MARATHON_TARGET_CONFIGS,
) as HalfMarathonTargetSlug[];

export function isHalfMarathonTargetSlug(
  value: string,
): value is HalfMarathonTargetSlug {
  return Object.hasOwn(HALF_MARATHON_TARGET_CONFIGS, value);
}

import { formatClock, type DistanceUnit } from "./running-pace.ts";
import {
  MARATHON_TARGET_SLUGS,
  formatExactPace,
  type MarathonPacingStrategy,
} from "./marathon-target-paces.ts";
import {
  HALF_MARATHON_CHECKPOINT_SPECS,
  HALF_MARATHON_FINISH_KM_LABEL,
  HALF_MARATHON_FINISH_MILES_LABEL,
  HALF_MARATHON_KM,
  HALF_MARATHON_TARGET_CONFIGS,
  HALF_MARATHON_TARGET_SLUGS,
  buildHalfMarathonTargetSplits,
  getHalfMarathonElapsedAtKm,
  getHalfMarathonTargetMetrics,
  isHalfMarathonTargetSlug,
  type HalfMarathonCheckpointId,
  type HalfMarathonSplitTagId,
  type HalfMarathonTargetSpec,
  type HalfMarathonTargetSplitRow,
} from "./half-marathon-target-paces.ts";

export type RaceTargetDistance = "marathon" | "half-marathon";

export type HalfMarathonCheckpointRow = {
  id: HalfMarathonCheckpointId;
  evenElapsed: string;
  negativeElapsed: string;
  bufferElapsed: string;
  isHighlight: boolean;
};

export type HalfMarathonTargetPageSpec = {
  distance: "half-marathon";
  slug: string;
  messageNamespace: string;
  routePath: string;
  parentPath: string;
  parentPlanHref: string;
  distanceKm: number;
  finishMilesText: string;
  finishKmText: string;
  targetSeconds: number;
  bufferSeconds: number;
  negativeFirstSegmentSeconds: number;
  negativeSecondSegmentSeconds: number;
  negativeTotalSeconds: number;
  vdotApprox: string;
  quickChartPng: string;
  ogImage: string;
  quickChartDownloadName: string;
  paceBandFilePrefix: string;
  analyticsLocationPrefix: string;
  checkpointRows: readonly HalfMarathonCheckpointRow[];
  config: HalfMarathonTargetSpec;
};

export type HalfMarathonTargetUiCopy = {
  summaryAriaLabel: string;
  avgPacePerMile: string;
  avgPacePerKm: string;
  perMileSuffix: string;
  perKmSuffix: string;
  speedAndVdotTemplate: string;
  checkpointsAria: string;
  checkpointsCaption: string;
  colCheckpoint: string;
  colEven: string;
  colNegative: string;
  colBuffer: string;
  checkpointLabels: Record<HalfMarathonCheckpointId, string>;
  splitsSectionTitle: string;
  unitLabel: string;
  strategyLabel: string;
  strategyEvenChip: string;
  strategyNegativeChip: string;
  strategyBufferChip: string;
  strategyEvenLabel: string;
  strategyNegativeLabel: string;
  strategyBufferLabel: string;
  tableAriaMile: string;
  tableAriaKm: string;
  tableCaptionMile: string;
  tableCaptionKm: string;
  colMile: string;
  colKilometer: string;
  colSegmentPace: string;
  colSegmentTime: string;
  colCumulativeElapsed: string;
  colSplitCheckpoint: string;
  mileRowTemplate: string;
  kmRowTemplate: string;
  finishMileRowLabel: string;
  finishKmRowLabel: string;
  pacePerMileUnit: string;
  pacePerKmUnit: string;
  avgPacePerMileTemplate: string;
  avgPacePerKmTemplate: string;
  unitMiles: string;
  unitKilometers: string;
  emptyCell: string;
  tagLabels: Record<HalfMarathonSplitTagId, string>;
  paceBandSectionTitle: string;
  paceBandLeadTemplate: string;
  paceBandMetaTemplate: string;
  downloadPng: string;
  printBand: string;
  bandTitleTemplate: string;
  bandCheckpointMile: string;
  bandCheckpointKm: string;
  bandSplit: string;
  bandElapsed: string;
  bandFinish: string;
  bandCutLine: string;
  checkpointCardCaption: string;
  pngButton: string;
};

export type HalfMarathonTargetClientContent = {
  shortLabel: string;
  bandLabel: string;
  milesToggleLabel: string;
  kmToggleLabel: string;
  splitSectionLead: string;
  summaryThirdLabel: string;
  quickChartAlt: string;
  roundingNoteTitle: string;
  roundingNoteBody: string;
};

export function getAllRaceTargetParams(): Array<{
  distance: RaceTargetDistance;
  target: string;
}> {
  return [
    ...MARATHON_TARGET_SLUGS.map((target) => ({
      distance: "marathon" as const,
      target,
    })),
    ...HALF_MARATHON_TARGET_SLUGS.map((target) => ({
      distance: "half-marathon" as const,
      target,
    })),
  ];
}

function buildHalfMarathonCheckpointRows(
  cfg: HalfMarathonTargetSpec,
): HalfMarathonCheckpointRow[] {
  return HALF_MARATHON_CHECKPOINT_SPECS.map((cp) => ({
    id: cp.id,
    evenElapsed: formatClock(getHalfMarathonElapsedAtKm(cfg, "even", cp.km)),
    negativeElapsed: formatClock(
      getHalfMarathonElapsedAtKm(cfg, "negative", cp.km),
    ),
    bufferElapsed: formatClock(
      getHalfMarathonElapsedAtKm(cfg, "buffer", cp.km),
    ),
    isHighlight: cp.isHighlight,
  }));
}

export function getHalfMarathonTargetPageSpec(
  target: string,
): HalfMarathonTargetPageSpec | null {
  if (!isHalfMarathonTargetSlug(target)) return null;
  const cfg = HALF_MARATHON_TARGET_CONFIGS[target];
  return {
    distance: "half-marathon",
    slug: cfg.slug,
    messageNamespace: cfg.messageNamespace,
    routePath: `/pace-charts/half-marathon/${cfg.slug}`,
    parentPath: cfg.parentPath,
    parentPlanHref: cfg.parentPlanHref,
    distanceKm: HALF_MARATHON_KM,
    finishMilesText: HALF_MARATHON_FINISH_MILES_LABEL,
    finishKmText: HALF_MARATHON_FINISH_KM_LABEL,
    targetSeconds: cfg.targetSeconds,
    bufferSeconds: cfg.bufferSeconds,
    negativeFirstSegmentSeconds: cfg.negativeFirstSegmentSec,
    negativeSecondSegmentSeconds:
      cfg.negativeTotalSec - cfg.negativeFirstSegmentSec,
    negativeTotalSeconds: cfg.negativeTotalSec,
    vdotApprox: cfg.vdotApprox,
    quickChartPng: cfg.quickChartPng,
    ogImage: cfg.ogImage,
    quickChartDownloadName: `half-marathon-${cfg.slug}-pace-chart.png`,
    paceBandFilePrefix: `half-marathon-${cfg.slug}`,
    analyticsLocationPrefix: "half_marathon_target",
    checkpointRows: buildHalfMarathonCheckpointRows(cfg),
    config: cfg,
  };
}

export function getHalfMarathonActiveMetrics(
  spec: HalfMarathonTargetPageSpec,
  strategy: MarathonPacingStrategy,
) {
  const activeTotalSec =
    strategy === "buffer"
      ? spec.bufferSeconds
      : strategy === "negative"
        ? spec.negativeTotalSeconds
        : spec.targetSeconds;
  const metrics = getHalfMarathonTargetMetrics(activeTotalSec);
  const tenKClock = formatClock(
    getHalfMarathonElapsedAtKm(spec.config, strategy, 10),
  );
  return {
    ...metrics,
    keySplitClock: tenKClock,
  };
}

export function buildHalfMarathonPageSplits(
  spec: HalfMarathonTargetPageSpec,
  unit: DistanceUnit,
  strategy: MarathonPacingStrategy,
): HalfMarathonTargetSplitRow[] {
  return buildHalfMarathonTargetSplits(spec.config, unit, strategy);
}

/**
 * Resolve a dedicated target subpage URL for a highlighted parent chart row,
 * if one exists.
 */
export function getTargetPageHrefForParentRow(
  distanceSlug: string,
  timeSec: number,
): string | null {
  if (distanceSlug === "marathon") {
    if (timeSec === 175 * 60) return "/pace-charts/marathon/2-55";
    if (timeSec === 180 * 60) return "/pace-charts/marathon/3-00";
    if (timeSec === 195 * 60) return "/pace-charts/marathon/3-15";
    if (timeSec === 205 * 60) return "/pace-charts/marathon/3-25";
    if (timeSec === 210 * 60) return "/pace-charts/marathon/3-30";
    if (timeSec === 225 * 60) return "/pace-charts/marathon/3-45";
    if (timeSec === 240 * 60) return "/pace-charts/marathon/4-00";
    if (timeSec === 270 * 60) return "/pace-charts/marathon/4-30";
  }
  if (distanceSlug === "half-marathon") {
    for (const cfg of Object.values(HALF_MARATHON_TARGET_CONFIGS)) {
      if (timeSec === cfg.parentRowTimeSec) {
        return `/pace-charts/half-marathon/${cfg.slug}`;
      }
    }
  }
  return null;
}

export { formatExactPace };
export type { HalfMarathonTargetSplitRow, MarathonPacingStrategy };

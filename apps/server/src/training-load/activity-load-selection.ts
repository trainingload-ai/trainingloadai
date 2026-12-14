import { ActivityActualLoadSource, SportType } from '@prisma/client';
import {
  DEFAULT_LOAD_SOURCES,
  type LoadSource,
} from '@/api/user/composed-user-profile';
import { computeNormalizedSessionRpeLoad } from './session-rpe-load';
import {
  permitsPowerDerivedMetrics,
  resolveMeasuredPowerEvidence,
} from './measured-power-evidence';

export type LoadSourceKey = LoadSource;

export { DEFAULT_LOAD_SOURCES };

export type LoadActivityRow = {
  sportType: SportType;
  sportDefinitionCode?: string | null;
  sessionRpe?: number | null;
  timerTime?: number | null;
  elapsedTime?: number | null;
  coggan?: { bikeStress: number | null } | null;
  trimp?: { trimp100: number | null } | null;
  bikeScore?: { bikeScore: number | null } | null;
  /** Persisted running pace load, including the weight-free estimate. */
  govss?: { govss: number | null } | null;
  swimScore?: { swimScore: number | null } | null;
  activitySources?: Array<{ metadata: unknown }>;
};

export interface ActualLoadReadout {
  actualLoad: number | null;
  actualLoadSource: LoadSourceKey | null;
}

/**
 * Select the single primary load value and source for an activity according to
 * the ordered load-source priority list. Picks the first positive track in
 * priority order without ever falling back to excluded sources.
 */
export function computeActivityActualLoadReadout(
  activity: LoadActivityRow,
  sources: readonly LoadSourceKey[],
): ActualLoadReadout {
  return pickActualLoad(
    sources,
    activity.sportType,
    activity.sportDefinitionCode ?? null,
    computeNormalizedSessionRpeLoad({
      rating: activity.sessionRpe,
      timerTimeSeconds: activity.timerTime,
      elapsedTimeSeconds: activity.elapsedTime,
    }),
    {
      coggan: activity.coggan ?? null,
      trimp: activity.trimp ?? null,
      bikeScore: activity.bikeScore ?? null,
      govss: activity.govss ?? null,
      swimScore: activity.swimScore ?? null,
      activitySources: activity.activitySources,
    },
  );
}

export function pickActualLoad(
  sources: readonly LoadSourceKey[],
  sport: SportType,
  sportDefinitionCode: string | null,
  normalizedSessionRpeLoad: number | null,
  metrics: {
    coggan: { bikeStress: number | null } | null;
    trimp: { trimp100: number | null } | null;
    bikeScore: { bikeScore: number | null } | null;
    govss: { govss: number | null } | null;
    swimScore: { swimScore: number | null } | null;
    activitySources?: Array<{ metadata: unknown }>;
  },
): ActualLoadReadout {
  const permitsPower = permitsPowerDerivedMetrics(
    resolveMeasuredPowerEvidence(metrics.activitySources),
  );
  const powerValue = permitsPower ? num(metrics.coggan?.bikeStress) : 0;
  const heartRateValue = num(metrics.trimp?.trimp100);
  let paceValue = 0;
  if (
    sport === SportType.RUN &&
    sportDefinitionCode !== 'WALKING' &&
    sportDefinitionCode !== 'HIKING'
  ) {
    paceValue =
      num(metrics.govss?.govss) ||
      (permitsPower ? num(metrics.bikeScore?.bikeScore) : 0);
  } else if (sport === SportType.CYCLING) {
    // BikeScore/xPower is fundamentally power-derived and must not bypass
    // measured power source validation through the PACE track.
    paceValue = permitsPower ? num(metrics.bikeScore?.bikeScore) : 0;
  } else if (sport === SportType.SWIM) {
    paceValue = num(metrics.swimScore?.swimScore);
  }
  const sessionRPEValue = num(normalizedSessionRpeLoad);

  for (const s of sources) {
    if (s === 'POWER' && powerValue > 0) {
      return { actualLoad: powerValue, actualLoadSource: 'POWER' };
    }
    if (s === 'HEART_RATE' && heartRateValue > 0) {
      return { actualLoad: heartRateValue, actualLoadSource: 'HEART_RATE' };
    }
    if (s === 'PACE' && paceValue > 0) {
      return { actualLoad: paceValue, actualLoadSource: 'PACE' };
    }
    if (s === 'SESSIONRPE' && sessionRPEValue > 0) {
      return {
        actualLoad: sessionRPEValue,
        actualLoadSource: 'SESSIONRPE',
      };
    }
  }

  return { actualLoad: null, actualLoadSource: null };
}

export function toSnapshotActualLoadSource(
  source: LoadSourceKey | null,
): ActivityActualLoadSource | null {
  switch (source) {
    case 'POWER':
      return ActivityActualLoadSource.POWER;
    case 'HEART_RATE':
      return ActivityActualLoadSource.HEART_RATE;
    case 'PACE':
      return ActivityActualLoadSource.PACE;
    case 'SESSIONRPE':
      return ActivityActualLoadSource.SESSION_RPE;
    default:
      return null;
  }
}

function num(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    return 0;
  return value;
}

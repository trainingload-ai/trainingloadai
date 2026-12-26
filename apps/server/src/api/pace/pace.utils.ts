import { SportType, ZoneBase, PaceZoneModel } from '@prisma/client';
import { vVo2MaxFromVDOT } from '@/algorithm/vo2max';
import { UserZoneSetting } from '@/utils/zones';

function positiveFinite(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

export const generatePaceZonesFromProfile = (
  userProfile: {
    vo2max?: number;
    tp?: number;
    cs?: number;
    paceZoneModel?: PaceZoneModel;
    paceZoneBenchmarkFallback?: {
      fallbackBenchmark: 'TP' | 'CS' | null;
    };
  },
  sportType: SportType = SportType.RUN,
): UserZoneSetting | null => {
  const requestedModel = userProfile.paceZoneModel || PaceZoneModel.DANIELS;

  let effectiveModel: PaceZoneModel | 'CS' = requestedModel;
  let benchmark: ZoneBase | null = null;
  let baseSpeedMps: number | undefined;

  if (
    sportType === SportType.SWIM &&
    requestedModel === PaceZoneModel.DANIELS
  ) {
    // Swimming does not use running VDOT; fall back to CSS (CS) -> TP when available.
    const csMps = positiveFinite(userProfile.cs);
    const tpMps = positiveFinite(userProfile.tp);
    if (csMps != null) {
      effectiveModel = 'CS';
      benchmark = ZoneBase.CS;
      baseSpeedMps = csMps;
    } else if (tpMps != null) {
      effectiveModel = PaceZoneModel.FRIEL;
      benchmark = ZoneBase.TP;
      baseSpeedMps = tpMps;
    } else {
      const vdot = positiveFinite(userProfile.vo2max);
      const speedMmin = vdot != null ? vVo2MaxFromVDOT(vdot) : undefined;
      baseSpeedMps =
        speedMmin != null && Number.isFinite(speedMmin) && speedMmin > 0
          ? speedMmin / 60
          : undefined;
      benchmark = ZoneBase.VO2MAX;
    }
  } else if (requestedModel === PaceZoneModel.DANIELS) {
    // When stale/contradictory AUTO VO2_MAX was excluded at profile composition
    // and only CS is available as a running benchmark, resolve CS pace zones.
    if (
      sportType === SportType.RUN &&
      userProfile.paceZoneBenchmarkFallback?.fallbackBenchmark === 'CS'
    ) {
      const csMps = positiveFinite(userProfile.cs);
      if (csMps != null) {
        effectiveModel = 'CS';
        benchmark = ZoneBase.CS;
        baseSpeedMps = csMps;
      }
    }
    if (!benchmark) {
      // The model defines its benchmark; TP/CS must not replace Daniels' VDOT.
      const vdot = positiveFinite(userProfile.vo2max);
      const speedMmin = vdot != null ? vVo2MaxFromVDOT(vdot) : undefined;
      baseSpeedMps =
        speedMmin != null && Number.isFinite(speedMmin) && speedMmin > 0
          ? speedMmin / 60
          : undefined;
      benchmark = ZoneBase.VO2MAX;
    }
  } else if (requestedModel === PaceZoneModel.FRIEL) {
    const tpMps = positiveFinite(userProfile.tp);
    baseSpeedMps = tpMps;
    benchmark = ZoneBase.TP;
  } else {
    effectiveModel = 'CS';
    const csMps = positiveFinite(userProfile.cs);
    baseSpeedMps = csMps;
    benchmark = ZoneBase.CS;
  }
  if (
    !benchmark ||
    !Number.isFinite(baseSpeedMps) ||
    (baseSpeedMps || 0) <= 0
  ) {
    return null;
  }

  const percentages =
    effectiveModel === PaceZoneModel.DANIELS
      ? [
          { order: 1, name: 'Z1 Easy (E)', min: 59, max: 74 },
          { order: 2, name: 'Z2 Marathon (M)', min: 75, max: 84 },
          { order: 3, name: 'Z3 Threshold (T)', min: 88, max: 92 },
          { order: 4, name: 'Z4 Interval (I)', min: 95, max: 100 },
          { order: 5, name: 'Z5 Repetition (R)', min: 105, max: 110 },
        ]
      : effectiveModel === PaceZoneModel.FRIEL
        ? [
            { order: 1, name: 'Z1 Super Oxygen Run', min: 61, max: 64 },
            { order: 2, name: 'Z2 Slow Run', min: 65, max: 69 },
            { order: 3, name: 'Z3 Moderate Run', min: 70, max: 74 },
            { order: 4, name: 'Z4 Fast Run', min: 75, max: 80 },
            { order: 5, name: 'Z5 Competition/Sprint', min: 81, max: 120 },
          ]
        : [
            { order: 1, name: 'Z1 Recovery', min: 60, max: 80 },
            { order: 2, name: 'Z2 Aerobic', min: 80, max: 87 },
            { order: 3, name: 'Z3 Tempo', min: 87, max: 95 },
            { order: 4, name: 'Z4 Threshold', min: 95, max: 105 },
            { order: 5, name: 'Z5 VO2max', min: 105, max: 120 },
          ];

  const toGap = (percent?: number): number | undefined => {
    if (!Number.isFinite(percent) || (percent || 0) <= 0) return undefined;
    const speed = (baseSpeedMps as number) * ((percent as number) / 100);
    if (!Number.isFinite(speed) || speed <= 0) return undefined;
    return 1 / speed;
  };

  const zones = percentages.map((z) => ({
    name: z.name,
    order: z.order,
    // GAP (sec/m) uses half-open [min, max) with min < max. Higher % means faster speed
    // and smaller GAP, so min = toGap(max%) and max = toGap(min%).
    min: toGap(z.max) as number,
    max: z.min != null ? (toGap(z.min) as number) : undefined,
  }));

  return { zones, benchmark, model: effectiveModel };
};

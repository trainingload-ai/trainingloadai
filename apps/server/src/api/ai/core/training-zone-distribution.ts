import type { SportType } from '@prisma/client';
import type {
  ExplorationPanel,
  ExplorationQuery,
} from '@shared/training-exploration';
import dayjs = require('dayjs');
import {
  getEffectiveFromForActivitySport,
  type ZoneEffectiveFromBySport,
} from '@/utils/zone-effective-window';
import {
  METERS_PER_100YD,
  METERS_PER_MILE,
  MPS_TO_KMH,
  MPS_TO_MPH,
  formatMmSs,
  type PaceUnitSystem,
} from './pace-zone-formatting';

type Zone = {
  order: number;
  name: string | null;
  duration: number | null;
  min: number | null;
  max: number | null;
};
type Activity = {
  hashId: string;
  sportType: string | null;
  startTime: Date | null;
  activityZones: Zone[];
};
/** Recorded boundaries are part of a distribution's identity, not just its Z-number. */
export function buildZoneDistribution(
  rows: Activity[],
  q: ExplorationQuery,
  timezone: string,
  unitSystem: PaceUnitSystem = 'METRIC',
  effectiveBySport?: ZoneEffectiveFromBySport | null,
) {
  const isImperial = String(unitSystem).toUpperCase() === 'IMPERIAL';
  const periods = [
    { from: q.from!, to: q.to! },
    ...(q.compareFrom ? [{ from: q.compareFrom, to: q.compareTo! }] : []),
  ];
  const groups = new Map<
    string,
    { sport: string; zones: Zone[]; totals: number[][]; counts: number[] }
  >();
  let missing = 0;
  let activitiesBeforeEffectiveSince = 0;
  let activitiesSinceEffectiveSince = 0;
  for (const row of rows) {
    if (!row.startTime) {
      missing++;
      continue;
    }
    const date = dayjs(row.startTime).tz(timezone).format('YYYY-MM-DD');
    const membership = periods.map((p) => p.from <= date && date <= p.to);
    if (!membership.some(Boolean)) continue;
    const zones = [...row.activityZones].sort((a, b) => a.order - b.order);
    if (
      !zones.length ||
      zones.some(
        (z) =>
          z.duration == null ||
          z.duration < 0 ||
          !Number.isFinite(z.duration) ||
          (z.min == null && z.max == null) ||
          [z.min, z.max].some((v) => v != null && !Number.isFinite(v)),
      )
    ) {
      missing++;
      continue;
    }
    const effectiveFrom = effectiveBySport
      ? getEffectiveFromForActivitySport(
          effectiveBySport,
          (row.sportType as SportType | null | undefined) ?? null,
        )
      : null;
    if (effectiveFrom && row.startTime.getTime() < effectiveFrom.getTime()) {
      activitiesBeforeEffectiveSince++;
    } else {
      activitiesSinceEffectiveSince++;
    }
    const key = JSON.stringify([
      row.sportType,
      zones.map((z) => [z.order, z.min, z.max]),
    ]);
    const group = groups.get(key) ?? {
      sport: row.sportType ?? '',
      zones,
      totals: periods.map(() => zones.map(() => 0)),
      counts: periods.map(() => 0),
    };
    membership.forEach((included, p) => {
      if (!included) return;
      group.counts[p]++;
      zones.forEach((z, i) => (group.totals[p][i] += z.duration!));
    });
    groups.set(key, group);
  }
  const percent = q.zoneUnit === 'PERCENT';
  const unitFor = (sport: string) =>
    q.zoneType === 'HEART_RATE'
      ? 'bpm'
      : q.zoneType === 'POWER'
        ? 'W'
        : sport === 'SWIM'
          ? isImperial
            ? 'min/100yd'
            : 'min/100m'
          : sport === 'CYCLING'
            ? isImperial
              ? 'mph'
              : 'km/h'
            : isImperial
              ? 'min/mi'
              : 'min/km';
  const boundary = (z: Zone, sport: string) => {
    if (q.zoneType !== 'PACE') {
      return `${z.min ?? '−∞'}–${z.max ?? '∞'}`;
    }
    const metricBase = sport === 'SWIM' ? 100 : 1000;
    // ActivityZone pace boundaries are persisted in sec_per_meter (min is faster, max is slower).
    // Legacy rows (> 20) were stored in metric lap seconds (sec/km or sec/100m); normalize back to sec_per_meter first.
    const toSecPerMeter = (raw: number | null) => {
      if (raw == null || !Number.isFinite(raw) || raw <= 0) return null;
      return raw > 20 ? raw / metricBase : raw;
    };
    const fastSecPerM = toSecPerMeter(z.min);
    const slowSecPerM = toSecPerMeter(z.max);
    if (sport === 'CYCLING') {
      const factor = isImperial ? MPS_TO_MPH : MPS_TO_KMH;
      const slowSpeed =
        slowSecPerM != null ? (factor / slowSecPerM).toFixed(1) : '0.0';
      const fastSpeed =
        fastSecPerM != null ? (factor / fastSecPerM).toFixed(1) : '∞';
      return `${slowSpeed}–${fastSpeed}`;
    }
    const targetBase =
      sport === 'SWIM'
        ? isImperial
          ? METERS_PER_100YD
          : 100
        : isImperial
          ? METERS_PER_MILE
          : 1000;
    const fastSec = fastSecPerM != null ? fastSecPerM * targetBase : null;
    const slowSec = slowSecPerM != null ? slowSecPerM * targetBase : null;
    return `${fastSec != null ? (formatMmSs(fastSec) ?? '0:00') : '0:00'}–${slowSec != null ? (formatMmSs(slowSec) ?? '∞') : '∞'}`;
  };
  const panels: ExplorationPanel[] = [...groups]
    .slice(0, 24)
    .map(([key, g], index) => {
      const unit = unitFor(g.sport);
      return {
        id: key,
        label: `${g.sport} · ${index + 1}`,
        view: 'BAR',
        measure: q.zoneType,
        x: {
          kind: 'CATEGORY',
          categories: g.zones.map(
            (z) => `Z${z.order} · ${boundary(z, g.sport)} ${unit}`,
          ),
        },
        y: {
          kind: 'NUMBER',
          unit: percent ? '%' : 'min',
          zeroBaseline: true,
          ...(percent ? { domain: [0, 100] as [number, number] } : {}),
        },
        series: periods.map((period, p) => ({
          id: String(p),
          label: `${period.from} – ${period.to} · n=${g.counts[p]}`,
          points: g.totals[p].map((value, x) => ({
            x,
            y: !g.counts[p]
              ? null
              : percent
                ? g.totals[p].reduce((s, v) => s + v, 0)
                  ? (value / g.totals[p].reduce((s, v) => s + v, 0)) * 100
                  : null
                : value / 60,
          })),
        })),
      };
    });
  return {
    panels,
    missing,
    split: groups.size > 1,
    truncated: groups.size > 24,
    activitiesBeforeEffectiveSince,
    activitiesSinceEffectiveSince,
  };
}

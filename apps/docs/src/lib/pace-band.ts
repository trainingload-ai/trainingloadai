import { KM_PER_MILE, RACE_DISTANCES_KM } from "./running-pace";

export const BAND_DISTANCES = {
  ...RACE_DISTANCES_KM,
  "15k": 15,
  "10mi": 10 * KM_PER_MILE,
  "50k": 50,
};

export const INTERVALS = { mi: KM_PER_MILE, km: 1, "2km": 2, both: 5 };

type BandInput = {
  distanceKm: number;
  intervalKm: number;
  goalSec: number;
  splitPct: number;
  cushionSec: number;
};

export function isBandDistance(km: number) {
  return km >= 1 && km <= 200;
}

export function bandGoalRange(km: number) {
  // An integer-second goal has to stay inside both pace limits.
  return { min: Math.ceil(km * 150 - 1e-9), max: Math.floor(km * 900 + 1e-9) };
}

export function isBandGoal(seconds: number, km: number) {
  const { min, max } = bandGoalRange(km);
  return Number.isInteger(seconds) && seconds >= min && seconds <= max;
}

export function isBandCushion(seconds: number) {
  return Number.isInteger(seconds) && seconds >= 0 && seconds <= 600;
}

export function buildPaceBand({
  distanceKm,
  intervalKm,
  goalSec,
  splitPct,
  cushionSec,
}: BandInput) {
  if (
    !isBandDistance(distanceKm) ||
    !isBandGoal(goalSec, distanceKm) ||
    !isBandCushion(cushionSec) ||
    !Number.isFinite(splitPct) ||
    Math.abs(splitPct) > 8 ||
    !Object.values(INTERVALS).includes(intervalKm)
  )
    return null;

  // Integrating the linear pace to x gives the exact sum of the
  // distance-weighted midpoint terms, normalized by the total distance.
  const effectiveGoalSec = Math.max(60, goalSec - cushionSec);
  function elapsedAt(x: number) {
    return Math.round(effectiveGoalSec * x * (1 + (splitPct / 100) * (x - 1)));
  }

  const firstHalfSec = elapsedAt(0.5);
  const count = Math.ceil(distanceKm / intervalKm - 1e-10);
  let previous = 0;
  const rows = Array.from({ length: count }, (_, index) => {
    const finish = index === count - 1;
    const km = finish ? distanceKm : (index + 1) * intervalKm;
    const elapsedSec = finish ? effectiveGoalSec : elapsedAt(km / distanceKm);
    // Round cumulative targets just once, including the partial last interval.
    const splitSec = elapsedSec - previous;
    previous = elapsedSec;
    return { km, elapsedSec, splitSec };
  });
  return {
    rows,
    effectiveGoalSec,
    firstHalfSec,
    secondHalfSec: effectiveGoalSec - firstHalfSec,
  };
}

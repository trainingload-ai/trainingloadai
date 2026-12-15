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

  const effectiveGoalSec = Math.max(60, goalSec - cushionSec);
  // Both the mile constant and the six-decimal distance input are exact in mm.
  const distance = BigInt(Math.round(distanceKm * 1e6));
  const interval = BigInt(Math.round(intervalKm * 1e6));
  const count = Number((distance + interval - 1n) / interval);

  // Keep the decimal pacing factor as a fraction, including values near a tie.
  const [mantissa, exponent = "0"] = String(splitPct).split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const slope = BigInt(whole + fraction);
  const scale = 100n * 10n ** BigInt(fraction.length - Number(exponent));

  // Integrate the linear pace to x = part / total. Round the exact cumulative
  // value goal * x * (1 + slope/scale * (x - 1)) half up, only once.
  function elapsedAt(part: bigint, total: bigint) {
    const weight = part * (scale * total + slope * (part - total));
    const denominator = scale * total * total;
    return Number(
      (BigInt(effectiveGoalSec) * weight + denominator / 2n) / denominator,
    );
  }

  const firstHalfSec = elapsedAt(1n, 2n);
  let previous = 0;
  const rows = Array.from({ length: count }, (_, index) => {
    const finish = index === count - 1;
    const marker = finish ? distance : BigInt(index + 1) * interval;
    const km = finish ? distanceKm : Number(marker) / 1e6;
    const elapsedSec = finish ? effectiveGoalSec : elapsedAt(marker, distance);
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

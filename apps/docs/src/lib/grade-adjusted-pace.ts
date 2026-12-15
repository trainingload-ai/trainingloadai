// Independent piecewise approximation. These are not published platform coefficients.
const anchors = [
  [-30, 1.2],
  [-20, 0.98],
  [-16, 0.92],
  [-12, 0.89],
  [-9, 0.88],
  [-6, 0.9],
  [-3, 0.94],
  [0, 1],
  [2, 1.09],
  [4, 1.2],
  [6, 1.33],
  [8, 1.48],
  [10, 1.65],
  [12, 1.84],
  [15, 2.15],
  [20, 2.7],
  [30, 3.85],
] as const;

export function gradeFactors(grade: number) {
  if (!Number.isFinite(grade) || Math.abs(grade) > 30) throw new RangeError();
  const right = Math.max(
    1,
    anchors.findIndex(([g]) => g >= grade),
  );
  const [x, y] = anchors[right - 1];
  const [end, factor] = anchors[right];
  const empirical = y + ((grade - x) / (end - x)) * (factor - y);
  // Running cost in J/kg/m, Minetti et al. (2002), Fig. 1B, normalized to level ground.
  const i = grade / 100;
  const cost =
    155.4 * i ** 5 -
    30.4 * i ** 4 -
    43.3 * i ** 3 +
    46.3 * i ** 2 +
    19.5 * i +
    3.6;
  return { empirical, minetti: cost / 3.6 };
}

export function segmentPace(
  seconds: number,
  factor: number,
  from: "hill" | "flat",
) {
  return from === "hill" ? seconds / factor : seconds * factor;
}

export function roundSeconds(seconds: number) {
  // Float products such as 300 * 1.265 can land one ulp below the half-second.
  return Math.round(seconds + Number.EPSILON * seconds);
}

export function courseEquivalent(
  distanceKm: number,
  gainM: number,
  seconds: number,
  weight: 8 | 10,
) {
  const km = distanceKm + (gainM * weight) / 1000;
  const secondsPerKm = seconds / km;
  return { km, secondsPerKm, time: secondsPerKm * distanceKm };
}

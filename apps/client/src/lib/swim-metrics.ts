export type SwimLengthForSwolf = {
  duration?: number | null;
  totalStrokes?: number | null;
};

/** Pool-swimming SWOLF for one valid length: elapsed seconds + stroke count. */
export function computeLengthSwolf(
  length: SwimLengthForSwolf,
): number | undefined {
  const duration = length.duration;
  const strokes = length.totalStrokes;
  if (
    typeof duration !== "number" ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    typeof strokes !== "number" ||
    !Number.isFinite(strokes) ||
    strokes < 0
  ) {
    return undefined;
  }
  return duration + strokes;
}

export function computeAverageSwolf(
  lengths: SwimLengthForSwolf[],
): number | undefined {
  const values = lengths
    .map(computeLengthSwolf)
    .filter((value): value is number => value !== undefined);
  if (values.length === 0) return undefined;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Format swimming speed (m/s) as a pace per 100 meters. */
export function formatSwimPace(speed: number | null | undefined): string | undefined {
  if (typeof speed !== "number" || !Number.isFinite(speed) || speed <= 0) return undefined;
  const seconds = Math.round(100 / speed);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export type SwimLengthSample = {
  duration: number;
  elapsedTime: number;
  distance: number;
  speed: number;
  totalStrokes: number;
};

export function isActiveSwimLength(length: SwimLengthSample) {
  return Number.isFinite(length.duration) && length.duration > 0 &&
    (length.speed > 0 || length.totalStrokes > 0);
}

export function summarizeSwimLengths(lengths: SwimLengthSample[]) {
  const active = lengths.filter(isActiveSwimLength);
  const duration = active.reduce((total, length) => total + length.duration, 0);
  const distance = active.reduce((total, length) => total + length.distance, 0);
  return {
    speed: duration > 0 ? distance / duration : undefined,
    totalStrokes: active.length ? active.reduce((total, length) => total + length.totalStrokes, 0) / active.length : undefined,
    swolf: computeAverageSwolf(active),
  };
}

/** Pauses keep elapsed time but never add pool distance or a fabricated pace. */
export function swimChartRows(lengths: SwimLengthSample[]) {
  let distance = 0;
  return lengths.map((length) => {
    const active = isActiveSwimLength(length);
    if (active) distance += length.distance;
    return {
      elapsedTime: length.elapsedTime,
      distance,
      pace: active && length.speed > 0 ? 100 / length.speed : undefined,
      totalStrokes: active ? length.totalStrokes : undefined,
      swolf: active ? computeLengthSwolf(length) : undefined,
    };
  });
}

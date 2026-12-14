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
  distance?: number | null;
  speed: number;
  totalStrokes?: number | null;
  strokeCount?: number | null;
};

function resolveLengthStrokes(length: {
  totalStrokes?: number | null;
  strokeCount?: number | null;
}): number | undefined {
  if (
    typeof length.totalStrokes === "number" &&
    Number.isFinite(length.totalStrokes) &&
    length.totalStrokes >= 0
  ) {
    return length.totalStrokes;
  }
  if (
    typeof length.strokeCount === "number" &&
    Number.isFinite(length.strokeCount) &&
    length.strokeCount >= 0
  ) {
    return length.strokeCount;
  }
  return undefined;
}

function resolveLengthDistance(length: SwimLengthSample): number | undefined {
  if (
    typeof length.distance === "number" &&
    Number.isFinite(length.distance) &&
    length.distance > 0
  ) {
    return length.distance;
  }
  if (
    typeof length.speed === "number" &&
    Number.isFinite(length.speed) &&
    length.speed > 0 &&
    typeof length.duration === "number" &&
    Number.isFinite(length.duration) &&
    length.duration > 0
  ) {
    return length.speed * length.duration;
  }
  return undefined;
}

export function isActiveSwimLength(length: SwimLengthSample) {
  const strokes = resolveLengthStrokes(length);
  return (
    Number.isFinite(length.duration) &&
    length.duration > 0 &&
    (length.speed > 0 || (strokes !== undefined && strokes > 0))
  );
}

export function summarizeSwimLengths(lengths: SwimLengthSample[]) {
  const active = lengths.filter(isActiveSwimLength);
  let weightedDistance = 0;
  let weightedDuration = 0;
  const strokeValues: number[] = [];
  const swolfInputs: SwimLengthForSwolf[] = [];

  for (const length of active) {
    const effectiveDistance = resolveLengthDistance(length);
    if (effectiveDistance !== undefined && effectiveDistance > 0) {
      weightedDistance += effectiveDistance;
      weightedDuration += length.duration;
    }
    const strokes = resolveLengthStrokes(length);
    if (strokes !== undefined) {
      strokeValues.push(strokes);
      swolfInputs.push({ duration: length.duration, totalStrokes: strokes });
    }
  }

  return {
    speed:
      weightedDuration > 0 && weightedDistance > 0
        ? weightedDistance / weightedDuration
        : undefined,
    totalStrokes:
      strokeValues.length > 0
        ? strokeValues.reduce((sum, value) => sum + value, 0) /
          strokeValues.length
        : undefined,
    swolf: computeAverageSwolf(swolfInputs),
  };
}

/** Pauses keep elapsed time but never add pool distance or a fabricated pace. */
export function swimChartRows(lengths: SwimLengthSample[]) {
  let distance = 0;
  return lengths.map((length) => {
    const active = isActiveSwimLength(length);
    const effectiveDistance = active ? resolveLengthDistance(length) : undefined;
    if (active && effectiveDistance !== undefined) {
      distance += effectiveDistance;
    }
    const strokes = active ? resolveLengthStrokes(length) : undefined;
    return {
      elapsedTime: length.elapsedTime,
      distance,
      pace: active && length.speed > 0 ? 100 / length.speed : undefined,
      totalStrokes: strokes,
      swolf: active
        ? computeLengthSwolf({ duration: length.duration, totalStrokes: strokes })
        : undefined,
    };
  });
}

import type {
  DetectedClimb,
  MetricScale,
  RouteMetricMode,
  RouteTerrainPoint,
} from "./types";

const MIN_MOVING_SPEED_MPS = 0.45;
const MAX_PLAUSIBLE_SPEED_MPS = 40;
const MIN_PACE_SEC_PER_KM = 90; // 1:30/km
const MAX_PACE_SEC_PER_KM = 1500; // 25:00/km
const MIN_HR_BPM = 35;
const MAX_HR_BPM = 240;
const MIN_POWER_W = 10;
const MAX_POWER_W = 2500;
const MAX_ABS_GRADE_PCT = 45;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function quantile(sorted: readonly number[], ratio: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = clamp(ratio, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, Math.ceil(pos));
  const frac = pos - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
}

export function deriveSmoothedGrades(
  points: readonly RouteTerrainPoint[],
): Array<number | null> {
  if (points.length < 2) return points.map(() => null);

  // Use explicit valid gradePct if present on at least 50% of points, else compute from smoothed elevation/distance.
  const explicitCount = points.filter(
    (p) =>
      typeof p.gradePct === "number" &&
      Number.isFinite(p.gradePct) &&
      Math.abs(p.gradePct) <= MAX_ABS_GRADE_PCT,
  ).length;
  if (explicitCount >= Math.max(2, points.length * 0.5)) {
    return points.map((p) =>
      typeof p.gradePct === "number" &&
      Number.isFinite(p.gradePct) &&
      Math.abs(p.gradePct) <= MAX_ABS_GRADE_PCT
        ? p.gradePct
        : null,
    );
  }

  const hasElev = points.filter((p) => Number.isFinite(p.elevationM)).length >= 2;
  if (!hasElev) return points.map(() => null);

  // Compute smoothed local grade across a ~50m sliding window to suppress GPS/baro noise.
  const halfWindowM = 25;
  const grades: Array<number | null> = new Array(points.length).fill(null);

  for (let i = 0; i < points.length; i += 1) {
    const centerDist = points[i].distanceM;
    let left = i;
    while (left > 0 && centerDist - points[left].distanceM < halfWindowM) {
      left -= 1;
    }
    let right = i;
    while (
      right < points.length - 1 &&
      points[right].distanceM - centerDist < halfWindowM
    ) {
      right += 1;
    }
    const dDist = points[right].distanceM - points[left].distanceM;
    const leftElev = points[left].elevationM;
    const rightElev = points[right].elevationM;
    if (
      dDist >= 8 &&
      typeof leftElev === "number" &&
      Number.isFinite(leftElev) &&
      typeof rightElev === "number" &&
      Number.isFinite(rightElev)
    ) {
      const grade = ((rightElev - leftElev) / dDist) * 100;
      grades[i] =
        Number.isFinite(grade) && Math.abs(grade) <= MAX_ABS_GRADE_PCT
          ? Math.round(grade * 10) / 10
          : null;
    }
  }
  return grades;
}

function extractPaceSecPerKm(point: RouteTerrainPoint): number | null {
  if (
    typeof point.paceSecPerKm === "number" &&
    Number.isFinite(point.paceSecPerKm) &&
    point.paceSecPerKm >= MIN_PACE_SEC_PER_KM &&
    point.paceSecPerKm <= MAX_PACE_SEC_PER_KM
  ) {
    return point.paceSecPerKm;
  }
  if (
    typeof point.speedMps === "number" &&
    Number.isFinite(point.speedMps) &&
    point.speedMps >= MIN_MOVING_SPEED_MPS &&
    point.speedMps <= MAX_PLAUSIBLE_SPEED_MPS
  ) {
    const pace = 1000 / point.speedMps;
    if (pace >= MIN_PACE_SEC_PER_KM && pace <= MAX_PACE_SEC_PER_KM) {
      return pace;
    }
  }
  return null;
}

function extractMetricValues(
  points: readonly RouteTerrainPoint[],
  mode: RouteMetricMode,
): Array<number | null> {
  if (mode === "pace") {
    return points.map(extractPaceSecPerKm);
  }
  if (mode === "heartRate") {
    return points.map((p) =>
      typeof p.heartRateBpm === "number" &&
      Number.isFinite(p.heartRateBpm) &&
      p.heartRateBpm >= MIN_HR_BPM &&
      p.heartRateBpm <= MAX_HR_BPM
        ? p.heartRateBpm
        : null,
    );
  }
  if (mode === "power") {
    return points.map((p) =>
      typeof p.powerW === "number" &&
      Number.isFinite(p.powerW) &&
      p.powerW >= MIN_POWER_W &&
      p.powerW <= MAX_POWER_W
        ? p.powerW
        : null,
    );
  }
  return deriveSmoothedGrades(points);
}

/**
 * Computes P5–P95 outlier-filtered bounds and normalized [0..1] values per point.
 * For `pace`, 0 = slower pace (higher sec/km, P95) and 1 = faster pace (lower sec/km, P5).
 * For `heartRate`, `power`, `grade`, 0 = lower value (P5) and 1 = higher value (P95).
 */
export function computeRouteMetricScale(
  points: readonly RouteTerrainPoint[],
  mode: RouteMetricMode,
): MetricScale {
  const values = extractMetricValues(points, mode);
  const valid = values
    .filter((value): value is number => value !== null && Number.isFinite(value))
    .toSorted((a, b) => a - b);

  if (valid.length < 2) {
    return {
      mode,
      available: false,
      variable: false,
      lowValue: 0,
      highValue: 0,
      values,
      normalized: values.map(() => null),
    };
  }

  const p5 = quantile(valid, 0.05);
  const p95 = quantile(valid, 0.95);

  if (mode === "pace") {
    // Slower pace = larger sec/km (lowValue), faster pace = smaller sec/km (highValue).
    let slowPace = p95;
    let fastPace = p5;
    if (slowPace <= fastPace) {
      slowPace = valid[valid.length - 1];
      fastPace = valid[0];
    }
    const span = slowPace - fastPace;
    const variable = span >= 8; // At least 8 sec/km spread.
    const normalized = values.map((value) => {
      if (value === null) return null;
      if (!variable) return 0.5;
      return clamp((slowPace - value) / span, 0, 1);
    });
    return {
      mode,
      available: true,
      variable,
      lowValue: slowPace,
      highValue: fastPace,
      values,
      normalized,
    };
  }

  let lowValue = p5;
  let highValue = p95;
  if (highValue <= lowValue) {
    lowValue = valid[0];
    highValue = valid[valid.length - 1];
  }
  const span = highValue - lowValue;
  const minSpread =
    mode === "heartRate" ? 4 : mode === "power" ? 12 : 1.0;
  const variable = span >= minSpread;
  const normalized = values.map((value) => {
    if (value === null) return null;
    if (!variable) return 0.5;
    return clamp((value - lowValue) / span, 0, 1);
  });

  return {
    mode,
    available: true,
    variable,
    lowValue,
    highValue,
    values,
    normalized,
  };
}

export function getAvailableMetricModes(
  points: readonly RouteTerrainPoint[],
): RouteMetricMode[] {
  const candidates: RouteMetricMode[] = ["pace", "heartRate", "power", "grade"];
  return candidates.filter((mode) => computeRouteMetricScale(points, mode).available);
}

/**
 * Detects major sustained climbs for routes with meaningful elevation gain.
 * Returns climbs ordered along the track, numbered starting at 1.
 */
export function detectClimbs(
  points: readonly RouteTerrainPoint[],
): DetectedClimb[] {
  if (points.length < 6) return [];

  const elevations = points.map((p) => p.elevationM);
  const finiteElevs = elevations.filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  if (finiteElevs.length < 6) return [];

  const minElev = Math.min(...finiteElevs);
  const maxElev = Math.max(...finiteElevs);
  const totalRange = maxElev - minElev;
  if (totalRange < 25) return [];

  // Fill any missing elevation gaps linearly and smooth over ~40m distance window.
  const filled: number[] = [];
  let lastValid = finiteElevs[0];
  for (let i = 0; i < points.length; i += 1) {
    const raw = points[i].elevationM;
    if (typeof raw === "number" && Number.isFinite(raw)) {
      lastValid = raw;
    }
    filled.push(lastValid);
  }

  const smoothed: number[] = new Array(points.length);
  const smoothHalfM = 20;
  for (let i = 0; i < points.length; i += 1) {
    const centerD = points[i].distanceM;
    let sum = 0;
    let count = 0;
    for (let j = i; j >= 0 && centerD - points[j].distanceM <= smoothHalfM; j -= 1) {
      sum += filled[j];
      count += 1;
    }
    for (
      let j = i + 1;
      j < points.length && points[j].distanceM - centerD <= smoothHalfM;
      j += 1
    ) {
      sum += filled[j];
      count += 1;
    }
    smoothed[i] = count > 0 ? sum / count : filled[i];
  }

  const grades = deriveSmoothedGrades(points);

  // Hysteresis ascent finder: start a candidate climb when elevation rises; end if drop exceeds tolerance.
  const dropToleranceM = Math.max(12, totalRange * 0.06);
  const minClimbGainM = Math.max(25, Math.min(45, totalRange * 0.12));
  const minClimbLengthM = 180;
  const minAvgGradePct = 2.5;

  type Candidate = {
    startIndex: number;
    endIndex: number;
    gainM: number;
    summitElevationM: number;
  };
  const candidates: Candidate[] = [];

  let climbStart = 0;
  let peakIndex = 0;
  let peakElev = smoothed[0];
  let valleyElev = smoothed[0];

  const finalizeCandidate = (startIdx: number, endIdx: number) => {
    if (endIdx <= startIdx) return;
    const gainM = smoothed[endIdx] - smoothed[startIdx];
    const distM = points[endIdx].distanceM - points[startIdx].distanceM;
    if (gainM < minClimbGainM || distM < minClimbLengthM) return;
    const avgGrade = (gainM / distM) * 100;
    if (avgGrade < minAvgGradePct) return;
    candidates.push({
      startIndex: startIdx,
      endIndex: endIdx,
      gainM,
      summitElevationM: filled[endIdx],
    });
  };

  for (let i = 1; i < points.length; i += 1) {
    const elev = smoothed[i];
    if (elev > peakElev) {
      peakElev = elev;
      peakIndex = i;
    } else if (peakElev - elev >= dropToleranceM) {
      // Significant descent after a peak: finalize candidate climb up to peakIndex.
      finalizeCandidate(climbStart, peakIndex);
      // Reset valley search from current point.
      climbStart = i;
      peakIndex = i;
      peakElev = elev;
      valleyElev = elev;
    } else if (elev < valleyElev && peakElev - valleyElev < minClimbGainM * 0.5) {
      // Still descending before any real climb started: slide start forward.
      climbStart = i;
      valleyElev = elev;
      peakIndex = i;
      peakElev = elev;
    }
  }
  finalizeCandidate(climbStart, peakIndex);

  // Merge adjacent climbs if separated by a short flat/dip (< 250m and < 15m drop).
  const merged: Candidate[] = [];
  for (const candidate of candidates) {
    const prev = merged[merged.length - 1];
    if (prev) {
      const gapDist =
        points[candidate.startIndex].distanceM - points[prev.endIndex].distanceM;
      const dipM = smoothed[prev.endIndex] - smoothed[candidate.startIndex];
      if (gapDist < 250 && dipM < 15 && smoothed[candidate.endIndex] > smoothed[prev.endIndex]) {
        prev.endIndex = candidate.endIndex;
        prev.gainM = smoothed[prev.endIndex] - smoothed[prev.startIndex];
        prev.summitElevationM = Math.max(prev.summitElevationM, candidate.summitElevationM);
        continue;
      }
    }
    merged.push({ ...candidate });
  }

  // Keep up to top 6 climbs by gain, then sort back into route distance order.
  const top = merged
    .toSorted((a, b) => b.gainM - a.gainM)
    .slice(0, 6)
    .toSorted((a, b) => a.startIndex - b.startIndex);

  return top.map((climb, idx) => {
    const startDistanceM = points[climb.startIndex].distanceM;
    const endDistanceM = points[climb.endIndex].distanceM;
    const lengthM = Math.max(1, endDistanceM - startDistanceM);
    const avgGradePct = Math.round(((climb.gainM / lengthM) * 100) * 10) / 10;
    let maxGradePct = avgGradePct;
    for (let i = climb.startIndex; i <= climb.endIndex; i += 1) {
      const g = grades[i];
      if (g !== null && g > maxGradePct) {
        maxGradePct = g;
      }
    }
    return {
      id: idx + 1,
      startIndex: climb.startIndex,
      endIndex: climb.endIndex,
      startDistanceM,
      endDistanceM,
      gainM: Math.round(climb.gainM),
      avgGradePct,
      maxGradePct: Math.round(maxGradePct * 10) / 10,
      summitElevationM: Math.round(climb.summitElevationM),
    };
  });
}

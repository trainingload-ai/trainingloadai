export type CSPoint = { distance_m: number; time_s: number; weight?: number };

export interface CSComputeOptions {
  windowDays?: number;
  minPoints?: number;
  method?: 'two-point' | 'multi-point-ols';
}

export type CriticalSpeedSport = 'RUN' | 'CYCLING' | 'SWIM';
export type CriticalSpeedScaleType = 'DISTANCE' | 'TIME';

export type CriticalSpeedSkipReason =
  | 'INSUFFICIENT_ACTIVITIES'
  | 'INSUFFICIENT_POINTS'
  | 'INSUFFICIENT_SPAN'
  | 'SPIKE_FILTERED'
  | 'DPRIME_OUT_OF_RANGE'
  | 'CS_OUT_OF_RANGE'
  | 'FIT_RESIDUAL_HIGH';

export interface CriticalSpeedPeakRow {
  activityId: string | number;
  scaleType: CriticalSpeedScaleType;
  scaleValue: number;
  speedMps: number;
}

export interface CriticalSpeedFrontierPoint {
  activityId: string | number;
  scaleType: CriticalSpeedScaleType;
  scaleValue: number;
  distanceM: number;
  timeS: number;
  speedMps: number;
}

export interface CriticalSpeedSportConfig {
  minTrialSeconds: number;
  maxTrialSeconds: number;
  dPrimeMin: number;
  dPrimeMax: number;
  csMin: number;
  csMax: number;
  spikeSpeedMps: number;
  spikeMinDistanceM: number;
  spikeMinTimeS: number;
  minActivitySustainedSpeedMps: number;
  minActivitySustainedTimeS: number;
  aerobicAnchorMinSeconds: number;
  dedupRelativeTolerance: number;
  minActivities: number;
  minPoints: number;
  minSpanRatio: number;
  maxRelRmse: number;
}

export const CRITICAL_SPEED_SPORT_CONFIGS: Readonly<
  Record<CriticalSpeedSport, CriticalSpeedSportConfig>
> = {
  RUN: {
    minTrialSeconds: 120,
    maxTrialSeconds: 1800,
    dPrimeMin: 10,
    dPrimeMax: 450,
    csMin: 1.8,
    csMax: 12,
    spikeSpeedMps: 8.5,
    spikeMinDistanceM: 400,
    spikeMinTimeS: 60,
    minActivitySustainedSpeedMps: 1.8,
    minActivitySustainedTimeS: 60,
    aerobicAnchorMinSeconds: 600,
    dedupRelativeTolerance: 0.08,
    minActivities: 3,
    minPoints: 3,
    minSpanRatio: 2.0,
    maxRelRmse: 0.055,
  },
  CYCLING: {
    minTrialSeconds: 120,
    maxTrialSeconds: 1800,
    dPrimeMin: 10,
    dPrimeMax: 2000,
    csMin: 0.3,
    csMax: 12,
    spikeSpeedMps: 25.0,
    spikeMinDistanceM: 1000,
    spikeMinTimeS: 60,
    minActivitySustainedSpeedMps: 2.0,
    minActivitySustainedTimeS: 60,
    aerobicAnchorMinSeconds: 600,
    dedupRelativeTolerance: 0.08,
    minActivities: 3,
    minPoints: 3,
    minSpanRatio: 2.0,
    maxRelRmse: 0.055,
  },
  SWIM: {
    minTrialSeconds: 60,
    maxTrialSeconds: 1800,
    dPrimeMin: 0,
    dPrimeMax: 150,
    csMin: 0.3,
    csMax: 3.0,
    spikeSpeedMps: 3.0,
    spikeMinDistanceM: 50,
    spikeMinTimeS: 30,
    minActivitySustainedSpeedMps: 0.3,
    minActivitySustainedTimeS: 30,
    aerobicAnchorMinSeconds: 600,
    dedupRelativeTolerance: 0.08,
    minActivities: 3,
    minPoints: 3,
    minSpanRatio: 2.0,
    maxRelRmse: 0.055,
  },
};

export interface EstimateCriticalSpeedInput {
  sport: CriticalSpeedSport;
  peaks: readonly CriticalSpeedPeakRow[];
  minPoints?: number;
}

export interface CriticalSpeedDiagnostics {
  sport: CriticalSpeedSport;
  acts90d: number;
  candidateCount: number;
  frontierCount: number;
  spikeFilteredActivities: number;
  aerobicAnchorFilteredPoints: number;
  spanRatio: number | null;
}

export type CriticalSpeedEstimateResult =
  | (CriticalSpeedDiagnostics & {
      ok: true;
      reasonCode?: undefined;
      cs: number;
      dPrimeM: number;
      r2: number;
      relRmse: number;
      pointsUsed: number;
      points: CriticalSpeedFrontierPoint[];
    })
  | (CriticalSpeedDiagnostics & {
      ok: false;
      reasonCode: CriticalSpeedSkipReason;
      cs: number | null;
      dPrimeM: number | null;
      r2: number | null;
      relRmse: number | null;
      pointsUsed: number;
      points: CriticalSpeedFrontierPoint[];
    });

/**
 * Weighted Least Squares fitting D = a*T + b, returns CS=a (m/s), D'=b (m), R²
 */
export const computeCriticalSpeed = (points: CSPoint[]) => {
  const pts = points
    .filter((p) => p.distance_m > 0 && p.time_s > 0)
    .sort((a, b) => a.time_s - b.time_s);

  const n = pts.length;
  let S_w = 0,
    S_wT = 0,
    S_wD = 0,
    S_wTT = 0,
    S_wTD = 0;

  for (const p of pts) {
    const w = p.weight ?? 1;
    S_w += w;
    S_wT += w * p.time_s;
    S_wD += w * p.distance_m;
    S_wTT += w * p.time_s * p.time_s;
    S_wTD += w * p.time_s * p.distance_m;
  }

  const denom = S_w * S_wTT - S_wT * S_wT;
  if (denom === 0) {
    return { cs: null, dPrimeM: null, r2: null, sampleCount: n };
  }

  const a = (S_w * S_wTD - S_wT * S_wD) / denom; // CS
  const b = (S_wD - a * S_wT) / S_w; // D'

  const meanD = S_wD / S_w;
  let SSE = 0,
    SST = 0;
  for (const p of pts) {
    const w = p.weight ?? 1;
    const pred = a * p.time_s + b;
    SSE += w * Math.pow(p.distance_m - pred, 2);
    SST += w * Math.pow(p.distance_m - meanD, 2);
  }
  const r2 = SST === 0 ? 0 : Math.max(0, Math.min(1, 1 - SSE / SST));

  const cs = a > 0 ? a : null;
  const dPrimeM = b >= 0 ? b : null;
  return { cs, dPrimeM, r2, sampleCount: n };
};

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function isSpikeRow(
  row: CriticalSpeedPeakRow,
  config: CriticalSpeedSportConfig,
): boolean {
  if (row.scaleType === 'DISTANCE') {
    return (
      row.scaleValue >= config.spikeMinDistanceM &&
      row.speedMps > config.spikeSpeedMps
    );
  }
  return (
    row.scaleValue >= config.spikeMinTimeS &&
    row.speedMps > config.spikeSpeedMps
  );
}

function durationSecondsOf(row: CriticalSpeedPeakRow): number {
  return row.scaleType === 'TIME'
    ? row.scaleValue
    : row.scaleValue / row.speedMps;
}

function distanceMetersOf(row: CriticalSpeedPeakRow): number {
  return row.scaleType === 'DISTANCE'
    ? row.scaleValue
    : row.speedMps * row.scaleValue;
}

/**
 * Maintain a Pareto non-increasing velocity frontier as duration increases.
 * Walks from longest to shortest duration and drops shorter points that are
 * strictly slower than a longer duration point.
 */
function buildParetoVelocityFrontier(
  points: readonly CriticalSpeedFrontierPoint[],
): CriticalSpeedFrontierPoint[] {
  const descending = [...points].sort(
    (a, b) =>
      b.timeS - a.timeS ||
      b.speedMps - a.speedMps ||
      String(a.activityId).localeCompare(String(b.activityId)),
  );
  const kept: CriticalSpeedFrontierPoint[] = [];
  let maxSpeedSoFar = Number.NEGATIVE_INFINITY;
  for (const point of descending) {
    if (point.speedMps >= maxSpeedSoFar) {
      kept.push(point);
      maxSpeedSoFar = point.speedMps;
    }
  }
  return kept.sort((a, b) => a.timeS - b.timeS);
}

/**
 * Deterministically deduplicate candidates whose durations fall within
 * `relativeTolerance` (default 8%), retaining the faster point per cluster.
 */
function deduplicateByDuration(
  points: readonly CriticalSpeedFrontierPoint[],
  relativeTolerance: number,
): CriticalSpeedFrontierPoint[] {
  if (points.length <= 1) return [...points];
  const sorted = [...points].sort(
    (a, b) =>
      a.timeS - b.timeS ||
      b.speedMps - a.speedMps ||
      b.distanceM - a.distanceM ||
      (a.scaleType === 'TIME' ? -1 : 1) - (b.scaleType === 'TIME' ? -1 : 1) ||
      String(a.activityId).localeCompare(String(b.activityId)),
  );

  const deduped: CriticalSpeedFrontierPoint[] = [];
  let i = 0;
  while (i < sorted.length) {
    const anchorTimeS = sorted[i].timeS;
    let best = sorted[i];
    let j = i + 1;
    while (
      j < sorted.length &&
      (sorted[j].timeS - anchorTimeS) / anchorTimeS <= relativeTolerance
    ) {
      const candidate = sorted[j];
      const isBetter =
        candidate.speedMps > best.speedMps ||
        (candidate.speedMps === best.speedMps &&
          (candidate.timeS > best.timeS ||
            (candidate.timeS === best.timeS &&
              candidate.scaleType === 'TIME' &&
              best.scaleType !== 'TIME')));
      if (isBetter) {
        best = candidate;
      }
      j++;
    }
    deduped.push(best);
    i = j;
  }
  return deduped;
}

interface UpperEnvelopeSolution {
  cs: number;
  dPrimeM: number;
  relRmse: number;
  r2: number;
}

/**
 * Exact O(n^3) deterministic solver for the constrained upper-envelope
 * critical speed model in velocity space:
 *
 *   minimize   sum_i (CS + D' / t_i - v_i)^2
 *   subject to CS + D' / t_i >= v_i - eps   for all i
 *              dPrimeMin <= D' <= dPrimeMax
 *
 * Because the objective is strictly convex quadratic on a 2D convex polygon,
 * the global minimum is attained at either the unconstrained OLS point, a 1D
 * optimum along a single active point constraint, a pairwise intersection of
 * two point constraints, or one of the two D' box boundaries.
 */
function solveConstrainedUpperEnvelope(
  frontier: readonly CriticalSpeedFrontierPoint[],
  dPrimeMin: number,
  dPrimeMax: number,
): UpperEnvelopeSolution | null {
  const n = frontier.length;
  if (n < 2) return null;

  const xs = frontier.map((p) => 1 / p.timeS);
  const vs = frontier.map((p) => p.speedMps);
  const meanX = xs.reduce((sum, x) => sum + x, 0) / n;
  const meanV = vs.reduce((sum, v) => sum + v, 0) / n;
  if (!(meanV > 0)) return null;

  const eps = 1e-9;

  const isFeasible = (cs: number, dPrime: number): boolean => {
    if (!Number.isFinite(cs) || !Number.isFinite(dPrime)) return false;
    if (dPrime < dPrimeMin - eps || dPrime > dPrimeMax + eps) return false;
    for (let i = 0; i < n; i++) {
      if (cs + dPrime * xs[i] < vs[i] - eps) return false;
    }
    return true;
  };

  const objectiveLoss = (cs: number, dPrime: number): number => {
    let sse = 0;
    for (let i = 0; i < n; i++) {
      const residual = cs + dPrime * xs[i] - vs[i];
      sse += residual * residual;
    }
    return sse;
  };

  const candidates: Array<[number, number]> = [];

  // 1. Unconstrained 2-parameter OLS in velocity space
  let sxx = 0;
  let sxv = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    sxx += dx * dx;
    sxv += dx * (vs[i] - meanV);
  }
  if (sxx > 1e-18) {
    const d0 = sxv / sxx;
    const c0 = meanV - d0 * meanX;
    candidates.push([c0, d0]);
  }

  // 2. Single active point constraint: CS = v_k - D' * x_k
  for (let k = 0; k < n; k++) {
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - xs[k];
      num += (vs[i] - vs[k]) * dx;
      den += dx * dx;
    }
    if (den > 1e-18) {
      const dk = num / den;
      const ck = vs[k] - dk * xs[k];
      candidates.push([ck, dk]);
    }
  }

  // 3. Pairwise intersections of point constraints
  for (let j = 0; j < n; j++) {
    for (let k = j + 1; k < n; k++) {
      const dx = xs[j] - xs[k];
      if (Math.abs(dx) < 1e-12) continue;
      const djk = (vs[j] - vs[k]) / dx;
      const cjk = vs[j] - djk * xs[j];
      candidates.push([cjk, djk]);
    }
  }

  // 4. D' boundary optima: for fixed D', optimal feasible CS is max_i(v_i - D' * x_i)
  for (const dBound of [dPrimeMin, dPrimeMax]) {
    let cBound = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < n; i++) {
      cBound = Math.max(cBound, vs[i] - dBound * xs[i]);
    }
    candidates.push([cBound, dBound]);
  }

  let best: { cs: number; dPrimeM: number; loss: number } | null = null;
  for (const [cs, dPrime] of candidates) {
    const clampedD = Math.min(dPrimeMax, Math.max(dPrimeMin, dPrime));
    if (!isFeasible(cs, clampedD)) continue;
    const loss = objectiveLoss(cs, clampedD);
    if (!best || loss < best.loss) {
      best = { cs, dPrimeM: clampedD, loss };
    }
  }

  if (!best) return null;

  const rmse = Math.sqrt(best.loss / n);
  const relRmse = rmse / meanV;

  // Distance-time R² for diagnostic/compatibility reporting
  const meanD = frontier.reduce((sum, p) => sum + p.distanceM, 0) / n;
  let sseD = 0;
  let sstD = 0;
  for (const p of frontier) {
    const predD = best.cs * p.timeS + best.dPrimeM;
    sseD += (p.distanceM - predD) * (p.distanceM - predD);
    sstD += (p.distanceM - meanD) * (p.distanceM - meanD);
  }
  const r2 = sstD === 0 ? 0 : Math.max(0, Math.min(1, 1 - sseD / sstD));

  return {
    cs: best.cs,
    dPrimeM: best.dPrimeM,
    relRmse,
    r2,
  };
}

/**
 * Unified Critical Speed (CS / CSS) estimator using merged TIME + DISTANCE
 * peak buckets, activity-level GPS spike isolation, aerobic-anchor outlier
 * filtering, Pareto velocity frontier construction, and exact constrained
 * upper-envelope fitting.
 */
export function estimateCriticalSpeedFromPeaks(
  input: EstimateCriticalSpeedInput,
): CriticalSpeedEstimateResult {
  const config = CRITICAL_SPEED_SPORT_CONFIGS[input.sport];
  const requiredPoints = Math.max(config.minPoints, input.minPoints ?? 3);

  const validRows = input.peaks.filter(
    (row) =>
      Number.isFinite(row.scaleValue) &&
      row.scaleValue > 0 &&
      Number.isFinite(row.speedMps) &&
      row.speedMps > 0,
  );

  // Group peaks by activity for activity-level spike isolation and valid activity counting
  const rowsByActivity = new Map<string, CriticalSpeedPeakRow[]>();
  for (const row of validRows) {
    const key = String(row.activityId);
    const list = rowsByActivity.get(key);
    if (list) list.push(row);
    else rowsByActivity.set(key, [row]);
  }

  const spikeActivityKeys = new Set<string>();
  const validActivityKeys = new Set<string>();

  for (const [activityKey, rows] of rowsByActivity.entries()) {
    if (rows.some((row) => isSpikeRow(row, config))) {
      spikeActivityKeys.add(activityKey);
      continue;
    }

    const hasValidSustainedEffort = rows.some((row) => {
      const timeS = durationSecondsOf(row);
      return (
        Number.isFinite(timeS) &&
        timeS >= config.minActivitySustainedTimeS &&
        row.speedMps >= config.minActivitySustainedSpeedMps
      );
    });
    if (hasValidSustainedEffort) {
      validActivityKeys.add(activityKey);
    }
  }

  const acts90d = validActivityKeys.size;
  const spikeFilteredActivities = spikeActivityKeys.size;

  const reject = (
    reasonCode: CriticalSpeedSkipReason,
    extra: Partial<{
      candidateCount: number;
      frontierCount: number;
      aerobicAnchorFilteredPoints: number;
      spanRatio: number | null;
      cs: number | null;
      dPrimeM: number | null;
      r2: number | null;
      relRmse: number | null;
      points: CriticalSpeedFrontierPoint[];
    }> = {},
  ): CriticalSpeedEstimateResult => ({
    ok: false,
    reasonCode,
    sport: input.sport,
    acts90d,
    candidateCount: extra.candidateCount ?? 0,
    frontierCount: extra.frontierCount ?? 0,
    spikeFilteredActivities,
    aerobicAnchorFilteredPoints: extra.aerobicAnchorFilteredPoints ?? 0,
    spanRatio: extra.spanRatio ?? null,
    cs: extra.cs ?? null,
    dPrimeM: extra.dPrimeM ?? null,
    r2: extra.r2 ?? null,
    relRmse: extra.relRmse ?? null,
    pointsUsed: extra.points?.length ?? 0,
    points: extra.points ?? [],
  });

  if (acts90d < config.minActivities) {
    const reason: CriticalSpeedSkipReason =
      spikeFilteredActivities > 0 &&
      acts90d + spikeFilteredActivities >= config.minActivities
        ? 'SPIKE_FILTERED'
        : 'INSUFFICIENT_ACTIVITIES';
    return reject(reason);
  }

  // Aggregate best speed per (scaleType, scaleValue) across valid non-spike activities
  const bestByBucket = new Map<string, CriticalSpeedPeakRow>();
  for (const row of validRows) {
    const activityKey = String(row.activityId);
    if (!validActivityKeys.has(activityKey)) continue;
    const bucketKey = `${row.scaleType}:${row.scaleValue}`;
    const current = bestByBucket.get(bucketKey);
    if (
      !current ||
      row.speedMps > current.speedMps ||
      (row.speedMps === current.speedMps &&
        activityKey.localeCompare(String(current.activityId)) < 0)
    ) {
      bestByBucket.set(bucketKey, row);
    }
  }

  const windowCandidates: CriticalSpeedFrontierPoint[] = [];
  for (const row of bestByBucket.values()) {
    const timeS = durationSecondsOf(row);
    const distanceM = distanceMetersOf(row);
    if (
      !Number.isFinite(timeS) ||
      !Number.isFinite(distanceM) ||
      timeS < config.minTrialSeconds ||
      timeS > config.maxTrialSeconds ||
      row.speedMps > config.spikeSpeedMps
    ) {
      continue;
    }
    windowCandidates.push({
      activityId: row.activityId,
      scaleType: row.scaleType,
      scaleValue: row.scaleValue,
      distanceM,
      timeS,
      speedMps: row.speedMps,
    });
  }

  const deduped = deduplicateByDuration(
    windowCandidates,
    config.dedupRelativeTolerance,
  );
  const candidateCount = deduped.length;

  // Aerobic anchor outlier filter: compute median speed across Pareto-clean
  // points with t >= aerobicAnchorMinSeconds, then drop points whose implied D'
  // exceeds dPrimeMax.
  let aerobicAnchorFilteredPoints = 0;
  let anchorCleaned = deduped;
  const longCandidates = buildParetoVelocityFrontier(
    deduped.filter((point) => point.timeS >= config.aerobicAnchorMinSeconds),
  );
  if (longCandidates.length > 0) {
    const vAnchor = median(longCandidates.map((point) => point.speedMps));
    anchorCleaned = deduped.filter((point) => {
      const impliedDPrime = (point.speedMps - vAnchor) * point.timeS;
      if (impliedDPrime > config.dPrimeMax) {
        aerobicAnchorFilteredPoints++;
        return false;
      }
      return true;
    });
  }

  const frontier = buildParetoVelocityFrontier(anchorCleaned);
  const frontierCount = frontier.length;

  if (frontierCount < requiredPoints) {
    const reason: CriticalSpeedSkipReason =
      (aerobicAnchorFilteredPoints > 0 || spikeFilteredActivities > 0) &&
      candidateCount >= requiredPoints
        ? 'SPIKE_FILTERED'
        : 'INSUFFICIENT_POINTS';
    return reject(reason, {
      candidateCount,
      frontierCount,
      aerobicAnchorFilteredPoints,
      points: frontier,
    });
  }

  const minT = frontier[0].timeS;
  const maxT = frontier[frontier.length - 1].timeS;
  const spanRatio = minT > 0 ? maxT / minT : 0;
  if (spanRatio < config.minSpanRatio) {
    return reject('INSUFFICIENT_SPAN', {
      candidateCount,
      frontierCount,
      aerobicAnchorFilteredPoints,
      spanRatio,
      points: frontier,
    });
  }

  const solution = solveConstrainedUpperEnvelope(
    frontier,
    config.dPrimeMin,
    config.dPrimeMax,
  );
  if (!solution) {
    return reject('DPRIME_OUT_OF_RANGE', {
      candidateCount,
      frontierCount,
      aerobicAnchorFilteredPoints,
      spanRatio,
      points: frontier,
    });
  }

  if (
    !Number.isFinite(solution.dPrimeM) ||
    solution.dPrimeM < config.dPrimeMin ||
    solution.dPrimeM > config.dPrimeMax
  ) {
    return reject('DPRIME_OUT_OF_RANGE', {
      candidateCount,
      frontierCount,
      aerobicAnchorFilteredPoints,
      spanRatio,
      cs: solution.cs,
      dPrimeM: solution.dPrimeM,
      r2: solution.r2,
      relRmse: solution.relRmse,
      points: frontier,
    });
  }

  if (
    !Number.isFinite(solution.cs) ||
    solution.cs <= 0 ||
    solution.cs < config.csMin ||
    solution.cs > config.csMax
  ) {
    return reject('CS_OUT_OF_RANGE', {
      candidateCount,
      frontierCount,
      aerobicAnchorFilteredPoints,
      spanRatio,
      cs: solution.cs,
      dPrimeM: solution.dPrimeM,
      r2: solution.r2,
      relRmse: solution.relRmse,
      points: frontier,
    });
  }

  if (solution.relRmse > config.maxRelRmse) {
    return reject('FIT_RESIDUAL_HIGH', {
      candidateCount,
      frontierCount,
      aerobicAnchorFilteredPoints,
      spanRatio,
      cs: solution.cs,
      dPrimeM: solution.dPrimeM,
      r2: solution.r2,
      relRmse: solution.relRmse,
      points: frontier,
    });
  }

  return {
    ok: true,
    sport: input.sport,
    acts90d,
    candidateCount,
    frontierCount,
    spikeFilteredActivities,
    aerobicAnchorFilteredPoints,
    spanRatio,
    cs: solution.cs,
    dPrimeM: solution.dPrimeM,
    r2: solution.r2,
    relRmse: solution.relRmse,
    pointsUsed: frontierCount,
    points: frontier,
  };
}

import {
  instantaneousSpeedPolicy,
  type InstantaneousSpeedSport,
} from '@shared/instantaneous-speed';
import { suppressIsolatedPowerSpikes } from './fitness-cp';

export const MIN_PLAUSIBLE_HEART_RATE_BPM = 30;
export const MAX_PLAUSIBLE_HEART_RATE_BPM = 240;
export const MAX_PLAUSIBLE_CADENCE_VALUE = 250;
export const SINGLE_FOOT_RUN_CADENCE_MIN = 65;
export const SINGLE_FOOT_RUN_CADENCE_MAX_EXCLUSIVE = 125;

const WALKING_OR_HIKING_SPORT_CODES = new Set([
  'WALKING',
  'HIKING',
  'INDOOR_WALKING',
  'TREADMILL_WALKING',
]);

const HR_MAX_SPIKE_RUN_SAMPLES = 2;
const HR_MAX_SPIKE_RUN_SPAN_MS = 2_500;
const HR_MAX_NEIGHBOR_GAP_MS = 6_000;
const HR_FLANK_WINDOW_MS = 10_000;
const HR_FLANK_MAX_SAMPLES = 3;
const HR_MIN_SPIKE_DELTA_BPM = 30;
const HR_MIN_CLIFF_DROP_BPM = 35;
const HR_MIN_TRANSITION_RATE_BPM_PER_SEC = 12;
const HR_BOUNDARY_MAX_GAP_MS = 4_000;
const HR_BOUNDARY_MIN_FLANK_SAMPLES = 3;
const HR_BOUNDARY_MIN_DELTA_BPM = 40;
const HR_BOUNDARY_MIN_RATE_BPM_PER_SEC = 15;
const HR_MAX_FIXED_POINT_PASSES = 4;

const DISTANCE_EPSILON_METERS = 1e-4;
const DISTANCE_TELEPORT_PAUSE_GAP_SECONDS = 10;
const DISTANCE_TELEPORT_MAX_INTERPOLATION_SECONDS = 2;

export function isWalkingOrHikingSportCode(
  sportDefinitionCode?: string | null,
): boolean {
  if (!sportDefinitionCode) return false;
  return WALKING_OR_HIKING_SPORT_CODES.has(
    sportDefinitionCode.trim().toUpperCase(),
  );
}

export type TimestampedRecord = {
  tMs?: number;
  time?: string | number | Date | null;
  timestamp?: string | number | Date | null;
};

export type ActivityHeartRateRecord = TimestampedRecord & {
  heartRate?: number | null;
};

export type ActivityPowerRecord = TimestampedRecord & {
  power?: number | null;
};

export type ActivityDistanceRecord = TimestampedRecord & {
  distance?: number | null;
  speed?: number | null;
  enhancedSpeed?: number | null;
};

export type ActivitySignalRecord = ActivityHeartRateRecord &
  ActivityPowerRecord &
  ActivityDistanceRecord;

function extractTimestampMs(record: TimestampedRecord): number | null {
  if (typeof record.tMs === 'number' && Number.isFinite(record.tMs)) {
    return record.tMs;
  }
  const raw = record.time ?? record.timestamp;
  const parsed =
    raw instanceof Date
      ? raw.getTime()
      : typeof raw === 'number'
        ? raw
        : typeof raw === 'string'
          ? Date.parse(raw)
          : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function finiteNonNegative(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

function supportedDistanceSport(
  sportType?: string | null,
): InstantaneousSpeedSport | null {
  if (sportType === 'RUN' || sportType === 'CYCLING') return sportType;
  return null;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

export function isPlausibleHeartRateBpm(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= MIN_PLAUSIBLE_HEART_RATE_BPM &&
    value <= MAX_PLAUSIBLE_HEART_RATE_BPM
  );
}

/**
 * Sanitizes heart-rate samples in-place semantically (returns a shallow-copied array):
 * 1. Blanks out-of-range readings outside [30, 240] bpm (including FIT sentinel 255 bpm).
 * 2. Blanks isolated 1-2 sample (<= 2.5s) optical spikes and physiological cliff drops
 *    that sharply depart from and immediately return to surrounding neighbors.
 * 3. Preserves real sprints, sustained >= 3s/5s max-HR peaks, gradual ramps, and sparse
 *    (> 6s interval) recordings.
 * 4. Runs to a bounded fixed point so sanitizeHeartRateSeries(sanitizeHeartRateSeries(x))
 *    is strictly idempotent.
 */
export function sanitizeHeartRateSeries<T extends ActivityHeartRateRecord>(
  records: readonly T[],
): T[] {
  if (records.length === 0) return [];

  const timestamps = records.map(
    (record, index) => extractTimestampMs(record) ?? index * 1_000,
  );
  const hrValues: Array<number | null> = new Array(records.length);
  const cleared = new Set<number>();

  for (let i = 0; i < records.length; i += 1) {
    const raw = records[i].heartRate;
    if (raw == null) {
      hrValues[i] = null;
      continue;
    }
    if (!isPlausibleHeartRateBpm(raw)) {
      hrValues[i] = null;
      cleared.add(i);
      continue;
    }
    hrValues[i] = raw;
  }

  const collectFlankFrom = (
    validIndexes: readonly number[],
    fromValidPos: number,
    anchorRecordIndex: number,
    direction: -1 | 1,
  ): number[] => {
    const flank: number[] = [];
    for (
      let pos = fromValidPos;
      pos >= 0 && pos < validIndexes.length;
      pos += direction
    ) {
      const idx = validIndexes[pos];
      const gapMs = Math.abs(timestamps[idx] - timestamps[anchorRecordIndex]);
      if (gapMs > HR_FLANK_WINDOW_MS) break;
      const val = hrValues[idx];
      if (val != null) {
        flank.push(val);
        if (flank.length >= HR_FLANK_MAX_SAMPLES) break;
      }
    }
    return flank;
  };

  // Outer bounded fixed-point loop coupling Phase 1 (interior spikes/cliffs)
  // and Phase 2 (boundary lock-on artifacts). If Phase 2 clears a boundary
  // glitch that was previously biasing an adjacent interior spike's flank
  // median, the next outer iteration catches that interior spike in a single
  // call, guaranteeing strict single-call idempotency.
  for (
    let outerPass = 0;
    outerPass < HR_MAX_FIXED_POINT_PASSES;
    outerPass += 1
  ) {
    let outerChanged = false;

    // Phase 1: Remove interior 1-2s spikes and cliff drops first (to fixed point)
    // so interior spikes can never bias boundary flank medians.
    for (let pass = 0; pass < HR_MAX_FIXED_POINT_PASSES; pass += 1) {
      const validIndexes: number[] = [];
      for (let i = 0; i < hrValues.length; i += 1) {
        if (hrValues[i] != null) validIndexes.push(i);
      }
      if (validIndexes.length < 3) break;

      const toBlank = new Set<number>();

      for (let runLen = 1; runLen <= HR_MAX_SPIKE_RUN_SAMPLES; runLen += 1) {
        for (let pos = 1; pos + runLen < validIndexes.length; pos += 1) {
          const startRec = validIndexes[pos];
          const endRec = validIndexes[pos + runLen - 1];
          if (toBlank.has(startRec) || toBlank.has(endRec)) continue;

          const runSpanMs = timestamps[endRec] - timestamps[startRec];
          if (runSpanMs < 0 || runSpanMs > HR_MAX_SPIKE_RUN_SPAN_MS) continue;

          const prevRec = validIndexes[pos - 1];
          const nextRec = validIndexes[pos + runLen];
          const dtPrevMs = timestamps[startRec] - timestamps[prevRec];
          const dtNextMs = timestamps[nextRec] - timestamps[endRec];
          if (
            dtPrevMs <= 0 ||
            dtNextMs <= 0 ||
            dtPrevMs > HR_MAX_NEIGHBOR_GAP_MS ||
            dtNextMs > HR_MAX_NEIGHBOR_GAP_MS
          ) {
            continue;
          }

          const runVals: number[] = [];
          for (let k = 0; k < runLen; k += 1) {
            runVals.push(hrValues[validIndexes[pos + k]]!);
          }
          const firstVal = runVals[0];
          const lastVal = runVals[runVals.length - 1];

          const prevVal = hrValues[prevRec]!;
          const nextVal = hrValues[nextRec]!;
          const leftFlank = collectFlankFrom(
            validIndexes,
            pos - 1,
            startRec,
            -1,
          );
          const rightFlank = collectFlankFrom(
            validIndexes,
            pos + runLen,
            endRec,
            1,
          );
          if (leftFlank.length === 0 || rightFlank.length === 0) continue;

          const leftMed = median(leftFlank);
          const rightMed = median(rightFlank);
          const upperNeighbor = Math.max(prevVal, nextVal);
          const upperFlank = Math.max(leftMed, rightMed);
          const lowerNeighbor = Math.min(prevVal, nextVal);
          const lowerFlank = Math.min(leftMed, rightMed);

          const dtPrevSec = Math.max(dtPrevMs / 1_000, 0.5);
          const dtNextSec = Math.max(dtNextMs / 1_000, 0.5);

          const isUpwardSpike =
            runVals.every(
              (v) =>
                v - upperNeighbor >= HR_MIN_SPIKE_DELTA_BPM &&
                v - upperFlank >= HR_MIN_SPIKE_DELTA_BPM,
            ) &&
            (firstVal - prevVal) / dtPrevSec >=
              HR_MIN_TRANSITION_RATE_BPM_PER_SEC &&
            (lastVal - nextVal) / dtNextSec >=
              HR_MIN_TRANSITION_RATE_BPM_PER_SEC;

          const isCliffDrop =
            runVals.every(
              (v) =>
                lowerNeighbor - v >= HR_MIN_CLIFF_DROP_BPM &&
                lowerFlank - v >= HR_MIN_CLIFF_DROP_BPM,
            ) &&
            (prevVal - firstVal) / dtPrevSec >=
              HR_MIN_TRANSITION_RATE_BPM_PER_SEC &&
            (nextVal - lastVal) / dtNextSec >=
              HR_MIN_TRANSITION_RATE_BPM_PER_SEC;

          if (isUpwardSpike || isCliffDrop) {
            for (let k = 0; k < runLen; k += 1) {
              toBlank.add(validIndexes[pos + k]);
            }
          }
        }
      }

      if (toBlank.size === 0) break;
      outerChanged = true;
      for (const idx of toBlank) {
        hrValues[idx] = null;
        cleared.add(idx);
      }
    }

    // Phase 2: Remove boundary 1-2s lock-on artifacts at the start or end of
    // recording, requiring a clean flank of at least 3 samples.
    for (let pass = 0; pass < HR_MAX_FIXED_POINT_PASSES; pass += 1) {
      const validIndexes: number[] = [];
      for (let i = 0; i < hrValues.length; i += 1) {
        if (hrValues[i] != null) validIndexes.push(i);
      }
      if (validIndexes.length < HR_BOUNDARY_MIN_FLANK_SAMPLES + 1) break;

      const toBlank = new Set<number>();

      const checkBoundary = (side: 'start' | 'end') => {
        for (let runLen = 1; runLen <= HR_MAX_SPIKE_RUN_SAMPLES; runLen += 1) {
          if (validIndexes.length < runLen + HR_BOUNDARY_MIN_FLANK_SAMPLES) {
            continue;
          }
          const pos = side === 'start' ? 0 : validIndexes.length - runLen;
          const startRec = validIndexes[pos];
          const endRec = validIndexes[pos + runLen - 1];
          if (toBlank.has(startRec) || toBlank.has(endRec)) continue;

          const runSpanMs = timestamps[endRec] - timestamps[startRec];
          if (runSpanMs < 0 || runSpanMs > HR_MAX_SPIKE_RUN_SPAN_MS) continue;

          const flankPos = side === 'start' ? runLen : pos - 1;
          const flankRec = validIndexes[flankPos];
          const edgeRec = side === 'start' ? endRec : startRec;
          const dtMs =
            side === 'start'
              ? timestamps[flankRec] - timestamps[edgeRec]
              : timestamps[edgeRec] - timestamps[flankRec];
          if (dtMs <= 0 || dtMs > HR_BOUNDARY_MAX_GAP_MS) continue;

          const flank = collectFlankFrom(
            validIndexes,
            flankPos,
            edgeRec,
            side === 'start' ? 1 : -1,
          );
          if (flank.length < HR_BOUNDARY_MIN_FLANK_SAMPLES) continue;

          const runVals: number[] = [];
          for (let k = 0; k < runLen; k += 1) {
            runVals.push(hrValues[validIndexes[pos + k]]!);
          }
          const flankNeighbor = hrValues[flankRec]!;
          const flankMed = median(flank);
          const edgeVal =
            side === 'start' ? runVals[runVals.length - 1] : runVals[0];
          const dtSec = Math.max(dtMs / 1_000, 0.5);

          const isBoundarySpike =
            runVals.every(
              (v) =>
                v - flankNeighbor >= HR_BOUNDARY_MIN_DELTA_BPM &&
                v - flankMed >= HR_BOUNDARY_MIN_DELTA_BPM,
            ) &&
            (edgeVal - flankNeighbor) / dtSec >=
              HR_BOUNDARY_MIN_RATE_BPM_PER_SEC;

          const isBoundaryDrop =
            runVals.every(
              (v) =>
                flankNeighbor - v >= HR_BOUNDARY_MIN_DELTA_BPM &&
                flankMed - v >= HR_BOUNDARY_MIN_DELTA_BPM,
            ) &&
            (flankNeighbor - edgeVal) / dtSec >=
              HR_BOUNDARY_MIN_RATE_BPM_PER_SEC;

          if (isBoundarySpike || isBoundaryDrop) {
            for (let k = 0; k < runLen; k += 1) {
              toBlank.add(validIndexes[pos + k]);
            }
            break;
          }
        }
      };

      checkBoundary('start');
      checkBoundary('end');

      if (toBlank.size === 0) break;
      outerChanged = true;
      for (const idx of toBlank) {
        hrValues[idx] = null;
        cleared.add(idx);
      }
    }

    if (!outerChanged) break;
  }

  if (cleared.size === 0) return [...records];

  return records.map((record, index) => {
    if (!cleared.has(index)) return record;
    return {
      ...record,
      heartRate: undefined,
    } as T;
  });
}

/**
 * Applies suppressIsolatedPowerSpikes to full activity records while preserving
 * coasting zeros (0 W), blanking invalid/negative/multi-kW spike readings to
 * undefined, and keeping record references unchanged when clean.
 */
export function sanitizeActivityRecordPowers<T extends ActivityPowerRecord>(
  records: readonly T[],
): T[] {
  if (records.length === 0) return [];

  const prepared = records.map((record, index) => ({
    tMs: extractTimestampMs(record) ?? index * 1_000,
    power: finiteNonNegative(record.power),
  }));
  const cleaned = suppressIsolatedPowerSpikes(prepared);

  let changed = false;
  for (let i = 0; i < records.length; i += 1) {
    const raw = records[i].power;
    const next = cleaned[i].power;
    const normalizedRaw = raw == null ? null : raw;
    if (normalizedRaw !== next) {
      changed = true;
      break;
    }
  }
  if (!changed) return [...records];

  return records.map((record, index) => {
    const raw = record.power;
    const next = cleaned[index].power;
    const normalizedRaw = raw == null ? null : raw;
    if (normalizedRaw === next) return record;
    return {
      ...record,
      power: next ?? undefined,
    } as T;
  });
}

/**
 * Clamps GPS teleport jumps in cumulative record.distance using the same
 * per-sport physical speed ceiling as sanitizeActivityRecordSpeeds.
 *
 * - RUN: 12 m/s (43.2 km/h); CYCLING: 35 m/s (126 km/h).
 * - SWIM and unsupported sports are left untouched (pool swims jump 25m/50m per length).
 * - Records without valid forward timestamps are never falsely clamped.
 * - Long pauses (large dt with plausible delta / dt <= maxSpeed) are preserved.
 * - Excess teleport distance is subtracted as drift from subsequent cumulative
 *   readings so valid post-teleport mileage stays intact and monotonic.
 * - Transient bounce-back teleports absorb rollback into accumulated drift
 *   without freezing subsequent distances.
 * - Strictly idempotent.
 */
export function sanitizeActivityRecordDistances<
  T extends ActivityDistanceRecord,
>(records: readonly T[], sportType?: string | null): T[] {
  const sport = supportedDistanceSport(sportType);
  if (!sport || records.length < 2) return [...records];

  const maxSpeedMps = instantaneousSpeedPolicy(sport).maxSpeedMetersPerSecond;
  const timestamps = records.map((record) => extractTimestampMs(record));
  const rawDistances = records.map((record) =>
    finiteNonNegative(record.distance),
  );

  const nextDistances: Array<number | null> = [...rawDistances];
  const corrected = new Set<number>();

  let prevIdx = -1;
  let prevRawDist = 0;
  let prevCleanDist = 0;
  let prevTimeMs: number | null = null;
  let prevCleanStepSpeed: number | null = null;
  let drift = 0;

  const preferredRecordSpeed = (idx: number): number | null => {
    const rec = records[idx];
    const spd =
      finiteNonNegative(rec.enhancedSpeed) ?? finiteNonNegative(rec.speed);
    return spd != null && spd <= maxSpeedMps ? spd : null;
  };

  const lookaheadRawSpeed = (idx: number): number | null => {
    const t0 = timestamps[idx];
    const d0 = rawDistances[idx];
    if (t0 == null || d0 == null) return null;
    for (let j = idx + 1; j < records.length && j <= idx + 3; j += 1) {
      const tj = timestamps[j];
      const dj = rawDistances[j];
      if (tj == null || dj == null) continue;
      const dt = (tj - t0) / 1_000;
      const dd = dj - d0;
      if (dt > 0 && dd >= 0 && dd / dt <= maxSpeedMps) {
        return dd / dt;
      }
      return null;
    }
    return null;
  };

  const estimateStepSpeed = (leftIdx: number, rightIdx: number): number => {
    const candidates: number[] = [];
    const leftSpeed = preferredRecordSpeed(leftIdx);
    const rightSpeed = preferredRecordSpeed(rightIdx);
    if (leftSpeed != null) candidates.push(leftSpeed);
    if (rightSpeed != null) candidates.push(rightSpeed);
    if (candidates.length === 0) {
      if (prevCleanStepSpeed != null) candidates.push(prevCleanStepSpeed);
      const nextSpeed = lookaheadRawSpeed(rightIdx);
      if (nextSpeed != null) candidates.push(nextSpeed);
    }
    if (candidates.length === 0) return 0;
    const avg =
      candidates.reduce((sum, value) => sum + value, 0) / candidates.length;
    return Math.min(maxSpeedMps, Math.max(0, avg));
  };

  for (let i = 0; i < records.length; i += 1) {
    const rawDist = rawDistances[i];
    const tMs = timestamps[i];
    if (rawDist == null) continue;

    if (prevIdx === -1) {
      prevIdx = i;
      prevRawDist = rawDist;
      prevCleanDist = rawDist;
      prevTimeMs = tMs;
      continue;
    }

    // Leave backward-timestamp backfill rows untouched so downstream chronological
    // detectors (e.g. normalizePeakPaceSeries) still recognize the reversal.
    if (prevTimeMs != null && tMs != null && tMs < prevTimeMs) {
      continue;
    }

    if (rawDist < prevRawDist && drift > 0) {
      // Only absorb teleport-scale rollbacks into accumulated drift (e.g. a
      // transient GPS bounce-back), leaving small GPS dips intact.
      const rollback = prevRawDist - rawDist;
      const rollbackDtSec =
        prevTimeMs != null && tMs != null
          ? Math.max((tMs - prevTimeMs) / 1_000, 1)
          : 1;
      if (rollback > maxSpeedMps * rollbackDtSec + DISTANCE_EPSILON_METERS) {
        drift = Math.max(0, drift - rollback);
      }
    }

    const candidate = rawDist - drift;

    if (candidate < prevCleanDist - DISTANCE_EPSILON_METERS) {
      // Enforce monotonicity on negative dips without increasing drift.
      const clamped = prevCleanDist;
      if (Math.abs(clamped - rawDist) > DISTANCE_EPSILON_METERS) {
        nextDistances[i] = clamped;
        corrected.add(i);
      }
      prevIdx = i;
      prevRawDist = rawDist;
      prevTimeMs = tMs;
      continue;
    }

    const delta = Math.max(0, candidate - prevCleanDist);
    let cleanDist = candidate;

    if (prevTimeMs != null && tMs != null) {
      const dtSec = (tMs - prevTimeMs) / 1_000;
      const effectiveDt = Math.max(dtSec, 1);
      const maxAllowedDelta = maxSpeedMps * effectiveDt;

      if (delta > maxAllowedDelta + DISTANCE_EPSILON_METERS) {
        // When a teleport occurs across a long pause (> 10s), do not synthesize
        // running/cycling mileage over the entire pause duration; for active
        // sampling gaps, cap interpolated step duration to <= 2s.
        const clampedDtSec =
          dtSec > 0 && dtSec <= DISTANCE_TELEPORT_PAUSE_GAP_SECONDS
            ? Math.min(dtSec, DISTANCE_TELEPORT_MAX_INTERPOLATION_SECONDS)
            : 0;
        const clampedDelta =
          clampedDtSec > 0
            ? Math.min(
                maxSpeedMps * clampedDtSec,
                estimateStepSpeed(prevIdx, i) * clampedDtSec,
              )
            : 0;
        cleanDist = prevCleanDist + clampedDelta;
        drift += delta - clampedDelta;
      } else if (dtSec > 0) {
        prevCleanStepSpeed = Math.min(maxSpeedMps, delta / dtSec);
      }
    }

    if (Math.abs(cleanDist - rawDist) > DISTANCE_EPSILON_METERS) {
      nextDistances[i] = Math.round(cleanDist * 1e6) / 1e6;
      corrected.add(i);
    }

    prevIdx = i;
    prevRawDist = rawDist;
    prevCleanDist = nextDistances[i] ?? cleanDist;
    prevTimeMs = tMs;
  }

  if (corrected.size === 0) return [...records];

  return records.map((record, index) => {
    if (!corrected.has(index)) return record;
    return {
      ...record,
      distance: nextDistances[index] ?? undefined,
    } as T;
  });
}

/**
 * Normalizes a single recorded cadence sample into canonical sport units:
 * - Rejects non-finite, negative, or out-of-range (> 250, e.g. FIT sentinel 255).
 * - WALKING / HIKING: never doubled (already steps/min or non-running cadence).
 * - RUN (non-walking/hiking): converts single-foot strides/min in [65, 125) to
 *   total steps/min (x2), producing [130, 250) so:
 *   1. Output never exceeds MAX_PLAUSIBLE_CADENCE_VALUE (250) and never overflows
 *      on 126..129.
 *   2. Output is >= 130 so the client detail normalizer (< 130 ? * 2 : v) never
 *      double-multiplies normalized running cadence.
 *   3. Strictly idempotent over all values in [0, 300]:
 *      normalize(normalize(v)) === normalize(v).
 * - CYCLING / other sports: preserves revolutions/strokes per minute in [0, 250].
 */
export function normalizeRecordedCadenceSample(
  value: unknown,
  sportType?: string | null,
  sportDefinitionCode?: string | null,
): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  if (value > MAX_PLAUSIBLE_CADENCE_VALUE) return null;
  if (value === 0) return 0;
  if (
    sportType === 'RUN' &&
    !isWalkingOrHikingSportCode(sportDefinitionCode) &&
    value >= SINGLE_FOOT_RUN_CADENCE_MIN &&
    value < SINGLE_FOOT_RUN_CADENCE_MAX_EXCLUSIVE
  ) {
    return value * 2;
  }
  return value;
}

/**
 * Normalizes summary-level avg/max cadence (positive values only).
 */
export function normalizeSummaryCadence(
  value: unknown,
  sportType?: string | null,
  sportDefinitionCode?: string | null,
): number | null {
  const normalized = normalizeRecordedCadenceSample(
    value,
    sportType,
    sportDefinitionCode,
  );
  if (normalized == null || normalized <= 0) return null;
  return Math.round(normalized * 100) / 100;
}

/**
 * Unified idempotent signal sanitizer for canonical records (used by
 * RecordsBootstrapTask to sanitize legacy uncleaned Parquet series once at load).
 */
export function sanitizeCanonicalActivityRecords<
  T extends ActivitySignalRecord,
>(records: readonly T[], sportType?: string | null): T[] {
  if (records.length === 0) return [];
  let current = sanitizeActivityRecordDistances(records, sportType);
  current = sanitizeHeartRateSeries(current);
  current = sanitizeActivityRecordPowers(current);
  return current;
}

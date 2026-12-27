export type TimedValueSample = { tMs: number; value: number | null };

/** FIT channels can update independently: an absent HR field is not a new HR sample. */
export function observedHeartRateSamples(
  records: ReadonlyArray<{ tMs: number; heartRate?: number | null }>,
): TimedValueSample[] {
  return records
    .filter((record) => record.heartRate != null)
    .map((record) => ({
      tMs: record.tMs,
      // Keep explicit invalid readings as barriers; never hold a value across them.
      value:
        Number.isFinite(record.heartRate) &&
        record.heartRate! >= 30 &&
        record.heartRate! <= 240
          ? record.heartRate!
          : null,
    }));
}

export function observedSampleSeconds(
  samples: readonly TimedValueSample[],
): number {
  const gaps = samples
    .slice(1)
    .map((sample, index) => (sample.tMs - samples[index].tMs) / 1000)
    .filter((gap) => gap > 0 && gap <= DEFAULT_MAX_OBSERVATION_GAP_SECONDS)
    .sort((left, right) => left - right);
  return gaps[Math.floor(gaps.length / 2)] ?? 1;
}

export const DEFAULT_MAX_OBSERVATION_GAP_SECONDS = 10;
/**
 * Adjacent timestamps separated by more than 24 hours are treated as distinct
 * time segments so isolated epoch-0 or cold-start GPS outliers cannot stretch
 * an activity timeline across months or years.
 */
export const MAX_RESAMPLE_SEGMENT_GAP_SECONDS = 86_400;
/**
 * Hard ceiling on 1 Hz dense timeline expansion (7 days = 604,800 seconds,
 * ~4.8 MB). Supports multi-day ultra-endurance events while guaranteeing the
 * resampler never approaches V8's 32M DICTIONARY_ELEMENTS heap cliff.
 */
export const MAX_RESAMPLE_DURATION_SECONDS = 7 * 86_400;
export const STANDARD_PEAK_DURATIONS: Record<string, number> = {
  '1s': 1,
  '5s': 5,
  '10s': 10,
  '20s': 20,
  '30s': 30,
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '10m': 600,
  '20m': 1200,
  '30m': 1800,
  '60m': 3600,
  '2h': 7200,
  '3h': 10800,
  '6h': 21600,
};

export type ObservedTimeline = {
  values: Array<number | null>;
  durationSec: number;
  coveredSeconds: number;
};

export type BestObservedWindow = {
  value: number;
  startMs: number;
  endMs: number;
  durationSec: number;
  coveredSeconds: number;
  coverageRatio: number;
};

function isFiniteSampleValue(sample: TimedValueSample): boolean {
  return sample.value != null && Number.isFinite(sample.value);
}

/**
 * Splits sorted samples at multi-day timestamp discontinuities, selects the
 * dominant contiguous segment, and bounds its span to MAX_RESAMPLE_DURATION_SECONDS.
 */
function selectPrimaryObservedSegment(
  ordered: readonly TimedValueSample[],
): TimedValueSample[] {
  if (ordered.length < 2) return [];

  const maxGapMs = MAX_RESAMPLE_SEGMENT_GAP_SECONDS * 1000;
  let bestStart = 0;
  let bestEnd = 0;
  let bestValidCount = -1;
  let bestLength = 0;

  let segmentStart = 0;
  const considerSegment = (start: number, end: number) => {
    const length = end - start;
    if (length < 2) return;
    let validCount = 0;
    for (let i = start; i < end; i++) {
      if (isFiniteSampleValue(ordered[i])) validCount++;
    }
    if (
      validCount > bestValidCount ||
      (validCount === bestValidCount && length > bestLength) ||
      (validCount === bestValidCount && length === bestLength && end > bestEnd)
    ) {
      bestStart = start;
      bestEnd = end;
      bestValidCount = validCount;
      bestLength = length;
    }
  };

  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i].tMs - ordered[i - 1].tMs > maxGapMs) {
      considerSegment(segmentStart, i);
      segmentStart = i;
    }
  }
  considerSegment(segmentStart, ordered.length);

  if (bestLength < 2) return [];

  const maxSpanMs = MAX_RESAMPLE_DURATION_SECONDS * 1000;
  if (ordered[bestEnd - 1].tMs - ordered[bestStart].tMs <= maxSpanMs) {
    return ordered.slice(bestStart, bestEnd);
  }

  // Segment is continuous (no gap > 24h) yet spans longer than the hard 7-day
  // ceiling: pick the densest <= 7-day window via O(n) two-pointer scan.
  let windowLeft = bestStart;
  let windowValidCount = 0;
  let cappedStart = bestStart;
  let cappedEnd = bestStart;
  let cappedValidCount = -1;
  let cappedLength = 0;

  for (let windowRight = bestStart; windowRight < bestEnd; windowRight++) {
    if (isFiniteSampleValue(ordered[windowRight])) windowValidCount++;
    while (
      windowLeft < windowRight &&
      ordered[windowRight].tMs - ordered[windowLeft].tMs > maxSpanMs
    ) {
      if (isFiniteSampleValue(ordered[windowLeft])) windowValidCount--;
      windowLeft++;
    }
    const windowLength = windowRight - windowLeft + 1;
    if (
      windowLength >= 2 &&
      (windowValidCount > cappedValidCount ||
        (windowValidCount === cappedValidCount && windowLength > cappedLength))
    ) {
      cappedStart = windowLeft;
      cappedEnd = windowRight + 1;
      cappedValidCount = windowValidCount;
      cappedLength = windowLength;
    }
  }

  return cappedLength >= 2 ? ordered.slice(cappedStart, cappedEnd) : [];
}

function orderUniqueFiniteSamples(
  samples: readonly TimedValueSample[],
): TimedValueSample[] {
  return [...samples]
    .filter((sample) => Number.isFinite(sample.tMs))
    .sort((a, b) => a.tMs - b.tMs)
    .filter(
      (sample, index, rows) => index === 0 || sample.tMs > rows[index - 1].tMs,
    );
}

/**
 * Returns the start timestamp (ms) of the primary contiguous recording segment
 * without spread-argument stack risk on large series.
 */
export function primaryTimelineStartMs(
  records: ReadonlyArray<{ tMs: number }>,
): number | null {
  const ordered = orderUniqueFiniteSamples(
    records.map((record) => ({ tMs: record.tMs, value: 1 })),
  );
  if (ordered.length === 0) return null;
  if (ordered.length === 1) return ordered[0].tMs;
  const segment = selectPrimaryObservedSegment(ordered);
  return segment.length > 0 ? segment[0].tMs : ordered[0].tMs;
}

function resampleObservedValuesWithOrigin(
  samples: TimedValueSample[],
  maxGapSeconds = DEFAULT_MAX_OBSERVATION_GAP_SECONDS,
): { startMs: number | null; timeline: ObservedTimeline } {
  const ordered = orderUniqueFiniteSamples(samples);
  const primary = selectPrimaryObservedSegment(ordered);
  if (primary.length < 2) {
    return {
      startMs: null,
      timeline: { values: [], durationSec: 0, coveredSeconds: 0 },
    };
  }

  const startMs = primary[0].tMs;
  const rawDurationSec = Math.floor(
    (primary[primary.length - 1].tMs - startMs) / 1000,
  );
  const durationSec = Math.min(
    MAX_RESAMPLE_DURATION_SECONDS,
    Math.max(0, rawDurationSec),
  );
  if (durationSec <= 0) {
    return {
      startMs,
      timeline: { values: [], durationSec: 0, coveredSeconds: 0 },
    };
  }

  const values: Array<number | null> = new Array(durationSec).fill(null);
  let sampleIndex = 0;
  let coveredSeconds = 0;
  for (let second = 0; second < durationSec; second++) {
    const atMs = startMs + second * 1000;
    while (
      sampleIndex + 1 < primary.length &&
      primary[sampleIndex + 1].tMs <= atMs
    ) {
      sampleIndex++;
    }
    const current = primary[sampleIndex];
    const next = primary[sampleIndex + 1];
    if (!next) continue;
    const gapSeconds = (next.tMs - current.tMs) / 1000;
    if (
      gapSeconds <= 0 ||
      gapSeconds > maxGapSeconds ||
      current.value == null ||
      !Number.isFinite(current.value)
    ) {
      continue;
    }
    values[second] = current.value;
    coveredSeconds++;
  }

  return {
    startMs,
    timeline: {
      values,
      durationSec,
      coveredSeconds,
    },
  };
}

/**
 * Resample observations to wall-clock seconds without bridging pauses or long
 * recording gaps. The left sample describes the interval until the next
 * sample; zero is a valid observation and null remains unknown.
 *
 * Outliers separated by multi-day timestamp jumps are excluded by selecting
 * the primary contiguous segment, and allocation is hard-capped to
 * MAX_RESAMPLE_DURATION_SECONDS.
 */
export function resampleObservedValues(
  samples: TimedValueSample[],
  maxGapSeconds = DEFAULT_MAX_OBSERVATION_GAP_SECONDS,
): ObservedTimeline {
  return resampleObservedValuesWithOrigin(samples, maxGapSeconds).timeline;
}

export function averageKnownValues(values: Array<number | null>): number {
  let sum = 0;
  let count = 0;
  for (const value of values) {
    if (value == null || !Number.isFinite(value)) continue;
    sum += value;
    count++;
  }
  return count > 0 ? sum / count : 0;
}

/** Fourth-power normalized value using only complete observed windows. */
export function computeNormalizedRollingValue(
  values: Array<number | null>,
  windowSeconds = 30,
): { value: number; completeWindows: number } {
  const window = Math.max(1, Math.round(windowSeconds));
  if (values.length < window) return { value: 0, completeWindows: 0 };

  let sum = 0;
  let missing = 0;
  let fourthPowerSum = 0;
  let completeWindows = 0;
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (value == null || !Number.isFinite(value)) missing++;
    else sum += value;
    if (index >= window) {
      const removed = values[index - window];
      if (removed == null || !Number.isFinite(removed)) missing--;
      else sum -= removed;
    }
    if (index >= window - 1 && missing === 0) {
      fourthPowerSum += Math.pow(sum / window, 4);
      completeWindows++;
    }
  }
  return {
    value:
      completeWindows > 0
        ? Math.pow(fourthPowerSum / completeWindows, 0.25)
        : 0,
    completeWindows,
  };
}

/**
 * Finds maximum time-window averages on the same observed timeline contract.
 * A candidate is accepted only when every second in the requested window is
 * known, so pauses and recording gaps can never inflate a peak.
 */
export function computeMaxMeanObservedWindows(
  samples: TimedValueSample[],
  durations: Record<string, number>,
  maxGapSeconds = DEFAULT_MAX_OBSERVATION_GAP_SECONDS,
): Record<string, BestObservedWindow | undefined> {
  const { startMs, timeline } = resampleObservedValuesWithOrigin(
    samples,
    maxGapSeconds,
  );
  const result: Record<string, BestObservedWindow | undefined> = {};
  if (startMs == null) return result;

  for (const [key, requestedDuration] of Object.entries(durations)) {
    const durationSec = Math.max(1, Math.round(requestedDuration));
    if (timeline.values.length < durationSec) {
      result[key] = undefined;
      continue;
    }
    let sum = 0;
    let missing = 0;
    let bestValue = -Infinity;
    let bestStart = -1;
    for (let index = 0; index < timeline.values.length; index++) {
      const value = timeline.values[index];
      if (value == null || !Number.isFinite(value)) missing++;
      else sum += value;
      if (index >= durationSec) {
        const removed = timeline.values[index - durationSec];
        if (removed == null || !Number.isFinite(removed)) missing--;
        else sum -= removed;
      }
      if (index >= durationSec - 1 && missing === 0) {
        const average = sum / durationSec;
        if (average > bestValue) {
          bestValue = average;
          bestStart = index - durationSec + 1;
        }
      }
    }
    result[key] =
      bestStart >= 0
        ? {
            value: bestValue,
            startMs: startMs + bestStart * 1000,
            endMs: startMs + (bestStart + durationSec) * 1000,
            durationSec,
            coveredSeconds: durationSec,
            coverageRatio: 1,
          }
        : undefined;
  }
  return result;
}

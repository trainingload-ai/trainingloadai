export type ThresholdRecord = {
  seconds: number;
  heartRate?: number;
  power?: number;
  distance?: number;
};

export type ThresholdFileMetric = "RACE" | "HEART_RATE" | "POWER" | "PACE";
export type ThresholdFileEstimate = {
  metric: ThresholdFileMetric;
  seconds: number;
  distanceKm?: number;
  average?: number;
  heartRateAverage?: number;
  startSeconds: number;
  endSeconds: number;
  autoScanned?: boolean;
};

/** Average recorded intervals by elapsed time; do not fill sensor dropouts. */
export function thresholdWindowAverage(
  records: ThresholdRecord[],
  key: "heartRate" | "power",
  start: number,
  end: number,
) {
  let covered = 0;
  let total = 0;
  for (let index = 0; index < records.length - 1; index++) {
    const point = records[index];
    const next = records[index + 1];
    const value = point[key];
    const gap = next.seconds - point.seconds;
    if (gap <= 0 || gap > 10 || value == null || !Number.isFinite(value))
      continue;
    if (value < 0 || (key === "heartRate" && value === 0)) continue;
    const duration = Math.max(
      0,
      Math.min(end, next.seconds) - Math.max(start, point.seconds),
    );
    covered += duration;
    total += value * duration;
  }
  if (end <= start || covered < (end - start) * 0.95) return null;
  return total / covered;
}

function distanceAt(records: ThresholdRecord[], seconds: number) {
  for (let index = 0; index < records.length; index++) {
    const point = records[index];
    if (point.seconds === seconds && point.distance != null)
      return point.distance;
    const next = records[index + 1];
    if (!next || point.seconds > seconds || next.seconds < seconds) continue;
    if (
      point.distance == null ||
      next.distance == null ||
      next.seconds - point.seconds > 10
    )
      return null;
    if (next.distance < point.distance) return null;
    return (
      point.distance +
      ((seconds - point.seconds) / (next.seconds - point.seconds)) *
        (next.distance - point.distance)
    );
  }
  return null;
}

export function estimateThresholdWindow(
  records: ThresholdRecord[],
  metric: ThresholdFileMetric,
  start: number,
  end: number,
): ThresholdFileEstimate | null {
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end <= start ||
    end > (records.at(-1)?.seconds ?? 0)
  )
    return null;
  const seconds = end - start;
  if (metric === "HEART_RATE" || metric === "POWER") {
    if (seconds < 1200) return null;
    // Heart-rate estimate uses the final 20 minutes of the selected segment.
    // Power always uses a complete 20-minute window and the existing 0.95 factor.
    const sampleStart = metric === "HEART_RATE" ? end - 1200 : start;
    const sampleEnd = sampleStart + 1200;
    const average = thresholdWindowAverage(
      records,
      metric === "HEART_RATE" ? "heartRate" : "power",
      sampleStart,
      sampleEnd,
    );
    if (average == null || average <= 0) return null;
    const heartRateAverage =
      metric === "POWER"
        ? (thresholdWindowAverage(
            records,
            "heartRate",
            sampleStart,
            sampleEnd,
          ) ?? undefined)
        : undefined;
    return {
      metric,
      seconds: 1200,
      average,
      heartRateAverage,
      startSeconds: sampleStart,
      endSeconds: sampleEnd,
    };
  }
  const first = distanceAt(records, start);
  const last = distanceAt(records, end);
  if (first == null || last == null || last <= first) return null;
  const points = records.filter(
    (point) =>
      point.seconds >= start && point.seconds <= end && point.distance != null,
  );
  if (
    points.some(
      (point, index) =>
        index > 0 && point.distance! < points[index - 1].distance!,
    )
  )
    return null;
  const heartRateAverage =
    thresholdWindowAverage(records, "heartRate", start, end) ?? undefined;
  return {
    metric,
    seconds,
    distanceKm: (last - first) / 1000,
    heartRateAverage,
    startSeconds: start,
    endSeconds: end,
  };
}

/**
 * Scan cumulative time-weighted channel values in O(N) to locate the highest
 * average sustained window of length `windowSeconds` with >= 95% coverage.
 */
function findPeakMetricWindow(
  records: ThresholdRecord[],
  key: "heartRate" | "power",
  windowSeconds: number,
): { start: number; end: number; average: number } | null {
  if (records.length < 2) return null;
  const totalDuration = records.at(-1)!.seconds;
  if (totalDuration < windowSeconds) return null;

  const n = records.length;
  const cumCovered = new Float64Array(n);
  const cumWeighted = new Float64Array(n);

  for (let i = 0; i < n - 1; i++) {
    const point = records[i];
    const next = records[i + 1];
    const gap = next.seconds - point.seconds;
    const value = point[key];
    let addCovered = 0;
    let addWeighted = 0;
    if (
      gap > 0 &&
      gap <= 10 &&
      value != null &&
      Number.isFinite(value) &&
      value >= 0 &&
      !(key === "heartRate" && value === 0)
    ) {
      addCovered = gap;
      addWeighted = value * gap;
    }
    cumCovered[i + 1] = cumCovered[i] + addCovered;
    cumWeighted[i + 1] = cumWeighted[i] + addWeighted;
  }

  let best: { start: number; end: number; average: number } | null = null;
  let right = 0;
  for (let left = 0; left < n - 1; left++) {
    const startSec = records[left].seconds;
    const endSec = startSec + windowSeconds;
    if (endSec > totalDuration) break;

    while (right < n - 1 && records[right + 1].seconds <= endSec) {
      right++;
    }
    // Partial contribution from the straddling interval [right, right+1]
    let covered = cumCovered[right] - cumCovered[left];
    let weighted = cumWeighted[right] - cumWeighted[left];
    if (right < n - 1 && records[right].seconds < endSec) {
      const point = records[right];
      const next = records[right + 1];
      const gap = next.seconds - point.seconds;
      const value = point[key];
      if (
        gap > 0 &&
        gap <= 10 &&
        value != null &&
        Number.isFinite(value) &&
        value >= 0 &&
        !(key === "heartRate" && value === 0)
      ) {
        const part = Math.max(0, endSec - point.seconds);
        covered += part;
        weighted += value * part;
      }
    }
    if (covered >= windowSeconds * 0.95) {
      const average = weighted / covered;
      if (average > 0 && (!best || average > best.average)) {
        best = { start: startSec, end: endSec, average };
      }
    }
  }
  return best;
}

/**
 * Scan for the fastest continuous distance window of length `windowSeconds`
 * (without negative distance resets).
 */
function findFastestDistanceWindow(
  records: ThresholdRecord[],
  windowSeconds: number,
): { start: number; end: number; distanceKm: number } | null {
  if (records.length < 2) return null;
  const totalDuration = records.at(-1)!.seconds;
  if (totalDuration < windowSeconds) return null;

  // Step candidates every 15s (plus exact boundaries) for fast O(N) scanning.
  const step = Math.max(5, Math.min(15, Math.floor(windowSeconds / 60)));
  let best: { start: number; end: number; distanceKm: number } | null = null;
  const candidates: number[] = [];
  for (let s = 0; s <= totalDuration - windowSeconds; s += step) {
    candidates.push(s);
  }
  const tailStart = Math.max(0, totalDuration - windowSeconds);
  if (candidates.at(-1) !== tailStart) candidates.push(tailStart);

  for (const start of candidates) {
    const end = start + windowSeconds;
    const estimate = estimateThresholdWindow(records, "PACE", start, end);
    if (
      estimate?.distanceKm != null &&
      estimate.distanceKm > 0 &&
      (!best || estimate.distanceKm > best.distanceKm)
    ) {
      best = { start, end, distanceKm: estimate.distanceKm };
    }
  }
  return best;
}

/**
 * Automatically scan an uploaded activity for the best 20–60 min threshold
 * effort so LT1/LT2/LTHR appear immediately on file drop without extra clicks.
 */
export function scanBestThresholdEffort(
  records: ThresholdRecord[],
  metric: ThresholdFileMetric,
): ThresholdFileEstimate | null {
  if (records.length < 2) return null;
  const totalDuration = records.at(-1)!.seconds;
  if (!Number.isFinite(totalDuration) || totalDuration <= 0) return null;

  if (metric === "HEART_RATE") {
    const peak = findPeakMetricWindow(records, "heartRate", 1200);
    if (!peak) return null;
    const distanceEst = estimateThresholdWindow(
      records,
      "PACE",
      peak.start,
      peak.end,
    );
    return {
      metric: "HEART_RATE",
      seconds: 1200,
      average: peak.average,
      heartRateAverage: peak.average,
      distanceKm: distanceEst?.distanceKm,
      startSeconds: peak.start,
      endSeconds: peak.end,
      autoScanned: true,
    };
  }

  if (metric === "POWER") {
    const peak = findPeakMetricWindow(records, "power", 1200);
    if (!peak) return null;
    const heartRateAverage =
      thresholdWindowAverage(records, "heartRate", peak.start, peak.end) ??
      undefined;
    return {
      metric: "POWER",
      seconds: 1200,
      average: peak.average,
      heartRateAverage,
      startSeconds: peak.start,
      endSeconds: peak.end,
      autoScanned: true,
    };
  }

  if (metric === "RACE") {
    // For a race effort up to 60 min, prefer the full continuous race distance
    // so VDOT conversion reflects the real race distance. For longer files,
    // scan the fastest 60-min or 20-min segment.
    if (totalDuration <= 3600) {
      const full = estimateThresholdWindow(records, "RACE", 0, totalDuration);
      if (full) return { ...full, autoScanned: true };
    }
    const windowSec = totalDuration >= 3600 ? 3600 : Math.min(totalDuration, 1200);
    const fastest =
      windowSec >= 1200 ? findFastestDistanceWindow(records, windowSec) : null;
    if (fastest) {
      const hrAvg =
        thresholdWindowAverage(
          records,
          "heartRate",
          fastest.start,
          fastest.end,
        ) ?? undefined;
      return {
        metric: "RACE",
        seconds: fastest.end - fastest.start,
        distanceKm: fastest.distanceKm,
        heartRateAverage: hrAvg,
        startSeconds: fastest.start,
        endSeconds: fastest.end,
        autoScanned: true,
      };
    }
    const fallback = estimateThresholdWindow(records, "RACE", 0, totalDuration);
    return fallback ? { ...fallback, autoScanned: true } : null;
  }

  // PACE mode: scan best 20-min threshold segment when >= 20 min, else full file.
  if (totalDuration >= 1200) {
    const fastest = findFastestDistanceWindow(records, 1200);
    if (fastest) {
      const hrAvg =
        thresholdWindowAverage(
          records,
          "heartRate",
          fastest.start,
          fastest.end,
        ) ?? undefined;
      return {
        metric: "PACE",
        seconds: fastest.end - fastest.start,
        distanceKm: fastest.distanceKm,
        heartRateAverage: hrAvg,
        startSeconds: fastest.start,
        endSeconds: fastest.end,
        autoScanned: true,
      };
    }
  }
  const fallback = estimateThresholdWindow(records, "PACE", 0, totalDuration);
  return fallback ? { ...fallback, autoScanned: true } : null;
}

/** Colon-formatted duration; mm:ss can exceed 59 minutes. */
export function parseThresholdDuration(value: string) {
  const parts = value.trim().split(":");
  if (
    parts.length < 2 ||
    parts.length > 3 ||
    parts.some((part) => !/^\d+$/.test(part))
  )
    return null;
  const values = parts.map(Number);
  const seconds = values.at(-1)!;
  const minutes = values.at(-2)!;
  if (seconds >= 60 || (parts.length === 3 && minutes >= 60)) return null;
  const total =
    (parts.length === 3 ? values[0] * 3600 : 0) + minutes * 60 + seconds;
  return Number.isFinite(total) && total > 0 ? total : null;
}

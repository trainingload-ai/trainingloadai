import { ESTIMATED_LTHR_MAX_HR_RATIO } from "./lthr";
import { thresholdSpeedFromVdot } from "./vdot";

// Bounds and averages come from ActivityZone, before rounding or display conversion.
// Pace is stored as seconds per metre. Its thresholds are speeds in metres per second.
export type IntensityMetric = "HEART_RATE" | "POWER" | "PACE";

export const MIN_ZONE_INTENSITY_COVERAGE = 0.9;

type Thresholds = {
  sport: string;
  metric: IntensityMetric;
  method: string;
  lower: number;
  upper: number;
};

export type ZoneIntensity = {
  low: number;
  mid: number;
  high: number;
  // Unclassifiable seconds retained only when classified coverage meets the minimum.
  unclassified?: number;
  // A period can span sports, settings and changes to the athlete's thresholds.
  basis: Thresholds | null;
};

type Metrics = Partial<
  Record<
    | "AET_HR"
    | "LTHR"
    | "MAX_HR"
    | "RESTING_HR"
    | "AET_PACE"
    | "TP"
    | "CS"
    | "VO2_MAX"
    | "FTP"
    | "CP",
    number
  >
>;

export function intensityThresholds(
  metric: IntensityMetric,
  sport: string,
  values: Metrics,
): Thresholds | null {
  function cut(method: string, lower: number, upper: number) {
    return lower > 0 && lower < upper && Number.isFinite(upper)
      ? { metric, sport, method, lower, upper }
      : null;
  }

  // Prefer two personal boundaries. The single-anchor fallbacks are product
  // estimates using the aerobic ranges of our sport models, not measured LT1.
  if (metric === "HEART_RATE") {
    const { AET_HR, LTHR, MAX_HR, RESTING_HR } = values;
    const rest = RESTING_HR ?? 0;
    if (rest < 0 || (AET_HR && AET_HR <= rest)) return null;
    if (LTHR) {
      if (LTHR <= rest || (MAX_HR && LTHR >= MAX_HR)) return null;
      return cut(
        AET_HR ? "AeT / LTHR" : "LTHR",
        AET_HR ?? Math.round(LTHR * 0.9),
        LTHR,
      );
    }
    if (!MAX_HR || MAX_HR <= rest) return null;
    if (rest > 0) {
      const at = (ratio: number) => Math.round(rest + (MAX_HR - rest) * ratio);
      return cut(
        (AET_HR ? "AeT / " : "") + "HRR",
        AET_HR ?? at(0.7),
        at(0.8),
      );
    }
    const upper = Math.round(MAX_HR * ESTIMATED_LTHR_MAX_HR_RATIO);
    return cut(
      (AET_HR ? "AeT / " : "") + "MHR",
      AET_HR ?? Math.round(upper * 0.9),
      upper,
    );
  }

  if (metric === "POWER" && (sport === "CYCLING" || sport === "RUN")) {
    const anchor = values.FTP ?? values.CP;
    if (!anchor) return null;
    // Keep the sport proxy independent of today's display zone model.
    const ratio = sport === "CYCLING" ? 0.76 : 0.89;
    return cut(values.FTP ? "FTP" : "CP", Math.round(anchor * ratio), anchor);
  }

  if (metric === "PACE" && (sport === "RUN" || sport === "SWIM")) {
    const swim = sport === "SWIM";
    let anchor: number | undefined | null;
    let method: string;
    if (swim) {
      if (values.CS) {
        anchor = values.CS;
        method = "CSS";
      } else {
        anchor = values.TP;
        method = "TP";
      }
    } else if (values.TP) {
      anchor = values.TP;
      method = "TP";
    } else if (values.CS) {
      anchor = values.CS;
      method = "CS";
    } else if (values.VO2_MAX) {
      anchor = thresholdSpeedFromVdot(values.VO2_MAX);
      method = "VDOT";
    } else {
      return null;
    }
    if (!anchor || !Number.isFinite(anchor) || anchor <= 0) return null;
    const rawAerobic =
      !swim && values.AET_PACE && values.AET_PACE > 0
        ? 1000 / values.AET_PACE
        : null;
    const aerobic = rawAerobic != null && rawAerobic < anchor ? rawAerobic : null;
    return cut(
      aerobic ? "AeT / " + method : method,
      aerobic ?? anchor * 0.87,
      anchor,
    );
  }
  return null;
}

type ZoneSample = {
  min?: number | null;
  max?: number | null;
  avg?: number | null;
  duration?: number | null;
};

function classify(row: ZoneSample, basis: Thresholds) {
  const { lower, upper } = basis;
  const min = row.min ?? 0;
  const max = row.max ?? Infinity;
  if (min < 0 || !(max > min)) return null;
  const pace = basis.metric === "PACE";
  if (pace) {
    if (min > 1 / lower) return "low";
    if (max <= 1 / upper) return "high";
    if (min > 1 / upper && max <= 1 / lower) return "mid";
  } else {
    if (max <= lower) return "low";
    if (min >= upper) return "high";
    if (min >= lower && max <= upper) return "mid";
  }

  // Crossing bins cannot be split exactly from aggregates. Use the recorded
  // mean of this activity's bin, never its midpoint or an assumed time split.
  const avg = row.avg;
  // Persisted GAP means are rounded to two decimals.
  const tolerance = pace ? 0.005 : 0;
  if (
    avg == null ||
    !Number.isFinite(avg) ||
    avg < 0 ||
    (avg === 0 && basis.metric !== "POWER") ||
    avg < min - tolerance ||
    avg > max + tolerance
  )
    return null;
  const value = pace ? 1 / avg : avg;
  // Avoid shifting exact cutoffs down a band when taking a reciprocal.
  const epsilon = pace ? Number.EPSILON * upper * 4 : 0;
  return value + epsilon < lower
    ? "low"
    : value + epsilon >= upper
      ? "high"
      : "mid";
}

export function summarizeZoneIntensity<Row extends ZoneSample>(
  rows: readonly Row[],
  thresholdsFor: (row: Row) => Thresholds | null,
): ZoneIntensity | undefined {
  let result: ZoneIntensity | undefined;
  let unclassified = 0;
  for (const row of rows) {
    const seconds = row.duration ?? 0;
    if (seconds === 0) continue;
    if (!Number.isFinite(seconds) || seconds < 0) return;
    const basis = thresholdsFor(row);
    const band = basis ? classify(row, basis) : null;
    if (!basis || !band) {
      unclassified += seconds;
      continue;
    }
    result ??= { low: 0, mid: 0, high: 0, basis };
    result[band] += seconds;
    const first = result.basis;
    if (
      first &&
      (first.metric !== basis.metric ||
        first.sport !== basis.sport ||
        first.method !== basis.method ||
        first.lower !== basis.lower ||
        first.upper !== basis.upper)
    )
      result.basis = null;
  }
  const classified = result ? result.low + result.mid + result.high : 0;
  const total = classified + unclassified;
  if (
    classified <= 0 ||
    total <= 0 ||
    classified / total < MIN_ZONE_INTENSITY_COVERAGE
  ) {
    return undefined;
  }
  return unclassified > 0 ? { ...result!, unclassified } : result!;
}

function formatBasis(
  { method, metric, sport, lower, upper }: Thresholds,
  imperial: boolean,
) {
  if (metric !== "PACE") {
    return `${method} · ${lower} / ${upper} ${metric === "POWER" ? "W" : "bpm"}`;
  }
  const swim = sport === "SWIM";
  const distance = swim ? (imperial ? 91.44 : 100) : imperial ? 1609.344 : 1000;
  const unit = swim ? (imperial ? "100yd" : "100m") : imperial ? "mi" : "km";
  function pace(speed: number) {
    const seconds = Math.round(distance / speed);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }
  return `${method} · ${pace(lower)} / ${pace(upper)} /${unit}`;
}

export function formatZoneIntensity(
  summary: ZoneIntensity | undefined,
  totalSeconds: number,
  unit: "metric" | "imperial" = "metric",
) {
  if (!summary || !Number.isFinite(totalSeconds) || totalSeconds <= 0)
    return null;
  const { low, mid, high, basis } = summary;
  const unclassified = summary.unclassified ?? 0;
  const classified = low + mid + high;
  if (
    !Number.isFinite(classified) ||
    !Number.isFinite(unclassified) ||
    Math.min(low, mid, high, unclassified) < 0 ||
    classified <= 0
  )
    return null;
  if (
    Math.abs(classified + unclassified - totalSeconds) >
      1e-6 * Math.max(1, totalSeconds) ||
    classified / totalSeconds < MIN_ZONE_INTENSITY_COVERAGE
  )
    return null;

  // Largest-remainder rounding keeps the labels at 100% without distorting the bar.
  const bands = (["low", "mid", "high"] as const).map((level) => {
    const width = (summary[level] * 100) / classified;
    return { level, width, percent: Math.floor(width) };
  });
  const left = 100 - bands.reduce((sum, band) => sum + band.percent, 0);
  const ranked = [...bands].sort(
    (a, b) => b.width - b.percent - (a.width - a.percent),
  );
  for (const band of ranked.slice(0, left)) band.percent++;
  return {
    bands,
    basis: basis ? formatBasis(basis, unit === "imperial") : null,
  };
}

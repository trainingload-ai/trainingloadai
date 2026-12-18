export function formatPaceSecPerKm(
  paceSecPerKm: number | null | undefined,
  fallback = "--",
): string {
  if (
    typeof paceSecPerKm !== "number" ||
    !Number.isFinite(paceSecPerKm) ||
    paceSecPerKm <= 0
  ) {
    return fallback;
  }
  const rounded = Math.round(paceSecPerKm);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}/km`;
}

export function formatDistanceM(
  meters: number | null | undefined,
  lang: string,
  fallback = "--",
): string {
  if (typeof meters !== "number" || !Number.isFinite(meters) || meters < 0) {
    return fallback;
  }
  if (meters >= 1000) {
    return `${new Intl.NumberFormat(lang, {
      minimumFractionDigits: meters < 10_000 ? 2 : 1,
      maximumFractionDigits: meters < 10_000 ? 2 : 1,
    }).format(meters / 1000)} km`;
  }
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(meters)} m`;
}

export function formatElevationM(
  meters: number | null | undefined,
  lang: string,
  fallback = "--",
): string {
  if (typeof meters !== "number" || !Number.isFinite(meters)) {
    return fallback;
  }
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(meters)} m`;
}

export function formatGradePct(
  gradePct: number | null | undefined,
  lang: string,
  fallback = "--",
): string {
  if (typeof gradePct !== "number" || !Number.isFinite(gradePct)) {
    return fallback;
  }
  const sign = gradePct > 0.05 ? "+" : "";
  return `${sign}${new Intl.NumberFormat(lang, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(gradePct)}%`;
}

export function formatHeartRateBpm(
  bpm: number | null | undefined,
  lang: string,
  fallback = "--",
): string {
  if (typeof bpm !== "number" || !Number.isFinite(bpm) || bpm <= 0) {
    return fallback;
  }
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(bpm)} bpm`;
}

export function formatPowerW(
  watts: number | null | undefined,
  lang: string,
  fallback = "--",
): string {
  if (typeof watts !== "number" || !Number.isFinite(watts) || watts <= 0) {
    return fallback;
  }
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(watts)} W`;
}

export function formatScaleBarMeters(meters: number, lang: string): string {
  if (meters >= 1000) {
    return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(meters / 1000)} km`;
  }
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(meters)} m`;
}

export function formatMetricValue(
  mode: "pace" | "heartRate" | "power" | "grade",
  value: number | null | undefined,
  lang: string,
  fallback = "--",
): string {
  switch (mode) {
    case "pace":
      return formatPaceSecPerKm(value, fallback);
    case "heartRate":
      return formatHeartRateBpm(value, lang, fallback);
    case "power":
      return formatPowerW(value, lang, fallback);
    case "grade":
      return formatGradePct(value, lang, fallback);
  }
}

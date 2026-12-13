import dayjs from "dayjs";
export { cn } from "./cn";

export function roundNumber(value: number, precision = 0): number {
  if (!Number.isFinite(value)) return value;
  const decimals = Math.trunc(precision);
  if (decimals === 0) return Math.round(value);
  const shift = (n: number, exp: number) => {
    const [coeff, existingExp = "0"] = String(n).split("e");
    return Number(`${coeff}e${Number(existingExp) + exp}`);
  };
  return shift(Math.round(shift(value, decimals)), -decimals);
}

export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function calcClampedPercent(
  value: number | undefined,
  maxValue: number | undefined,
  options?: { min?: number; max?: number; decimals?: 0 | 1 | 2 },
): number {
  const min = options?.min ?? 0;
  const max = options?.max ?? 100;
  const decimals = options?.decimals ?? 0;

  if (
    value === undefined ||
    maxValue === undefined ||
    !Number.isFinite(value) ||
    !Number.isFinite(maxValue) ||
    maxValue <= 0
  ) {
    return min;
  }

  const raw = (value / maxValue) * 100;
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(raw * factor) / factor;
  return clamp(rounded, min, max);
}

export function calcTsbSignedPercent(
  tsb: number | undefined,
  atl: number | undefined,
) {
  if (
    tsb === undefined ||
    atl === undefined ||
    !Number.isFinite(tsb) ||
    !Number.isFinite(atl) ||
    atl <= 0
  ) {
    return 0;
  }
  return clamp(Math.round((tsb / atl) * 100), -100, 100);
}

export function formatElapsedSeconds(
  value: number | string | undefined | null,
): string {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return "00:00";
  }
  const totalSeconds = Math.round(numeric);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export const formatter = (
  type: string,
  value: string | number | undefined | null,
) => {
  switch (type) {
    case "time":
      return dayjs(value).format("HH:mm:ss");
    case "timeByDay":
      return dayjs(value).format("YYYY-MM-DD");
    // Milliseconds
    case "elTime":
      return formatElapsedSeconds(
        typeof value === "number" ? value / 1000 : Number(value) / 1000,
      );
    // Seconds
    case "elTimeS":
      return formatElapsedSeconds(value);
    case "pace": {
      const seconds = value as number;
      if (
        seconds === undefined ||
        seconds === null ||
        !Number.isFinite(seconds)
      )
        return "";
      const m = Math.floor(seconds / 60);
      const s = Math.round(seconds % 60);
      return `${m}:${s.toString().padStart(2, "0")}`;
    }
    default:
      return `${roundNumber(Number(value) / 1000, 2)} km`;
  }
};

function formatMetricDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  if (minutes > 0) {
    return `${minutes}:${secs.toString().padStart(2, "0")}`;
  }
  return secs.toString();
}

export function formatBySettings(
  value: number,
  metricType:
    | "count"
    | "duration"
    | "speed"
    | "distance"
    | "heartRate"
    | "power"
    | "cadence"
    | "elevation" = "count",
  options?: {
    systemUnit?: "metric" | "imperial";
  },
): string {
  const { systemUnit = "metric" } = options || {};
  const valueNum = Number.isFinite(Number(value)) ? Number(value) : 0;

  switch (metricType) {
    case "count":
      return valueNum.toFixed(0);
    case "duration":
      return formatMetricDuration(valueNum);
    case "speed":
      return systemUnit === "imperial"
        ? `${(valueNum * 2.236936).toFixed(1)} mi/h`
        : `${(valueNum * 3.6).toFixed(1)} km/h`;
    case "distance":
      return systemUnit === "imperial"
        ? `${(valueNum / 1609.34).toFixed(2)} mi`
        : `${(valueNum / 1000).toFixed(2)} km`;
    case "heartRate":
      return `${Math.round(valueNum)} bpm`;
    case "power":
      return `${Math.round(valueNum)} W`;
    case "cadence":
      return `${Math.round(valueNum)} rpm`;
    case "elevation":
      return systemUnit === "imperial"
        ? `${(valueNum * 3.28084).toFixed(0)} ft`
        : `${valueNum.toFixed(0)} m`;
    default:
      return valueNum.toString();
  }
}

export const parsePace = (str: string): number | undefined => {
  if (!str) return undefined;
  // Support mm:ss or mm.ss or just mm (treated as minutes)
  const parts = str.trim().split(/[:.]/);
  if (parts.length === 2) {
    const m = parseInt(parts[0]);
    const s = parseInt(parts[1]);
    if (!isNaN(m) && !isNaN(s)) return m * 60 + s;
  } else if (parts.length === 1) {
    // If just a number, assume it's minutes if < 60, or maybe user typing seconds?
    // Safe bet for pace: usually input as minutes if single number.
    // E.g. "5" -> 5:00/km
    const val = parseFloat(parts[0]);
    if (!isNaN(val)) return Math.round(val * 60);
  }
  return undefined;
};

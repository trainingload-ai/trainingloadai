import type { WorkRestStep, WorkoutStepTarget } from "@/api/workout";
import { formatPaceKmhForSportDisplay } from "@/components/plan/workout-expression-codec";

export type WorkoutTargetSummary = {
  kind: "power" | "heartRate" | "pace" | "speed" | "cadence";
  text: string;
  hasNumeric: boolean;
};
const numeric = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
const number = (value: number) => String(Number(value.toFixed(1)));
const clock = (value: number) =>
  `${Math.floor(Math.round(value) / 60)}:${String(Math.round(value) % 60).padStart(2, "0")}`;

/** Bounds are part of the prescription, including after inverse pace/speed conversion. */
function range(
  low: unknown,
  high: unknown,
  convert = (value: number) => value,
  format = number,
  inverse = false,
) {
  if (numeric(low) && numeric(high)) {
    const values = [convert(low), convert(high)].sort((a, b) => a - b);
    return values[0] === values[1]
      ? format(values[0])
      : `${format(values[0])}–${format(values[1])}`;
  }
  if (numeric(low)) return `${inverse ? "≤" : "≥"}${format(convert(low))}`;
  if (numeric(high)) return `${inverse ? "≥" : "≤"}${format(convert(high))}`;
  return "";
}

/** Display prescribed ranges only; missing targets must not become guessed measurements. */
function targetSummary(
  target: WorkoutStepTarget,
  sport: string,
): WorkoutTargetSummary | null {
  const basis = target.zoneBasis;
  const low = numeric(target.value) ? target.value : basis?.targetLow;
  const high = numeric(target.valueHigh) ? target.valueHigh : basis?.targetHigh;
  const hasNumeric = numeric(low) || numeric(high);
  const zone =
    target.zoneLabel || (target.zoneIndex ? `Z${target.zoneIndex}` : "");
  const unit = String(target.unit ?? basis?.targetUnit ?? "").toLowerCase();
  let kind: WorkoutTargetSummary["kind"];
  let value = range(low, high);
  if (target.kind === "POWER_ZONE" || target.kind === "POWER_CUSTOM") {
    kind = "power";
    value = value
      ? `${value}${unit === "%" || unit === "percent" ? "%" : " W"}`
      : "";
  } else if (
    target.kind === "HEART_RATE_ZONE" ||
    target.kind === "HEART_RATE_CUSTOM"
  ) {
    kind = "heartRate";
    value = value
      ? `${value}${unit === "%" || unit === "percent" ? "%" : " bpm"}`
      : "";
  } else if (target.kind === "SPEED") {
    const pace = sport === "RUN" || sport === "SWIM";
    kind = pace ? "pace" : "speed";
    const pace100 = unit.includes("100m") || unit.includes("100_meter");
    const paceKm =
      unit === "sec/km" ||
      unit === "s/km" ||
      unit.includes("seconds_per_kilometer");
    const speed = ["km/h", "kmh", "kph", "m/s"].includes(unit);
    if (pace100 || paceKm || speed) {
      const toKmh = (n: number) =>
        pace100 ? 360 / n : paceKm ? 3600 / n : unit === "m/s" ? n * 3.6 : n;
      const convert = (n: number) =>
        pace ? (sport === "SWIM" ? 360 : 3600) / toKmh(n) : toKmh(n);
      value = range(
        low,
        high,
        convert,
        pace ? clock : number,
        pace !== (pace100 || paceKm),
      );
      if (value) value += pace ? (sport === "SWIM" ? "/100m" : "/km") : " km/h";
    } else
      value = value
        ? `${value}${unit ? ` ${target.unit ?? basis?.targetUnit}` : ""}`
        : "";
  } else if (target.kind === "CADENCE") {
    kind = "cadence";
    value = value
      ? `${value} ${unit === "spm" ? "spm" : unit === "rpm" ? "rpm" : "/min"}`
      : "";
  } else return null;
  const text = [zone, value].filter(Boolean).join(" · ");
  return text ? { kind, text, hasNumeric } : null;
}

export function workoutStepTargetSummary(
  step: WorkRestStep,
  sport: string,
): WorkoutTargetSummary[] {
  const result = [step.primaryTargetMeta, step.secondaryTarget].flatMap(
    (target) => {
      const row = target ? targetSummary(target, sport) : null;
      return row ? [row] : [];
    },
  );
  const add = (
    kind: WorkoutTargetSummary["kind"],
    value: unknown,
    format: (value: number) => string,
  ) => {
    if (!result.some((row) => row.kind === kind) && numeric(value) && value > 0)
      result.push({ kind, text: format(value), hasNumeric: true });
  };
  add("power", step.powerWatts, (value) => `${number(value)} W`);
  add("power", step.power, (value) => `${number(value * 100)}%`);
  add("heartRate", step.heartRateBpm, (value) => `${number(value)} bpm`);
  add("heartRate", step.heartRatePercent, (value) => `${number(value)}%`);
  add(
    sport === "RUN" || sport === "SWIM" ? "pace" : "speed",
    step.paceKmh,
    (value) =>
      formatPaceKmhForSportDisplay(
        value,
        sport as Parameters<typeof formatPaceKmhForSportDisplay>[1],
      ),
  );
  add("cadence", step.cadence, (value) => `${number(value)} /min`);
  return result;
}

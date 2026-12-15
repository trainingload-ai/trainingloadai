import { kgToLbs, weightToKg, type WeightUnit } from "@/lib/calorie-calculator";
import {
  POOL_METERS,
  SWIM_LIMITS,
  SWIM_MET,
  poolLimits,
  poolSwim,
  swimCalories,
  type Pool,
  type Stroke,
} from "@/lib/swimming-calories";

export type SwimInputs = {
  mode: "time" | "laps";
  stroke: Stroke;
  weight: string;
  unit: WeightUnit;
  minutes: string;
  pool: Pool;
  measure: "lengths" | "distance";
  amount: string;
  originalDistance: string;
  pace: string;
};

export const defaults: SwimInputs = {
  mode: "time",
  stroke: "freestyle_moderate",
  unit: "kg",
  weight: "70",
  minutes: "45",
  pool: "25m",
  measure: "lengths",
  amount: "60",
  originalDistance: "",
  pace: "2:00",
};

type Bounds = readonly [number, number];
const DECIMAL = /^\d+(?:\.\d+)?$/;

function inRange(value: number, [min, max]: Bounds) {
  return value >= min && value <= max;
}

function clamp(value: number, [min, max]: Bounds) {
  return String(Math.min(max, Math.max(min, value)));
}

function paceSeconds(value: string) {
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(value);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  return /^\d{2,3}$/.test(value) ? Number(value) : NaN;
}

export function changeWeight(inputs: SwimInputs, unit: WeightUnit) {
  if (!inputs.weight.trim()) return { unit, weight: "" };
  const kg = weightToKg(Number(inputs.weight), inputs.unit);
  const next = unit === "kg" ? kg : kgToLbs(kg);
  const bounds = SWIM_LIMITS[unit];
  // Preserve exact endpoints even when the displayed conversion is rounded.
  return {
    unit,
    weight: clamp(
      kg <= 30 ? bounds[0] : kg >= 250 ? bounds[1] : Number(next.toFixed(3)),
      bounds,
    ),
  };
}

export function changeMeasure(
  inputs: SwimInputs,
  measure: SwimInputs["measure"],
) {
  const length = inputs.pool === "25yd" ? 25 : POOL_METERS[inputs.pool];
  const value = Number(inputs.amount);
  const lengthBounds = poolLimits(inputs.pool, true);
  if (measure === "lengths") {
    const count = value / length;
    return {
      measure,
      amount: validAmount(count, lengthBounds, true) ? String(count) : "",
      originalDistance: inputs.amount,
    };
  }

  // A partial length has no exact whole-length representation. Keep the
  // swimmer's text until a different, valid length count replaces it.
  const distance = value * length;
  const original = inputs.originalDistance;
  return {
    measure,
    amount:
      validAmount(value, lengthBounds, true) && distance !== Number(original)
        ? String(distance)
        : original,
    originalDistance: "",
  };
}

function validAmount(value: number, bounds: Bounds, whole: boolean) {
  return inRange(value, bounds) && (!whole || Number.isInteger(value));
}

export function evaluateSwim(input: SwimInputs) {
  const { pool, stroke, unit, measure, mode } = input;
  const lengths = measure === "lengths";
  const amount = Number(input.amount);
  const weight = Number(input.weight);
  const minutes = Number(input.minutes);
  const pace = paceSeconds(input.pace);
  const amountBounds = poolLimits(pool, lengths);
  const invalid = {
    weight: !inRange(weight, SWIM_LIMITS[unit]),
    minutes: mode === "time" && !inRange(minutes, SWIM_LIMITS.minutes),
    amount: mode === "laps" && !validAmount(amount, amountBounds, lengths),
    pace: mode === "laps" && !inRange(pace, SWIM_LIMITS.paceSeconds),
  };
  const kg = weightToKg(weight, unit);
  const lap =
    mode === "laps" && !invalid.pace && !invalid.amount
      ? poolSwim(
          stroke,
          kg,
          pool,
          lengths ? { lengths: amount } : { distance: amount },
          pace,
        )
      : null;
  const durationError =
    lap !== null && !inRange(lap.durationMin, SWIM_LIMITS.minutes);
  const result =
    durationError || Object.values(invalid).some(Boolean)
      ? null
      : (lap ?? swimCalories(stroke, kg, minutes));
  return { invalid, durationError, amountBounds, result, lap };
}

export function readSwimInputs(params: URLSearchParams): SwimInputs {
  const pool = params.get("pool");
  const stroke = params.get("stroke");
  const input: SwimInputs = {
    ...defaults,
    mode: params.get("mode") === "laps" ? "laps" : "time",
    pool:
      pool && Object.hasOwn(POOL_METERS, pool) ? (pool as Pool) : defaults.pool,
    stroke:
      stroke && Object.hasOwn(SWIM_MET, stroke)
        ? (stroke as Stroke)
        : defaults.stroke,
    unit: params.get("unit") === "lbs" ? "lbs" : "kg",
    measure: params.has("distance") ? "distance" : "lengths",
  };
  const readNumber = (key: string, fallback: string) => {
    const raw = params.get(key);
    return raw && DECIMAL.test(raw) ? raw : fallback;
  };
  input.weight = readNumber(
    "weight",
    input.unit === "kg"
      ? defaults.weight
      : changeWeight(defaults, "lbs").weight,
  );
  if (input.mode === "laps") {
    input.amount = readNumber(
      input.measure,
      input.measure === "lengths" ? defaults.amount : "1500",
    );
    input.pace = params.get("pace") ?? defaults.pace;
  } else {
    input.minutes = readNumber("minutes", defaults.minutes);
  }
  return evaluateSwim(input).result ? input : defaults;
}

export function swimSearch(input: SwimInputs, current: string) {
  const params = new URLSearchParams(current);
  for (const key of [
    "mode",
    "pool",
    "stroke",
    "unit",
    "weight",
    "minutes",
    "lengths",
    "distance",
    "pace",
  ])
    params.delete(key);
  if (input.mode === "laps") {
    params.set("mode", "laps");
    params.set("pool", input.pool);
    params.set(
      input.measure,
      DECIMAL.test(input.amount) ? input.amount : String(Number(input.amount)),
    );
    params.set("pace", input.pace);
  } else if (input.minutes !== defaults.minutes)
    params.set("minutes", String(Number(input.minutes)));
  if (input.stroke !== defaults.stroke) params.set("stroke", input.stroke);
  if (input.unit !== defaults.unit) params.set("unit", input.unit);
  if (input.unit !== defaults.unit || input.weight !== defaults.weight)
    params.set("weight", String(Number(input.weight)));
  return params.size ? "?" + params.toString() : "";
}

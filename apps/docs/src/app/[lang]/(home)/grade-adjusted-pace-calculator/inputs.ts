import { formatPaceClock, KM_PER_MILE } from "@/lib/running-pace";
import {
  roundSeconds,
  gradeFactors,
  courseEquivalent,
  segmentPace,
} from "@/lib/grade-adjusted-pace";

export type Unit = "km" | "mi";
export type FieldName =
  | "pace"
  | "grade"
  | "rise"
  | "run"
  | "distance"
  | "gain"
  | "time";
type Entry = { text: string; unit: Unit };

function scale(field: FieldName, unit: Unit) {
  if (unit === "km" || field === "time" || field === "grade") return 1;
  if (field === "distance") return KM_PER_MILE;
  if (field === "pace") return 1 / KM_PER_MILE;
  return 0.3048;
}

export function readField(field: FieldName, entry: Entry) {
  const raw = entry.text.trim().replace(/^−/, "-");
  if (field === "time") {
    if (!/^\d{1,3}:[0-5]\d:[0-5]\d$/.test(raw)) return null;
    const [hours, minutes, seconds] = raw.split(":").map(Number);
    return hours * 3600 + minutes * 60 + seconds || null;
  }
  if (field === "pace") {
    if (!/^\d{1,2}:[0-5]\d$/.test(raw)) return null;
    const [minutes, seconds] = raw.split(":").map(Number);
    const pace = (minutes * 60 + seconds) * scale(field, entry.unit);
    return pace >= 150 && pace <= 1200 ? pace : null;
  }

  const text = field === "grade" ? raw.replace(/%$/, "") : raw;
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
  const n = Number(text) * scale(field, entry.unit);
  switch (field) {
    case "grade":
      return Math.abs(n) <= 30 ? n : null;
    case "rise":
      return Math.abs(n) <= 15000 ? n : null;
    case "run":
      return n > 0 && n <= 200000 ? n : null;
    case "distance":
      return n >= 0.5 && n <= 200 ? n : null;
    case "gain":
      return n >= 0 && n <= 15000 ? n : null;
  }
}

// Keep the original edit for validation, calculations and round trips.
export function displayField(field: FieldName, entry: Entry, unit: Unit) {
  if (entry.unit === unit || field === "grade" || field === "time")
    return entry.text;
  const value = readField(field, entry);
  if (value == null) return "";
  const converted = value / scale(field, unit);
  if (field === "pace") return formatPaceClock(roundSeconds(converted));
  return String(Number(converted.toFixed(3)));
}

export const modes = ["hill", "flat", "course"] as const;
export type Mode = (typeof modes)[number];
export type Draft = {
  model: "empirical" | "minetti";
  method: "percent" | "elevation";
  weight: "8" | "10";
  fields: Record<FieldName, Entry>;
};

export function initialDraft(mode: Mode): Draft {
  const metric = (text: string): Entry => ({ text, unit: "km" });
  return {
    model: "empirical",
    method: "percent",
    weight: "8",
    fields: {
      pace: metric(mode === "flat" ? "5:00" : "6:00"),
      grade: metric(mode === "flat" ? "+5" : "+6"),
      rise: metric(mode === "flat" ? "50" : "60"),
      run: metric("1000"),
      distance: metric("21.1"),
      gain: metric("400"),
      time: metric("1:45:00"),
    },
  };
}

function activeFields(mode: Mode, draft: Draft): FieldName[] {
  if (mode === "course") return ["distance", "gain", "time"];
  return draft.method === "percent"
    ? ["pace", "grade"]
    : ["pace", "rise", "run"];
}

export function evaluate(mode: Mode, draft: Draft) {
  const read = (field: FieldName) => readField(field, draft.fields[field]);
  const invalid = activeFields(mode, draft).filter(
    (field) => read(field) == null,
  );
  if (mode === "course") {
    const result = invalid.length
      ? null
      : courseEquivalent(
          read("distance")!,
          read("gain")!,
          read("time")!,
          draft.weight === "8" ? 8 : 10,
        );
    return { result, invalid, steep: false };
  }

  const rise = read("rise");
  const run = read("run");
  const grade =
    draft.method === "percent"
      ? read("grade")
      : rise != null && run != null
        ? (100 * rise) / run
        : null;
  const steep = grade != null && Math.abs(grade) > 30 + 1e-12;
  if (steep) invalid.push("rise", "run");
  if (grade == null || invalid.length) return { result: null, invalid, steep };

  // Equivalent feet inputs can put an exact 30% a few ulps beyond the boundary.
  const factors = gradeFactors(Math.min(30, Math.max(-30, grade)));
  const other: Draft["model"] =
    draft.model === "empirical" ? "minetti" : "empirical";
  const pace = read("pace")!;
  const result = {
    grade,
    other,
    factor: factors[draft.model],
    secondsPerKm: segmentPace(pace, factors[draft.model], mode),
    comparison: segmentPace(pace, factors[other], mode),
  };
  return { result, invalid, steep };
}

export function shareSearch(mode: Mode, unit: Unit, draft: Draft) {
  const params = new URLSearchParams({ mode, unit });
  if (mode === "course") params.set("weight", draft.weight);
  else {
    params.set("model", draft.model);
    params.set("method", draft.method);
  }
  for (const field of activeFields(mode, draft)) {
    const entry = draft.fields[field];
    params.set(field, entry.text.trim());
    if (entry.unit !== unit && field !== "grade" && field !== "time") {
      params.set(field + "Unit", entry.unit);
    }
  }
  return "?" + params.toString();
}

export function readShare(
  search: string,
): { mode: Mode; unit: Unit; draft: Draft } | null {
  const params = new URLSearchParams(search);
  const mode = modes.find((value) => value === params.get("mode"));
  const unit = params.get("unit");
  if (!mode || (unit !== "km" && unit !== "mi")) return null;
  const draft = initialDraft(mode);
  if (params.get("model") === "minetti") draft.model = "minetti";
  if (params.get("method") === "elevation") draft.method = "elevation";
  if (params.get("weight") === "10") draft.weight = "10";
  for (const field of activeFields(mode, draft)) {
    const text = params.get(field);
    const source = params.get(field + "Unit") ?? unit;
    if (!text || text.length > 24 || (source !== "km" && source !== "mi"))
      return null;
    draft.fields[field] = { text, unit: source };
  }
  return evaluate(mode, draft).result ? { mode, unit, draft } : null;
}

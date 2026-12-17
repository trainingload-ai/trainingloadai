import {
  BAND_DISTANCES,
  INTERVALS,
  buildPaceBand,
  bandGoalRange,
  isBandCushion,
  isBandDistance,
  isBandGoal,
} from "@/lib/pace-band";
import { formatClock, KM_PER_MILE } from "@/lib/running-pace";

export type BandSettings = {
  race: keyof typeof BAND_DISTANCES | "custom";
  km: string;
  goal: string;
  title: string;
  interval: keyof typeof INTERVALS;
  split: string;
  cushion: string;
};

export const defaults: BandSettings = {
  race: "marathon",
  km: "42.195",
  goal: "3:30:00",
  title: "",
  interval: "mi",
  split: "-2",
  cushion: "0",
};

export const presets = [
  ["marathon", "2-55"],
  ["marathon", "3-00"],
  ["marathon", "3-30"],
  ["marathon", "3-45"],
  ["marathon", "4-00"],
  ["half-marathon", "1-45"],
  ["half-marathon", "2-00"],
] as const;

export function presetSettings([
  distance,
  time,
]: (typeof presets)[number]): BandSettings {
  const race = distance === "marathon" ? "marathon" : "half";
  return {
    ...defaults,
    race,
    km: String(BAND_DISTANCES[race]),
    goal: time.replace("-", ":") + ":00",
    cushion: distance === "marathon" ? "1" : "0",
  };
}

function seconds(clock: string) {
  const match = /^(?:(\d{1,2}):([0-5]\d)|(\d{1,2})):([0-5]\d)$/.exec(clock);
  return match
    ? Number(match[1] ?? 0) * 3600 +
        Number(match[2] ?? match[3]) * 60 +
        Number(match[4])
    : NaN;
}

export function changeRace(
  settings: BandSettings,
  race: BandSettings["race"],
): BandSettings {
  if (race === "custom") return { ...settings, race };
  const km = BAND_DISTANCES[race];
  const currentGoal = seconds(settings.goal);
  const currentKm = Number(settings.km);
  const pace = isBandGoal(currentGoal, currentKm)
    ? currentGoal / currentKm
    : 300;
  const { min, max } = bandGoalRange(km);
  const projected = Math.round(km * pace);
  return {
    ...settings,
    race,
    km: String(km),
    goal: formatClock(Math.max(min, Math.min(max, projected))),
  };
}

export function evaluateBand(fields: BandSettings) {
  const distanceKm =
    fields.race === "custom" ? Number(fields.km) : BAND_DISTANCES[fields.race];
  const goalSec = seconds(fields.goal);
  const splitPct = Number(fields.split);
  const cushionSec = Number(fields.cushion);
  const errors = {
    km:
      !/^\d{1,3}(?:\.\d{1,6})?$/.test(fields.km) || !isBandDistance(distanceKm),
    goal: !isBandGoal(goalSec, distanceKm),
    title:
      fields.title.length > 24 ||
      /[<>\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069\ufffd]/u.test(
        fields.title,
      ),
    cushion: !/^\d{1,3}$/.test(fields.cushion) || !isBandCushion(cushionSec),
    split: !/^-?\d(?:\.5)?$/.test(fields.split) || Math.abs(splitPct) > 8,
  };
  const band = Object.values(errors).some(Boolean)
    ? null
    : buildPaceBand({
        distanceKm,
        goalSec,
        cushionSec,
        splitPct,
        intervalKm: INTERVALS[fields.interval],
      });
  return { band, errors };
}

export function bandSearch(settings: BandSettings) {
  return new URLSearchParams(settings).toString();
}

const HANDOFF_DISTANCE_ALIASES: Record<string, keyof typeof BAND_DISTANCES> = {
  "5k": "5k",
  "10k": "10k",
  "15k": "15k",
  "10mi": "10mi",
  "10-mile": "10mi",
  "10miles": "10mi",
  half: "half",
  "half-marathon": "half",
  halfmarathon: "half",
  marathon: "marathon",
  full: "marathon",
  "50k": "50k",
};

const HANDOFF_UNIT_ALIASES: Record<string, BandSettings["interval"]> = {
  km: "km",
  "1km": "km",
  "2km": "2km",
  "5km": "both",
  both: "both",
  mi: "mi",
  "1mi": "mi",
  mile: "mi",
  miles: "mi",
};

const HANDOFF_STRATEGY_ALIASES: Record<string, string> = {
  even: "0",
  negative: "-1.5",
  "mild-negative": "-1.5",
  "negative-mild": "-1.5",
  "strong-negative": "-3",
  "negative-strong": "-3",
  positive: "2",
};

function parseHandoffDistance(
  raw: string,
): { race: BandSettings["race"]; km: string } | null {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return null;
  if (Object.hasOwn(HANDOFF_DISTANCE_ALIASES, normalized)) {
    const race = HANDOFF_DISTANCE_ALIASES[normalized];
    return { race, km: String(BAND_DISTANCES[race]) };
  }
  const match = /^(\d{1,3}(?:\.\d{1,6})?)(km|mi)?$/.exec(normalized);
  if (!match) return null;
  const km = match[2] === "mi" ? Number(match[1]) * KM_PER_MILE : Number(match[1]);
  if (!isBandDistance(km)) return null;
  for (const [race, presetKm] of Object.entries(BAND_DISTANCES) as Array<
    [keyof typeof BAND_DISTANCES, number]
  >) {
    if (Math.abs(presetKm - km) < 0.01) {
      return { race, km: String(presetKm) };
    }
  }
  return { race: "custom", km: String(Number(km.toFixed(6))) };
}

function parseHandoffTime(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{1,6}$/.test(trimmed)) {
    const total = Number(trimmed);
    if (total <= 0 || total > 180000) return null;
    return formatClock(total);
  }
  if (/^(?:(\d{1,2}):([0-5]\d)|(\d{1,2})):([0-5]\d)$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function parseHandoffUnit(raw: string): BandSettings["interval"] | null {
  const normalized = raw.trim().toLowerCase();
  if (!Object.hasOwn(HANDOFF_UNIT_ALIASES, normalized)) return null;
  return HANDOFF_UNIT_ALIASES[normalized];
}

function parseHandoffStrategy(raw: string): string | null {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return null;
  if (Object.hasOwn(HANDOFF_STRATEGY_ALIASES, normalized)) {
    return HANDOFF_STRATEGY_ALIASES[normalized];
  }
  if (!/^[+-]?\d(?:\.5)?$/.test(normalized)) return null;
  const value = Number(normalized);
  if (!Number.isFinite(value) || Math.abs(value) > 8) return null;
  return value === 0 ? "0" : String(value);
}

export function parseBandSearch(search: string): BandSettings {
  if (search.length > 1024) return defaults;
  const params = new URLSearchParams(search);
  const fields = { ...defaults };
  for (const key of Object.keys(defaults) as Array<keyof BandSettings>) {
    const values = params.getAll(key);
    if (values.length > 1) return defaults;
    if (values.length === 1) Object.assign(fields, { [key]: values[0] });
  }

  for (const key of ["distance", "time", "unit", "strategy"] as const) {
    if (params.getAll(key).length > 1) return defaults;
  }

  const handoffDistance = params.get("distance");
  const handoffTime = params.get("time");
  const handoffUnit = params.get("unit");
  const handoffStrategy = params.get("strategy");

  let distanceApplied = false;
  if (handoffDistance != null && !params.has("race") && !params.has("km")) {
    const parsed = parseHandoffDistance(handoffDistance);
    if (!parsed) return defaults;
    fields.race = parsed.race;
    fields.km = parsed.km;
    distanceApplied = true;
  }
  if (handoffTime != null && !params.has("goal")) {
    const parsed = parseHandoffTime(handoffTime);
    if (!parsed) return defaults;
    fields.goal = parsed;
  } else if (distanceApplied && !params.has("goal")) {
    const distanceKm = Number(fields.km);
    const { min, max } = bandGoalRange(distanceKm);
    const projected = Math.round(distanceKm * 300);
    fields.goal = formatClock(Math.max(min, Math.min(max, projected)));
  }
  if (handoffUnit != null && !params.has("interval")) {
    const parsed = parseHandoffUnit(handoffUnit);
    if (!parsed) return defaults;
    fields.interval = parsed;
  }
  if (handoffStrategy != null && !params.has("split")) {
    const parsed = parseHandoffStrategy(handoffStrategy);
    if (!parsed) return defaults;
    fields.split = parsed;
  }

  if (!Object.hasOwn(INTERVALS, fields.interval)) return defaults;
  if (fields.race !== "custom") {
    if (!Object.hasOwn(BAND_DISTANCES, fields.race)) return defaults;
    fields.km = String(BAND_DISTANCES[fields.race]);
  }
  return evaluateBand(fields).band ? fields : defaults;
}

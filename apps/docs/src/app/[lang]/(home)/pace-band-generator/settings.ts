import {
  BAND_DISTANCES,
  INTERVALS,
  buildPaceBand,
  bandGoalRange,
  isBandCushion,
  isBandDistance,
  isBandGoal,
} from "@/lib/pace-band";
import { formatClock } from "@/lib/running-pace";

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

export function parseBandSearch(search: string): BandSettings {
  if (search.length > 1024) return defaults;
  const params = new URLSearchParams(search);
  const fields = { ...defaults };
  for (const key of Object.keys(defaults) as Array<keyof BandSettings>) {
    const values = params.getAll(key);
    if (values.length > 1) return defaults;
    if (values.length === 1) Object.assign(fields, { [key]: values[0] });
  }
  if (!Object.hasOwn(INTERVALS, fields.interval)) return defaults;
  if (fields.race !== "custom") {
    if (!Object.hasOwn(BAND_DISTANCES, fields.race)) return defaults;
    fields.km = String(BAND_DISTANCES[fields.race]);
  }
  return evaluateBand(fields).band ? fields : defaults;
}

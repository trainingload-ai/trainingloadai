export type ActivityTitleInput = {
  title?: string | null;
  activityName?: string | null;
  sportType?: string | null;
  startTime?: string | Date | null;
  timezone?: string | null;
};

export type ActivityTitleTranslationKey =
  | "untitled"
  | "periods.morning"
  | "periods.noon"
  | "periods.afternoon"
  | "periods.evening"
  | "periods.night"
  | `sports.${ActivitySport}`
  | `demo.base.${DemoActivityBase}`
  | `demo.detail.${DemoActivityDetail}`
  | `demo.note.${DemoWorkoutNote}`;

export type ActivityTitleTranslator = (
  key: ActivityTitleTranslationKey,
  values?: Record<string, string | number>,
) => string;

type ActivityPeriod = "morning" | "noon" | "afternoon" | "evening" | "night";

type ActivitySport =
  | "run"
  | "ride"
  | "swim"
  | "workout"
  | "walk"
  | "hike"
  | "strength"
  | "trailRun"
  | "treadmillRun"
  | "virtualRide"
  | "indoorCycling"
  | "gravelRide"
  | "mountainBikeRide"
  | "poolSwim"
  | "openWaterSwim"
  | "yoga"
  | "stretchingMobility"
  | "taiChi"
  | "other";

type DemoActivityBase =
  | "recoveryWalk"
  | "recoveryRun"
  | "poolSwim"
  | "easyRun"
  | "longEasyRun"
  | "baseRun"
  | "thresholdRun"
  | "longRun"
  | "unplannedEasyRun"
  | "tempoRun"
  | "progressiveLongRun"
  | "treadmillRun"
  | "treadmillTempo"
  | "peakLongRun"
  | "fatigueRecoveryWalk"
  | "taperRun"
  | "goalRace10K";

type DemoActivityDetail =
  | "minutes"
  | "kilometers"
  | "meters"
  | "shortened"
  | "moved"
  | "skipped";

type DemoWorkoutNote = "skippedRecovery" | "postponedDay" | "shortened";

const DEMO_ACTIVITY_BASES: Record<string, DemoActivityBase> = {
  "Recovery Walk": "recoveryWalk",
  "Recovery Run": "recoveryRun",
  "Pool Swim": "poolSwim",
  "Easy Run": "easyRun",
  "Long Easy Run": "longEasyRun",
  "Base Run": "baseRun",
  "Threshold Run": "thresholdRun",
  "Long Run": "longRun",
  "Unplanned Easy Run": "unplannedEasyRun",
  "Tempo Run": "tempoRun",
  "Progressive Long Run": "progressiveLongRun",
  "Treadmill Run": "treadmillRun",
  "Treadmill Tempo": "treadmillTempo",
  "Peak Long Run": "peakLongRun",
  "Fatigue Recovery Walk": "fatigueRecoveryWalk",
  "Taper Run": "taperRun",
  "10K Goal Race": "goalRace10K",
};

const DEMO_WORKOUT_NOTES: Record<string, DemoWorkoutNote> = {
  "Demo scenario: skipped because recovery indicators were poor.":
    "skippedRecovery",
  "Demo scenario: postponed by one day.": "postponedDay",
  "Demo scenario: athlete shortened the prescribed session.": "shortened",
};

const PERIOD_PREFIX_PATTERN =
  /^(morning|noon|lunch|afternoon|evening|night)\s+(.+)$/i;

// Exact full-string default sport titles emitted by backend fallbacks, Strava,
// Apple Health, Garmin, and Polar. Lookup keys are lowercased with collapsed
// internal whitespace so matching stays strictly anchored to the whole title.
const DEFAULT_SPORT_KEYS: Record<string, ActivitySport> = {
  run: "run",
  running: "run",
  ride: "ride",
  cycling: "ride",
  swim: "swim",
  swimming: "swim",
  workout: "workout",
  walk: "walk",
  walking: "walk",
  hike: "hike",
  hiking: "hike",
  strength: "strength",
  "strength training": "strength",
  "weight training": "strength",
  "trail run": "trailRun",
  "trail running": "trailRun",
  "treadmill run": "treadmillRun",
  "treadmill running": "treadmillRun",
  "virtual ride": "virtualRide",
  "virtual cycling": "virtualRide",
  "indoor cycling": "indoorCycling",
  "gravel ride": "gravelRide",
  "gravel cycling": "gravelRide",
  "mountain bike ride": "mountainBikeRide",
  "mountain biking": "mountainBikeRide",
  "pool swim": "poolSwim",
  "pool swimming": "poolSwim",
  "lap swimming": "poolSwim",
  "open water swim": "openWaterSwim",
  "open water swimming": "openWaterSwim",
  yoga: "yoga",
  "stretching & mobility": "stretchingMobility",
  "tai chi": "taiChi",
  other: "other",
};

const COARSE_SPORT_FAMILIES: Partial<Record<ActivitySport, string>> = {
  run: "RUN",
  ride: "CYCLING",
  swim: "SWIM",
  strength: "STRENGTH",
  workout: "WORKOUT",
};

function sportFromType(
  sportType: string | null | undefined,
): ActivitySport | null {
  switch (
    String(sportType ?? "")
      .trim()
      .toUpperCase()
  ) {
    case "RUN":
      return "run";
    case "CYCLING":
      return "ride";
    case "SWIM":
      return "swim";
    case "STRENGTH":
      return "strength";
    case "STRETCHING":
      return "workout";
    default:
      return null;
  }
}

function resolveLocalizedSport(
  parsedSport: ActivitySport,
  sportType: string | null | undefined,
): ActivitySport {
  // Only replace coarse fallback sports when the activity's current sportType
  // belongs to a different top-level sport family (e.g. a stale "Morning Run"
  // changed to CYCLING). Specific sub-sports stay intact.
  const coarseFamily = COARSE_SPORT_FAMILIES[parsedSport];
  if (!coarseFamily) return parsedSport;

  const resolved = sportFromType(sportType);
  if (!resolved) return parsedSport;
  const resolvedFamily = COARSE_SPORT_FAMILIES[resolved];
  if (resolvedFamily && resolvedFamily !== coarseFamily) {
    return resolved;
  }
  return parsedSport;
}

type ParsedDefaultTitle = {
  period: ActivityPeriod | null;
  sport: ActivitySport;
};

function normalizeMatchKey(value: string): string {
  return value.replace(/\s+/g, " ").toLowerCase();
}

function parseDefaultActivityTitle(value: string): ParsedDefaultTitle | null {
  const normalized = normalizeMatchKey(value);
  const periodMatch = normalized.match(PERIOD_PREFIX_PATTERN);
  if (periodMatch) {
    const sport = DEFAULT_SPORT_KEYS[periodMatch[2]];
    if (!sport) return null;
    const rawPeriod = periodMatch[1].toLowerCase();
    const period: ActivityPeriod =
      rawPeriod === "lunch" ? "noon" : (rawPeriod as ActivityPeriod);
    return { period, sport };
  }

  const standaloneSport = DEFAULT_SPORT_KEYS[normalized];
  if (standaloneSport) {
    return { period: null, sport: standaloneSport };
  }

  return null;
}

function localizeDemoActivityTitle(
  value: string,
  translate: ActivityTitleTranslator,
) {
  const [rawBase, rawDetail, ...rest] = value.split(" · ");
  const base = DEMO_ACTIVITY_BASES[rawBase];
  if (!base || rest.length > 0) return null;
  if (!rawDetail) return translate(`demo.base.${base}`);

  let detail: string;
  const amount = rawDetail.match(/^([\d,.]+)\s+(min|km|m)$/);
  if (amount) {
    const key =
      amount[2] === "min"
        ? "minutes"
        : amount[2] === "km"
          ? "kilometers"
          : "meters";
    detail = translate(`demo.detail.${key}`, { value: amount[1] });
  } else if (["Shortened", "Moved", "Skipped"].includes(rawDetail)) {
    detail = translate(
      `demo.detail.${rawDetail.toLowerCase() as "shortened" | "moved" | "skipped"}`,
    );
  } else {
    return null;
  }

  return `${translate(`demo.base.${base}`)} · ${detail}`;
}

export function getLocalizedDemoWorkoutTitle(
  title: string | null | undefined,
  translate: ActivityTitleTranslator,
) {
  const value = String(title ?? "").trim();
  if (!value) return "";
  return localizeDemoActivityTitle(value, translate) ?? value;
}

export function getLocalizedDemoWorkoutNote(
  note: string | null | undefined,
  translate: ActivityTitleTranslator,
) {
  const value = String(note ?? "").trim();
  const key = DEMO_WORKOUT_NOTES[value];
  return key ? translate(`demo.note.${key}`) : value;
}

function periodFromHour(hour: number): ActivityPeriod {
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 14) return "noon";
  if (hour >= 14 && hour < 18) return "afternoon";
  if (hour >= 18 && hour < 22) return "evening";
  return "night";
}

function parseValidDate(
  value: string | Date | null | undefined,
): Date | null {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function hourInTimezone(
  date: Date,
  timezone: string | null | undefined,
): number | null {
  const normalizedTimezone = timezone?.trim();
  if (!normalizedTimezone) return null;

  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: normalizedTimezone,
    }).formatToParts(date);
    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    return Number.isFinite(hour) ? hour % 24 : null;
  } catch {
    return null;
  }
}

function periodFromActivityTime(
  startTime: string | Date | null | undefined,
  timezone: string | null | undefined,
  allowLocalFallback = false,
): ActivityPeriod | null {
  const date = parseValidDate(startTime);
  if (!date) return null;

  const tzHour = hourInTimezone(date, timezone);
  if (tzHour !== null) return periodFromHour(tzHour);

  if (allowLocalFallback) {
    return periodFromHour(date.getHours());
  }
  return null;
}

/**
 * Localizes exact server-generated fallback titles and exact provider default
 * template titles (Strava, Apple Health, Garmin, Polar). User and provider
 * custom titles remain untouched, including longer names that merely start with
 * a default-looking phrase.
 */
export function getLocalizedActivityTitle(
  activity: ActivityTitleInput | null | undefined,
  translate: ActivityTitleTranslator,
  fallback = translate("untitled"),
) {
  for (const candidate of [activity?.title, activity?.activityName]) {
    const value = candidate?.trim();
    if (!value || value.toUpperCase() === "UNKNOWN") continue;

    const parsed = parseDefaultActivityTitle(value);
    if (!parsed) return localizeDemoActivityTitle(value, translate) ?? value;

    const sport = resolveLocalizedSport(parsed.sport, activity?.sportType);
    const localizedSport = translate(`sports.${sport}`);

    if (parsed.period) {
      const period =
        periodFromActivityTime(activity?.startTime, activity?.timezone, false) ??
        parsed.period;
      return translate(`periods.${period}`, { sport: localizedSport });
    }

    const derivedPeriod = periodFromActivityTime(
      activity?.startTime,
      activity?.timezone,
      true,
    );
    if (!derivedPeriod) return localizedSport;
    return translate(`periods.${derivedPeriod}`, { sport: localizedSport });
  }

  return fallback;
}

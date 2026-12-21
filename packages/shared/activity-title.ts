export const ACTIVITY_TITLE_MAX_LENGTH = 200;

export const ACTIVITY_TITLE_SOURCES = [
  "AUTO",
  "PROVIDER_DEFAULT",
  "PROVIDER_CUSTOM",
  "USER_CUSTOM",
] as const;

export type ActivityTitleSource = (typeof ACTIVITY_TITLE_SOURCES)[number];

export const ACTIVITY_TITLE_PERIODS = [
  "morning",
  "noon",
  "afternoon",
  "evening",
  "night",
] as const;

export type ActivityTitlePeriod = (typeof ACTIVITY_TITLE_PERIODS)[number];

export const ACTIVITY_TITLE_SPORTS = [
  "run",
  "ride",
  "swim",
  "workout",
  "walk",
  "hike",
  "strength",
  "trailRun",
  "treadmillRun",
  "virtualRide",
  "indoorCycling",
  "gravelRide",
  "mountainBikeRide",
  "poolSwim",
  "openWaterSwim",
  "yoga",
  "stretchingMobility",
  "taiChi",
  "other",
] as const;

export type ActivityTitleSport = (typeof ACTIVITY_TITLE_SPORTS)[number];

export type ParsedDefaultActivityTitle = {
  period: ActivityTitlePeriod | null;
  sport: ActivityTitleSport;
};

export type ActivityTitleDescriptorInput = {
  title?: string | null;
  activityName?: string | null;
  titleSource?: ActivityTitleSource | string | null;
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  startTime?: string | number | Date | null;
  timezone?: string | null;
};

export type ActivityTitleDescriptor =
  | { kind: "literal"; text: string }
  | {
      kind: "localized";
      period: ActivityTitlePeriod | null;
      sport: ActivityTitleSport;
    }
  | { kind: "untitled" };

export type ActivityTitleMergeState = {
  activityName?: string | null;
  titleSource?: ActivityTitleSource | string | null;
  originalTitle?: string | null;
};

export type ResolveMergedActivityTitleInput = {
  existing: ActivityTitleMergeState;
  incoming: ActivityTitleMergeState;
  sameSource: boolean;
};

export type ResolvedMergedActivityTitle = {
  activityName: string | null;
  titleSource: ActivityTitleSource;
  originalTitle: string | null;
  changed: boolean;
};

export type LinkedActivityTitleDisplayInput = {
  localizedActivityTitle: string;
  activityName?: string | null;
  titleSource?: ActivityTitleSource | string | null;
  linkedWorkoutName?: string | null;
};

export type LinkedActivityTitleDisplay = {
  primaryTitle: string;
  secondaryTitle: string | null;
  usesLinkedWorkoutTitle: boolean;
  effectiveTitleSource: ActivityTitleSource;
};

export type DisambiguateActivityTitleItem = {
  displayTitle: string;
  startTime?: string | number | Date | null;
  timezone?: string | null;
};

export type DisambiguatedActivityTitle<
  T extends DisambiguateActivityTitleItem = DisambiguateActivityTitleItem,
> = T & {
  disambiguationTime: string | null;
};

const ACTIVITY_TITLE_SOURCE_SET = new Set<string>(ACTIVITY_TITLE_SOURCES);

const PERIOD_PREFIX_PATTERN =
  /^(morning|noon|lunch|afternoon|evening|night)\s+(.+)$/i;

const BACKEND_AUTO_FALLBACK_PATTERN =
  /^(?:(?:morning|noon|afternoon|evening|night)\s+)?(?:run|ride|swim|walk|hike|strength|workout)$|^strength training$/i;

const WALL_CLOCK_TIME_PATTERN =
  /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;

const ISO_WITH_EXPLICIT_OFFSET_PATTERN =
  /^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?([+-])(\d{2}):?(\d{2})$/;

const ISO_LOCAL_NAIVE_PATTERN =
  /^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;

// Exact full-string default sport titles emitted by backend fallbacks, Strava,
// Apple Health, Garmin, and Polar. Lookup uses Map to prevent prototype-chain
// collisions (e.g. "constructor", "toString", "__proto__").
const DEFAULT_SPORT_KEY_MAP = new Map<string, ActivityTitleSport>([
  ["run", "run"],
  ["running", "run"],
  ["ride", "ride"],
  ["cycling", "ride"],
  ["swim", "swim"],
  ["swimming", "swim"],
  ["workout", "workout"],
  ["walk", "walk"],
  ["walking", "walk"],
  ["hike", "hike"],
  ["hiking", "hike"],
  ["strength", "strength"],
  ["strength training", "strength"],
  ["weight training", "strength"],
  ["trail run", "trailRun"],
  ["trail running", "trailRun"],
  ["treadmill run", "treadmillRun"],
  ["treadmill running", "treadmillRun"],
  ["virtual ride", "virtualRide"],
  ["virtual cycling", "virtualRide"],
  ["indoor cycling", "indoorCycling"],
  ["indoor ride", "indoorCycling"],
  ["gravel ride", "gravelRide"],
  ["gravel cycling", "gravelRide"],
  ["mountain bike ride", "mountainBikeRide"],
  ["mountain biking", "mountainBikeRide"],
  ["pool swim", "poolSwim"],
  ["pool swimming", "poolSwim"],
  ["lap swimming", "poolSwim"],
  ["open water swim", "openWaterSwim"],
  ["open water swimming", "openWaterSwim"],
  ["yoga", "yoga"],
  ["stretching & mobility", "stretchingMobility"],
  ["stretching", "stretchingMobility"],
  ["tai chi", "taiChi"],
  ["other", "other"],
]);

// The 13 exact English defaultName strings emitted by the Apple Health
// workout canonical mapper.
export const APPLE_HEALTH_DEFAULT_ACTIVITY_TITLES = [
  "Run",
  "Treadmill Run",
  "Trail Run",
  "Cycling",
  "Indoor Cycling",
  "Pool Swim",
  "Open Water Swim",
  "Strength Training",
  "Hiking",
  "Walking",
  "Stretching & Mobility",
  "Tai Chi",
  "Workout",
] as const;

const APPLE_HEALTH_DEFAULT_TITLE_SET = new Set<string>(
  APPLE_HEALTH_DEFAULT_ACTIVITY_TITLES.map((value) =>
    normalizeActivityTitleMatchKey(value),
  ),
);

const SPORT_DEFINITION_CODE_MAP = new Map<string, ActivityTitleSport>([
  ["ROAD_RUNNING", "run"],
  ["RUNNING", "run"],
  ["RUN", "run"],
  ["TRAIL_RUNNING", "trailRun"],
  ["TREADMILL_RUNNING", "treadmillRun"],
  ["ROAD_CYCLING", "ride"],
  ["CYCLING", "ride"],
  ["E_BIKING", "ride"],
  ["INDOOR_CYCLING", "indoorCycling"],
  ["VIRTUAL_CYCLING", "virtualRide"],
  ["VIRTUAL_RIDE", "virtualRide"],
  ["GRAVEL_CYCLING", "gravelRide"],
  ["MOUNTAIN_BIKING", "mountainBikeRide"],
  ["SWIM", "swim"],
  ["SWIMMING", "swim"],
  ["POOL_SWIMMING", "poolSwim"],
  ["LAP_SWIMMING", "poolSwim"],
  ["OPEN_WATER_SWIMMING", "openWaterSwim"],
  ["STRENGTH_TRAINING", "strength"],
  ["STRENGTH", "strength"],
  ["WALKING", "walk"],
  ["HIKING", "hike"],
  ["YOGA", "yoga"],
  ["STRETCHING", "stretchingMobility"],
  ["STRETCHING_MOBILITY", "stretchingMobility"],
  ["TAI_CHI", "taiChi"],
  ["HIIT", "workout"],
  ["CROSSFIT", "workout"],
  ["ELLIPTICAL", "workout"],
  ["ROWING", "workout"],
  ["WORKOUT", "workout"],
  ["OTHER", "other"],
]);

const COARSE_SPORT_FAMILY_MAP = new Map<ActivityTitleSport, string>([
  ["run", "RUN"],
  ["ride", "CYCLING"],
  ["swim", "SWIM"],
  ["strength", "STRENGTH"],
  ["workout", "WORKOUT"],
]);

const SPORT_TYPE_MAP = new Map<string, ActivityTitleSport>([
  ["RUN", "run"],
  ["CYCLING", "ride"],
  ["SWIM", "swim"],
  ["STRENGTH", "strength"],
  ["STRETCHING", "stretchingMobility"],
]);

const PERIOD_LABEL_MAP = new Map<ActivityTitlePeriod, string>([
  ["morning", "Morning"],
  ["noon", "Noon"],
  ["afternoon", "Afternoon"],
  ["evening", "Evening"],
  ["night", "Night"],
]);

const TITLE_SOURCE_RANK_MAP = new Map<ActivityTitleSource, number>([
  ["AUTO", 1],
  ["PROVIDER_DEFAULT", 2],
  ["PROVIDER_CUSTOM", 3],
  ["USER_CUSTOM", 4],
]);

export function isActivityTitleSource(
  value: unknown,
): value is ActivityTitleSource {
  return typeof value === "string" && ACTIVITY_TITLE_SOURCE_SET.has(value);
}

export function normalizeActivityTitle(
  rawTitle: string | null | undefined,
): string | null {
  if (typeof rawTitle !== "string") return null;
  const trimmed = rawTitle.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** User input only. Imported provider titles use the legacy normalization above. */
export function isValidActivityTitleInput(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const title = value.trim();
  if (title.length > ACTIVITY_TITLE_MAX_LENGTH) return false;
  for (let i = 0; i < title.length; i++) {
    const code = title.charCodeAt(i);
    if (code < 32 || code === 127) return false;
  }
  return true;
}

export function normalizeActivityTitleMatchKey(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function isLegacyUnknownActivityTitle(
  rawTitle: string | null | undefined,
): boolean {
  const normalized = normalizeActivityTitle(rawTitle);
  return normalized !== null && normalized.toUpperCase() === "UNKNOWN";
}

export function parseDefaultActivityTitle(
  rawTitle: string | null | undefined,
): ParsedDefaultActivityTitle | null {
  const trimmed = normalizeActivityTitle(rawTitle);
  if (!trimmed) return null;

  const normalized = normalizeActivityTitleMatchKey(trimmed);
  const periodMatch = normalized.match(PERIOD_PREFIX_PATTERN);
  if (periodMatch) {
    const sport = DEFAULT_SPORT_KEY_MAP.get(periodMatch[2]);
    if (!sport) return null;
    const rawPeriod = periodMatch[1];
    const period: ActivityTitlePeriod =
      rawPeriod === "lunch" ? "noon" : (rawPeriod as ActivityTitlePeriod);
    return { period, sport };
  }

  const standaloneSport = DEFAULT_SPORT_KEY_MAP.get(normalized);
  if (standaloneSport) {
    return { period: null, sport: standaloneSport };
  }

  return null;
}

/**
 * Strict full-string classifier for upstream provider activity titles.
 * Returns `null` for empty/whitespace-only inputs, `PROVIDER_DEFAULT` only for
 * exact anchored provider template strings, and `PROVIDER_CUSTOM` for every
 * other non-empty title (including titles with locations or extra words).
 */
export function classifyProviderActivityTitle(
  rawTitle: string | null | undefined,
): "PROVIDER_DEFAULT" | "PROVIDER_CUSTOM" | null {
  const trimmed = normalizeActivityTitle(rawTitle);
  if (!trimmed) return null;
  return parseDefaultActivityTitle(trimmed)
    ? "PROVIDER_DEFAULT"
    : "PROVIDER_CUSTOM";
}

/**
 * Matches only exact English fallback titles generated by the backend
 * materializer (`<Period> <Sport>` / bare `<Sport>`) or default free strength
 * sessions (`Strength Training`).
 */
export function isBackendAutoFallbackActivityTitle(
  rawTitle: string | null | undefined,
): boolean {
  const trimmed = normalizeActivityTitle(rawTitle);
  if (!trimmed) return false;
  const normalized = normalizeActivityTitleMatchKey(trimmed);
  return BACKEND_AUTO_FALLBACK_PATTERN.test(normalized);
}

/**
 * Matches only the 13 exact default titles emitted by the Apple Health mapper.
 */
export function isAppleHealthDefaultActivityTitle(
  rawTitle: string | null | undefined,
): boolean {
  const trimmed = normalizeActivityTitle(rawTitle);
  if (!trimmed) return false;
  return APPLE_HEALTH_DEFAULT_TITLE_SET.has(
    normalizeActivityTitleMatchKey(trimmed),
  );
}

export function periodFromHour(hour: number): ActivityTitlePeriod {
  const normalizedHour = ((Math.trunc(hour) % 24) + 24) % 24;
  if (normalizedHour >= 5 && normalizedHour < 11) return "morning";
  if (normalizedHour >= 11 && normalizedHour < 14) return "noon";
  if (normalizedHour >= 14 && normalizedHour < 18) return "afternoon";
  if (normalizedHour >= 18 && normalizedHour < 22) return "evening";
  return "night";
}

export function englishPeriodLabel(period: ActivityTitlePeriod): string {
  return PERIOD_LABEL_MAP.get(period) ?? "Night";
}

function parseValidDate(
  value: string | number | Date | null | undefined,
): Date | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

type WallClockHourMinute = {
  hour: number;
  minute: number;
};

function parseWallClockHourMinute(value: string): WallClockHourMinute | null {
  const trimmed = value.trim();
  const timeMatch = trimmed.match(WALL_CLOCK_TIME_PATTERN);
  if (timeMatch) {
    const hour = Number(timeMatch[1]);
    const minute = Number(timeMatch[2]);
    const second = timeMatch[3] === undefined ? 0 : Number(timeMatch[3]);
    if (minute > 59 || second > 59) return null;
    if (hour >= 0 && hour <= 23) return { hour, minute };
    if (hour === 24 && minute === 0 && second === 0) return { hour: 0, minute: 0 };
    return null;
  }

  const offsetMatch = trimmed.match(ISO_WITH_EXPLICIT_OFFSET_PATTERN);
  if (offsetMatch) {
    if (!parseValidDate(trimmed)) return null;
    const hour = Number(offsetMatch[1]);
    const minute = Number(offsetMatch[2]);
    const second = offsetMatch[3] === undefined ? 0 : Number(offsetMatch[3]);
    const offsetHours = Number(offsetMatch[5]);
    const offsetMinutes = Number(offsetMatch[6]);
    if (
      minute > 59 ||
      second > 59 ||
      offsetHours > 14 ||
      offsetMinutes > 59
    ) {
      return null;
    }
    if (hour >= 0 && hour <= 23) return { hour, minute };
    if (hour === 24 && minute === 0 && second === 0) return { hour: 0, minute: 0 };
    return null;
  }

  const naiveMatch = trimmed.match(ISO_LOCAL_NAIVE_PATTERN);
  if (naiveMatch) {
    const hour = Number(naiveMatch[1]);
    const minute = Number(naiveMatch[2]);
    const second = naiveMatch[3] === undefined ? 0 : Number(naiveMatch[3]);
    if (minute > 59 || second > 59) return null;
    if (hour >= 0 && hour <= 23) return { hour, minute };
    if (hour === 24 && minute === 0 && second === 0) return { hour: 0, minute: 0 };
    return null;
  }

  return null;
}

function extractActivityLocalHourMinute(
  startTime: string | number | Date | null | undefined,
  timezone: string | null | undefined,
): WallClockHourMinute | null {
  if (startTime == null || startTime === "") return null;

  if (typeof startTime === "string") {
    const trimmed = startTime.trim();
    if (WALL_CLOCK_TIME_PATTERN.test(trimmed) || ISO_LOCAL_NAIVE_PATTERN.test(trimmed)) {
      return parseWallClockHourMinute(trimmed);
    }
  }

  const normalizedTimezone = timezone?.trim();
  if (normalizedTimezone) {
    const date = parseValidDate(startTime);
    if (date) {
      try {
        const parts = new Intl.DateTimeFormat("en-US", {
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
          timeZone: normalizedTimezone,
        }).formatToParts(date);
        const rawHour = parts.find((part) => part.type === "hour")?.value;
        const rawMinute = parts.find((part) => part.type === "minute")?.value;
        const hour = rawHour === undefined ? Number.NaN : Number(rawHour);
        const minute = rawMinute === undefined ? Number.NaN : Number(rawMinute);
        if (Number.isFinite(hour) && Number.isFinite(minute)) {
          return {
            hour: ((Math.trunc(hour) % 24) + 24) % 24,
            minute: Math.trunc(minute),
          };
        }
      } catch {
        // Fall through to explicit string offset extraction below.
      }
    }
  }

  if (typeof startTime === "string") {
    return parseWallClockHourMinute(startTime);
  }

  return null;
}

/**
 * Deterministic local-hour extractor safe for both SSR and browser hydration.
 * Never falls back to `Date.prototype.getHours()` when timezone is missing or
 * invalid, preventing server/client timezone hydration mismatches.
 */
export function extractActivityLocalHour(
  startTime: string | number | Date | null | undefined,
  timezone: string | null | undefined,
): number | null {
  return extractActivityLocalHourMinute(startTime, timezone)?.hour ?? null;
}

/**
 * Deterministic 24-hour `HH:mm` local start time formatter safe for both SSR
 * and browser hydration. Uses the same timezone and offset rules as
 * `extractActivityLocalHour`, returning `null` when timezone/offset is absent
 * rather than reading the host clock.
 */
export function formatActivityLocalTimeHHmm(
  startTime: string | number | Date | null | undefined,
  timezone: string | null | undefined,
): string | null {
  const clock = extractActivityLocalHourMinute(startTime, timezone);
  if (!clock) return null;
  return `${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}`;
}

export function resolveActivityLocalPeriod(
  startTime: string | number | Date | null | undefined,
  timezone: string | null | undefined,
): ActivityTitlePeriod | null {
  const hour = extractActivityLocalHour(startTime, timezone);
  return hour === null ? null : periodFromHour(hour);
}

export function sportFromDefinitionCode(
  sportDefinitionCode: string | null | undefined,
): ActivityTitleSport | null {
  if (typeof sportDefinitionCode !== "string") return null;
  const normalized = sportDefinitionCode.trim().toUpperCase();
  if (!normalized) return null;
  return SPORT_DEFINITION_CODE_MAP.get(normalized) ?? null;
}

export function sportFromType(
  sportType: string | null | undefined,
): ActivityTitleSport | null {
  if (typeof sportType !== "string") return null;
  const normalized = sportType.trim().toUpperCase();
  if (!normalized) return null;
  return SPORT_TYPE_MAP.get(normalized) ?? null;
}

function resolveDynamicSport(
  parsedSport: ActivityTitleSport | null,
  sportDefinitionCode: string | null | undefined,
  sportType: string | null | undefined,
): ActivityTitleSport | null {
  const defSport = sportFromDefinitionCode(sportDefinitionCode);
  if (defSport) {
    if (defSport !== "other" && defSport !== "workout") {
      return defSport;
    }
    if (!parsedSport || parsedSport === "other" || parsedSport === "workout") {
      return defSport;
    }
    // Keep specific parsed sub-sports (e.g. Apple Health "Tai Chi") when the
    // catalog stores them under the generic OTHER definition.
    return parsedSport;
  }

  if (parsedSport) {
    const coarseFamily = COARSE_SPORT_FAMILY_MAP.get(parsedSport);
    if (!coarseFamily) return parsedSport;

    const resolvedFromType = sportFromType(sportType);
    if (!resolvedFromType) return parsedSport;

    const resolvedFamily =
      COARSE_SPORT_FAMILY_MAP.get(resolvedFromType) ??
      (resolvedFromType === "stretchingMobility" ? "STRETCHING" : null);
    if (resolvedFamily && resolvedFamily !== coarseFamily) {
      return resolvedFromType;
    }
    return parsedSport;
  }

  return sportFromType(sportType);
}

function firstValidTitleCandidate(
  input: ActivityTitleDescriptorInput | null | undefined,
): string | null {
  for (const candidate of [input?.title, input?.activityName]) {
    const trimmed = normalizeActivityTitle(candidate);
    if (!trimmed) continue;
    if (input?.titleSource == null && isLegacyUnknownActivityTitle(trimmed)) continue;
    return trimmed;
  }
  return null;
}

/**
 * Resolves an activity's display title into a locale-independent descriptor.
 * - `USER_CUSTOM` and `PROVIDER_CUSTOM` always return the trimmed raw title.
 * - `AUTO` and `PROVIDER_DEFAULT` always localize using fine-grained
 *   `sportDefinitionCode` (when available) + deterministic local start period.
 * - Legacy records with `titleSource == null` localize only if the title
 *   strictly matches a known default template; otherwise they stay literal.
 */
export function resolveActivityTitleDescriptor(
  input: ActivityTitleDescriptorInput | null | undefined,
): ActivityTitleDescriptor {
  const candidate = firstValidTitleCandidate(input);
  const explicitSource = isActivityTitleSource(input?.titleSource)
    ? input.titleSource
    : null;

  if (
    explicitSource === "USER_CUSTOM" ||
    explicitSource === "PROVIDER_CUSTOM"
  ) {
    if (candidate) {
      return { kind: "literal", text: candidate };
    }
    return { kind: "untitled" };
  }

  const parsed = candidate ? parseDefaultActivityTitle(candidate) : null;

  if (explicitSource === null) {
    if (!candidate) {
      return { kind: "untitled" };
    }
    if (!parsed) {
      return { kind: "literal", text: candidate };
    }
  }

  const sport = resolveDynamicSport(
    parsed?.sport ?? null,
    input?.sportDefinitionCode,
    input?.sportType,
  );
  if (!sport) {
    return candidate
      ? { kind: "literal", text: candidate }
      : { kind: "untitled" };
  }

  const derivedPeriod = resolveActivityLocalPeriod(
    input?.startTime,
    input?.timezone,
  );
  const period = derivedPeriod ?? parsed?.period ?? null;

  return {
    kind: "localized",
    period,
    sport,
  };
}

/**
 * Infers the effective provenance of a stored activity title when `titleSource`
 * is null on historical rows. Conservative by design: any non-empty title that
 * does not match a strict default template is treated as `PROVIDER_CUSTOM`.
 */
export function inferEffectiveActivityTitleSource(
  state: ActivityTitleMergeState,
): ActivityTitleSource {
  if (isActivityTitleSource(state.titleSource)) {
    return state.titleSource;
  }
  const normalized = normalizeActivityTitle(state.activityName);
  if (!normalized || isLegacyUnknownActivityTitle(normalized)) {
    return "AUTO";
  }
  if (isBackendAutoFallbackActivityTitle(normalized)) {
    return "AUTO";
  }
  return classifyProviderActivityTitle(normalized) ?? "AUTO";
}

function titleSourceRank(source: ActivityTitleSource): number {
  return TITLE_SOURCE_RANK_MAP.get(source) ?? 1;
}

/**
 * Deterministic title upgrade policy for cross-source merge, primary rebuild,
 * and upstream webhook updates:
 *   USER_CUSTOM > PROVIDER_CUSTOM > PROVIDER_DEFAULT > AUTO
 * - `USER_CUSTOM` is never overwritten by sync/merge/webhook.
 * - `PROVIDER_CUSTOM` may only be updated by a same-source upstream non-AUTO
 *   title (or a `USER_CUSTOM` edit) and is never downgraded by `AUTO` or
 *   cross-source `PROVIDER_DEFAULT`.
 * - `PROVIDER_DEFAULT` upgrades to `PROVIDER_CUSTOM` (same- or cross-source)
 *   and is never downgraded by `AUTO`.
 * - `AUTO` upgrades to any explicit `PROVIDER_DEFAULT` or `PROVIDER_CUSTOM`.
 */
export function resolveMergedActivityTitle(
  input: ResolveMergedActivityTitleInput,
): ResolvedMergedActivityTitle {
  const existingName = normalizeActivityTitle(input.existing.activityName);
  const existingOriginal = normalizeActivityTitle(input.existing.originalTitle);
  const existingEffectiveSource = inferEffectiveActivityTitleSource(
    input.existing,
  );
  const existingStoredSource = isActivityTitleSource(input.existing.titleSource)
    ? input.existing.titleSource
    : null;

  const incomingName = normalizeActivityTitle(input.incoming.activityName);
  const incomingOriginal = normalizeActivityTitle(input.incoming.originalTitle);
  const incomingSource = inferEffectiveActivityTitleSource(input.incoming);

  const keepExisting = (): ResolvedMergedActivityTitle => ({
    activityName: existingName,
    titleSource: existingEffectiveSource,
    originalTitle: existingOriginal,
    changed: false,
  });

  const applyIncoming = (): ResolvedMergedActivityTitle => {
    const nextOriginal =
      incomingSource === "AUTO"
        ? null
        : (incomingOriginal ?? incomingName);
    const changed =
      incomingName !== existingName ||
      incomingSource !== existingStoredSource ||
      nextOriginal !== existingOriginal;
    return {
      activityName: incomingName,
      titleSource: incomingSource,
      originalTitle: nextOriginal,
      changed,
    };
  };

  if (!incomingName) {
    return keepExisting();
  }

  if (existingEffectiveSource === "USER_CUSTOM") {
    return keepExisting();
  }

  if (incomingSource === "USER_CUSTOM") {
    return applyIncoming();
  }

  const existingRank = titleSourceRank(existingEffectiveSource);
  const incomingRank = titleSourceRank(incomingSource);

  if (incomingRank > existingRank) {
    return applyIncoming();
  }

  if (existingEffectiveSource === "PROVIDER_CUSTOM") {
    if (
      input.sameSource &&
      (incomingSource === "PROVIDER_CUSTOM" ||
        incomingSource === "PROVIDER_DEFAULT")
    ) {
      return applyIncoming();
    }
    return keepExisting();
  }

  if (existingEffectiveSource === "PROVIDER_DEFAULT") {
    if (input.sameSource && incomingSource === "PROVIDER_DEFAULT") {
      return applyIncoming();
    }
    return keepExisting();
  }

  // Both existing and incoming are AUTO: preserve existing title unless missing.
  if (!existingName) {
    return applyIncoming();
  }

  return keepExisting();
}

/**
 * Aligns linked-workout title display across feed, detail, and home surfaces
 * without mutating the stored activity title:
 * - When `linkedWorkoutName` is non-empty and the activity's effective title
 *   source is `AUTO` or `PROVIDER_DEFAULT`, promote the linked workout name to
 *   `primaryTitle` and surface the localized activity title as `secondaryTitle`
 *   (when distinct).
 * - When the activity has a `USER_CUSTOM` or `PROVIDER_CUSTOM` title (or no
 *   linked workout), preserve the activity title as `primaryTitle` and keep
 *   `secondaryTitle` null so the linked workout remains in its badge/link slot.
 */
export function resolveLinkedActivityTitleDisplay(
  input: LinkedActivityTitleDisplayInput,
): LinkedActivityTitleDisplay {
  const localized = input.localizedActivityTitle.trim();
  const linkedName = normalizeActivityTitle(input.linkedWorkoutName);
  const effectiveTitleSource = isActivityTitleSource(input.titleSource)
    ? input.titleSource
    : inferEffectiveActivityTitleSource({
        activityName: input.activityName,
        titleSource: input.titleSource,
      });

  const isDefaultTitle =
    effectiveTitleSource === "AUTO" ||
    effectiveTitleSource === "PROVIDER_DEFAULT";

  if (linkedName && isDefaultTitle) {
    const secondaryTitle =
      localized.length > 0 && localized !== linkedName ? localized : null;
    return {
      primaryTitle: linkedName,
      secondaryTitle,
      usesLinkedWorkoutTitle: true,
      effectiveTitleSource,
    };
  }

  return {
    primaryTitle: localized || input.localizedActivityTitle,
    secondaryTitle: null,
    usesLinkedWorkoutTitle: false,
    effectiveTitleSource,
  };
}

/**
 * Marks lightweight `HH:mm` disambiguation timestamps only for items within
 * the same group (e.g. same-day standalone calendar activities) whose trimmed
 * `displayTitle` appears 2 or more times. Unique titles always receive `null`.
 */
export function disambiguateDuplicateActivityTitles<
  T extends DisambiguateActivityTitleItem,
>(items: readonly T[]): DisambiguatedActivityTitle<T>[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = normalizeActivityTitle(item.displayTitle);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return items.map((item) => {
    const key = normalizeActivityTitle(item.displayTitle);
    const isDuplicate = key !== null && (counts.get(key) ?? 0) >= 2;
    return {
      ...item,
      disambiguationTime: isDuplicate
        ? formatActivityLocalTimeHHmm(item.startTime, item.timezone)
        : null,
    };
  });
}

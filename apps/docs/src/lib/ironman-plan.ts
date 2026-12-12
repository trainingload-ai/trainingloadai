/**
 * Pure 24-week Ironman (140.6) training periodization, volume tier, and
 * backward race-day calendar calculation engine.
 *
 * Strictly numeric constants, typed identifiers, and pure UTC calendar math:
 * zero hardcoded display prose. All UI copy lives in packages/messages/docs/en.json.
 */

export const IRONMAN_PLAN_PATH = "/ironman-training-plan" as const;
export const IRONMAN_PLAN_CHART_IMAGE =
  "/images/charts/ironman-24-week-training-plan-chart.png" as const;
export const IRONMAN_PLAN_OG_IMAGE =
  "/og/ironman-training-plan.png" as const;

export const IRONMAN_TOTAL_WEEKS = 24;

export const IRONMAN_DISTANCES = {
  swimMiles: 2.4,
  swimKm: 3.8,
  bikeMiles: 112,
  bikeKm: 180,
  runMiles: 26.2,
  runKm: 42.2,
  totalMiles: 140.6,
  totalKm: 226,
} as const;

export const IRONMAN_TIER_IDS = [
  "time_crunched",
  "finisher",
  "competitive",
] as const;
export type IronmanTierId = (typeof IRONMAN_TIER_IDS)[number];

export const DEFAULT_IRONMAN_TIER: IronmanTierId = "finisher";

export const IRONMAN_PHASE_IDS = ["base", "build", "peak", "taper"] as const;
export type IronmanPhaseId = (typeof IRONMAN_PHASE_IDS)[number];

export const PEAK_WEEK_DAY_IDS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;
export type PeakWeekDayId = (typeof PEAK_WEEK_DAY_IDS)[number];

export const IRONMAN_PACING_TARGETS = {
  bikeIfBeginner: { min: 0.65, max: 0.72 },
  bikeIfExperienced: { min: 0.72, max: 0.76 },
  bikeFtpPct: { min: 65, max: 75 },
  bikeCarbsGramsPerHour: { min: 60, max: 90 },
  runCarbsGramsPerHour: { min: 45, max: 70 },
  sodiumMgPerHour: { min: 600, max: 1000 },
  fluidMlPerHour: { min: 600, max: 900 },
} as const;

/**
 * Fixed UTC reference date so SSR and initial client hydration produce the
 * exact same default 24-week countdown without client/server clock drift.
 * 2026-12-12 is Saturday -> Plan Week 1 Monday is 2026-12-14 -> Week 24 Sunday is 2027-05-30.
 */
export const DEFAULT_REFERENCE_DATE_ISO = "2026-12-12" as const;
export const DEFAULT_RACE_DATE_ISO = "2027-05-30" as const;
export const MAX_RACE_DATE_ISO = "2035-12-31" as const;

const MS_PER_DAY = 86_400_000;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export type IronmanPhaseLoad = {
  readonly id: IronmanPhaseId;
  readonly startWeek: number;
  readonly endWeek: number;
  readonly durationWeeks: number;
  /** True when the phase steps down week-to-week (e.g. Taper W23 -> W24). */
  readonly isCountdown: boolean;
  readonly hoursFirst: number;
  readonly hoursSecond: number;
  readonly tssFirst: number;
  readonly tssSecond: number;
  readonly ctlMin: number | null;
  readonly ctlMax: number | null;
  readonly tsbMin: number | null;
  readonly tsbMax: number | null;
};

export type IronmanTierConfig = {
  readonly id: IronmanTierId;
  readonly weeklyHoursMin: number;
  readonly weeklyHoursMax: number;
  readonly peakCtlMin: number;
  readonly peakCtlMax: number;
  readonly weeklySessionsMin: number;
  readonly weeklySessionsMax: number;
  readonly swimSharePct: number;
  readonly bikeSharePct: number;
  readonly runSharePct: number;
  readonly phases: Readonly<Record<IronmanPhaseId, IronmanPhaseLoad>>;
};

export const IRONMAN_TIER_CONFIGS: Readonly<
  Record<IronmanTierId, IronmanTierConfig>
> = {
  time_crunched: {
    id: "time_crunched",
    weeklyHoursMin: 8,
    weeklyHoursMax: 12,
    peakCtlMin: 55,
    peakCtlMax: 70,
    weeklySessionsMin: 6,
    weeklySessionsMax: 8,
    swimSharePct: 18,
    bikeSharePct: 54,
    runSharePct: 28,
    phases: {
      base: {
        id: "base",
        startWeek: 1,
        endWeek: 8,
        durationWeeks: 8,
        isCountdown: false,
        hoursFirst: 6,
        hoursSecond: 8,
        tssFirst: 320,
        tssSecond: 430,
        ctlMin: 40,
        ctlMax: 50,
        tsbMin: null,
        tsbMax: null,
      },
      build: {
        id: "build",
        startWeek: 9,
        endWeek: 16,
        durationWeeks: 8,
        isCountdown: false,
        hoursFirst: 8,
        hoursSecond: 10,
        tssFirst: 430,
        tssSecond: 550,
        ctlMin: 50,
        ctlMax: 60,
        tsbMin: null,
        tsbMax: null,
      },
      peak: {
        id: "peak",
        startWeek: 17,
        endWeek: 22,
        durationWeeks: 6,
        isCountdown: false,
        hoursFirst: 10,
        hoursSecond: 12,
        tssFirst: 550,
        tssSecond: 680,
        ctlMin: 55,
        ctlMax: 70,
        tsbMin: null,
        tsbMax: null,
      },
      taper: {
        id: "taper",
        startWeek: 23,
        endWeek: 24,
        durationWeeks: 2,
        isCountdown: true,
        hoursFirst: 7,
        hoursSecond: 4,
        tssFirst: 320,
        tssSecond: 160,
        ctlMin: null,
        ctlMax: null,
        tsbMin: 5,
        tsbMax: 15,
      },
    },
  },
  finisher: {
    id: "finisher",
    weeklyHoursMin: 12,
    weeklyHoursMax: 16,
    peakCtlMin: 80,
    peakCtlMax: 95,
    weeklySessionsMin: 8,
    weeklySessionsMax: 10,
    swimSharePct: 17,
    bikeSharePct: 55,
    runSharePct: 28,
    phases: {
      base: {
        id: "base",
        startWeek: 1,
        endWeek: 8,
        durationWeeks: 8,
        isCountdown: false,
        hoursFirst: 8,
        hoursSecond: 11,
        tssFirst: 450,
        tssSecond: 600,
        ctlMin: 55,
        ctlMax: 65,
        tsbMin: null,
        tsbMax: null,
      },
      build: {
        id: "build",
        startWeek: 9,
        endWeek: 16,
        durationWeeks: 8,
        isCountdown: false,
        hoursFirst: 11,
        hoursSecond: 14,
        tssFirst: 600,
        tssSecond: 750,
        ctlMin: 70,
        ctlMax: 80,
        tsbMin: null,
        tsbMax: null,
      },
      peak: {
        id: "peak",
        startWeek: 17,
        endWeek: 22,
        durationWeeks: 6,
        isCountdown: false,
        hoursFirst: 14,
        hoursSecond: 17,
        tssFirst: 750,
        tssSecond: 900,
        ctlMin: 80,
        ctlMax: 95,
        tsbMin: null,
        tsbMax: null,
      },
      taper: {
        id: "taper",
        startWeek: 23,
        endWeek: 24,
        durationWeeks: 2,
        isCountdown: true,
        hoursFirst: 10,
        hoursSecond: 5,
        tssFirst: 450,
        tssSecond: 220,
        ctlMin: null,
        ctlMax: null,
        tsbMin: 5,
        tsbMax: 15,
      },
    },
  },
  competitive: {
    id: "competitive",
    weeklyHoursMin: 16,
    weeklyHoursMax: 20,
    peakCtlMin: 95,
    peakCtlMax: 120,
    weeklySessionsMin: 10,
    weeklySessionsMax: 12,
    swimSharePct: 16,
    bikeSharePct: 56,
    runSharePct: 28,
    phases: {
      base: {
        id: "base",
        startWeek: 1,
        endWeek: 8,
        durationWeeks: 8,
        isCountdown: false,
        hoursFirst: 12,
        hoursSecond: 15,
        tssFirst: 650,
        tssSecond: 800,
        ctlMin: 70,
        ctlMax: 85,
        tsbMin: null,
        tsbMax: null,
      },
      build: {
        id: "build",
        startWeek: 9,
        endWeek: 16,
        durationWeeks: 8,
        isCountdown: false,
        hoursFirst: 15,
        hoursSecond: 18,
        tssFirst: 800,
        tssSecond: 980,
        ctlMin: 85,
        ctlMax: 100,
        tsbMin: null,
        tsbMax: null,
      },
      peak: {
        id: "peak",
        startWeek: 17,
        endWeek: 22,
        durationWeeks: 6,
        isCountdown: false,
        hoursFirst: 17,
        hoursSecond: 20,
        tssFirst: 950,
        tssSecond: 1150,
        ctlMin: 95,
        ctlMax: 120,
        tsbMin: null,
        tsbMax: null,
      },
      taper: {
        id: "taper",
        startWeek: 23,
        endWeek: 24,
        durationWeeks: 2,
        isCountdown: true,
        hoursFirst: 12,
        hoursSecond: 6,
        tssFirst: 550,
        tssSecond: 270,
        ctlMin: null,
        ctlMax: null,
        tsbMin: 5,
        tsbMax: 15,
      },
    },
  },
};

export type RaceDateValidationError =
  | "empty"
  | "invalid_format"
  | "past"
  | "too_far";

export type RaceDateValidationResult =
  | {
      readonly valid: true;
      readonly dateIso: string;
      readonly daysUntilRace: number;
      readonly weeksUntilRace: number;
    }
  | {
      readonly valid: false;
      readonly reason: RaceDateValidationError;
    };

export type IronmanScheduledPhase = IronmanPhaseLoad & {
  readonly startDateIso: string;
  readonly endDateIso: string;
};

export type IronmanScheduleResult = {
  readonly tier: IronmanTierConfig;
  readonly raceDateIso: string;
  readonly raceWeekMondayIso: string;
  readonly planStartDateIso: string;
  readonly totalWeeks: number;
  readonly daysUntilRace: number;
  readonly weeksUntilRace: number;
  readonly isCompressed: boolean;
  readonly phases: readonly IronmanScheduledPhase[];
};

export type IronmanPlanQueryState = {
  readonly tier: IronmanTierId;
  readonly raceDate: string;
};

export function isIronmanTierId(value: string): value is IronmanTierId {
  return (IRONMAN_TIER_IDS as readonly string[]).includes(value);
}

export function parseIsoDateUtc(iso: string): Date | null {
  const match = ISO_DATE_PATTERN.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function formatIsoDateUtc(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDaysUtc(date: Date, days: number): Date {
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + days,
    ),
  );
}

export function diffDaysUtc(later: Date, earlier: Date): number {
  return Math.round((later.getTime() - earlier.getTime()) / MS_PER_DAY);
}

export function getMondayOfWeekUtc(date: Date): Date {
  const dayOfWeek = date.getUTCDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const offsetToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  return addDaysUtc(date, offsetToMonday);
}

export function getDefaultRaceDateIso(
  referenceIso: string = DEFAULT_REFERENCE_DATE_ISO,
): string {
  const ref = parseIsoDateUtc(referenceIso);
  if (!ref) return DEFAULT_RACE_DATE_ISO;
  const day = ref.getUTCDay();
  const daysToNextMonday = day === 1 ? 0 : (8 - day) % 7;
  const startMonday = addDaysUtc(ref, daysToNextMonday);
  const raceSunday = addDaysUtc(startMonday, IRONMAN_TOTAL_WEEKS * 7 - 1);
  return formatIsoDateUtc(raceSunday);
}

export function validateRaceDate(
  raceDateIso: string,
  referenceTodayIso: string = DEFAULT_REFERENCE_DATE_ISO,
): RaceDateValidationResult {
  const trimmed = raceDateIso.trim();
  if (!trimmed) {
    return { valid: false, reason: "empty" };
  }
  const parsedRace = parseIsoDateUtc(trimmed);
  if (!parsedRace) {
    return { valid: false, reason: "invalid_format" };
  }
  const parsedRef =
    parseIsoDateUtc(referenceTodayIso) ??
    parseIsoDateUtc(DEFAULT_REFERENCE_DATE_ISO)!;
  const parsedMax = parseIsoDateUtc(MAX_RACE_DATE_ISO)!;

  const daysUntilRace = diffDaysUtc(parsedRace, parsedRef);
  if (daysUntilRace <= 0) {
    return { valid: false, reason: "past" };
  }
  if (parsedRace.getTime() > parsedMax.getTime()) {
    return { valid: false, reason: "too_far" };
  }

  return {
    valid: true,
    dateIso: formatIsoDateUtc(parsedRace),
    daysUntilRace,
    weeksUntilRace: Math.floor(daysUntilRace / 7),
  };
}

export function buildIronmanSchedule(
  raceDateIso: string,
  tierId: IronmanTierId,
  referenceTodayIso: string = DEFAULT_REFERENCE_DATE_ISO,
): IronmanScheduleResult | null {
  const validation = validateRaceDate(raceDateIso, referenceTodayIso);
  if (!validation.valid) return null;

  const raceDate = parseIsoDateUtc(validation.dateIso)!;
  const refDate =
    parseIsoDateUtc(referenceTodayIso) ??
    parseIsoDateUtc(DEFAULT_REFERENCE_DATE_ISO)!;
  const raceWeekMonday = getMondayOfWeekUtc(raceDate);
  const planStartMonday = addDaysUtc(
    raceWeekMonday,
    -(IRONMAN_TOTAL_WEEKS - 1) * 7,
  );
  const tier = IRONMAN_TIER_CONFIGS[tierId];

  const phases: IronmanScheduledPhase[] = IRONMAN_PHASE_IDS.map((phaseId) => {
    const cfg = tier.phases[phaseId];
    const phaseStart = addDaysUtc(planStartMonday, (cfg.startWeek - 1) * 7);
    const phaseEnd =
      phaseId === "taper"
        ? raceDate
        : addDaysUtc(planStartMonday, cfg.endWeek * 7 - 1);
    return {
      ...cfg,
      startDateIso: formatIsoDateUtc(phaseStart),
      endDateIso: formatIsoDateUtc(phaseEnd),
    };
  });

  return {
    tier,
    raceDateIso: validation.dateIso,
    raceWeekMondayIso: formatIsoDateUtc(raceWeekMonday),
    planStartDateIso: formatIsoDateUtc(planStartMonday),
    totalWeeks: IRONMAN_TOTAL_WEEKS,
    daysUntilRace: validation.daysUntilRace,
    weeksUntilRace: validation.weeksUntilRace,
    isCompressed: planStartMonday.getTime() < refDate.getTime(),
    phases,
  };
}

export function formatPhaseHoursRange(phase: IronmanPhaseLoad): string {
  return phase.isCountdown
    ? `${phase.hoursFirst} → ${phase.hoursSecond}`
    : `${phase.hoursFirst}–${phase.hoursSecond}`;
}

export function formatPhaseTssRange(phase: IronmanPhaseLoad): string {
  const first = phase.tssFirst.toLocaleString("en-US");
  const second = phase.tssSecond.toLocaleString("en-US");
  return phase.isCountdown ? `${first} → ${second}` : `${first}–${second}`;
}

export function formatPhaseCtlRange(phase: IronmanPhaseLoad): string {
  if (phase.ctlMin != null && phase.ctlMax != null) {
    return `${phase.ctlMin}–${phase.ctlMax}`;
  }
  return `+${phase.tsbMin ?? 5}–+${phase.tsbMax ?? 15}`;
}

const SHORT_UTC_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const COMPACT_UTC_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export function formatShortUtcDate(iso: string): string {
  const date = parseIsoDateUtc(iso);
  if (!date) return iso;
  return SHORT_UTC_DATE_FORMATTER.format(date);
}

export function formatCompactUtcDateRange(
  startIso: string,
  endIso: string,
): string {
  const start = parseIsoDateUtc(startIso);
  const end = parseIsoDateUtc(endIso);
  if (!start || !end) return `${startIso} – ${endIso}`;
  if (start.getUTCFullYear() === end.getUTCFullYear()) {
    return `${COMPACT_UTC_DATE_FORMATTER.format(start)} – ${SHORT_UTC_DATE_FORMATTER.format(end)}`;
  }
  return `${SHORT_UTC_DATE_FORMATTER.format(start)} – ${SHORT_UTC_DATE_FORMATTER.format(end)}`;
}

export function createDefaultIronmanPlanState(): IronmanPlanQueryState {
  return {
    tier: DEFAULT_IRONMAN_TIER,
    raceDate: DEFAULT_RACE_DATE_ISO,
  };
}

export function parseIronmanPlanQuery(search: string): IronmanPlanQueryState {
  const defaults = createDefaultIronmanPlanState();
  const params = new URLSearchParams(search);

  const rawTier = params.get("tier") ?? "";
  const tier = isIronmanTierId(rawTier) ? rawTier : defaults.tier;

  const rawDate = params.get("date") ?? "";
  const raceDate =
    rawDate && parseIsoDateUtc(rawDate) != null ? rawDate : defaults.raceDate;

  return { tier, raceDate };
}

export function serializeIronmanPlanQuery(
  state: IronmanPlanQueryState,
): string {
  const defaults = createDefaultIronmanPlanState();
  const params = new URLSearchParams();
  if (state.tier !== defaults.tier) {
    params.set("tier", state.tier);
  }
  if (state.raceDate !== defaults.raceDate) {
    params.set("date", state.raceDate);
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

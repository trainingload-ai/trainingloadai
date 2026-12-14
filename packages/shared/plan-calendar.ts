import {
  parsePlanQualityContract,
  planDailyMinuteHardLimit,
  planRaceWeekAt,
  planDailyMinuteLimit,
  type PlanQualityContract,
} from "./plan-quality";

export type ScheduleConstraints = {
  version: 1;
  revision: number;
  calendarTimeZone: string;
  fixedRestWeekdays: number[];
  unavailableDates: string[];
  /** Explicitly confirmed exceptions may override a recurring rest day. */
  availableDateOverrides: string[];
  effectiveFrom: string;
  effectiveUntil?: string;
  confirmation: { source: "USER"; reference: string };
};

const calendarDateSchema = {
  type: "string" as const,
  pattern: "^\\d{4}-\\d{2}-\\d{2}$",
};
export const scheduleConstraintsSchema = {
  type: "object" as const,
  additionalProperties: false,
  required: [
    "version",
    "revision",
    "calendarTimeZone",
    "fixedRestWeekdays",
    "unavailableDates",
    "availableDateOverrides",
    "effectiveFrom",
    "confirmation",
  ],
  properties: {
    version: { type: "integer" as const, const: 1 },
    revision: { type: "integer" as const, minimum: 1 },
    calendarTimeZone: { type: "string" as const, minLength: 1 },
    fixedRestWeekdays: {
      type: "array" as const,
      uniqueItems: true,
      items: { type: "integer" as const, minimum: 1, maximum: 7 },
    },
    unavailableDates: {
      type: "array" as const,
      uniqueItems: true,
      items: calendarDateSchema,
    },
    availableDateOverrides: {
      type: "array" as const,
      uniqueItems: true,
      items: calendarDateSchema,
    },
    effectiveFrom: calendarDateSchema,
    effectiveUntil: calendarDateSchema,
    confirmation: {
      type: "object" as const,
      additionalProperties: false,
      required: ["source", "reference"],
      properties: {
        source: { type: "string" as const, const: "USER" },
        reference: { type: "string" as const, minLength: 1 },
      },
    },
  },
};

export function isOfficialPlanDraft(plan?: {
  status?: string;
  sourceType?: string;
  planningMode?: string;
  generationMetadata?: Record<string, unknown> | null;
} | null): boolean {
  return plan?.status === "DRAFT" && plan.sourceType === "TEMPLATE" &&
    plan.planningMode !== "ROLLING" && Boolean(plan.generationMetadata?.planTemplate);
}

export type OfficialPlanStart<Plan> = {
  plan: Plan;
  startDate: string;
  earliestStartDate: string;
  calendarTimeZone: string;
  targetRaceDate?: string;
  revision: string;
};

export function officialPlanTargetRaceDate(metadata: unknown): string | undefined {
  const raceDate = (metadata as {
    planTemplate?: { targetRace?: { raceDate?: unknown } };
  } | null)?.planTemplate?.targetRace?.raceDate;
  return isCalendarDate(raceDate) ? raceDate : undefined;
}

export function isCalendarDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}

export function assertCalendarTimeZone(value: string): void {
  new Intl.DateTimeFormat("en", { timeZone: value }).format(0);
}

/** UTC is used only as a civil-date arithmetic container, never as an athlete instant. */
export function addCalendarDays(date: string, days: number): string {
  if (!isCalendarDate(date) || !Number.isInteger(days))
    throw new Error("Invalid calendar date or offset");
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function draftWorkoutPosition(
  startDate: string,
  date: string,
  workoutsOnDate: ReadonlyArray<{ sessionIndex?: number | null }>,
) {
  const dayOffset =
    (Date.parse(`${date}T00:00:00Z`) -
      Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000;
  return {
    weekIndex: Math.floor(dayOffset / 7) + 1,
    dayIndex: dayOffset % 7 + 1,
    sessionIndex: Math.max(0, ...workoutsOnDate.map((workout) => workout.sessionIndex ?? 1)) + 1,
  };
}

export function calendarIsoWeekday(date: string): number {
  if (!isCalendarDate(date)) throw new Error("Invalid calendar date");
  return new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
}

export function parseScheduleConstraints(
  raw: unknown,
): ScheduleConstraints | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("Invalid schedule constraints");
  const v = raw as Record<string, unknown>;
  const keys = [
    "version",
    "revision",
    "calendarTimeZone",
    "fixedRestWeekdays",
    "unavailableDates",
    "availableDateOverrides",
    "effectiveFrom",
    "effectiveUntil",
    "confirmation",
  ];
  if (
    Object.keys(v).some((k) => !keys.includes(k)) ||
    v.version !== 1 ||
    !Number.isInteger(v.revision) ||
    Number(v.revision) < 1 ||
    typeof v.calendarTimeZone !== "string" ||
    !v.calendarTimeZone.trim() ||
    !isCalendarDate(v.effectiveFrom) ||
    (v.effectiveUntil !== undefined &&
      (!isCalendarDate(v.effectiveUntil) || v.effectiveUntil < v.effectiveFrom))
  )
    throw new Error("Invalid schedule constraints");
  assertCalendarTimeZone(v.calendarTimeZone);
  if (
    !Array.isArray(v.fixedRestWeekdays) ||
    v.fixedRestWeekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7) ||
    new Set(v.fixedRestWeekdays).size !== v.fixedRestWeekdays.length
  )
    throw new Error("Invalid rest weekdays");
  for (const key of ["unavailableDates", "availableDateOverrides"])
    if (
      !Array.isArray(v[key]) ||
      v[key].some((d) => !isCalendarDate(d)) ||
      new Set(v[key]).size !== v[key].length
    )
      throw new Error("Invalid calendar exceptions");
  if (
    (v.availableDateOverrides as string[]).some((d) =>
      (v.unavailableDates as string[]).includes(d),
    )
  )
    throw new Error("Conflicting calendar exceptions");
  const confirmation = v.confirmation as Record<string, unknown> | undefined;
  if (
    !confirmation ||
    confirmation.source !== "USER" ||
    typeof confirmation.reference !== "string" ||
    !confirmation.reference.trim() ||
    Object.keys(confirmation).some((k) => !["source", "reference"].includes(k))
  )
    throw new Error("User confirmation reference is required");
  return v as ScheduleConstraints;
}

export type ScheduleConflict = {
  code: "FIXED_REST_DAY" | "UNAVAILABLE_DATE";
  date: string;
  workoutIndex: number;
};

export type CalendarIsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export function scheduleDateConflict(
  date: string,
  constraints?: ScheduleConstraints,
): ScheduleConflict["code"] | null {
  if (
    !constraints ||
    date < constraints.effectiveFrom ||
    (constraints.effectiveUntil && date > constraints.effectiveUntil)
  )
    return null;
  if (constraints.unavailableDates.includes(date)) return "UNAVAILABLE_DATE";
  if (
    constraints.fixedRestWeekdays.includes(calendarIsoWeekday(date)) &&
    !constraints.availableDateOverrides.includes(date)
  )
    return "FIXED_REST_DAY";
  return null;
}

export function projectPlanCalendar<
  T extends { weekIndex: number; dayIndex: number; sessionIndex?: number },
>(input: {
  periodWeeks: number;
  startDate: string;
  calendarTimeZone: string;
  workouts: T[];
  constraints?: ScheduleConstraints;
  firstDayOfWeek?: CalendarIsoWeekday;
}) {
  if (
    !Number.isInteger(input.periodWeeks) ||
    input.periodWeeks < 1 ||
    input.periodWeeks > 520
  )
    throw new Error("Invalid plan period");
  assertCalendarTimeZone(input.calendarTimeZone);
  const constraints = parseScheduleConstraints(input.constraints);
  if (constraints && constraints.calendarTimeZone !== input.calendarTimeZone)
    throw new Error("Calendar time zone does not match constraints");
  const endDate = addCalendarDays(input.startDate, input.periodWeeks * 7 - 1);
  const conflicts: ScheduleConflict[] = [];
  const workouts = input.workouts.map((workout, workoutIndex) => {
    if (
      !Number.isInteger(workout.weekIndex) ||
      workout.weekIndex < 1 ||
      workout.weekIndex > input.periodWeeks ||
      !Number.isInteger(workout.dayIndex) ||
      workout.dayIndex < 1 ||
      workout.dayIndex > 7
    )
      throw new Error("Workout lies outside plan period");
    const dayOffset = (workout.weekIndex - 1) * 7 + workout.dayIndex - 1;
    const date = addCalendarDays(input.startDate, dayOffset);
    const code = scheduleDateConflict(date, constraints);
    if (code) conflicts.push({ code, date, workoutIndex });
    return {
      workout,
      workoutIndex,
      dayOffset,
      date,
      isoWeekday: calendarIsoWeekday(date),
    };
  });
  const weeks = [];
  const firstDayOfWeek = input.firstDayOfWeek ?? 1;
  for (
    let weekStart = addCalendarDays(
      input.startDate,
      -((calendarIsoWeekday(input.startDate) - firstDayOfWeek + 7) % 7),
    );
    weekStart <= endDate;
    weekStart = addCalendarDays(weekStart, 7)
  ) {
    weeks.push({
      startDate: weekStart,
      days: Array.from({ length: 7 }, (_, index) => {
        const date = addCalendarDays(weekStart, index);
        return {
          date,
          isoWeekday: ((firstDayOfWeek + index - 1) % 7) + 1,
          inPlan: date >= input.startDate && date <= endDate,
          workouts: workouts.filter((w) => w.date === date),
          conflicts: conflicts.filter((c) => c.date === date),
        };
      }),
    });
  }
  return {
    startDate: input.startDate,
    endDate,
    calendarTimeZone: input.calendarTimeZone,
    workouts,
    weeks,
    conflicts,
  };
}

export type ScheduleQualityContractTransition = (
  | { mode: "INHERIT" }
  | { mode: "REPLACE_ALLOWED_DAYS"; allowedDays: number[] | null }
) & {
  /** Only explicitly confirmed availability changes replace inherited budgets. */
  maxDailyMinutes?: number;
  maxTrainingDaysPerWeek?: number;
};

/** Replacement is explicit: the legacy contract never implies weekday provenance. */
export function resolveScheduleQualityContract(
  contract: PlanQualityContract | undefined,
  transition: ScheduleQualityContractTransition,
): PlanQualityContract | undefined {
  if (
    !transition ||
    !["INHERIT", "REPLACE_ALLOWED_DAYS"].includes(transition.mode) ||
    Object.keys(transition).some(
      (key) =>
        ![
          "mode",
          "maxDailyMinutes",
          "maxTrainingDaysPerWeek",
          ...(transition.mode === "REPLACE_ALLOWED_DAYS"
            ? ["allowedDays"]
            : []),
        ].includes(key),
    ) ||
    (transition.mode === "REPLACE_ALLOWED_DAYS" &&
      transition.allowedDays !== null &&
      (!Array.isArray(transition.allowedDays) ||
        !transition.allowedDays.length ||
        transition.allowedDays.some(
          (d) => !Number.isInteger(d) || d < 1 || d > 7,
        )))
  )
    throw new Error("Invalid quality contract transition");
  const next = { ...contract };
  if (transition.mode === "REPLACE_ALLOWED_DAYS") {
    delete next.allowedDays;
    if (transition.allowedDays !== null)
      next.allowedDays = transition.allowedDays;
  }
  if (transition.maxDailyMinutes !== undefined)
    next.maxDailyMinutes = transition.maxDailyMinutes;
  if (transition.maxTrainingDaysPerWeek !== undefined)
    next.maxTrainingDaysPerWeek = transition.maxTrainingDaysPerWeek;
  return Object.keys(next).length ? parsePlanQualityContract(next) : undefined;
}

function scheduleMetadataRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Replay explicit availability changes; a later rest-only revision never activates a future budget. */
export function createScheduleRuleResolver(metadata: unknown) {
  const current = scheduleMetadataRecord(metadata);
  const history = Array.isArray(current.scheduleConstraintHistory)
    ? current.scheduleConstraintHistory.map(scheduleMetadataRecord)
    : [];
  const versions = [...history, current];
  const baseline = parsePlanQualityContract(
    versions[0].qualityContract ?? undefined,
  );
  const inherited = {
    ...parsePlanQualityContract(current.qualityContract ?? undefined),
  };
  delete inherited.maxDailyMinutes;
  delete inherited.maxTrainingDaysPerWeek;
  delete inherited.allowedDays;
  if (baseline?.maxDailyMinutes !== undefined)
    inherited.maxDailyMinutes = baseline.maxDailyMinutes;
  if (baseline?.maxTrainingDaysPerWeek !== undefined)
    inherited.maxTrainingDaysPerWeek = baseline.maxTrainingDaysPerWeek;
  if (baseline?.allowedDays !== undefined)
    inherited.allowedDays = baseline.allowedDays;
  const parsed = versions.map((version) => {
    const rules = parseScheduleConstraints(
      version.scheduleConstraints ?? undefined,
    );
    const transition = scheduleMetadataRecord(
      version.qualityContractTransition,
    );
    const patch: Partial<PlanQualityContract> = {};
    for (const key of ["maxDailyMinutes", "maxTrainingDaysPerWeek"] as const) {
      if (transition[key] === undefined) continue;
      patch[key] = parsePlanQualityContract({ [key]: transition[key] })![key];
    }
    let clearAllowedDays = false;
    if (transition.mode === "REPLACE_ALLOWED_DAYS") {
      const replaced = resolveScheduleQualityContract(
        undefined,
        transition as ScheduleQualityContractTransition,
      );
      clearAllowedDays = transition.allowedDays === null;
      if (replaced?.allowedDays) patch.allowedDays = replaced.allowedDays;
    } else if (
      !Object.prototype.hasOwnProperty.call(
        version,
        "qualityContractTransition",
      )
    ) {
      // Legacy snapshots predate transition provenance; their saved relative rule remains authoritative.
      const saved = parsePlanQualityContract(
        version.qualityContract ?? undefined,
      );
      clearAllowedDays = saved?.allowedDays === undefined;
      if (saved?.allowedDays) patch.allowedDays = saved.allowedDays;
    }
    return { rules, patch, clearAllowedDays };
  });
  return (date: string) => {
    const qualityContract = { ...inherited };
    let constraints: ScheduleConstraints | undefined;
    for (const { rules, patch, clearAllowedDays } of parsed) {
      if (
        !rules ||
        date < rules.effectiveFrom ||
        (rules.effectiveUntil && date > rules.effectiveUntil)
      )
        continue;
      constraints = rules;
      if (clearAllowedDays) delete qualityContract.allowedDays;
      Object.assign(qualityContract, patch);
    }
    return {
      constraints,
      qualityContract: Object.keys(qualityContract).length
        ? qualityContract
        : undefined,
    };
  };
}

export function resolveScheduleRulesAtDate(metadata: unknown, date: string) {
  return createScheduleRuleResolver(metadata)(date);
}

/** Store one version of the existing rules and retain the explicit origin of each budget change. */
export function transitionScheduleMetadata(
  raw: unknown,
  constraints: ScheduleConstraints,
  transition: ScheduleQualityContractTransition,
): Record<string, unknown> {
  const metadata = scheduleMetadataRecord(raw);
  const contract = resolveScheduleQualityContract(
    parsePlanQualityContract(metadata.qualityContract ?? undefined),
    transition,
  );
  const next = {
    ...metadata,
    scheduleConstraints: constraints,
    qualityContract: contract ?? {},
    qualityContractTransition: transition,
    scheduleConstraintHistory: [
      ...(Array.isArray(metadata.scheduleConstraintHistory)
        ? metadata.scheduleConstraintHistory
        : []),
      {
        scheduleConstraints: metadata.scheduleConstraints ?? null,
        qualityContract: metadata.qualityContract ?? null,
        qualityContractTransition: metadata.qualityContractTransition ?? null,
      },
    ],
  };
  next.qualityContract =
    resolveScheduleRulesAtDate(next, constraints.effectiveFrom)
      .qualityContract ?? {};
  return next;
}

export type ScheduleRulePeriod = {
  from: string;
  to: string;
  scheduleConstraints: ScheduleConstraints | null;
  /** Relative 1-based plan-week offsets; null means no relative-day restriction. */
  allowedDays: number[] | null;
  availability: Pick<
    PlanQualityContract,
    "maxDailyMinutes" | "maxMinutesByIsoWeekday" | "maxTrainingDaysPerWeek"
  >;
};

/** Exact civil-date segments derived from the same rule history used by calendar writers. */
export function scheduleRulePeriods(
  metadata: unknown,
  from: string,
  to: string,
): ScheduleRulePeriod[] {
  if (!isCalendarDate(from) || !isCalendarDate(to) || to < from)
    throw new Error("Invalid schedule rule range");
  const current = scheduleMetadataRecord(metadata);
  const versions = [
    ...(Array.isArray(current.scheduleConstraintHistory)
      ? current.scheduleConstraintHistory
      : []),
    current,
  ];
  const boundaries = new Set([from, addCalendarDays(to, 1)]);
  for (const version of versions) {
    const rules = parseScheduleConstraints(
      scheduleMetadataRecord(version).scheduleConstraints ?? undefined,
    );
    for (const boundary of [
      rules?.effectiveFrom,
      rules?.effectiveUntil
        ? addCalendarDays(rules.effectiveUntil, 1)
        : undefined,
    ])
      if (boundary && boundary > from && boundary <= to)
        boundaries.add(boundary);
  }
  const sorted = [...boundaries].sort();
  const rulesAt = createScheduleRuleResolver(metadata);
  return sorted.slice(0, -1).map((date, index) => {
    const rules = rulesAt(date);
    return {
      from: date,
      to: addCalendarDays(sorted[index + 1], -1),
      scheduleConstraints: rules.constraints ?? null,
      allowedDays: rules.qualityContract?.allowedDays ?? null,
      availability: {
        ...(rules.qualityContract?.maxMinutesByIsoWeekday
          ? { maxMinutesByIsoWeekday: rules.qualityContract.maxMinutesByIsoWeekday }
          : {}),
        ...(rules.qualityContract?.maxDailyMinutes !== undefined
          ? { maxDailyMinutes: rules.qualityContract.maxDailyMinutes }
          : {}),
        ...(rules.qualityContract?.maxTrainingDaysPerWeek !== undefined
          ? {
              maxTrainingDaysPerWeek:
                rules.qualityContract.maxTrainingDaysPerWeek,
            }
          : {}),
      },
    };
  });
}

export type ScheduledPlanWorkout = {
  id: string;
  dayOffset: number;
  scheduledDate?: string | null;
  status: string;
  durationSeconds?: number | null;
};

/** Evaluate final persisted dates, including combined sessions on changed days. */
export function assessPlanSchedule(input: {
  startDate: string;
  periodWeeks: number | null;
  planningMode?: "FIXED" | "ROLLING";
  workouts: ScheduledPlanWorkout[];
  changedWorkoutIds: string[];
  constraints?: ScheduleConstraints;
  qualityContract?: PlanQualityContract;
  projectDates?: boolean;
  scheduleRuleMetadata?: unknown;
}) {
  const issues: Array<{ code: string; date?: string; workoutId?: string }> = [];
  const touched = new Set(input.changedWorkoutIds);
  const scheduledWorkouts = input.workouts.flatMap((w) => {
    const date = input.projectDates
      ? addCalendarDays(input.startDate, w.dayOffset)
      : (w.scheduledDate ?? null);
    return date ? [{ ...w, resolvedDate: date }] : [];
  });
  const rulesAt = input.scheduleRuleMetadata
    ? createScheduleRuleResolver(input.scheduleRuleMetadata)
    : (_date: string) => ({
        constraints: input.constraints,
        qualityContract: input.qualityContract,
      });
  const dates = new Set<string>();
  const planWeeks = new Map<string, Set<string>>();
  const weekOf = (w: ScheduledPlanWorkout & { resolvedDate: string }) =>
    input.planningMode === "ROLLING"
      ? addCalendarDays(w.resolvedDate, 1 - calendarIsoWeekday(w.resolvedDate))
      : String(Math.floor(w.dayOffset / 7));
  for (const w of scheduledWorkouts) {
    if (!touched.has(w.id)) continue;
    const date = w.resolvedDate;
    dates.add(date);
    const week = weekOf(w);
    if (!planWeeks.has(week)) planWeeks.set(week, new Set());
    planWeeks.get(week)!.add(date);
    if (
      w.dayOffset < 0 ||
      (input.planningMode !== "ROLLING" &&
        (input.periodWeeks == null || w.dayOffset >= input.periodWeeks * 7)) ||
      !Number.isInteger(w.dayOffset)
    )
      issues.push({ code: "OUTSIDE_PLAN", date, workoutId: w.id });
    if (date !== addCalendarDays(input.startDate, w.dayOffset))
      issues.push({ code: "DATE_POSITION_MISMATCH", date, workoutId: w.id });
    const rules = rulesAt(date);
    const code = scheduleDateConflict(date, rules.constraints);
    if (code) issues.push({ code, date, workoutId: w.id });
    if (
      rules.qualityContract?.allowedDays &&
      !rules.qualityContract.allowedDays.includes((w.dayOffset % 7) + 1)
    )
      issues.push({ code: "UNAVAILABLE_DAY", date, workoutId: w.id });
  }
  for (const date of dates) {
    const contract = rulesAt(date).qualityContract;
    const daily = scheduledWorkouts.filter(
      (w) => !["MOVED", "SKIPPED"].includes(w.status) && w.resolvedDate === date,
    );
    const limit = planRaceWeekAt(contract, input.startDate, date)
      ? undefined
      : planDailyMinuteLimit(contract, calendarIsoWeekday(date));
    if (
      limit !== undefined &&
      daily.reduce((sum, w) => sum + (w.durationSeconds ?? 0), 0) >
        planDailyMinuteHardLimit(limit) * 60
    )
      issues.push({ code: "DAILY_TIME_BUDGET", date });
  }
  for (const [week, changedDates] of planWeeks) {
    const days = new Set(
      scheduledWorkouts
        .filter(
          (w) => !["MOVED", "SKIPPED"].includes(w.status) && weekOf(w) === week,
        )
        .map((w) => w.dayOffset),
    );
    if (
      [...changedDates].some((date) => {
        const maxDays = rulesAt(date).qualityContract?.maxTrainingDaysPerWeek;
        return maxDays !== undefined && days.size > maxDays;
      })
    )
      issues.push({ code: "WEEKLY_DAY_BUDGET" });
  }
  return { valid: issues.length === 0, issues };
}

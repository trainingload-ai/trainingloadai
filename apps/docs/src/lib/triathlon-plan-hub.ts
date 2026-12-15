export const TRIATHLON_PLAN_PATH = "/triathlon-training-plan";
export const TRIATHLON_PLAN_OG_IMAGE = "/og/triathlon-training-plan.png";

export const TRIATHLON_DISTANCE_IDS = [
  "sprint",
  "olympic",
  "half_70_3",
  "full_140_6",
] as const;

export type TriathlonDistanceId = (typeof TRIATHLON_DISTANCE_IDS)[number];

export const TRIATHLON_LIMITER_IDS = [
  "balanced",
  "swim",
  "bike",
  "run",
] as const;

export type TriathlonLimiterId = (typeof TRIATHLON_LIMITER_IDS)[number];

export type TriathlonReadinessStatus = "on_target" | "stretch";

export type TriathlonBrickFormatId =
  | "sprint_short"
  | "olympic_race_pace"
  | "half_aerobic_transition"
  | "full_endurance_brick";

export type TriathlonDistanceConfig = {
  id: TriathlonDistanceId;
  swimMeters: number;
  bikeKm: number;
  bikeMiles: number;
  runKm: number;
  runMiles: number;
  planWeeksMin: number;
  planWeeksMax: number;
  recommendedHoursMin: number;
  recommendedHoursMax: number;
  minFloorHours: number;
  targetWeeklyTssMin: number;
  targetWeeklyTssMax: number;
  peakCtlMin: number;
  peakCtlMax: number;
  brickFormatId: TriathlonBrickFormatId;
  brickBikeMin: number;
  brickRunMin: number;
  deepPlanHref: string;
  secondaryPlanHref: string;
  stepDownDistance: TriathlonDistanceId | null;
};

export const MIN_WEEKLY_HOURS = 3;
export const MAX_WEEKLY_HOURS = 22;
export const WEEKLY_HOURS_STEP = 0.5;

export const TRIATHLON_DISTANCES: Readonly<
  Record<TriathlonDistanceId, TriathlonDistanceConfig>
> = {
  sprint: {
    id: "sprint",
    swimMeters: 750,
    bikeKm: 20,
    bikeMiles: 12.4,
    runKm: 5,
    runMiles: 3.1,
    planWeeksMin: 8,
    planWeeksMax: 12,
    recommendedHoursMin: 4,
    recommendedHoursMax: 6,
    minFloorHours: 4,
    targetWeeklyTssMin: 200,
    targetWeeklyTssMax: 350,
    peakCtlMin: 35,
    peakCtlMax: 50,
    brickFormatId: "sprint_short",
    brickBikeMin: 40,
    brickRunMin: 15,
    deepPlanHref: "#beginner-sprint-program",
    secondaryPlanHref: "/5k-training-plan",
    stepDownDistance: null,
  },
  olympic: {
    id: "olympic",
    swimMeters: 1500,
    bikeKm: 40,
    bikeMiles: 24.8,
    runKm: 10,
    runMiles: 6.2,
    planWeeksMin: 12,
    planWeeksMax: 16,
    recommendedHoursMin: 6,
    recommendedHoursMax: 9,
    minFloorHours: 6,
    targetWeeklyTssMin: 350,
    targetWeeklyTssMax: 550,
    peakCtlMin: 50,
    peakCtlMax: 70,
    brickFormatId: "olympic_race_pace",
    brickBikeMin: 75,
    brickRunMin: 25,
    deepPlanHref: "/olympic-triathlon-training-plan",
    secondaryPlanHref: "/brick-workout",
    stepDownDistance: "sprint",
  },
  half_70_3: {
    id: "half_70_3",
    swimMeters: 1900,
    bikeKm: 90,
    bikeMiles: 56,
    runKm: 21.1,
    runMiles: 13.1,
    planWeeksMin: 16,
    planWeeksMax: 20,
    recommendedHoursMin: 8,
    recommendedHoursMax: 12,
    minFloorHours: 8,
    targetWeeklyTssMin: 480,
    targetWeeklyTssMax: 750,
    peakCtlMin: 65,
    peakCtlMax: 90,
    brickFormatId: "half_aerobic_transition",
    brickBikeMin: 120,
    brickRunMin: 35,
    deepPlanHref: "/ironman-70-3-training-plan",
    secondaryPlanHref: "/brick-workout",
    stepDownDistance: "olympic",
  },
  full_140_6: {
    id: "full_140_6",
    swimMeters: 3800,
    bikeKm: 180,
    bikeMiles: 112,
    runKm: 42.2,
    runMiles: 26.2,
    planWeeksMin: 24,
    planWeeksMax: 30,
    recommendedHoursMin: 12,
    recommendedHoursMax: 18,
    minFloorHours: 10,
    targetWeeklyTssMin: 650,
    targetWeeklyTssMax: 1050,
    peakCtlMin: 85,
    peakCtlMax: 115,
    brickFormatId: "full_endurance_brick",
    brickBikeMin: 180,
    brickRunMin: 45,
    deepPlanHref: "/ironman-training-plan",
    secondaryPlanHref: "/ironman-70-3-training-plan",
    stepDownDistance: "half_70_3",
  },
};

export type TriathlonMatcherInput = {
  distance: TriathlonDistanceId;
  weeklyHours: number;
  limiter: TriathlonLimiterId;
};

export const DEFAULT_TRIATHLON_MATCHER_STATE: TriathlonMatcherInput = {
  distance: "olympic",
  weeklyHours: 7,
  limiter: "balanced",
};

type DisciplineSplitRatio = {
  swim: number;
  bike: number;
  run: number;
};

const LIMITER_SPLIT_RATIOS: Readonly<
  Record<TriathlonLimiterId, DisciplineSplitRatio>
> = {
  balanced: { swim: 0.2, bike: 0.48, run: 0.32 },
  swim: { swim: 0.26, bike: 0.44, run: 0.3 },
  bike: { swim: 0.17, bike: 0.55, run: 0.28 },
  run: { swim: 0.17, bike: 0.45, run: 0.38 },
};

export type DisciplineAllocation = {
  hours: number;
  pct: number;
  sessions: number;
};

export type TriathlonMatcherResult = {
  distance: TriathlonDistanceId;
  limiter: TriathlonLimiterId;
  weeklyHours: number;
  planWeeksMin: number;
  planWeeksMax: number;
  recommendedWeeks: number;
  readiness: TriathlonReadinessStatus;
  minFloorHours: number;
  recommendedHoursMin: number;
  recommendedHoursMax: number;
  stepDownDistance: TriathlonDistanceId | null;
  swim: DisciplineAllocation;
  bike: DisciplineAllocation;
  run: DisciplineAllocation;
  totalSessions: number;
  brickFormatId: TriathlonBrickFormatId;
  brickBikeMin: number;
  brickRunMin: number;
  estimatedWeeklyTssMin: number;
  estimatedWeeklyTssMax: number;
  estimatedPeakCtl: number;
  targetPeakCtlMin: number;
  targetPeakCtlMax: number;
  deepPlanHref: string;
  secondaryPlanHref: string;
};

export function isValidWeeklyHours(value: number | null): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= MIN_WEEKLY_HOURS &&
    value <= MAX_WEEKLY_HOURS
  );
}

export function clampWeeklyHours(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_TRIATHLON_MATCHER_STATE.weeklyHours;
  const clamped = Math.min(MAX_WEEKLY_HOURS, Math.max(MIN_WEEKLY_HOURS, value));
  return Math.round(clamped * 2) / 2;
}

function computeSwimSessions(swimHours: number, limiter: TriathlonLimiterId): number {
  let base = swimHours < 2.2 ? 2 : swimHours < 3.6 ? 3 : 4;
  if (limiter === "swim" && swimHours >= 1.4 && base < 4) {
    base += 1;
  }
  return base;
}

function computeBikeSessions(bikeHours: number, limiter: TriathlonLimiterId): number {
  let base = bikeHours < 2.2 ? 2 : bikeHours < 5.0 ? 3 : bikeHours < 8.5 ? 4 : 5;
  if (limiter === "bike" && bikeHours >= 3.2 && base < 5) {
    base += 1;
  }
  return base;
}

function computeRunSessions(runHours: number, limiter: TriathlonLimiterId): number {
  let base = runHours < 1.8 ? 2 : runHours < 3.6 ? 3 : runHours < 5.8 ? 4 : 5;
  if (limiter === "run" && runHours >= 2.2 && base < 5) {
    base += 1;
  }
  return base;
}

function roundToNearestTen(value: number): number {
  return Math.round(value / 10) * 10;
}

export function calculateTriathlonPlanMatch(
  input: TriathlonMatcherInput,
): TriathlonMatcherResult | null {
  if (!isValidWeeklyHours(input.weeklyHours)) return null;

  const config = TRIATHLON_DISTANCES[input.distance];
  const split = LIMITER_SPLIT_RATIOS[input.limiter];
  const weeklyHours = Math.round(input.weeklyHours * 10) / 10;

  // Allocate tenths of an hour so swim + bike + run always sums cleanly to weeklyHours.
  const totalTenths = Math.round(weeklyHours * 10);
  const swimTenths = Math.round(totalTenths * split.swim);
  const runTenths = Math.round(totalTenths * split.run);
  const bikeTenths = totalTenths - swimTenths - runTenths;

  const swimHours = swimTenths / 10;
  const bikeHours = bikeTenths / 10;
  const runHours = runTenths / 10;

  const swimPct = Math.round((swimTenths / totalTenths) * 100);
  const runPct = Math.round((runTenths / totalTenths) * 100);
  const bikePct = 100 - swimPct - runPct;

  const swimSessions = computeSwimSessions(swimHours, input.limiter);
  const bikeSessions = computeBikeSessions(bikeHours, input.limiter);
  const runSessions = computeRunSessions(runHours, input.limiter);

  const readiness: TriathlonReadinessStatus =
    weeklyHours < config.minFloorHours ? "stretch" : "on_target";

  // Lower available hours within the target window recommend the longer build timeline.
  const recommendedWeeks =
    weeklyHours < config.recommendedHoursMin
      ? config.planWeeksMax
      : weeklyHours >= config.recommendedHoursMax
        ? config.planWeeksMin
        : Math.round(
            config.planWeeksMax -
              ((weeklyHours - config.recommendedHoursMin) /
                Math.max(1, config.recommendedHoursMax - config.recommendedHoursMin)) *
                (config.planWeeksMax - config.planWeeksMin),
          );

  // Aerobic triathlon builds average ~50-66 TSS/hr across Zone 2 volume + 1-2 quality blocks.
  const estimatedWeeklyTssMin = roundToNearestTen(weeklyHours * 50);
  const estimatedWeeklyTssMax = roundToNearestTen(weeklyHours * 66);
  const midpointWeeklyTss = (estimatedWeeklyTssMin + estimatedWeeklyTssMax) / 2;
  const estimatedPeakCtl = Math.round(midpointWeeklyTss / 7);

  return {
    distance: input.distance,
    limiter: input.limiter,
    weeklyHours,
    planWeeksMin: config.planWeeksMin,
    planWeeksMax: config.planWeeksMax,
    recommendedWeeks,
    readiness,
    minFloorHours: config.minFloorHours,
    recommendedHoursMin: config.recommendedHoursMin,
    recommendedHoursMax: config.recommendedHoursMax,
    stepDownDistance: config.stepDownDistance,
    swim: { hours: swimHours, pct: swimPct, sessions: swimSessions },
    bike: { hours: bikeHours, pct: bikePct, sessions: bikeSessions },
    run: { hours: runHours, pct: runPct, sessions: runSessions },
    totalSessions: swimSessions + bikeSessions + runSessions,
    brickFormatId: config.brickFormatId,
    brickBikeMin: config.brickBikeMin,
    brickRunMin: config.brickRunMin,
    estimatedWeeklyTssMin,
    estimatedWeeklyTssMax,
    estimatedPeakCtl,
    targetPeakCtlMin: config.peakCtlMin,
    targetPeakCtlMax: config.peakCtlMax,
    deepPlanHref: config.deepPlanHref,
    secondaryPlanHref: config.secondaryPlanHref,
  };
}

export type SprintSampleDayId =
  | "mon"
  | "tue"
  | "wed"
  | "thu"
  | "fri"
  | "sat"
  | "sun";

export type SprintSampleDayRow = {
  id: SprintSampleDayId;
  durationMin: number;
  tss: number;
  isBrick: boolean;
  isRest: boolean;
};

export const SPRINT_SAMPLE_WEEK_ROWS: readonly SprintSampleDayRow[] = [
  { id: "mon", durationMin: 0, tss: 0, isBrick: false, isRest: true },
  { id: "tue", durationMin: 35, tss: 35, isBrick: false, isRest: false },
  { id: "wed", durationMin: 45, tss: 48, isBrick: false, isRest: false },
  { id: "thu", durationMin: 35, tss: 38, isBrick: false, isRest: false },
  { id: "fri", durationMin: 35, tss: 35, isBrick: false, isRest: false },
  { id: "sat", durationMin: 60, tss: 68, isBrick: true, isRest: false },
  { id: "sun", durationMin: 50, tss: 46, isBrick: false, isRest: false },
];

export const VOLUME_BALANCE_BANDS = [
  { id: "swim", pctMin: 20, pctMax: 20, barPct: 20 },
  { id: "bike", pctMin: 45, pctMax: 50, barPct: 48 },
  { id: "run", pctMin: 30, pctMax: 35, barPct: 32 },
] as const;

export const TRIATHLON_PLAN_RELATED_HREFS = [
  { key: "olympic", href: "/olympic-triathlon-training-plan" },
  { key: "half703", href: "/ironman-70-3-training-plan" },
  { key: "full1406", href: "/ironman-training-plan" },
  { key: "brickWorkout", href: "/brick-workout" },
  { key: "fiveK", href: "/5k-training-plan" },
  { key: "ftp", href: "/ftp-calculator" },
  { key: "zone2", href: "/zone-2-heart-rate-calculator" },
  { key: "tss", href: "/tss-calculator" },
  { key: "pmc", href: "/features/pmc-fitness-chart" },
  { key: "wattsPerKg", href: "/watts-per-kg-calculator" },
  { key: "css", href: "/css-calculator" },
  { key: "swimmingCalories", href: "/swimming-calorie-calculator" },
  { key: "electrolytes", href: "/blog/running-electrolytes" },
] as const;

export function parseTriathlonMatcherQuery(
  params: URLSearchParams,
): TriathlonMatcherInput {
  const rawDistance = params.get("dist");
  const distance: TriathlonDistanceId = (
    TRIATHLON_DISTANCE_IDS as readonly string[]
  ).includes(rawDistance ?? "")
    ? (rawDistance as TriathlonDistanceId)
    : DEFAULT_TRIATHLON_MATCHER_STATE.distance;

  const rawLimiter = params.get("lim");
  const limiter: TriathlonLimiterId = (
    TRIATHLON_LIMITER_IDS as readonly string[]
  ).includes(rawLimiter ?? "")
    ? (rawLimiter as TriathlonLimiterId)
    : DEFAULT_TRIATHLON_MATCHER_STATE.limiter;

  const rawHours = params.get("hrs");
  const parsedHours = rawHours != null && rawHours.trim() !== "" ? Number(rawHours) : NaN;
  const weeklyHours = isValidWeeklyHours(parsedHours)
    ? Math.round(parsedHours * 10) / 10
    : DEFAULT_TRIATHLON_MATCHER_STATE.weeklyHours;

  return { distance, weeklyHours, limiter };
}

export function buildTriathlonMatcherSearch(
  state: TriathlonMatcherInput,
): string {
  const roundedHours = Math.round(state.weeklyHours * 10) / 10;
  if (
    state.distance === DEFAULT_TRIATHLON_MATCHER_STATE.distance &&
    roundedHours === DEFAULT_TRIATHLON_MATCHER_STATE.weeklyHours &&
    state.limiter === DEFAULT_TRIATHLON_MATCHER_STATE.limiter
  ) {
    return "";
  }
  const params = new URLSearchParams();
  params.set("dist", state.distance);
  params.set("hrs", String(roundedHours));
  params.set("lim", state.limiter);
  return `?${params.toString()}`;
}

export type HomeWorkbenchPresetId =
  | "running"
  | "cycling"
  | "swimming"
  | "triathlon"
  | "strength";

export type HomeWidgetSpan = 1 | 2;

export type HomeSectionSpan = 1 | 2;

export type HomeWidgetSportFilter = "all" | "RUN" | "CYCLING" | "SWIM";

export type HomeWidgetType =
  | "preset_weekly_load"
  | "health_metric"
  | "fitness_stat"
  | "threshold_metric"
  | "sport_zones"
  | "deep_analytics"
  | "activity_chart"
  | "strength_summary";

export type HomeWidgetItem = {
  id: string;
  type: HomeWidgetType;
  metricKey?: string;
  span: HomeWidgetSpan;
  sportType?: HomeWidgetSportFilter;
  label?: string;
};

export const HOME_WORKBENCH_SECTION_TITLE_KEYS = [
  "runningAbility",
  "powerAbility",
  "swimmingAbility",
  "zoneDistribution",
  "runningVolume",
  "cyclingVolume",
  "swimmingVolume",
  "triathlonVolume",
  "fitnessCurve",
  "strengthMetrics",
  "recoveryAndHealth",
  "currentState",
  "runningThresholds",
  "cyclingThresholds",
  "swimmingThresholds",
  "triathlonThresholds",
  "thisWeek",
  "strengthStats",
] as const;

export type HomeWorkbenchSectionTitleKey =
  (typeof HOME_WORKBENCH_SECTION_TITLE_KEYS)[number];

export type HomeWorkbenchSectionTitleTranslator = (
  key: HomeWorkbenchSectionTitleKey,
) => string;

export type HomeWorkbenchEnduranceSport = "RUN" | "CYCLING" | "SWIM";

export type RecentSportDurationMap = Partial<
  Record<HomeWorkbenchEnduranceSport, number>
>;

export type HomeWorkbenchSection = {
  id: string;
  title: string;
  titleKey?: HomeWorkbenchSectionTitleKey;
  span?: HomeSectionSpan;
  lockedPreset?: "weekly_load";
  widgets: HomeWidgetItem[];
};

export type HomeLeftSection = HomeWorkbenchSection;

export type HomeWorkbenchLayoutSnapshot = {
  leftSections: HomeWorkbenchSection[];
  rightSections: HomeWorkbenchSection[];
};

export type HomeWorkbenchPresetLayouts = Partial<
  Record<HomeWorkbenchPresetId, HomeWorkbenchLayoutSnapshot>
>;

export type HomeWorkbenchConfig = {
  version: 2;
  presetId: HomeWorkbenchPresetId;
  leftSections: HomeWorkbenchSection[];
  rightSections: HomeWorkbenchSection[];
  /** Per-preset custom layout snapshots saved by the user. */
  presetLayouts?: HomeWorkbenchPresetLayouts;
};

export const HOME_WORKBENCH_PRESET_IDS: readonly HomeWorkbenchPresetId[] = [
  "running",
  "cycling",
  "swimming",
  "triathlon",
  "strength",
] as const;

export type HomeWidgetCatalogCategory =
  | "preset"
  | "analytics"
  | "fitness"
  | "thresholds"
  | "zones"
  | "weekly"
  | "activity"
  | "health"
  | "strength";

export type HomeWidgetCatalogEntry = {
  type: HomeWidgetType;
  metricKey: string;
  defaultSpan: HomeWidgetSpan;
  allowedSpans: readonly HomeWidgetSpan[];
  category: HomeWidgetCatalogCategory;
  sportType?: HomeWidgetSportFilter;
  /** Whether this metric can be scoped to RUN / CYCLING / SWIM when added from the dialog */
  supportsSportFilter?: boolean;
  /** Sports for which this metric is relevant when filtering the catalog */
  relevantSports?: readonly ("RUN" | "CYCLING" | "SWIM" | "STRENGTH" | "HEALTH")[];
  columns: readonly ("left" | "right")[];
};

export const HOME_WORKBENCH_WIDGET_CATALOG: ReadonlyArray<HomeWidgetCatalogEntry> = [
  // Preset special module
  { type: "preset_weekly_load", metricKey: "weekly_load", defaultSpan: 2, allowedSpans: [2], category: "preset", columns: ["left"] },

  // Deep Analytics (consolidated from retired /pmc, /power, /pace, /heart-rate pages — left column charts)
  { type: "deep_analytics", metricKey: "pmcCombined", defaultSpan: 2, allowedSpans: [1, 2], category: "analytics", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "powerCurve", defaultSpan: 2, allowedSpans: [1, 2], category: "analytics", sportType: "CYCLING", supportsSportFilter: true, relevantSports: ["CYCLING", "RUN"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "maxPower", defaultSpan: 2, allowedSpans: [1, 2], category: "analytics", sportType: "CYCLING", supportsSportFilter: true, relevantSports: ["CYCLING", "RUN"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "powerProfile", defaultSpan: 2, allowedSpans: [1, 2], category: "analytics", sportType: "CYCLING", supportsSportFilter: true, relevantSports: ["CYCLING", "RUN"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "paceCurve", defaultSpan: 2, allowedSpans: [1, 2], category: "analytics", sportType: "RUN", relevantSports: ["RUN"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "paceCurve", defaultSpan: 2, allowedSpans: [1, 2], category: "analytics", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "bestDistance", defaultSpan: 1, allowedSpans: [1, 2], category: "analytics", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "deep_analytics", metricKey: "bestDistance", defaultSpan: 1, allowedSpans: [1, 2], category: "analytics", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left", "right"] },
  { type: "deep_analytics", metricKey: "heartRateCurve", defaultSpan: 2, allowedSpans: [1, 2], category: "analytics", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "HEALTH"], columns: ["left"] },

  // Fitness & Load stats (available in both left & right columns)
  { type: "fitness_stat", metricKey: "vo2Max", defaultSpan: 1, allowedSpans: [1, 2], category: "fitness", relevantSports: ["RUN", "CYCLING", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "atl", defaultSpan: 1, allowedSpans: [1, 2], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "ctl", defaultSpan: 1, allowedSpans: [1, 2], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "tsb", defaultSpan: 1, allowedSpans: [1, 2], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "acRatio", defaultSpan: 1, allowedSpans: [1, 2], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "monotony", defaultSpan: 1, allowedSpans: [1, 2], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "intensity", defaultSpan: 1, allowedSpans: [1, 2], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "restDays", defaultSpan: 1, allowedSpans: [1, 2], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekPressure", defaultSpan: 1, allowedSpans: [1, 2], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },

  // Athlete Physiological Thresholds (explicitly differentiated by sport where applicable)
  { type: "threshold_metric", metricKey: "ftp", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "ftp", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "cp", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "cp", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "wPrime", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "wPrime", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "pmax", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "tp", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "tp", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "cs", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "cs", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "dPrime", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "aerobicThresholdPace", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "lthr", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "HEALTH"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "maxHeartRate", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "HEALTH"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "weight", defaultSpan: 1, allowedSpans: [1, 2], category: "thresholds", relevantSports: ["HEALTH", "RUN", "CYCLING"], columns: ["left", "right"] },

  // Sport-specific Pace / Power / HR Zones
  { type: "sport_zones", metricKey: "paceZonesRun", defaultSpan: 1, allowedSpans: [1, 2], category: "zones", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "sport_zones", metricKey: "paceZonesCycling", defaultSpan: 1, allowedSpans: [1, 2], category: "zones", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "sport_zones", metricKey: "paceZonesSwim", defaultSpan: 1, allowedSpans: [1, 2], category: "zones", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left", "right"] },
  { type: "sport_zones", metricKey: "powerZonesCycling", defaultSpan: 1, allowedSpans: [1, 2], category: "zones", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "sport_zones", metricKey: "hrZones", defaultSpan: 1, allowedSpans: [1, 2], category: "zones", sportType: "all", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "sport_zones", metricKey: "hrZonesRun", defaultSpan: 1, allowedSpans: [1, 2], category: "zones", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "sport_zones", metricKey: "hrZonesCycling", defaultSpan: 1, allowedSpans: [1, 2], category: "zones", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "sport_zones", metricKey: "hrZonesSwim", defaultSpan: 1, allowedSpans: [1, 2], category: "zones", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left", "right"] },

  // Weekly sport summary stats (support sportType filtering; speed/pace split by sport at selection time)
  { type: "fitness_stat", metricKey: "weekDistance", defaultSpan: 1, allowedSpans: [1, 2], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekDuration", defaultSpan: 1, allowedSpans: [1, 2], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekCount", defaultSpan: 1, allowedSpans: [1, 2], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekSpeed", defaultSpan: 1, allowedSpans: [1, 2], category: "weekly", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekSpeed", defaultSpan: 1, allowedSpans: [1, 2], category: "weekly", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekSpeed", defaultSpan: 1, allowedSpans: [1, 2], category: "weekly", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekPower", defaultSpan: 1, allowedSpans: [1, 2], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekHeartRate", defaultSpan: 1, allowedSpans: [1, 2], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekClimb", defaultSpan: 1, allowedSpans: [1, 2], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekCalories", defaultSpan: 1, allowedSpans: [1, 2], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },

  // Activity trend charts (support per-card sportType override; speed/pace split by sport at selection time)
  { type: "activity_chart", metricKey: "distance", defaultSpan: 1, allowedSpans: [1, 2], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "duration", defaultSpan: 1, allowedSpans: [1, 2], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "count", defaultSpan: 1, allowedSpans: [1, 2], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "speed", defaultSpan: 1, allowedSpans: [1, 2], category: "activity", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "speed", defaultSpan: 1, allowedSpans: [1, 2], category: "activity", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "speed", defaultSpan: 1, allowedSpans: [1, 2], category: "activity", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "power", defaultSpan: 1, allowedSpans: [1, 2], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "heartRate", defaultSpan: 1, allowedSpans: [1, 2], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "climb", defaultSpan: 1, allowedSpans: [1, 2], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "calories", defaultSpan: 1, allowedSpans: [1, 2], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },

  // 24x7 Health metrics (all 7 unlocked in both columns)
  { type: "health_metric", metricKey: "sleep", defaultSpan: 2, allowedSpans: [1, 2], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "hrv", defaultSpan: 1, allowedSpans: [1, 2], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "restingHeartRate", defaultSpan: 1, allowedSpans: [1, 2], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "stress", defaultSpan: 1, allowedSpans: [1, 2], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "bodyBattery", defaultSpan: 1, allowedSpans: [1, 2], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "spo2", defaultSpan: 1, allowedSpans: [1, 2], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "steps", defaultSpan: 1, allowedSpans: [1, 2], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },

  // Strength metrics (individual metrics, no combined overview box)
  { type: "strength_summary", metricKey: "totalVolumeKg", defaultSpan: 1, allowedSpans: [1, 2], category: "strength", relevantSports: ["STRENGTH"], columns: ["left", "right"] },
  { type: "strength_summary", metricKey: "sessions", defaultSpan: 1, allowedSpans: [1, 2], category: "strength", relevantSports: ["STRENGTH"], columns: ["left", "right"] },
  { type: "strength_summary", metricKey: "totalSets", defaultSpan: 1, allowedSpans: [1, 2], category: "strength", relevantSports: ["STRENGTH"], columns: ["left", "right"] },
];

const VALID_SECTION_TITLE_KEYS = new Set<string>(
  HOME_WORKBENCH_SECTION_TITLE_KEYS,
);

const DEFAULT_SECTION_TITLES: Record<
  HomeWorkbenchSectionTitleKey,
  { zh: string; en: string }
> = {
  runningAbility: { zh: "跑步能力", en: "Running Ability" },
  powerAbility: { zh: "功率能力", en: "Power Capability" },
  swimmingAbility: { zh: "游泳能力", en: "Swimming Ability" },
  zoneDistribution: { zh: "区间分布", en: "Zone Distribution" },
  runningVolume: { zh: "跑量趋势", en: "Running Volume" },
  cyclingVolume: { zh: "骑行量", en: "Cycling Volume" },
  swimmingVolume: { zh: "游泳量", en: "Swimming Volume" },
  triathlonVolume: { zh: "三项训练量", en: "Multisport Volume" },
  fitnessCurve: { zh: "体能曲线（PMC）", en: "Fitness Curve (PMC)" },
  strengthMetrics: { zh: "力量指标", en: "Strength Metrics" },
  recoveryAndHealth: { zh: "恢复与健康", en: "Recovery & Health" },
  currentState: { zh: "当前状态", en: "Current State" },
  runningThresholds: { zh: "跑步阈值", en: "Running Thresholds" },
  cyclingThresholds: { zh: "骑行阈值", en: "Cycling Thresholds" },
  swimmingThresholds: { zh: "游泳阈值", en: "Swimming Thresholds" },
  triathlonThresholds: { zh: "三项阈值", en: "Multisport Thresholds" },
  thisWeek: { zh: "本周", en: "This Week" },
  strengthStats: { zh: "力量周频次", en: "Strength Stats" },
};

export function isHomeWorkbenchSectionTitleKey(
  value: unknown,
): value is HomeWorkbenchSectionTitleKey {
  return typeof value === "string" && VALID_SECTION_TITLE_KEYS.has(value);
}

function resolveSectionTitle(
  key: HomeWorkbenchSectionTitleKey,
  locale: string,
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator,
): string {
  const translated = translateSectionTitle?.(key);
  if (typeof translated === "string" && translated.trim().length > 0) {
    return translated;
  }
  return locale.startsWith("zh")
    ? DEFAULT_SECTION_TITLES[key].zh
    : DEFAULT_SECTION_TITLES[key].en;
}

const SPORT_TOKEN_PRESET_MAP: Readonly<Record<string, HomeWorkbenchPresetId>> = {
  // Running family
  RUN: "running",
  RUNNING: "running",
  TRAIL_RUN: "running",
  TRAIL_RUNNING: "running",
  TREADMILL: "running",
  TREADMILL_RUNNING: "running",
  TRACK_RUNNING: "running",
  VIRTUAL_RUN: "running",
  INDOOR_RUNNING: "running",
  ROAD_RUNNING: "running",
  JOGGING: "running",
  // Cycling family
  CYCLING: "cycling",
  BIKE: "cycling",
  BIKING: "cycling",
  RIDE: "cycling",
  RIDING: "cycling",
  ROAD_CYCLING: "cycling",
  INDOOR_CYCLING: "cycling",
  VIRTUAL_RIDE: "cycling",
  VIRTUAL_CYCLING: "cycling",
  MOUNTAIN_BIKE: "cycling",
  MTB: "cycling",
  GRAVEL_CYCLING: "cycling",
  SPINNING: "cycling",
  // Swimming family
  SWIM: "swimming",
  SWIMMING: "swimming",
  POOL_SWIM: "swimming",
  POOL_SWIMMING: "swimming",
  LAP_SWIMMING: "swimming",
  OPEN_WATER: "swimming",
  OPEN_WATER_SWIM: "swimming",
  OPEN_WATER_SWIMMING: "swimming",
  // Strength family
  STRENGTH: "strength",
  STRENGTH_TRAINING: "strength",
  GYM: "strength",
  WEIGHT_TRAINING: "strength",
  WEIGHTLIFTING: "strength",
  RESISTANCE_TRAINING: "strength",
  CROSSFIT: "strength",
  FUNCTIONAL_STRENGTH: "strength",
  // Triathlon / multisport family
  TRIATHLON: "triathlon",
  TRI: "triathlon",
  MULTISPORT: "triathlon",
  MULTI_SPORT: "triathlon",
  DUATHLON: "triathlon",
  AQUATHLON: "triathlon",
};

function isEnduranceSport(sport: string): sport is HomeWorkbenchEnduranceSport {
  return sport === "RUN" || sport === "CYCLING" || sport === "SWIM";
}

function normalizeSportToken(raw: string): string {
  return String(raw)
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
}

export function extractPreferredEnduranceSports(
  preferredSports?: readonly string[] | null,
): HomeWorkbenchEnduranceSport[] {
  const unique = Array.from(
    new Set((preferredSports ?? []).map(normalizeSportToken).filter(Boolean)),
  );
  return unique.filter(isEnduranceSport);
}

/**
 * Derive the default home workbench preset from the user's selected sports:
 * - Any multisport selection (2+ distinct sport categories, or triathlon/multisport) -> "triathlon"
 * - Single sport selection -> matching preset ("running" | "cycling" | "swimming" | "strength" | "triathlon")
 * - Empty, unset, or unrecognized single sport (e.g. STRETCHING / UNKNOWN) -> fallback "running"
 */
export function deriveDefaultHomeWorkbenchPreset(
  preferredSports?: readonly string[] | null,
): HomeWorkbenchPresetId {
  const uniqueTokens = Array.from(
    new Set((preferredSports ?? []).map(normalizeSportToken).filter(Boolean)),
  );
  if (uniqueTokens.length === 0) return "running";

  const matchedPresets = new Set<HomeWorkbenchPresetId>();
  for (const token of uniqueTokens) {
    const preset = SPORT_TOKEN_PRESET_MAP[token];
    if (preset) {
      matchedPresets.add(preset);
    }
  }

  if (matchedPresets.has("triathlon") || matchedPresets.size >= 2) {
    return "triathlon";
  }
  if (matchedPresets.size === 1) {
    return Array.from(matchedPresets)[0]!;
  }

  // Fallback for unrecognized non-preset single sports (e.g., STRETCHING / UNKNOWN).
  return "running";
}

export function resolveDefaultWorkbenchPreset(
  preferredSports?: readonly string[] | null,
  _recentSportDurations?: RecentSportDurationMap | null,
): HomeWorkbenchPresetId {
  return deriveDefaultHomeWorkbenchPreset(preferredSports);
}

export function normalizeHomeWidgetSpan(
  span: unknown,
  legacyFourColumnScale = false,
): HomeWidgetSpan {
  if (typeof span !== "number" || !Number.isFinite(span)) return 1;
  if (legacyFourColumnScale) {
    return span >= 3 ? 2 : 1;
  }
  return span >= 1.5 ? 2 : 1;
}

export function normalizeHomeSectionSpan(
  span: unknown,
  legacyFourColumnScale = false,
): HomeSectionSpan {
  if (typeof span !== "number" || !Number.isFinite(span)) return 2;
  if (legacyFourColumnScale) {
    return span === 2 ? 1 : 2;
  }
  return span === 1 ? 1 : 2;
}

function baseLeftCoreSections(): HomeWorkbenchSection[] {
  return [
    {
      id: "sec-weekly-load",
      title: "",
      lockedPreset: "weekly_load",
      widgets: [{ id: "w-weekly-load", type: "preset_weekly_load", span: 2 }],
    },
  ];
}

function recoverySection(
  locale: string,
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator,
): HomeWorkbenchSection {
  return {
    id: "sec-recovery",
    titleKey: "recoveryAndHealth",
    title: resolveSectionTitle(
      "recoveryAndHealth",
      locale,
      translateSectionTitle,
    ),
    widgets: [
      { id: "w-sleep", type: "health_metric", metricKey: "sleep", span: 2 },
      { id: "w-hrv", type: "health_metric", metricKey: "hrv", span: 1 },
      {
        id: "w-rhr",
        type: "health_metric",
        metricKey: "restingHeartRate",
        span: 1,
      },
    ],
  };
}

function buildStateRightSection(
  keys: readonly string[],
  locale: string,
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator,
): HomeWorkbenchSection {
  return {
    id: "rsec-state",
    titleKey: "currentState",
    title: resolveSectionTitle("currentState", locale, translateSectionTitle),
    widgets: keys.map((key) => ({
      id: `rw-${key}`,
      type: "fitness_stat" as const,
      metricKey: key,
      span: 1 as const,
    })),
  };
}

function defaultRightSections(
  locale: string = "zh",
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator,
): HomeWorkbenchSection[] {
  return [
    buildStateRightSection(
      ["vo2Max", "atl", "ctl", "tsb", "intensity", "restDays"],
      locale,
      translateSectionTitle,
    ),
  ];
}

export function buildHomeWorkbenchPreset(
  presetId: HomeWorkbenchPresetId,
  locale: string = "zh",
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator,
): HomeWorkbenchConfig {
  const titleFor = (key: HomeWorkbenchSectionTitleKey) =>
    resolveSectionTitle(key, locale, translateSectionTitle);

  switch (presetId) {
    case "running":
      return {
        version: 2,
        presetId: "running",
        leftSections: [
          ...baseLeftCoreSections(),
          {
            id: "sec-run-ability",
            titleKey: "runningAbility",
            title: titleFor("runningAbility"),
            widgets: [
              {
                id: "w-run-pace-curve",
                type: "deep_analytics",
                metricKey: "paceCurve",
                sportType: "RUN",
                span: 2,
              },
              {
                id: "w-run-best-distance",
                type: "deep_analytics",
                metricKey: "bestDistance",
                sportType: "RUN",
                span: 2,
              },
            ],
          },
          {
            id: "sec-run-zones",
            titleKey: "zoneDistribution",
            title: titleFor("zoneDistribution"),
            widgets: [
              {
                id: "w-run-pace-zones",
                type: "sport_zones",
                metricKey: "paceZonesRun",
                sportType: "RUN",
                span: 1,
              },
              {
                id: "w-run-hr-zones",
                type: "sport_zones",
                metricKey: "hrZones",
                sportType: "RUN",
                span: 1,
              },
            ],
          },
          {
            id: "sec-run-volume",
            titleKey: "runningVolume",
            title: titleFor("runningVolume"),
            widgets: [
              {
                id: "w-run-dist",
                type: "activity_chart",
                metricKey: "distance",
                sportType: "RUN",
                span: 1,
              },
              {
                id: "w-run-dur",
                type: "activity_chart",
                metricKey: "duration",
                sportType: "RUN",
                span: 1,
              },
            ],
          },
          {
            id: "sec-run-pmc",
            titleKey: "fitnessCurve",
            title: titleFor("fitnessCurve"),
            widgets: [
              {
                id: "w-run-pmc",
                type: "deep_analytics",
                metricKey: "pmcCombined",
                span: 2,
              },
            ],
          },
          recoverySection(locale, translateSectionTitle),
        ],
        rightSections: [
          buildStateRightSection(
            ["ctl", "atl", "tsb", "acRatio", "monotony"],
            locale,
            translateSectionTitle,
          ),
          {
            id: "rsec-run-thresholds",
            titleKey: "runningThresholds",
            title: titleFor("runningThresholds"),
            widgets: [
              {
                id: "rw-run-tp",
                type: "threshold_metric",
                metricKey: "tp",
                sportType: "RUN",
                span: 1,
              },
              {
                id: "rw-run-cs",
                type: "threshold_metric",
                metricKey: "cs",
                sportType: "RUN",
                span: 1,
              },
              {
                id: "rw-run-aet",
                type: "threshold_metric",
                metricKey: "aerobicThresholdPace",
                sportType: "RUN",
                span: 1,
              },
              {
                id: "rw-run-lthr",
                type: "threshold_metric",
                metricKey: "lthr",
                sportType: "RUN",
                span: 1,
              },
            ],
          },
          {
            id: "rsec-run-weekly",
            titleKey: "thisWeek",
            title: titleFor("thisWeek"),
            widgets: [
              {
                id: "rw-run-week-dist",
                type: "fitness_stat",
                metricKey: "weekDistance",
                sportType: "RUN",
                span: 1,
              },
              {
                id: "rw-run-week-count",
                type: "fitness_stat",
                metricKey: "weekCount",
                sportType: "RUN",
                span: 1,
              },
            ],
          },
        ],
      };

    case "cycling":
      return {
        version: 2,
        presetId: "cycling",
        leftSections: [
          ...baseLeftCoreSections(),
          {
            id: "sec-bike-power",
            titleKey: "powerAbility",
            title: titleFor("powerAbility"),
            widgets: [
              {
                id: "w-bike-power-curve",
                type: "deep_analytics",
                metricKey: "powerCurve",
                sportType: "CYCLING",
                span: 2,
              },
              {
                id: "w-bike-power-profile",
                type: "deep_analytics",
                metricKey: "powerProfile",
                sportType: "CYCLING",
                span: 2,
              },
            ],
          },
          {
            id: "sec-bike-zones",
            titleKey: "zoneDistribution",
            title: titleFor("zoneDistribution"),
            widgets: [
              {
                id: "w-bike-power-zones",
                type: "sport_zones",
                metricKey: "powerZonesCycling",
                sportType: "CYCLING",
                span: 1,
              },
              {
                id: "w-bike-hr-zones",
                type: "sport_zones",
                metricKey: "hrZones",
                sportType: "CYCLING",
                span: 1,
              },
            ],
          },
          {
            id: "sec-bike-volume",
            titleKey: "cyclingVolume",
            title: titleFor("cyclingVolume"),
            widgets: [
              {
                id: "w-bike-dur",
                type: "activity_chart",
                metricKey: "duration",
                sportType: "CYCLING",
                span: 1,
              },
              {
                id: "w-bike-climb",
                type: "activity_chart",
                metricKey: "climb",
                sportType: "CYCLING",
                span: 1,
              },
              {
                id: "w-bike-power",
                type: "activity_chart",
                metricKey: "power",
                sportType: "CYCLING",
                span: 1,
              },
            ],
          },
          {
            id: "sec-bike-pmc",
            titleKey: "fitnessCurve",
            title: titleFor("fitnessCurve"),
            widgets: [
              {
                id: "w-bike-pmc",
                type: "deep_analytics",
                metricKey: "pmcCombined",
                span: 2,
              },
            ],
          },
          recoverySection(locale, translateSectionTitle),
        ],
        rightSections: [
          buildStateRightSection(
            ["ctl", "atl", "tsb", "acRatio"],
            locale,
            translateSectionTitle,
          ),
          {
            id: "rsec-bike-thresholds",
            titleKey: "cyclingThresholds",
            title: titleFor("cyclingThresholds"),
            widgets: [
              {
                id: "rw-bike-ftp",
                type: "threshold_metric",
                metricKey: "ftp",
                sportType: "CYCLING",
                span: 1,
              },
              {
                id: "rw-bike-cp",
                type: "threshold_metric",
                metricKey: "cp",
                sportType: "CYCLING",
                span: 1,
              },
              {
                id: "rw-bike-wprime",
                type: "threshold_metric",
                metricKey: "wPrime",
                sportType: "CYCLING",
                span: 1,
              },
              {
                id: "rw-bike-pmax",
                type: "threshold_metric",
                metricKey: "pmax",
                sportType: "CYCLING",
                span: 1,
              },
              {
                id: "rw-bike-weight",
                type: "threshold_metric",
                metricKey: "weight",
                span: 1,
              },
            ],
          },
          {
            id: "rsec-bike-weekly",
            titleKey: "thisWeek",
            title: titleFor("thisWeek"),
            widgets: [
              {
                id: "rw-bike-week-dur",
                type: "fitness_stat",
                metricKey: "weekDuration",
                sportType: "CYCLING",
                span: 1,
              },
              {
                id: "rw-bike-week-climb",
                type: "fitness_stat",
                metricKey: "weekClimb",
                sportType: "CYCLING",
                span: 1,
              },
            ],
          },
        ],
      };

    case "swimming":
      return {
        version: 2,
        presetId: "swimming",
        leftSections: [
          ...baseLeftCoreSections(),
          {
            id: "sec-swim-ability",
            titleKey: "swimmingAbility",
            title: titleFor("swimmingAbility"),
            widgets: [
              {
                id: "w-swim-pace-curve",
                type: "deep_analytics",
                metricKey: "paceCurve",
                sportType: "SWIM",
                span: 2,
              },
              {
                id: "w-swim-best-distance",
                type: "deep_analytics",
                metricKey: "bestDistance",
                sportType: "SWIM",
                span: 2,
              },
            ],
          },
          {
            id: "sec-swim-zones",
            titleKey: "zoneDistribution",
            title: titleFor("zoneDistribution"),
            widgets: [
              {
                id: "w-swim-pace-zones",
                type: "sport_zones",
                metricKey: "paceZonesSwim",
                sportType: "SWIM",
                span: 2,
              },
            ],
          },
          {
            id: "sec-swim-volume",
            titleKey: "swimmingVolume",
            title: titleFor("swimmingVolume"),
            widgets: [
              {
                id: "w-swim-dist",
                type: "activity_chart",
                metricKey: "distance",
                sportType: "SWIM",
                span: 1,
              },
              {
                id: "w-swim-dur",
                type: "activity_chart",
                metricKey: "duration",
                sportType: "SWIM",
                span: 1,
              },
              {
                id: "w-swim-count",
                type: "activity_chart",
                metricKey: "count",
                sportType: "SWIM",
                span: 1,
              },
            ],
          },
          {
            id: "sec-swim-pmc",
            titleKey: "fitnessCurve",
            title: titleFor("fitnessCurve"),
            widgets: [
              {
                id: "w-swim-pmc",
                type: "deep_analytics",
                metricKey: "pmcCombined",
                span: 2,
              },
            ],
          },
          recoverySection(locale, translateSectionTitle),
        ],
        rightSections: [
          buildStateRightSection(
            ["ctl", "atl", "tsb"],
            locale,
            translateSectionTitle,
          ),
          {
            id: "rsec-swim-thresholds",
            titleKey: "swimmingThresholds",
            title: titleFor("swimmingThresholds"),
            widgets: [
              {
                id: "rw-swim-css",
                type: "threshold_metric",
                metricKey: "cs",
                sportType: "SWIM",
                span: 1,
              },
              {
                id: "rw-swim-tp",
                type: "threshold_metric",
                metricKey: "tp",
                sportType: "SWIM",
                span: 1,
              },
              {
                id: "rw-swim-maxhr",
                type: "threshold_metric",
                metricKey: "maxHeartRate",
                sportType: "SWIM",
                span: 1,
              },
            ],
          },
          {
            id: "rsec-swim-weekly",
            titleKey: "thisWeek",
            title: titleFor("thisWeek"),
            widgets: [
              {
                id: "rw-swim-week-dist",
                type: "fitness_stat",
                metricKey: "weekDistance",
                sportType: "SWIM",
                span: 1,
              },
              {
                id: "rw-swim-week-count",
                type: "fitness_stat",
                metricKey: "weekCount",
                sportType: "SWIM",
                span: 1,
              },
            ],
          },
        ],
      };

    case "strength":
      return {
        version: 2,
        presetId: "strength",
        leftSections: [
          ...baseLeftCoreSections(),
          {
            id: "sec-strength-focus",
            titleKey: "strengthMetrics",
            title: titleFor("strengthMetrics"),
            widgets: [
              {
                id: "w-str-vol",
                type: "strength_summary",
                metricKey: "totalVolumeKg",
                span: 1,
              },
              {
                id: "w-str-sessions",
                type: "strength_summary",
                metricKey: "sessions",
                span: 1,
              },
              {
                id: "w-str-sets",
                type: "strength_summary",
                metricKey: "totalSets",
                span: 1,
              },
            ],
          },
          recoverySection(locale, translateSectionTitle),
        ],
        rightSections: [
          ...defaultRightSections(locale, translateSectionTitle),
          {
            id: "rsec-strength-mini",
            titleKey: "strengthStats",
            title: titleFor("strengthStats"),
            widgets: [
              {
                id: "rw-str-sessions",
                type: "strength_summary",
                metricKey: "sessions",
                span: 1,
              },
              {
                id: "rw-str-sets",
                type: "strength_summary",
                metricKey: "totalSets",
                span: 1,
              },
            ],
          },
        ],
      };

    case "triathlon":
    default:
      return {
        version: 2,
        presetId: "triathlon",
        leftSections: [
          ...baseLeftCoreSections(),
          {
            id: "sec-tri-volume",
            titleKey: "triathlonVolume",
            title: titleFor("triathlonVolume"),
            widgets: [
              {
                id: "w-tri-swim-dur",
                type: "activity_chart",
                metricKey: "duration",
                sportType: "SWIM",
                span: 1,
              },
              {
                id: "w-tri-bike-dur",
                type: "activity_chart",
                metricKey: "duration",
                sportType: "CYCLING",
                span: 1,
              },
              {
                id: "w-tri-run-dur",
                type: "activity_chart",
                metricKey: "duration",
                sportType: "RUN",
                span: 1,
              },
            ],
          },
          {
            id: "sec-tri-pmc",
            titleKey: "fitnessCurve",
            title: titleFor("fitnessCurve"),
            widgets: [
              {
                id: "w-tri-pmc",
                type: "deep_analytics",
                metricKey: "pmcCombined",
                span: 2,
              },
            ],
          },
          {
            id: "sec-tri-zones",
            titleKey: "zoneDistribution",
            title: titleFor("zoneDistribution"),
            widgets: [
              {
                id: "w-tri-bike-power-zones",
                type: "sport_zones",
                metricKey: "powerZonesCycling",
                sportType: "CYCLING",
                span: 1,
              },
              {
                id: "w-tri-run-pace-zones",
                type: "sport_zones",
                metricKey: "paceZonesRun",
                sportType: "RUN",
                span: 1,
              },
              {
                id: "w-tri-hr-zones",
                type: "sport_zones",
                metricKey: "hrZones",
                sportType: "all",
                span: 2,
              },
            ],
          },
          recoverySection(locale, translateSectionTitle),
        ],
        rightSections: [
          buildStateRightSection(
            ["ctl", "atl", "tsb", "acRatio", "restDays"],
            locale,
            translateSectionTitle,
          ),
          {
            id: "rsec-tri-thresholds",
            titleKey: "triathlonThresholds",
            title: titleFor("triathlonThresholds"),
            widgets: [
              {
                id: "rw-tri-ftp",
                type: "threshold_metric",
                metricKey: "ftp",
                sportType: "CYCLING",
                span: 1,
              },
              {
                id: "rw-tri-tp",
                type: "threshold_metric",
                metricKey: "tp",
                sportType: "RUN",
                span: 1,
              },
              {
                id: "rw-tri-css",
                type: "threshold_metric",
                metricKey: "cs",
                sportType: "SWIM",
                span: 1,
              },
            ],
          },
          {
            id: "rsec-tri-weekly",
            titleKey: "thisWeek",
            title: titleFor("thisWeek"),
            widgets: [
              {
                id: "rw-tri-week-dur",
                type: "fitness_stat",
                metricKey: "weekDuration",
                sportType: "all",
                span: 1,
              },
              {
                id: "rw-tri-week-count",
                type: "fitness_stat",
                metricKey: "weekCount",
                sportType: "all",
                span: 1,
              },
            ],
          },
        ],
      };
  }
}

const VALID_WIDGET_TYPES = new Set<HomeWidgetType>([
  "preset_weekly_load",
  "health_metric",
  "fitness_stat",
  "threshold_metric",
  "sport_zones",
  "deep_analytics",
  "activity_chart",
  "strength_summary",
]);

const LEGACY_DEEP_ANALYTICS_ZH_RE = /^深度分析\s*[（(][^()（）]+[)）]\s*$/;
const LEGACY_DEEP_ANALYTICS_EN_RE = /^Deep Analytics\s*\([^()]+\)\s*$/i;

export function normalizeHomeSectionTitle(title: string): string {
  const trimmed = title.trim();
  if (LEGACY_DEEP_ANALYTICS_ZH_RE.test(trimmed)) return "深度分析";
  if (LEGACY_DEEP_ANALYTICS_EN_RE.test(trimmed)) return "Deep Analytics";
  return title;
}

function sanitizeSections(
  sections: HomeWorkbenchSection[],
  fallback: HomeWorkbenchSection[],
  column: "left" | "right",
  legacyFourColumnScale = false,
  allowEmpty = false,
): HomeWorkbenchSection[] {
  if (sections.length === 0 && allowEmpty) {
    return [];
  }
  const cleaned = sections
    .filter((s) => s && typeof s.id === "string" && Array.isArray(s.widgets))
    .map((s) => ({
      ...s,
      title: typeof s.title === "string" ? normalizeHomeSectionTitle(s.title) : "",
      titleKey: isHomeWorkbenchSectionTitleKey(s.titleKey)
        ? s.titleKey
        : undefined,
      span:
        column === "left"
          ? normalizeHomeSectionSpan(s.span, legacyFourColumnScale)
          : (2 as const),
      lockedPreset: s.lockedPreset === "weekly_load" ? ("weekly_load" as const) : undefined,
      widgets: s.widgets
        .filter((w) => w && VALID_WIDGET_TYPES.has(w.type))
        .map((w) => {
          const normalizedMetric =
            w.type === "strength_summary" && w.metricKey === "overview"
              ? { ...w, metricKey: "totalVolumeKg" }
              : w;
          return {
            ...normalizedMetric,
            span:
              column === "right"
                ? (1 as const)
                : normalizeHomeWidgetSpan(
                    normalizedMetric.span,
                    legacyFourColumnScale,
                  ),
          };
        }),
    }))
    .filter((s) => s.widgets.length > 0 || !s.lockedPreset);
  return cleaned.length > 0 ? cleaned : fallback;
}

function cloneSections(sections: HomeWorkbenchSection[]): HomeWorkbenchSection[] {
  return sections.map((section) => ({
    ...section,
    widgets: section.widgets.map((widget) => ({ ...widget })),
  }));
}

function normalizeSectionForComparison(
  section: HomeWorkbenchSection,
  column: "left" | "right",
) {
  return {
    id: section.id,
    titleIdentity: section.titleKey
      ? `key:${section.titleKey}`
      : `custom:${normalizeHomeSectionTitle(section.title).trim()}`,
    span:
      column === "left" ? normalizeHomeSectionSpan(section.span) : (2 as const),
    lockedPreset: section.lockedPreset ?? null,
    widgets: section.widgets.map((widget) => ({
      id: widget.id,
      type: widget.type,
      metricKey: widget.metricKey ?? null,
      span:
        column === "right"
          ? (1 as const)
          : normalizeHomeWidgetSpan(widget.span),
      sportType: widget.sportType ?? null,
      label: widget.label ?? null,
    })),
  };
}

export function areWorkbenchLayoutsEqual(
  a: HomeWorkbenchLayoutSnapshot,
  b: HomeWorkbenchLayoutSnapshot,
): boolean {
  const normA = {
    left: a.leftSections.map((s) => normalizeSectionForComparison(s, "left")),
    right: a.rightSections.map((s) => normalizeSectionForComparison(s, "right")),
  };
  const normB = {
    left: b.leftSections.map((s) => normalizeSectionForComparison(s, "left")),
    right: b.rightSections.map((s) => normalizeSectionForComparison(s, "right")),
  };
  return JSON.stringify(normA) === JSON.stringify(normB);
}

function buildPresetSnapshot(
  presetId: HomeWorkbenchPresetId,
  locale: string = "zh",
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator,
): HomeWorkbenchLayoutSnapshot {
  const preset = buildHomeWorkbenchPreset(
    presetId,
    locale,
    translateSectionTitle,
  );
  return {
    leftSections: preset.leftSections,
    rightSections: preset.rightSections,
  };
}

function prunePresetLayouts(
  presetLayouts: HomeWorkbenchPresetLayouts | undefined,
): HomeWorkbenchPresetLayouts | undefined {
  if (!presetLayouts) return undefined;
  const entries = Object.entries(presetLayouts).filter(
    (entry): entry is [HomeWorkbenchPresetId, HomeWorkbenchLayoutSnapshot] =>
      HOME_WORKBENCH_PRESET_IDS.includes(entry[0] as HomeWorkbenchPresetId) &&
      Boolean(entry[1]),
  );
  if (entries.length === 0) return undefined;
  return Object.fromEntries(
    entries.map(([key, snapshot]) => [
      key,
      {
        leftSections: cloneSections(snapshot.leftSections),
        rightSections: cloneSections(snapshot.rightSections),
      },
    ]),
  ) as HomeWorkbenchPresetLayouts;
}

export function isHomeWorkbenchPresetCustomized(
  config: HomeWorkbenchConfig,
  presetId: HomeWorkbenchPresetId,
  locale: string = "zh",
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator,
): boolean {
  const snapshot: HomeWorkbenchLayoutSnapshot | undefined =
    config.presetId === presetId
      ? {
          leftSections: config.leftSections,
          rightSections: config.rightSections,
        }
      : config.presetLayouts?.[presetId];
  if (!snapshot) return false;
  const defaultSnapshot = buildPresetSnapshot(
    presetId,
    locale,
    translateSectionTitle,
  );
  return !areWorkbenchLayoutsEqual(snapshot, defaultSnapshot);
}

export function getCustomizedHomeWorkbenchPresetIds(
  config: HomeWorkbenchConfig,
  locale: string = "zh",
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator,
): HomeWorkbenchPresetId[] {
  return HOME_WORKBENCH_PRESET_IDS.filter((presetId) =>
    isHomeWorkbenchPresetCustomized(
      config,
      presetId,
      locale,
      translateSectionTitle,
    ),
  );
}

export function saveHomeWorkbenchConfig(
  next: HomeWorkbenchConfig,
  locale: string = "zh",
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator,
): HomeWorkbenchConfig {
  const currentSnapshot: HomeWorkbenchLayoutSnapshot = {
    leftSections: cloneSections(next.leftSections),
    rightSections: cloneSections(next.rightSections),
  };
  const nextPresetLayouts: HomeWorkbenchPresetLayouts = {
    ...(prunePresetLayouts(next.presetLayouts) ?? {}),
  };
  const defaultSnapshot = buildPresetSnapshot(
    next.presetId,
    locale,
    translateSectionTitle,
  );
  if (areWorkbenchLayoutsEqual(currentSnapshot, defaultSnapshot)) {
    delete nextPresetLayouts[next.presetId];
  } else {
    nextPresetLayouts[next.presetId] = currentSnapshot;
  }
  const pruned = prunePresetLayouts(nextPresetLayouts);
  return {
    version: 2,
    presetId: next.presetId,
    leftSections: cloneSections(currentSnapshot.leftSections),
    rightSections: cloneSections(currentSnapshot.rightSections),
    ...(pruned ? { presetLayouts: pruned } : {}),
  };
}

export function switchHomeWorkbenchPreset(
  current: HomeWorkbenchConfig,
  targetPresetId: HomeWorkbenchPresetId,
  locale: string = "zh",
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator,
): HomeWorkbenchConfig {
  const synced = saveHomeWorkbenchConfig(
    current,
    locale,
    translateSectionTitle,
  );
  const presetLayouts = prunePresetLayouts(synced.presetLayouts);
  const savedTarget = presetLayouts?.[targetPresetId];
  const targetSnapshot = savedTarget
    ? {
        leftSections: cloneSections(savedTarget.leftSections),
        rightSections: cloneSections(savedTarget.rightSections),
      }
    : buildPresetSnapshot(targetPresetId, locale, translateSectionTitle);

  return {
    version: 2,
    presetId: targetPresetId,
    leftSections: targetSnapshot.leftSections,
    rightSections: targetSnapshot.rightSections,
    ...(presetLayouts ? { presetLayouts } : {}),
  };
}

export function resetHomeWorkbenchPreset(
  current: HomeWorkbenchConfig,
  targetPresetId: HomeWorkbenchPresetId,
  locale: string = "zh",
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator,
): HomeWorkbenchConfig {
  const synced = saveHomeWorkbenchConfig(
    current,
    locale,
    translateSectionTitle,
  );
  const nextPresetLayouts: HomeWorkbenchPresetLayouts = {
    ...(prunePresetLayouts(synced.presetLayouts) ?? {}),
  };
  delete nextPresetLayouts[targetPresetId];
  const pruned = prunePresetLayouts(nextPresetLayouts);

  if (targetPresetId !== synced.presetId) {
    return {
      version: 2,
      presetId: synced.presetId,
      leftSections: cloneSections(synced.leftSections),
      rightSections: cloneSections(synced.rightSections),
      ...(pruned ? { presetLayouts: pruned } : {}),
    };
  }

  const defaultSnapshot = buildPresetSnapshot(
    targetPresetId,
    locale,
    translateSectionTitle,
  );
  return {
    version: 2,
    presetId: targetPresetId,
    leftSections: defaultSnapshot.leftSections,
    rightSections: defaultSnapshot.rightSections,
    ...(pruned ? { presetLayouts: pruned } : {}),
  };
}

export type ParseHomeWorkbenchConfigOptions = {
  recentSportDurations?: RecentSportDurationMap | null;
  translateSectionTitle?: HomeWorkbenchSectionTitleTranslator;
};

export function parseHomeWorkbenchConfig(
  raw: string | null | undefined,
  preferredSports?: readonly string[] | null,
  locale: string = "zh",
  options?: ParseHomeWorkbenchConfigOptions,
): HomeWorkbenchConfig {
  const translateSectionTitle = options?.translateSectionTitle;
  const fallbackPreset = buildHomeWorkbenchPreset(
    resolveDefaultWorkbenchPreset(preferredSports, options?.recentSportDurations),
    locale,
    translateSectionTitle,
  );
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<
        Omit<HomeWorkbenchConfig, "version"> & {
          version?: number;
          presetLayouts?: Record<string, Partial<HomeWorkbenchLayoutSnapshot>>;
        }
      >;
      const isSupportedVersion =
        parsed?.version === 1 ||
        parsed?.version === 2 ||
        parsed?.version === 3;
      if (parsed && isSupportedVersion && Array.isArray(parsed.leftSections)) {
        const legacyFourColumnScale = parsed.version === 1;
        const presetId = HOME_WORKBENCH_PRESET_IDS.includes(
          parsed.presetId as HomeWorkbenchPresetId,
        )
          ? (parsed.presetId as HomeWorkbenchPresetId)
          : fallbackPreset.presetId;
        const activePresetFallback = buildHomeWorkbenchPreset(
          presetId,
          locale,
          translateSectionTitle,
        );
        const leftSections = sanitizeSections(
          parsed.leftSections,
          activePresetFallback.leftSections,
          "left",
          legacyFourColumnScale,
        );
        const rightFallback = defaultRightSections(
          locale,
          translateSectionTitle,
        );
        const rightSections = Array.isArray(parsed.rightSections)
          ? sanitizeSections(
              parsed.rightSections,
              rightFallback,
              "right",
              legacyFourColumnScale,
              true,
            )
          : rightFallback;

        const parsedPresetLayouts: HomeWorkbenchPresetLayouts = {};
        if (
          parsed.presetLayouts &&
          typeof parsed.presetLayouts === "object" &&
          !Array.isArray(parsed.presetLayouts)
        ) {
          for (const pid of HOME_WORKBENCH_PRESET_IDS) {
            const entry = parsed.presetLayouts[pid];
            if (!entry || !Array.isArray(entry.leftSections)) continue;
            const pidDefault = buildHomeWorkbenchPreset(
              pid,
              locale,
              translateSectionTitle,
            );
            const sanitizedEntry: HomeWorkbenchLayoutSnapshot = {
              leftSections: sanitizeSections(
                entry.leftSections,
                pidDefault.leftSections,
                "left",
                legacyFourColumnScale,
              ),
              rightSections: Array.isArray(entry.rightSections)
                ? sanitizeSections(
                    entry.rightSections,
                    pidDefault.rightSections,
                    "right",
                    legacyFourColumnScale,
                    true,
                  )
                : pidDefault.rightSections,
            };
            if (!areWorkbenchLayoutsEqual(sanitizedEntry, pidDefault)) {
              parsedPresetLayouts[pid] = sanitizedEntry;
            }
          }
        }

        // Legacy migration & active snapshot synchronization: if the active layout differs
        // from its built-in default, archive it under presetLayouts[presetId] so switching
        // presets never discards previously customized configurations.
        const activeSnapshot: HomeWorkbenchLayoutSnapshot = {
          leftSections,
          rightSections,
        };
        if (
          !parsedPresetLayouts[presetId] &&
          !areWorkbenchLayoutsEqual(activeSnapshot, activePresetFallback)
        ) {
          parsedPresetLayouts[presetId] = {
            leftSections: cloneSections(leftSections),
            rightSections: cloneSections(rightSections),
          };
        }

        const prunedLayouts = prunePresetLayouts(parsedPresetLayouts);
        return {
          version: 2,
          presetId,
          leftSections,
          rightSections,
          ...(prunedLayouts ? { presetLayouts: prunedLayouts } : {}),
        };
      }
    } catch {
      // Fallback to default preset when stored JSON is invalid.
    }
  }
  return fallbackPreset;
}

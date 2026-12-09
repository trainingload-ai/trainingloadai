export type HomeWorkbenchPresetId =
  | "running"
  | "cycling"
  | "swimming"
  | "triathlon"
  | "strength";

export type HomeWidgetSpan = 1 | 2 | 3 | 4;

export type HomeSectionSpan = 2 | 4;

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

export type HomeWorkbenchSection = {
  id: string;
  title: string;
  span?: HomeSectionSpan;
  lockedPreset?: "weekly_load";
  widgets: HomeWidgetItem[];
};

export type HomeLeftSection = HomeWorkbenchSection;

export type HomeWorkbenchConfig = {
  version: 1;
  presetId: HomeWorkbenchPresetId;
  leftSections: HomeWorkbenchSection[];
  rightSections: HomeWorkbenchSection[];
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
  { type: "preset_weekly_load", metricKey: "weekly_load", defaultSpan: 4, allowedSpans: [4], category: "preset", columns: ["left"] },

  // Deep Analytics (consolidated from retired /pmc, /power, /pace, /heart-rate pages — left column charts)
  { type: "deep_analytics", metricKey: "pmcCombined", defaultSpan: 4, allowedSpans: [2, 4], category: "analytics", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "powerCurve", defaultSpan: 4, allowedSpans: [2, 4], category: "analytics", sportType: "CYCLING", supportsSportFilter: true, relevantSports: ["CYCLING", "RUN"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "maxPower", defaultSpan: 4, allowedSpans: [2, 4], category: "analytics", sportType: "CYCLING", supportsSportFilter: true, relevantSports: ["CYCLING", "RUN"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "powerProfile", defaultSpan: 2, allowedSpans: [2, 4], category: "analytics", sportType: "CYCLING", supportsSportFilter: true, relevantSports: ["CYCLING", "RUN"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "paceCurve", defaultSpan: 4, allowedSpans: [2, 4], category: "analytics", sportType: "RUN", relevantSports: ["RUN"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "paceCurve", defaultSpan: 4, allowedSpans: [2, 4], category: "analytics", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left"] },
  { type: "deep_analytics", metricKey: "heartRateCurve", defaultSpan: 4, allowedSpans: [2, 4], category: "analytics", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "HEALTH"], columns: ["left"] },

  // Fitness & Load stats (available in both left & right columns)
  { type: "fitness_stat", metricKey: "vo2Max", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "fitness", relevantSports: ["RUN", "CYCLING", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "atl", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "ctl", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "tsb", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "acRatio", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "monotony", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "intensity", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "restDays", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekPressure", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "fitness", relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH", "HEALTH"], columns: ["left", "right"] },

  // Athlete Physiological Thresholds (explicitly differentiated by sport where applicable)
  { type: "threshold_metric", metricKey: "ftp", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "ftp", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "cp", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "cp", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "wPrime", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "wPrime", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "pmax", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "tp", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "tp", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "cs", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "cs", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "dPrime", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "aerobicThresholdPace", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "lthr", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "HEALTH"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "maxHeartRate", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "HEALTH"], columns: ["left", "right"] },
  { type: "threshold_metric", metricKey: "weight", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "thresholds", relevantSports: ["HEALTH", "RUN", "CYCLING"], columns: ["left", "right"] },

  // Sport-specific Pace / Power / HR Zones
  { type: "sport_zones", metricKey: "paceZonesRun", defaultSpan: 2, allowedSpans: [1, 2, 4], category: "zones", sportType: "RUN", relevantSports: ["RUN"], columns: ["left", "right"] },
  { type: "sport_zones", metricKey: "paceZonesCycling", defaultSpan: 2, allowedSpans: [1, 2, 4], category: "zones", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "sport_zones", metricKey: "paceZonesSwim", defaultSpan: 2, allowedSpans: [1, 2, 4], category: "zones", sportType: "SWIM", relevantSports: ["SWIM"], columns: ["left", "right"] },
  { type: "sport_zones", metricKey: "powerZonesCycling", defaultSpan: 2, allowedSpans: [1, 2, 4], category: "zones", sportType: "CYCLING", relevantSports: ["CYCLING"], columns: ["left", "right"] },
  { type: "sport_zones", metricKey: "hrZones", defaultSpan: 2, allowedSpans: [1, 2, 4], category: "zones", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "HEALTH"], columns: ["left", "right"] },

  // Weekly sport summary stats (support sportType filtering)
  { type: "fitness_stat", metricKey: "weekDistance", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekDuration", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekCount", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekSpeed", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekPower", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekHeartRate", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekClimb", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING"], columns: ["left", "right"] },
  { type: "fitness_stat", metricKey: "weekCalories", defaultSpan: 1, allowedSpans: [1, 2, 4], category: "weekly", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },

  // Activity trend charts (support per-card sportType override)
  { type: "activity_chart", metricKey: "distance", defaultSpan: 2, allowedSpans: [2, 4], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "duration", defaultSpan: 2, allowedSpans: [2, 4], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "count", defaultSpan: 2, allowedSpans: [2, 4], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "speed", defaultSpan: 2, allowedSpans: [2, 4], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "power", defaultSpan: 2, allowedSpans: [2, 4], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "heartRate", defaultSpan: 2, allowedSpans: [2, 4], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "climb", defaultSpan: 2, allowedSpans: [2, 4], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING"], columns: ["left", "right"] },
  { type: "activity_chart", metricKey: "calories", defaultSpan: 2, allowedSpans: [2, 4], category: "activity", sportType: "all", supportsSportFilter: true, relevantSports: ["RUN", "CYCLING", "SWIM", "STRENGTH"], columns: ["left", "right"] },

  // 24x7 Health metrics (all 7 unlocked in both columns)
  { type: "health_metric", metricKey: "sleep", defaultSpan: 4, allowedSpans: [2, 4], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "hrv", defaultSpan: 2, allowedSpans: [1, 2, 4], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "restingHeartRate", defaultSpan: 2, allowedSpans: [1, 2, 4], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "stress", defaultSpan: 2, allowedSpans: [1, 2, 4], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "bodyBattery", defaultSpan: 2, allowedSpans: [1, 2, 4], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "spo2", defaultSpan: 2, allowedSpans: [1, 2, 4], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },
  { type: "health_metric", metricKey: "steps", defaultSpan: 2, allowedSpans: [1, 2, 4], category: "health", relevantSports: ["HEALTH"], columns: ["left", "right"] },

  // Strength metrics (individual metrics, no combined overview box)
  { type: "strength_summary", metricKey: "totalVolumeKg", defaultSpan: 2, allowedSpans: [2, 4], category: "strength", relevantSports: ["STRENGTH"], columns: ["left", "right"] },
  { type: "strength_summary", metricKey: "sessions", defaultSpan: 2, allowedSpans: [2, 4], category: "strength", relevantSports: ["STRENGTH"], columns: ["left", "right"] },
  { type: "strength_summary", metricKey: "totalSets", defaultSpan: 2, allowedSpans: [2, 4], category: "strength", relevantSports: ["STRENGTH"], columns: ["left", "right"] },
];

export function resolveDefaultWorkbenchPreset(
  preferredSports?: readonly string[] | null,
): HomeWorkbenchPresetId {
  const unique = Array.from(
    new Set(
      (preferredSports ?? [])
        .map((s) => String(s).trim().toUpperCase())
        .filter(Boolean),
    ),
  );
  if (unique.length === 1) {
    if (unique[0] === "RUN") return "running";
    if (unique[0] === "CYCLING") return "cycling";
    if (unique[0] === "SWIM") return "swimming";
    if (unique[0] === "STRENGTH") return "strength";
  }
  return "triathlon";
}

function baseLeftCoreSections(): HomeWorkbenchSection[] {
  return [
    {
      id: "sec-weekly-load",
      title: "",
      lockedPreset: "weekly_load",
      widgets: [{ id: "w-weekly-load", type: "preset_weekly_load", span: 4 }],
    },
  ];
}

function defaultRightSections(locale: string = "zh"): HomeWorkbenchSection[] {
  const zh = locale.startsWith("zh");
  const keys = ["vo2Max", "atl", "ctl", "tsb", "intensity", "restDays"];
  return [
    {
      id: "rsec-state",
      title: zh ? "当前状态" : "Current State",
      widgets: keys.map((key) => ({
        id: `rw-${key}`,
        type: "fitness_stat" as const,
        metricKey: key,
        span: 1 as const,
      })),
    },
  ];
}

export function buildHomeWorkbenchPreset(
  presetId: HomeWorkbenchPresetId,
  locale: string = "zh",
): HomeWorkbenchConfig {
  const zh = locale.startsWith("zh");

  switch (presetId) {
    case "running":
      return {
        version: 1,
        presetId: "running",
        leftSections: [
          ...baseLeftCoreSections(),
          {
            id: "sec-run-focus",
            title: zh ? "跑步指标" : "Running Metrics",
            widgets: [
              { id: "w-run-dist", type: "activity_chart", metricKey: "distance", sportType: "RUN", span: 2 },
              { id: "w-run-speed", type: "activity_chart", metricKey: "speed", sportType: "RUN", span: 2 },
            ],
          },
          {
            id: "sec-recovery",
            title: zh ? "恢复与健康趋势" : "Recovery & Health",
            widgets: [
              { id: "w-sleep", type: "health_metric", metricKey: "sleep", span: 4 },
              { id: "w-hrv", type: "health_metric", metricKey: "hrv", span: 2 },
              { id: "w-rhr", type: "health_metric", metricKey: "restingHeartRate", span: 2 },
            ],
          },
        ],
        rightSections: defaultRightSections(),
      };

    case "cycling":
      return {
        version: 1,
        presetId: "cycling",
        leftSections: [
          ...baseLeftCoreSections(),
          {
            id: "sec-bike-focus",
            title: zh ? "骑行指标" : "Cycling Metrics",
            widgets: [
              { id: "w-bike-power", type: "activity_chart", metricKey: "power", sportType: "CYCLING", span: 2 },
              { id: "w-bike-climb", type: "activity_chart", metricKey: "climb", sportType: "CYCLING", span: 2 },
            ],
          },
          {
            id: "sec-recovery",
            title: zh ? "恢复与健康趋势" : "Recovery & Health",
            widgets: [
              { id: "w-sleep", type: "health_metric", metricKey: "sleep", span: 4 },
              { id: "w-hrv", type: "health_metric", metricKey: "hrv", span: 2 },
              { id: "w-rhr", type: "health_metric", metricKey: "restingHeartRate", span: 2 },
            ],
          },
        ],
        rightSections: defaultRightSections(),
      };

    case "swimming":
      return {
        version: 1,
        presetId: "swimming",
        leftSections: [
          ...baseLeftCoreSections(),
          {
            id: "sec-swim-focus",
            title: zh ? "游泳指标" : "Swimming Metrics",
            widgets: [
              { id: "w-swim-dist", type: "activity_chart", metricKey: "distance", sportType: "SWIM", span: 2 },
              { id: "w-swim-dur", type: "activity_chart", metricKey: "duration", sportType: "SWIM", span: 2 },
            ],
          },
          {
            id: "sec-recovery",
            title: zh ? "恢复与健康趋势" : "Recovery & Health",
            widgets: [
              { id: "w-sleep", type: "health_metric", metricKey: "sleep", span: 4 },
              { id: "w-hrv", type: "health_metric", metricKey: "hrv", span: 2 },
              { id: "w-rhr", type: "health_metric", metricKey: "restingHeartRate", span: 2 },
            ],
          },
        ],
        rightSections: defaultRightSections(),
      };

    case "strength":
      return {
        version: 1,
        presetId: "strength",
        leftSections: [
          ...baseLeftCoreSections(),
          {
            id: "sec-strength-focus",
            title: zh ? "力量指标" : "Strength Metrics",
            widgets: [
              { id: "w-str-vol", type: "strength_summary", metricKey: "totalVolumeKg", span: 2 },
              { id: "w-str-sessions", type: "strength_summary", metricKey: "sessions", span: 2 },
              { id: "w-str-sets", type: "strength_summary", metricKey: "totalSets", span: 2 },
            ],
          },
          {
            id: "sec-recovery",
            title: zh ? "恢复与健康趋势" : "Recovery & Health",
            widgets: [
              { id: "w-sleep", type: "health_metric", metricKey: "sleep", span: 4 },
              { id: "w-hrv", type: "health_metric", metricKey: "hrv", span: 2 },
              { id: "w-rhr", type: "health_metric", metricKey: "restingHeartRate", span: 2 },
            ],
          },
        ],
        rightSections: [
          ...defaultRightSections(),
          {
            id: "rsec-strength-mini",
            title: zh ? "力量周频次" : "Strength Stats",
            widgets: [
              { id: "rw-str-sessions", type: "strength_summary", metricKey: "sessions", span: 1 },
              { id: "rw-str-sets", type: "strength_summary", metricKey: "totalSets", span: 1 },
            ],
          },
        ],
      };

    case "triathlon":
    default:
      return {
        version: 1,
        presetId: "triathlon",
        leftSections: [
          ...baseLeftCoreSections(),
          {
            id: "sec-tri-summary",
            title: zh ? "铁三综合指标" : "Triathlon Metrics",
            widgets: [
              { id: "w-tri-run", type: "activity_chart", metricKey: "distance", sportType: "RUN", span: 2 },
              { id: "w-tri-bike", type: "activity_chart", metricKey: "power", sportType: "CYCLING", span: 2 },
              { id: "w-tri-swim", type: "activity_chart", metricKey: "distance", sportType: "SWIM", span: 2 },
              { id: "w-tri-dur", type: "activity_chart", metricKey: "duration", sportType: "all", span: 2 },
            ],
          },
          {
            id: "sec-recovery",
            title: zh ? "恢复与健康趋势" : "Recovery & Health",
            widgets: [
              { id: "w-sleep", type: "health_metric", metricKey: "sleep", span: 4 },
              { id: "w-hrv", type: "health_metric", metricKey: "hrv", span: 2 },
              { id: "w-rhr", type: "health_metric", metricKey: "restingHeartRate", span: 2 },
            ],
          },
        ],
        rightSections: defaultRightSections(),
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
  normalizeLeftSpans = false,
): HomeWorkbenchSection[] {
  const cleaned = sections
    .filter((s) => s && typeof s.id === "string" && Array.isArray(s.widgets))
    .map((s) => ({
      ...s,
      title: typeof s.title === "string" ? normalizeHomeSectionTitle(s.title) : "",
      span: s.span === 2 ? (2 as const) : (4 as const),
      lockedPreset: s.lockedPreset === "weekly_load" ? ("weekly_load" as const) : undefined,
      widgets: s.widgets
        .filter((w) => w && VALID_WIDGET_TYPES.has(w.type))
        .map((w) => {
          const normalizedMetric =
            w.type === "strength_summary" && w.metricKey === "overview"
              ? { ...w, metricKey: "totalVolumeKg" }
              : w;
          return normalizeLeftSpans
            ? {
                ...normalizedMetric,
                span: (normalizedMetric.span >= 3 ? 4 : 2) as HomeWidgetSpan,
              }
            : normalizedMetric;
        }),
    }))
    .filter((s) => s.widgets.length > 0 || !s.lockedPreset);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function parseHomeWorkbenchConfig(
  raw: string | null | undefined,
  preferredSports?: readonly string[] | null,
  locale: string = "zh",
): HomeWorkbenchConfig {
  const fallbackPreset = buildHomeWorkbenchPreset(
    resolveDefaultWorkbenchPreset(preferredSports),
    locale,
  );
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<HomeWorkbenchConfig>;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.leftSections)) {
        const presetId = HOME_WORKBENCH_PRESET_IDS.includes(
          parsed.presetId as HomeWorkbenchPresetId,
        )
          ? (parsed.presetId as HomeWorkbenchPresetId)
          : fallbackPreset.presetId;
        const leftSections = sanitizeSections(
          parsed.leftSections,
          fallbackPreset.leftSections,
          true,
        );
        const rightSections = Array.isArray(parsed.rightSections)
          ? sanitizeSections(parsed.rightSections, defaultRightSections(locale))
          : defaultRightSections(locale);
        return {
          version: 1,
          presetId,
          leftSections,
          rightSections,
        };
      }
    } catch {
      // Fallback to default preset when stored JSON is invalid.
    }
  }
  return fallbackPreset;
}

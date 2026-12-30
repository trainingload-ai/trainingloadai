import type { HomeWidgetItem, HomeWidgetSportFilter } from "@shared/home-workbench";

export const WEEKLY_ACTIVITY_METRICS: Record<string, string> = {
  weekCount: "count",
  weekDuration: "duration",
  weekDistance: "distance",
  weekSpeed: "speed",
  weekPower: "power",
  weekHeartRate: "heartRate",
  weekClimb: "climb",
  weekCalories: "calories",
};

export function resolveSportZonesMeta(
  metricKey: string,
  sportType?: HomeWidgetSportFilter,
): {
  titleKey:
    | "paceZonesRun"
    | "paceZonesCycling"
    | "paceZonesSwim"
    | "powerZonesCycling"
    | "hrZones"
    | "hrZonesRun"
    | "hrZonesCycling"
    | "hrZonesSwim";
  sport: "all" | "RUN" | "CYCLING" | "SWIM";
  zoneType: "PACE" | "POWER" | "HEART_RATE";
} {
  switch (metricKey) {
    case "paceZonesCycling":
      return {
        titleKey: "paceZonesCycling",
        sport: "CYCLING",
        zoneType: "PACE",
      };
    case "paceZonesSwim":
      return {
        titleKey: "paceZonesSwim",
        sport: "SWIM",
        zoneType: "PACE",
      };
    case "powerZonesCycling":
      return {
        titleKey: "powerZonesCycling",
        sport: "CYCLING",
        zoneType: "POWER",
      };
    case "hrZonesRun":
    case "runningHrZones":
      return {
        titleKey: "hrZonesRun",
        sport: "RUN",
        zoneType: "HEART_RATE",
      };
    case "hrZonesCycling":
    case "cyclingHrZones":
      return {
        titleKey: "hrZonesCycling",
        sport: "CYCLING",
        zoneType: "HEART_RATE",
      };
    case "hrZonesSwim":
    case "swimmingHrZones":
      return {
        titleKey: "hrZonesSwim",
        sport: "SWIM",
        zoneType: "HEART_RATE",
      };
    case "hrZones": {
      const effectiveSport =
        sportType && sportType !== "all" ? sportType : "all";
      const titleKey =
        effectiveSport === "RUN"
          ? "hrZonesRun"
          : effectiveSport === "CYCLING"
            ? "hrZonesCycling"
            : effectiveSport === "SWIM"
              ? "hrZonesSwim"
              : "hrZones";
      return {
        titleKey,
        sport: effectiveSport,
        zoneType: "HEART_RATE",
      };
    }
    case "paceZonesRun":
    default:
      return {
        titleKey: "paceZonesRun",
        sport: "RUN",
        zoneType: "PACE",
      };
  }
}

export function sportZoneOptions(base: ReturnType<typeof resolveSportZonesMeta>) {
  return [
    "hrZones",
    "hrZonesRun",
    "hrZonesCycling",
    "hrZonesSwim",
    "paceZonesRun",
    "paceZonesCycling",
    "paceZonesSwim",
    "powerZonesCycling",
  ]
    .map((k) => resolveSportZonesMeta(k))
    .filter((m) =>
      base.sport === "all"
        ? m.zoneType === base.zoneType
        : m.sport === base.sport,
    );
}

const volumeMetrics = ["duration", "distance", "count", "climb", "calories"] as const;
export function volumeOptions(metric: string, sport?: HomeWidgetSportFilter) {
  return volumeMetrics.filter(key => key !== "climb" || sport !== "SWIM" || metric === key);
}

// The card owns the source. No profile, device or other widget changes here.
export function editChartOptions(widget: HomeWidgetItem, column: "left" | "right") {
  const { metricKey, sportType, type } = widget;
  const compareOnly = (metric: string) => ({ metric, choices: [metric], compare: true });
  if (type === "strength_summary") {
    return compareOnly(metricKey === "sessions" || metricKey === "totalSets" ? metricKey : "totalVolumeKg");
  }
  if (!metricKey) return;
  if (type === "sport_zones" || (type === "fitness_stat" && metricKey === "paceZones")) {
    const base = resolveSportZonesMeta(metricKey, sportType);
    return { metric: base.titleKey, choices: sportZoneOptions(base).map(o => o.titleKey), compare: true };
  }
  if (type === "fitness_stat" && column === "right") {
    const metric = WEEKLY_ACTIVITY_METRICS[metricKey];
    return metric ? compareOnly(metric) : undefined;
  }
  if (type === "activity_chart") {
    const choices = volumeOptions(metricKey, sportType);
    if (column === "left" && choices.some(key => key === metricKey)) {
      return { metric: metricKey, choices, compare: false };
    }
    return compareOnly(metricKey);
  }
}

import type { useTranslations } from "next-intl";
import {
  isHomeWorkbenchSectionTitleKey,
  normalizeHomeSectionTitle,
  type HomeWidgetItem,
  type HomeWorkbenchSection,
} from "@shared/home-workbench";

type TranslateFn = ReturnType<typeof useTranslations>;

export const HOME_WIDGET_LABELS: Record<string, { zh: string; en: string }> = {
  weekly_load: { zh: "本周负荷", en: "Weekly Load" },
  pmcCombined: { zh: "PMC 综合曲线", en: "PMC Performance Chart" },
  powerCurve: { zh: "功率曲线", en: "Power Curve (MMP)" },
  maxPower: { zh: "5 分钟最佳功率", en: "Best 5-Minute Power" },
  powerProfile: { zh: "功率画像", en: "Power Profile" },
  paceCurve: { zh: "配速曲线", en: "Pace Curve" },
  bestDistance: { zh: "各距离最佳配速", en: "Best Pace by Distance" },
  bestDistanceRun: { zh: "跑步各距离最佳配速", en: "Running Best Pace by Distance" },
  bestDistanceSwim: { zh: "游泳各距离最佳配速", en: "Swimming Best Pace by Distance" },
  heartRateCurve: { zh: "心率曲线", en: "Heart Rate Curve" },
  vo2Max: { zh: "最大摄氧量", en: "VO2Max" },
  atl: { zh: "疲劳 (ATL)", en: "Fatigue (ATL)" },
  ctl: { zh: "体能 (CTL)", en: "Fitness (CTL)" },
  tsb: { zh: "状态 (TSB)", en: "Form (TSB)" },
  acRatio: { zh: "急慢性负荷比", en: "ACWR" },
  monotony: { zh: "训练单调性", en: "Monotony" },
  intensity: { zh: "训练压力", en: "Training Strain" },
  restDays: { zh: "预计休息时长", en: "Estimated Rest" },
  weekPressure: { zh: "本周负荷", en: "Weekly Load" },
  ftp: { zh: "FTP", en: "FTP" },
  cp: { zh: "CP", en: "CP" },
  wPrime: { zh: "W'", en: "W'" },
  pmax: { zh: "Pmax", en: "Pmax" },
  tp: { zh: "阈值配速", en: "Threshold Pace" },
  cs: { zh: "临界速度", en: "Critical Speed" },
  dPrime: { zh: "D'", en: "D'" },
  aerobicThresholdPace: { zh: "有氧阈值 AeT", en: "Aerobic Threshold" },
  lthr: { zh: "乳酸阈值心率", en: "LTHR" },
  maxHeartRate: { zh: "最大心率", en: "Max HR" },
  weight: { zh: "体重", en: "Weight" },
  paceZones: { zh: "跑步配速区间", en: "Running Pace Zones" },
  paceZonesRun: { zh: "跑步配速区间", en: "Running Pace Zones" },
  paceZonesCycling: { zh: "骑行配速区间", en: "Cycling Speed Zones" },
  paceZonesSwim: { zh: "游泳配速区间", en: "Swimming Pace Zones" },
  powerZonesCycling: { zh: "骑行功率区间", en: "Cycling Power Zones" },
  hrZones: { zh: "心率区间", en: "Heart Rate Zones" },
  hrZonesRun: { zh: "跑步心率区间", en: "Running HR Zones" },
  hrZonesCycling: { zh: "骑行心率区间", en: "Cycling HR Zones" },
  hrZonesSwim: { zh: "游泳心率区间", en: "Swimming HR Zones" },
  runningHrZones: { zh: "跑步心率区间", en: "Running HR Zones" },
  cyclingHrZones: { zh: "骑行心率区间", en: "Cycling HR Zones" },
  swimmingHrZones: { zh: "游泳心率区间", en: "Swimming HR Zones" },
  weekDistance: { zh: "本周距离", en: "Weekly Distance" },
  weekDuration: { zh: "本周时长", en: "Weekly Duration" },
  weekCount: { zh: "本周次数", en: "Weekly Count" },
  weekSpeed: { zh: "本周速度/配速", en: "Weekly Speed / Pace" },
  weekSpeedRun: { zh: "跑步本周配速", en: "Weekly Running Pace" },
  weekSpeedCycling: { zh: "骑行本周速度", en: "Weekly Cycling Speed" },
  weekSpeedSwim: { zh: "游泳本周配速", en: "Weekly Swimming Pace" },
  weekPower: { zh: "本周功率", en: "Weekly Power" },
  weekHeartRate: { zh: "本周心率", en: "Weekly Heart Rate" },
  weekClimb: { zh: "本周爬升", en: "Weekly Climb" },
  weekCalories: { zh: "本周卡路里", en: "Weekly Calories" },
  sleep: { zh: "睡眠", en: "Sleep" },
  hrv: { zh: "HRV", en: "HRV" },
  restingHeartRate: { zh: "静息心率", en: "Resting HR" },
  stress: { zh: "压力", en: "Stress" },
  bodyBattery: { zh: "身体电量", en: "Body Battery" },
  spo2: { zh: "血氧", en: "SpO2" },
  steps: { zh: "步数", en: "Steps" },
  distance: { zh: "距离", en: "Distance" },
  duration: { zh: "时长", en: "Duration" },
  count: { zh: "次数", en: "Sessions" },
  speed: { zh: "配速/速度", en: "Pace / Speed" },
  speedRun: { zh: "跑步配速", en: "Running Pace" },
  speedCycling: { zh: "骑行速度", en: "Cycling Speed" },
  speedSwim: { zh: "游泳配速", en: "Swimming Pace" },
  power: { zh: "功率", en: "Power" },
  heartRate: { zh: "心率", en: "Heart Rate" },
  climb: { zh: "爬升", en: "Elevation" },
  calories: { zh: "卡路里", en: "Calories" },
  sessions: { zh: "力量次数", en: "Strength Sessions" },
  totalSets: { zh: "力量总组数", en: "Strength Sets" },
  totalVolumeKg: { zh: "力量总容量", en: "Strength Volume" },
};

const TRANSLATED_WIDGET_KEYS = new Set([
  "count",
  "totalVolumeKg",
  "sessions",
  "totalSets",
  "hrZones",
  "hrZonesRun",
  "hrZonesCycling",
  "hrZonesSwim",
  "paceZonesRun",
  "paceZonesCycling",
  "paceZonesSwim",
  "powerZonesCycling",
  "speedRun",
  "speedCycling",
  "speedSwim",
  "weekSpeedRun",
  "weekSpeedCycling",
  "weekSpeedSwim",
  "bestDistance",
  "bestDistanceRun",
  "bestDistanceSwim",
]);

export function resolveSportScopedSpeedKey(
  metricKey: string | undefined,
  sportType: HomeWidgetItem["sportType"],
): string | null {
  if (metricKey === "speed") {
    if (sportType === "RUN") return "speedRun";
    if (sportType === "CYCLING") return "speedCycling";
    if (sportType === "SWIM") return "speedSwim";
  }
  if (metricKey === "weekSpeed") {
    if (sportType === "RUN") return "weekSpeedRun";
    if (sportType === "CYCLING") return "weekSpeedCycling";
    if (sportType === "SWIM") return "weekSpeedSwim";
  }
  if (metricKey === "bestDistance") {
    if (sportType === "RUN") return "bestDistanceRun";
    if (sportType === "SWIM") return "bestDistanceSwim";
  }
  return null;
}

export function resolveHomeSectionDisplayTitle(
  section: HomeWorkbenchSection,
  tSections: TranslateFn,
): string {
  return section.titleKey && isHomeWorkbenchSectionTitleKey(section.titleKey)
    ? tSections(section.titleKey)
    : normalizeHomeSectionTitle(section.title);
}

export function resolveHomeWidgetLabel(
  key: string | undefined,
  tWidgets: TranslateFn,
  zh: boolean,
): string {
  if (!key) return "";
  if (TRANSLATED_WIDGET_KEYS.has(key)) {
    const translated = tWidgets(key);
    if (translated && translated !== key) {
      return translated;
    }
  }
  const entry = HOME_WIDGET_LABELS[key];
  return entry ? (zh ? entry.zh : entry.en) : key;
}

export function resolveHomeWidgetTitle(
  widget: HomeWidgetItem,
  tWidgets: TranslateFn,
  zh: boolean,
): string {
  if (widget.type === "preset_weekly_load") {
    return resolveHomeWidgetLabel("weekly_load", tWidgets, zh);
  }
  if (widget.type === "sport_zones" && widget.metricKey === "hrZones") {
    if (widget.sportType === "RUN") return tWidgets("hrZonesRun");
    if (widget.sportType === "CYCLING") return tWidgets("hrZonesCycling");
    if (widget.sportType === "SWIM") return tWidgets("hrZonesSwim");
    return tWidgets("hrZones");
  }
  const speedScopedKey = resolveSportScopedSpeedKey(
    widget.metricKey,
    widget.sportType,
  );
  if (speedScopedKey) {
    return resolveHomeWidgetLabel(speedScopedKey, tWidgets, zh);
  }
  const base =
    widget.metricKey === "cs" && widget.sportType === "SWIM"
      ? zh
        ? "临界泳速 CSS"
        : "CSS"
      : resolveHomeWidgetLabel(widget.metricKey, tWidgets, zh);
  const sportPrefix =
    widget.sportType === "RUN"
      ? zh
        ? "跑步 "
        : "Run "
      : widget.sportType === "CYCLING"
        ? zh
          ? "骑行 "
          : "Cycling "
        : widget.sportType === "SWIM"
          ? zh
            ? "游泳 "
            : "Swim "
          : "";
  if (
    sportPrefix &&
    widget.type !== "sport_zones" &&
    !base.startsWith(sportPrefix.trim())
  ) {
    return `${sportPrefix}${base}`;
  }
  return base;
}

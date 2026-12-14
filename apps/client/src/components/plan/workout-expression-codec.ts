"use client";

import { SportType } from "@/api/activities";
import type { PlanSportType } from "@/api/plans";

export type WorkoutExpressionSportType =
  | SportType
  | PlanSportType
  | null
  | undefined;

export type WorkoutExpressionSpeedUnit =
  | "sec/km"
  | "sec/mi"
  | "sec/100m"
  | "sec/100yd"
  | "km/h"
  | "mph";

export type WorkoutSystemUnit = "metric" | "imperial";

export const METERS_PER_MILE = 1609.344;
export const METERS_PER_YARD = 0.9144;
export const METERS_PER_100_YARDS = 91.44;
const KM_PER_MILE = METERS_PER_MILE / 1000;

const roundTo = (value: number, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export const isSwimExpressionSport = (sportType: WorkoutExpressionSportType) =>
  String(sportType) === SportType.SWIM;

export const isRunExpressionSport = (sportType: WorkoutExpressionSportType) =>
  String(sportType) === SportType.RUN;

export const getExpressionSpeedUnitForSport = (
  sportType: WorkoutExpressionSportType,
): Extract<WorkoutExpressionSpeedUnit, "sec/km" | "sec/100m"> =>
  // blocks 内部保存“每公里/每百米秒数”，骑行展示为 km/h 或 mph 时也会先转回表达式单位。
  isSwimExpressionSport(sportType) ? "sec/100m" : "sec/km";

export const getDisplaySpeedUnitForSport = (
  sportType: WorkoutExpressionSportType,
  systemUnit: WorkoutSystemUnit = "metric",
): WorkoutExpressionSpeedUnit => {
  const imperial = systemUnit === "imperial";
  if (isSwimExpressionSport(sportType)) {
    return imperial ? "sec/100yd" : "sec/100m";
  }
  if (isRunExpressionSport(sportType)) {
    return imperial ? "sec/mi" : "sec/km";
  }
  return imperial ? "mph" : "km/h";
};

export const getDistanceDisplayUnitForSport = (
  sportType: WorkoutExpressionSportType,
  systemUnit: WorkoutSystemUnit = "metric",
): "m" | "yd" | "km" | "mi" => {
  const imperial = systemUnit === "imperial";
  if (isSwimExpressionSport(sportType)) {
    return imperial ? "yd" : "m";
  }
  return imperial ? "mi" : "km";
};

export const convertCanonicalKmToDisplayDistance = (
  km: number,
  sportType: WorkoutExpressionSportType,
  systemUnit: WorkoutSystemUnit = "metric",
): number => {
  if (!Number.isFinite(km)) return km;
  const imperial = systemUnit === "imperial";
  if (isSwimExpressionSport(sportType)) {
    const meters = km * 1000;
    return imperial ? Math.round(meters / METERS_PER_YARD) : Math.round(meters);
  }
  return imperial ? roundTo(km / KM_PER_MILE, 3) : roundTo(km, 3);
};

export const convertDisplayDistanceToCanonicalKm = (
  displayValue: number,
  sportType: WorkoutExpressionSportType,
  systemUnit: WorkoutSystemUnit = "metric",
): number => {
  if (!Number.isFinite(displayValue)) return displayValue;
  const imperial = systemUnit === "imperial";
  if (isSwimExpressionSport(sportType)) {
    const meters = imperial ? displayValue * METERS_PER_YARD : displayValue;
    return meters / 1000;
  }
  return imperial ? displayValue * KM_PER_MILE : displayValue;
};

export const normalizeExpressionSpeedUnit = (
  unit: string | undefined | null,
  sportType: WorkoutExpressionSportType,
): Extract<WorkoutExpressionSpeedUnit, "sec/km" | "sec/100m"> => {
  if (
    unit === "sec/100m" ||
    unit === "s/100m" ||
    unit === "sec/100yd" ||
    unit === "s/100yd"
  ) {
    return "sec/100m";
  }
  if (
    unit === "sec/km" ||
    unit === "s/km" ||
    unit === "sec/mi" ||
    unit === "s/mi"
  ) {
    return "sec/km";
  }
  return getExpressionSpeedUnitForSport(sportType);
};

export const expressionSpeedUnitToToken = (
  unit: WorkoutExpressionSpeedUnit | undefined | null,
) => {
  if (unit === "sec/100m") return "s/100m";
  if (unit === "sec/100yd") return "s/100yd";
  if (unit === "sec/km") return "s/km";
  if (unit === "sec/mi") return "s/mi";
  if (unit === "mph") return "mph";
  return "km/h";
};

export const convertExpressionSpeedToKmh = (
  value: number,
  unit: WorkoutExpressionSpeedUnit,
) => {
  if (!Number.isFinite(value) || value <= 0) return undefined;
  if (unit === "km/h") return value;
  if (unit === "mph") return value * KM_PER_MILE;
  if (unit === "sec/100m") return 360 / value;
  if (unit === "sec/100yd") return (METERS_PER_100_YARDS * 3.6) / value;
  if (unit === "sec/mi") return (METERS_PER_MILE * 3.6) / value;
  return 3600 / value;
};

export const convertKmhToExpressionSpeed = (
  value: number,
  unit: Extract<WorkoutExpressionSpeedUnit, "sec/km" | "sec/100m">,
) => {
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return unit === "sec/100m" ? 360 / value : 3600 / value;
};

export const convertDisplaySpeedToExpression = (
  value: number,
  sportType: WorkoutExpressionSportType,
  displayUnit?: WorkoutExpressionSpeedUnit,
  systemUnit: WorkoutSystemUnit = "metric",
) => {
  // 用户看到的 km/h、mph、sec/mi、sec/100yd 需要转换成内部规范 metric pace 秒数（sec/km 或 sec/100m）。
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const expressionUnit = getExpressionSpeedUnitForSport(sportType);
  const sourceUnit =
    displayUnit ?? getDisplaySpeedUnitForSport(sportType, systemUnit);
  if (sourceUnit === "km/h") {
    return convertKmhToExpressionSpeed(value, expressionUnit);
  }
  if (sourceUnit === "mph") {
    return convertKmhToExpressionSpeed(value * KM_PER_MILE, expressionUnit);
  }
  if (sourceUnit === "sec/mi") {
    return roundTo(value / KM_PER_MILE, 4);
  }
  if (sourceUnit === "sec/100yd") {
    return roundTo(value / METERS_PER_YARD, 4);
  }
  return value;
};

export const convertExpressionSpeedToDisplay = (
  value: number,
  sportType: WorkoutExpressionSportType,
  displayUnit?: WorkoutExpressionSpeedUnit,
  systemUnit: WorkoutSystemUnit = "metric",
) => {
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const expressionUnit = getExpressionSpeedUnitForSport(sportType);
  const targetUnit =
    displayUnit ?? getDisplaySpeedUnitForSport(sportType, systemUnit);
  if (targetUnit === "km/h") {
    const kmh = convertExpressionSpeedToKmh(value, expressionUnit);
    return typeof kmh === "number" ? roundTo(kmh) : undefined;
  }
  if (targetUnit === "mph") {
    const kmh = convertExpressionSpeedToKmh(value, expressionUnit);
    return typeof kmh === "number" ? roundTo(kmh / KM_PER_MILE) : undefined;
  }
  if (targetUnit === "sec/mi") {
    return Math.round(value * KM_PER_MILE);
  }
  if (targetUnit === "sec/100yd") {
    return Math.round(value * METERS_PER_YARD);
  }
  return Math.round(value);
};

export const averageExpressionSpeedAsKmh = (
  low: number | undefined,
  high: number | undefined,
  unit: WorkoutExpressionSpeedUnit,
) => {
  // 一些旧字段只存 paceKmh，所以区间目标需要折算为平均 km/h 作为兼容代表值。
  const values = [low, high]
    .filter((value): value is number => Number.isFinite(value as number))
    .map((value) => convertExpressionSpeedToKmh(value, unit))
    .filter((value): value is number => Number.isFinite(value as number));

  if (!values.length) return undefined;
  return roundTo(
    values.reduce((sum, item) => sum + item, 0) / values.length,
    3,
  );
};

/** Tooltip / 摘要：按运动类型与公英制把内部 paceKmh 格式化为配速或 km/h / mph */
export const formatPaceKmhForSportDisplay = (
  paceKmh: number,
  sportType: WorkoutExpressionSportType,
  systemUnit: WorkoutSystemUnit = "metric",
): string => {
  if (!Number.isFinite(paceKmh) || paceKmh <= 0) return "—";
  const displayUnit = getDisplaySpeedUnitForSport(sportType, systemUnit);
  if (displayUnit === "km/h") {
    return `${roundTo(paceKmh, 1)} km/h`;
  }
  if (displayUnit === "mph") {
    return `${roundTo(paceKmh / KM_PER_MILE, 1)} mph`;
  }
  const exprUnit = getExpressionSpeedUnitForSport(sportType);
  const canonicalSec = convertKmhToExpressionSpeed(paceKmh, exprUnit);
  if (canonicalSec == null || !Number.isFinite(canonicalSec)) {
    return `${roundTo(paceKmh, 1)} km/h`;
  }
  const displaySec = convertExpressionSpeedToDisplay(
    canonicalSec,
    sportType,
    displayUnit,
    systemUnit,
  );
  const total = Math.round(displaySec ?? canonicalSec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  const clock = `${m}:${String(s).padStart(2, "0")}`;
  const suffix =
    displayUnit === "sec/100yd"
      ? "/100yd"
      : displayUnit === "sec/100m"
        ? "/100m"
        : displayUnit === "sec/mi"
          ? "/mi"
          : "/km";
  return `${clock}${suffix}`;
};

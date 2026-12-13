import { palette as tokenPalette } from '@trainingloadai/design-tokens/colors';
import {
  METERS_PER_100_YARDS,
  METERS_PER_MILE,
  createDefaultZoneTemplate,
  validateZoneSettingInput,
  type ZoneValidationResult,
} from "@shared/zone-validation";
import { SportType } from "@/api/activities";
import type {
  TrainingSettingSourceInfo,
  ZoneSetting,
  UserProfile,
} from "@/api/settings";
import { formatValue, getUnit } from "@/hooks/useFormatterBySettings";
import { BenchmarkType } from "./zoneSettings";
import { metricSourceLabelKey } from "./user-profile-metric-model";

export const DEFAULT_ZONE_COLORS = [
  tokenPalette["slate-400"],
  tokenPalette["emerald-500"],
  tokenPalette["yellow-500"],
  tokenPalette["orange-500"],
  tokenPalette["red-500"],
  tokenPalette["purple-500"],
  tokenPalette["pink-500"],
];

export interface DefaultZoneTemplateContext {
  zoneType: string;
  benchmark?: BenchmarkType | string;
  sportType?: string;
  benchmarkVal?: number;
  restingHeartRate?: number;
}

export function createDefaultZones(args: DefaultZoneTemplateContext) {
  const rows = createDefaultZoneTemplate({
    zoneType: args.zoneType,
    benchmark: args.benchmark,
    sportType: args.sportType,
    benchmarkVal: args.benchmarkVal,
    restingHeartRate: args.restingHeartRate,
  });
  return rows.map((row, index) => ({
    ...row,
    id: String(index + 1),
  }));
}

export function validateZoneEditorRows(args: {
  sportType: string;
  zoneType: string;
  benchmark: BenchmarkType | string;
  benchmarkVal?: number | null;
  zones: Array<{ name: string; min: number; max: number }>;
}): ZoneValidationResult {
  return validateZoneSettingInput({
    ...args,
    valueUnit: "DISPLAY",
  });
}

export { convertZonesOnBenchmarkSwitch } from "@shared/zone-validation";

/**
 * Converts a canonical stored zone bound (sec/km, sec/100m, km/h, W, bpm, or %)
 * into the user's preferred metric/imperial display unit for editing.
 */
export function canonicalZoneValueToDisplay(args: {
  value: number;
  isCustom: boolean;
  zoneType: string;
  sportType: string;
  systemUnit?: "metric" | "imperial";
}): number {
  if (!Number.isFinite(args.value)) return args.value;
  if (!args.isCustom || args.zoneType !== "PACE" || args.systemUnit !== "imperial") {
    return args.value;
  }
  if (args.sportType === SportType.SWIM) {
    return Math.round(args.value * (METERS_PER_100_YARDS / 100));
  }
  if (args.sportType === SportType.CYCLING) {
    return Math.round((args.value / (METERS_PER_MILE / 1000)) * 10) / 10;
  }
  return Math.round(args.value * (METERS_PER_MILE / 1000));
}

/**
 * Converts an edited display value back to canonical metric storage units
 * (sec/km for RUN, sec/100m for SWIM, km/h for CYCLING).
 */
export function displayZoneValueToCanonical(args: {
  value: number;
  isCustom: boolean;
  zoneType: string;
  sportType: string;
  systemUnit?: "metric" | "imperial";
}): number {
  if (!Number.isFinite(args.value)) return args.value;
  if (!args.isCustom || args.zoneType !== "PACE") {
    return args.value;
  }
  if (args.systemUnit !== "imperial") {
    return Math.round(args.value);
  }
  if (args.sportType === SportType.SWIM) {
    return Math.round(args.value / (METERS_PER_100_YARDS / 100));
  }
  if (args.sportType === SportType.CYCLING) {
    // Persisted cycling speed zones are integer km/h; align preview/validation with storage precision.
    return Math.round(args.value * (METERS_PER_MILE / 1000));
  }
  return Math.round(args.value / (METERS_PER_MILE / 1000));
}

export function formatCustomPaceValueHint(args: {
  canonicalValue: number;
  sportType: string;
  systemUnit?: "metric" | "imperial";
}): string | null {
  if (!Number.isFinite(args.canonicalValue) || args.canonicalValue <= 0) {
    return null;
  }
  if (args.sportType === SportType.CYCLING) {
    const val = canonicalZoneValueToDisplay({
      value: args.canonicalValue,
      isCustom: true,
      zoneType: "PACE",
      sportType: args.sportType,
      systemUnit: args.systemUnit,
    });
    return `${val} ${args.systemUnit === "imperial" ? "mi/h" : "km/h"}`;
  }
  const displaySec = Math.round(
    canonicalZoneValueToDisplay({
      value: args.canonicalValue,
      isCustom: true,
      zoneType: "PACE",
      sportType: args.sportType,
      systemUnit: args.systemUnit,
    }),
  );
  const min = Math.floor(displaySec / 60);
  const sec = displaySec % 60;
  const suffix =
    args.sportType === SportType.SWIM
      ? args.systemUnit === "imperial"
        ? "/100yd"
        : "/100m"
      : args.systemUnit === "imperial"
        ? "/mi"
        : "/km";
  return `${min}:${sec.toString().padStart(2, "0")}${suffix}`;
}

export function mapLoadedZones(
  zones: ZoneSetting[] | undefined,
  fallbackContext: DefaultZoneTemplateContext,
) {
  if (!Array.isArray(zones) || zones.length === 0) {
    return createDefaultZones(fallbackContext);
  }

  return zones.map((zone, index) => ({
    ...zone,
    id: index.toString(),
  }));
}

export function findValidBenchmark(args: {
  benchmarks: Array<{
    value: BenchmarkType;
    isDisabled?: (profile?: UserProfile) => boolean;
  }>;
  desired: BenchmarkType | undefined;
  profile: UserProfile | undefined;
}) {
  const candidate = args.benchmarks.find((b) => b.value === args.desired);
  if (
    candidate &&
    (!candidate.isDisabled || !candidate.isDisabled(args.profile))
  ) {
    return args.desired ?? BenchmarkType.CUSTOM;
  }

  const firstValid = args.benchmarks.find(
    (b) => !b.isDisabled || !b.isDisabled(args.profile),
  );

  return firstValid?.value || BenchmarkType.CUSTOM;
}

export function isZoneListDirty(
  zones: Array<{ name: string; min: number; max: number; id?: string }>,
  originalZones: string,
) {
  return JSON.stringify(zones) !== originalZones;
}

export function getZoneUnit(args: {
  isCustom: boolean;
  sportType: string;
  zoneType: string;
  systemUnit?: "metric" | "imperial";
}) {
  if (!args.isCustom) return "%";

  const imperial = args.systemUnit === "imperial";
  switch (args.zoneType) {
    case "POWER":
      return "W";
    case "HEART_RATE":
      return "bpm";
    case "PACE":
      if (args.sportType === SportType.SWIM) {
        return imperial ? "sec/100yd" : "sec/100m";
      }
      if (args.sportType === SportType.CYCLING) {
        return imperial ? "mi/h" : "km/h";
      }
      return imperial ? "sec/mi" : "sec/km";
    default:
      return "";
  }
}

export function getZoneEditorSportOptions(zoneType: string) {
  if (zoneType === "HEART_RATE") {
    return [
      SportType.UNKNOWN,
      SportType.RUN,
      SportType.CYCLING,
      SportType.SWIM,
    ];
  }
  return [SportType.RUN, SportType.CYCLING].concat(
    zoneType !== "POWER" ? [SportType.SWIM] : [],
  );
}

export function getZoneEditorSportLabel(args: {
  sportType: SportType | string;
  t: (key: string) => string;
}) {
  if (args.sportType === SportType.UNKNOWN) return args.t("sports.general");
  if (args.sportType === SportType.RUN) return args.t("sports.run");
  if (args.sportType === SportType.CYCLING) return args.t("sports.cycling");
  if (args.sportType === SportType.SWIM) return args.t("sports.swim");
  return args.t("selectSport");
}

function formatSwimPaceFromSpeed(
  speedMs: number,
  systemUnit: "metric" | "imperial" = "metric",
): string {
  const distanceMeters = systemUnit === "imperial" ? METERS_PER_100_YARDS : 100;
  const totalSec = Math.round(distanceMeters / speedMs);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  const suffix = systemUnit === "imperial" ? "/100yd" : "/100m";
  return `${min}:${sec.toString().padStart(2, "0")}${suffix}`;
}

/**
 * Formats the benchmark reference value shown in the zone editor toolbar with
 * proper rounding and unit suffix across power, heart rate, and pace/speed.
 */
export function formatZoneBenchmarkReferenceValue(args: {
  value?: number | null;
  zoneType: string;
  sportType: string;
  systemUnit?: "metric" | "imperial";
}): string {
  const { value, zoneType, sportType, systemUnit = "metric" } = args;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return "—";
  }

  switch (zoneType) {
    case "POWER":
      return `${formatValue(value, "power", systemUnit)} ${getUnit("power", systemUnit)}`;
    case "HEART_RATE":
      return `${formatValue(value, "heartRate", systemUnit)} ${getUnit("heartRate", systemUnit)}`;
    case "PACE": {
      if (sportType === SportType.SWIM) {
        return formatSwimPaceFromSpeed(value, systemUnit);
      }
      if (sportType === SportType.CYCLING) {
        return `${formatValue(value, "speed", systemUnit)} ${getUnit("speed", systemUnit)}`;
      }
      const paceUnit = systemUnit === "imperial" ? "/mi" : "/km";
      return `${formatValue(value, "pace", systemUnit)}${paceUnit}`;
    }
    default:
      return String(Math.round(value));
  }
}

export function calculateZoneAbsoluteValue(args: {
  benchmark?: BenchmarkType;
  benchmarkVal: number;
  isCustom: boolean;
  pct: number;
  restingHeartRate?: number;
  sportType: string;
  systemUnit?: "metric" | "imperial";
  zoneType: string;
}): string | number | null {
  if (args.isCustom) return null;
  if (!args.benchmarkVal) return "-";

  const systemUnit = args.systemUnit ?? "metric";

  if (args.zoneType === "PACE") {
    if (args.pct <= 0) return "-";
    const speed = args.benchmarkVal * (args.pct / 100);
    if (speed <= 0) return "-";

    if (args.sportType === SportType.SWIM) {
      return formatSwimPaceFromSpeed(speed, systemUnit);
    }

    if (args.sportType === SportType.CYCLING) {
      return `${formatValue(speed, "speed", systemUnit)} ${getUnit("speed", systemUnit)}`;
    }

    const paceUnit = systemUnit === "imperial" ? "/mi" : "/km";
    return `${formatValue(speed, "pace", systemUnit)}${paceUnit}`;
  }

  if (
    args.zoneType === "HEART_RATE" &&
    args.benchmark === BenchmarkType.HRR &&
    args.restingHeartRate
  ) {
    return Math.round(
      args.restingHeartRate + (args.benchmarkVal * args.pct) / 100,
    );
  }

  return Math.round((args.benchmarkVal * args.pct) / 100);
}

/**
 * Zone settings are edited manually on this screen, so only display a read-only
 * provenance badge when zones originated from an external sync/import or auto
 * calculation. Suppress redundant "manual" / "unknown" source rows.
 */
export function resolveExternalZoneSourceKey(
  sourceInfo: TrainingSettingSourceInfo | null | undefined,
): string | null {
  if (!sourceInfo) return null;
  const key = metricSourceLabelKey(sourceInfo);
  if (!key || key === "manual" || key === "unknown") return null;
  return key;
}

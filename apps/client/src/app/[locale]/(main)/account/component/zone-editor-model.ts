import { palette as tokenPalette } from '@trainingloadai/design-tokens/colors';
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
  tokenPalette["black"],
];

export function createDefaultZones() {
  return [
    { name: "Z1", min: 0, max: 55, id: "1" },
    { name: "Z2", min: 55, max: 75, id: "2" },
    { name: "Z3", min: 75, max: 90, id: "3" },
    { name: "Z4", min: 90, max: 105, id: "4" },
    { name: "Z5", min: 105, max: 120, id: "5" },
  ];
}

export function mapLoadedZones(zones: ZoneSetting[] | undefined) {
  if (!Array.isArray(zones)) {
    return createDefaultZones();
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
}) {
  if (!args.isCustom) return "%";

  switch (args.zoneType) {
    case "POWER":
      return "W";
    case "HEART_RATE":
      return "bpm";
    case "PACE":
      return args.sportType === SportType.SWIM ? "sec/100m" : "sec/km";
    default:
      return "";
  }
}

export function getZoneEditorSportOptions(zoneType: string) {
  return [SportType.RUN, SportType.CYCLING].concat(
    zoneType !== "POWER" ? [SportType.SWIM] : [],
  );
}

export function getZoneEditorSportLabel(args: {
  sportType: SportType | string;
  t: (key: string) => string;
}) {
  if (args.sportType === SportType.RUN) return args.t("sports.run");
  if (args.sportType === SportType.CYCLING) return args.t("sports.cycling");
  if (args.sportType === SportType.SWIM) return args.t("sports.swim");
  return args.t("selectSport");
}

function formatSwimPaceFromSpeed(speedMs: number): string {
  const totalSec = Math.round(100 / speedMs);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, "0")}/100m`;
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
        return formatSwimPaceFromSpeed(value);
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
      return formatSwimPaceFromSpeed(speed);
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

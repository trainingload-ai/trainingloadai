import {
  computeVdotForDistanceTime,
  isSupportedVdot,
  resolveVdotPaceRange,
  solveSpeedForVo2Demand,
} from "@shared/vdot";
import {
  formatPaceClock,
  KM_PER_MILE,
  RACE_DISTANCES_KM,
  type RacePreset,
} from "@/lib/running-pace";

/**
 * Field heuristics for an LT1 band as a fraction of the LT2 estimate.
 * These are coaching ranges, not lab lactate turnpoints.
 *
 * Heart rate matches Friel zone 2 (81% inclusive, 90% exclusive), the same
 * aerobic band the zone-2 and heart-rate zone tools already use from LTHR.
 * Power uses a 70–80% heuristic; pace uses 82–90% of threshold speed.
 * These fixed ratios do not identify an individual's physiological LT1.
 */
export const LT1_HEART_RATE_PERCENT = { min: 81, max: 89 } as const;
export const LT1_POWER_PERCENT = { min: 70, max: 80 } as const;
export const LT1_PACE_SPEED_PERCENT = { min: 82, max: 90 } as const;

/** Midpoint of the Daniels threshold band (83–88% of VO2max) in packages/shared/vdot.ts. */
export const RACE_LT2_VO2_FRACTION = 0.855;

export const RACE_PRESET_KEYS = [
  "5k",
  "10k",
  "half",
  "marathon",
  "custom",
] as const;
export type RacePresetKey = (typeof RACE_PRESET_KEYS)[number];
export type StandardRacePreset = RacePreset;
export type PowerProtocol = "20MIN" | "8MIN" | "60MIN";

export type RaceThresholdEstimate = {
  secPerKm: number;
  vdot: number;
  /** False when the race falls outside the VDOT model range (20–85). */
  vdotSupported: boolean;
};

export type InclusiveRange = {
  min: number;
  max: number;
};

export type PaceBand = {
  fastSecPerKm: number;
  slowSecPerKm: number;
};

export function standardRaceDistanceKm(preset: StandardRacePreset) {
  return RACE_DISTANCES_KM[preset];
}

export function estimateFtpFromProtocol(
  avgPower: number,
  protocol: PowerProtocol,
) {
  if (!Number.isFinite(avgPower) || avgPower <= 0) return null;
  if (protocol === "60MIN") return Math.round(avgPower);
  if (protocol === "8MIN") return Math.round(avgPower * 0.9);
  return Math.round(avgPower * 0.95);
}

/**
 * LT2-style pace from a recent race.
 * Inside the supported VDOT range this is the midpoint of the same T band
 * (83–88% of race-derived VO2max) the VDOT calculator already shows.
 * Outside that range it falls back to the same midpoint fraction directly.
 */
export function estimateLt2PaceFromRace(
  distanceKm: number,
  timeSeconds: number,
): RaceThresholdEstimate | null {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return null;
  if (!Number.isFinite(timeSeconds) || timeSeconds <= 0) return null;

  const vdot = computeVdotForDistanceTime(distanceKm * 1000, timeSeconds);
  if (vdot == null) return null;

  if (isSupportedVdot(vdot)) {
    const range = resolveVdotPaceRange(vdot, "T");
    const secPerKm = Math.round((range.fastSecPerKm + range.slowSecPerKm) / 2);
    if (secPerKm <= 0) return null;
    return { secPerKm, vdot, vdotSupported: true };
  }

  const speedMetersPerMinute = solveSpeedForVo2Demand(
    vdot * RACE_LT2_VO2_FRACTION,
  );
  if (!speedMetersPerMinute) return null;
  const secPerKm = Math.round((1000 / speedMetersPerMinute) * 60);
  if (secPerKm <= 0) return null;
  return { secPerKm, vdot, vdotSupported: false };
}

export function lt1HeartRateBand(lthr: number): InclusiveRange | null {
  if (!Number.isFinite(lthr) || lthr <= 0) return null;
  const anchor = Math.round(lthr);
  const min = Math.round((LT1_HEART_RATE_PERCENT.min / 100) * anchor);
  const max = Math.round(((LT1_HEART_RATE_PERCENT.max + 1) / 100) * anchor) - 1;
  if (min <= 0 || max < min) return null;
  return { min, max: Math.min(max, anchor - 1) };
}

export function lt1PowerBand(thresholdWatts: number): InclusiveRange | null {
  if (!Number.isFinite(thresholdWatts) || thresholdWatts <= 0) return null;
  const anchor = Math.round(thresholdWatts);
  const min = Math.round((LT1_POWER_PERCENT.min / 100) * anchor);
  const max = Math.round((LT1_POWER_PERCENT.max / 100) * anchor);
  if (min <= 0 || max < min) return null;
  return { min, max: Math.min(max, Math.max(min, anchor - 1)) };
}

export function lt1PaceBand(lt2SecPerKm: number): PaceBand | null {
  if (!Number.isFinite(lt2SecPerKm) || lt2SecPerKm <= 0) return null;
  const lt2 = Math.round(lt2SecPerKm);
  const fast = Math.max(
    lt2 + 1,
    Math.round(lt2 / (LT1_PACE_SPEED_PERCENT.max / 100)),
  );
  const slow = Math.max(
    fast + 1,
    Math.round(lt2 / (LT1_PACE_SPEED_PERCENT.min / 100)),
  );
  return { fastSecPerKm: fast, slowSecPerKm: slow };
}

/** Representative recent-race times for the crawlable threshold-pace chart. */
export const THRESHOLD_PACE_CHART_SEEDS = [
  { preset: "5k", timeSeconds: 18 * 60 },
  { preset: "5k", timeSeconds: 20 * 60 },
  { preset: "5k", timeSeconds: 22 * 60 },
  { preset: "5k", timeSeconds: 25 * 60 },
  { preset: "10k", timeSeconds: 38 * 60 },
  { preset: "10k", timeSeconds: 42 * 60 },
  { preset: "10k", timeSeconds: 45 * 60 },
  { preset: "10k", timeSeconds: 50 * 60 },
  { preset: "half", timeSeconds: 85 * 60 },
  { preset: "half", timeSeconds: 95 * 60 },
  { preset: "half", timeSeconds: 105 * 60 },
  { preset: "half", timeSeconds: 120 * 60 },
  { preset: "marathon", timeSeconds: 3 * 3600 },
  { preset: "marathon", timeSeconds: 3.5 * 3600 },
  { preset: "marathon", timeSeconds: 4 * 3600 },
  { preset: "marathon", timeSeconds: 4.5 * 3600 },
] as const satisfies readonly {
  preset: StandardRacePreset;
  timeSeconds: number;
}[];

export type ThresholdPaceChartRow = {
  preset: StandardRacePreset;
  timeSeconds: number;
  secPerKm: number;
  split400Seconds: number;
  split1600Seconds: number;
};

/** Split time at LT2 pace. 400 m and 1600 m are the chart columns. */
export function paceSplitSeconds(secPerKm: number, meters: number) {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) return null;
  if (!Number.isFinite(meters) || meters <= 0) return null;
  const seconds = Math.round((secPerKm * meters) / 1000);
  if (seconds <= 0) return null;
  return seconds;
}

export function buildThresholdPaceChart(
  seeds: readonly {
    preset: StandardRacePreset;
    timeSeconds: number;
  }[] = THRESHOLD_PACE_CHART_SEEDS,
): ThresholdPaceChartRow[] {
  const rows: ThresholdPaceChartRow[] = [];
  for (const seed of seeds) {
    const estimate = estimateLt2PaceFromRace(
      standardRaceDistanceKm(seed.preset),
      seed.timeSeconds,
    );
    if (!estimate) continue;
    const split400Seconds = paceSplitSeconds(estimate.secPerKm, 400);
    const split1600Seconds = paceSplitSeconds(estimate.secPerKm, 1600);
    if (split400Seconds == null || split1600Seconds == null) continue;
    rows.push({
      preset: seed.preset,
      timeSeconds: seed.timeSeconds,
      secPerKm: estimate.secPerKm,
      split400Seconds,
      split1600Seconds,
    });
  }
  return rows;
}

export type ThresholdMetricMode = "RACE" | "HEART_RATE" | "POWER" | "PACE";
export type ThresholdUnitSystem = "metric" | "imperial";
export type ThresholdZoneModel = "5-zone" | "3-zone";

export type ThresholdZonePurposeKey =
  | "recovery"
  | "aerobic"
  | "tempo"
  | "threshold"
  | "vo2max"
  | "lowIntensity"
  | "moderate"
  | "highIntensity";

export type ThresholdZoneRow = {
  id: string;
  colorKey: "z1" | "z2" | "z3" | "z4" | "z5";
  code: string;
  purposeKey: ThresholdZonePurposeKey;
  hrPercentLabel: string;
  hrBpmMin: number | null;
  hrBpmMax: number | null;
  hrBpmLabel: string | null;
  pacePercentLabel: string;
  paceFastSecPerKm: number | null;
  paceSlowSecPerKm: number | null;
  paceLabel: string | null;
  powerPercentLabel: string;
  powerMinWatts: number | null;
  powerMaxWatts: number | null;
  powerLabel: string | null;
};

function formatPaceInUnit(secPerKm: number, units: ThresholdUnitSystem) {
  const seconds = units === "imperial" ? secPerKm * KM_PER_MILE : secPerKm;
  return formatPaceClock(seconds);
}

function paceUnitSuffix(units: ThresholdUnitSystem) {
  return units === "imperial" ? "/mi" : "/km";
}

function formatPaceRange(
  fastSecPerKm: number | null,
  slowSecPerKm: number | null,
  units: ThresholdUnitSystem,
) {
  const suffix = paceUnitSuffix(units);
  if (fastSecPerKm != null && slowSecPerKm != null) {
    return `${formatPaceInUnit(fastSecPerKm, units)}–${formatPaceInUnit(slowSecPerKm, units)} ${suffix}`;
  }
  if (slowSecPerKm != null) {
    return `> ${formatPaceInUnit(slowSecPerKm, units)} ${suffix}`;
  }
  if (fastSecPerKm != null) {
    return `< ${formatPaceInUnit(fastSecPerKm, units)} ${suffix}`;
  }
  return null;
}

function formatClosedPaceBound(
  secPerKm: number,
  direction: "slowerOrEqual" | "fasterOrEqual",
  units: ThresholdUnitSystem,
) {
  const symbol = direction === "slowerOrEqual" ? "≥" : "≤";
  return `${symbol} ${formatPaceInUnit(secPerKm, units)} ${paceUnitSuffix(units)}`;
}

function formatBpmRange(min: number | null, max: number | null) {
  if (min != null && max != null) return `${min}–${max}`;
  if (max != null) return `≤ ${max}`;
  if (min != null) return `≥ ${min}`;
  return null;
}

function formatWattsRange(min: number | null, max: number | null) {
  if (min != null && max != null) return `${min}–${max} W`;
  if (max != null) return `≤ ${max} W`;
  if (min != null) return `≥ ${min} W`;
  return null;
}

function computeFiveZoneHrBounds(lthr: number | null) {
  if (lthr == null || !Number.isFinite(lthr) || lthr <= 0) {
    return Array.from({ length: 5 }, () => ({ min: null, max: null }));
  }
  const anchor = Math.round(lthr);
  const z2Min = Math.max(1, Math.round(0.81 * anchor));
  const z3Min = Math.max(z2Min + 1, Math.round(0.9 * anchor));
  const z4Min = Math.max(z3Min + 1, Math.round(0.94 * anchor));
  const z5Min = Math.max(z4Min + 1, anchor);
  return [
    { min: null, max: Math.max(1, z2Min - 1) },
    { min: z2Min, max: z3Min - 1 },
    { min: z3Min, max: z4Min - 1 },
    { min: z4Min, max: z5Min - 1 },
    { min: z5Min, max: null },
  ];
}

function computeThreeZoneHrBounds(lthr: number | null) {
  if (lthr == null || !Number.isFinite(lthr) || lthr <= 0) {
    return Array.from({ length: 3 }, () => ({ min: null, max: null }));
  }
  const anchor = Math.round(lthr);
  const lt1 = lt1HeartRateBand(anchor);
  const z1Max = lt1 ? lt1.max : Math.max(1, Math.round(0.9 * anchor) - 1);
  const z2Min = z1Max + 1;
  const z3Min = Math.max(z2Min + 1, anchor);
  return [
    { min: null, max: z1Max },
    { min: z2Min, max: z3Min - 1 },
    { min: z3Min, max: null },
  ];
}

function computeFiveZonePaceBounds(
  lt2SecPerKm: number | null,
  units: ThresholdUnitSystem,
) {
  if (lt2SecPerKm == null || !Number.isFinite(lt2SecPerKm) || lt2SecPerKm <= 0) {
    return Array.from({ length: 5 }, () => ({
      fast: null,
      slow: null,
      label: null,
    }));
  }
  const lt2 = Math.round(lt2SecPerKm);
  const lt1 = lt1PaceBand(lt2);
  if (!lt1) {
    return Array.from({ length: 5 }, () => ({
      fast: null,
      slow: null,
      label: null,
    }));
  }
  const z4Fast = Math.max(1, Math.round(lt2 / 1.02));
  const z3Fast = Math.max(lt2 + 1, Math.round(lt2 / 0.95));
  const z3Slow = Math.max(z3Fast, lt1.fastSecPerKm - 1);
  const z4Slow = Math.max(z4Fast, z3Fast - 1);
  return [
    {
      fast: null,
      slow: lt1.slowSecPerKm,
      label: formatPaceRange(null, lt1.slowSecPerKm, units),
    },
    {
      fast: lt1.fastSecPerKm,
      slow: lt1.slowSecPerKm,
      label: formatPaceRange(lt1.fastSecPerKm, lt1.slowSecPerKm, units),
    },
    {
      fast: z3Fast,
      slow: z3Slow,
      label: formatPaceRange(z3Fast, z3Slow, units),
    },
    {
      fast: z4Fast,
      slow: z4Slow,
      label: formatPaceRange(z4Fast, z4Slow, units),
    },
    {
      fast: z4Fast,
      slow: null,
      label: formatPaceRange(z4Fast, null, units),
    },
  ];
}

function computeThreeZonePaceBounds(
  lt2SecPerKm: number | null,
  units: ThresholdUnitSystem,
) {
  if (lt2SecPerKm == null || !Number.isFinite(lt2SecPerKm) || lt2SecPerKm <= 0) {
    return Array.from({ length: 3 }, () => ({
      fast: null,
      slow: null,
      label: null,
    }));
  }
  const lt2 = Math.round(lt2SecPerKm);
  const lt1 = lt1PaceBand(lt2);
  if (!lt1) {
    return Array.from({ length: 3 }, () => ({
      fast: null,
      slow: null,
      label: null,
    }));
  }
  const z2Fast = lt2 + 1;
  const z2Slow = Math.max(z2Fast, lt1.fastSecPerKm - 1);
  return [
    {
      fast: lt1.fastSecPerKm,
      slow: null,
      label: formatClosedPaceBound(lt1.fastSecPerKm, "slowerOrEqual", units),
    },
    {
      fast: z2Fast,
      slow: z2Slow,
      label: formatPaceRange(z2Fast, z2Slow, units),
    },
    {
      fast: lt2,
      slow: null,
      label: formatClosedPaceBound(lt2, "fasterOrEqual", units),
    },
  ];
}

function computeFiveZonePowerBounds(ftpWatts: number | null) {
  if (ftpWatts == null || !Number.isFinite(ftpWatts) || ftpWatts <= 0) {
    return Array.from({ length: 5 }, () => ({ min: null, max: null }));
  }
  const ftp = Math.round(ftpWatts);
  const z1Max = Math.max(1, Math.round(0.55 * ftp));
  const z2Min = z1Max + 1;
  const z2Max = Math.max(z2Min, Math.round(0.75 * ftp));
  const z3Min = z2Max + 1;
  const z3Max = Math.max(z3Min, Math.round(0.9 * ftp));
  const z4Min = z3Max + 1;
  const z4Max = Math.max(z4Min, Math.round(1.05 * ftp));
  const z5Min = z4Max + 1;
  return [
    { min: null, max: z1Max },
    { min: z2Min, max: z2Max },
    { min: z3Min, max: z3Max },
    { min: z4Min, max: z4Max },
    { min: z5Min, max: null },
  ];
}

function computeThreeZonePowerBounds(ftpWatts: number | null) {
  if (ftpWatts == null || !Number.isFinite(ftpWatts) || ftpWatts <= 0) {
    return Array.from({ length: 3 }, () => ({ min: null, max: null }));
  }
  const ftp = Math.round(ftpWatts);
  const lt1 = lt1PowerBand(ftp);
  const z1Max = lt1 ? lt1.max : Math.max(1, Math.round(0.8 * ftp));
  const z2Min = z1Max + 1;
  const z2Max = Math.max(z2Min, ftp);
  const z3Min = z2Max + 1;
  return [
    { min: null, max: z1Max },
    { min: z2Min, max: z2Max },
    { min: z3Min, max: null },
  ];
}

/**
 * Build switchable 5-Zone (Garmin / Joe Friel Standard) or 3-Zone Polarized
 * (LT1 / LT2 Boundaries) rows with aligned HR, pace, and power targets.
 */
export function buildThresholdTrainingZones({
  model,
  units,
  lthr,
  lt2SecPerKm,
  ftpWatts,
}: {
  model: ThresholdZoneModel;
  units: ThresholdUnitSystem;
  lthr?: number | null;
  lt2SecPerKm?: number | null;
  ftpWatts?: number | null;
}): ThresholdZoneRow[] {
  const hrValue = lthr ?? null;
  const paceValue = lt2SecPerKm ?? null;
  const powerValue = ftpWatts ?? null;

  if (model === "3-zone") {
    const hrBounds = computeThreeZoneHrBounds(hrValue);
    const paceBounds = computeThreeZonePaceBounds(paceValue, units);
    const powerBounds = computeThreeZonePowerBounds(powerValue);
    const defs = [
      {
        id: "p1",
        colorKey: "z2" as const,
        code: "Z1",
        purposeKey: "lowIntensity" as const,
        hrPercentLabel: "≤ 89%",
        pacePercentLabel: "≤ 90%",
        powerPercentLabel: "≤ 80%",
      },
      {
        id: "p2",
        colorKey: "z4" as const,
        code: "Z2",
        purposeKey: "moderate" as const,
        hrPercentLabel: "90–99%",
        pacePercentLabel: "90–100%",
        powerPercentLabel: "81–100%",
      },
      {
        id: "p3",
        colorKey: "z5" as const,
        code: "Z3",
        purposeKey: "highIntensity" as const,
        hrPercentLabel: "≥ 100%",
        pacePercentLabel: "≥ 100%",
        powerPercentLabel: "> 100%",
      },
    ];
    return defs.map((def, index) => ({
      ...def,
      hrBpmMin: hrBounds[index].min,
      hrBpmMax: hrBounds[index].max,
      hrBpmLabel: formatBpmRange(hrBounds[index].min, hrBounds[index].max),
      paceFastSecPerKm: paceBounds[index].fast,
      paceSlowSecPerKm: paceBounds[index].slow,
      paceLabel: paceBounds[index].label,
      powerMinWatts: powerBounds[index].min,
      powerMaxWatts: powerBounds[index].max,
      powerLabel: formatWattsRange(
        powerBounds[index].min,
        powerBounds[index].max,
      ),
    }));
  }

  const hrBounds = computeFiveZoneHrBounds(hrValue);
  const paceBounds = computeFiveZonePaceBounds(paceValue, units);
  const powerBounds = computeFiveZonePowerBounds(powerValue);
  const defs = [
    {
      id: "z1",
      colorKey: "z1" as const,
      code: "Z1",
      purposeKey: "recovery" as const,
      hrPercentLabel: "< 81%",
      pacePercentLabel: "< 82%",
      powerPercentLabel: "≤ 55%",
    },
    {
      id: "z2",
      colorKey: "z2" as const,
      code: "Z2",
      purposeKey: "aerobic" as const,
      hrPercentLabel: "81–89%",
      pacePercentLabel: "82–90%",
      powerPercentLabel: "56–75%",
    },
    {
      id: "z3",
      colorKey: "z3" as const,
      code: "Z3",
      purposeKey: "tempo" as const,
      hrPercentLabel: "90–93%",
      pacePercentLabel: "90–95%",
      powerPercentLabel: "76–90%",
    },
    {
      id: "z4",
      colorKey: "z4" as const,
      code: "Z4",
      purposeKey: "threshold" as const,
      hrPercentLabel: "94–99%",
      pacePercentLabel: "95–102%",
      powerPercentLabel: "91–105%",
    },
    {
      id: "z5",
      colorKey: "z5" as const,
      code: "Z5",
      purposeKey: "vo2max" as const,
      hrPercentLabel: "≥ 100%",
      pacePercentLabel: "> 102%",
      powerPercentLabel: "> 105%",
    },
  ];
  return defs.map((def, index) => ({
    ...def,
    hrBpmMin: hrBounds[index].min,
    hrBpmMax: hrBounds[index].max,
    hrBpmLabel: formatBpmRange(hrBounds[index].min, hrBounds[index].max),
    paceFastSecPerKm: paceBounds[index].fast,
    paceSlowSecPerKm: paceBounds[index].slow,
    paceLabel: paceBounds[index].label,
    powerMinWatts: powerBounds[index].min,
    powerMaxWatts: powerBounds[index].max,
    powerLabel: formatWattsRange(powerBounds[index].min, powerBounds[index].max),
  }));
}

export type PlaintextZonesInput = {
  title: string;
  modelLabel: string;
  lt2Label: string;
  lt2Value: string | null;
  lthrLabel: string;
  lthrValue: string | null;
  lt1Label: string;
  lt1Value: string | null;
  zones: Array<{
    code: string;
    name: string;
    hrPercent: string;
    hrBpm: string | null;
    primaryMetric: string | null;
    purpose: string;
  }>;
};

/**
 * Format LT1/LT2/LTHR summary and training zones into clean plaintext ready
 * to paste into Garmin Connect, Coros, Apple Notes, or Intervals.icu.
 */
export function formatThresholdZonesPlaintext(
  input: PlaintextZonesInput,
): string {
  const lines: string[] = [`${input.title} (${input.modelLabel})`];
  const summaryParts: string[] = [];
  if (input.lt2Value) summaryParts.push(`${input.lt2Label}: ${input.lt2Value}`);
  if (input.lthrValue)
    summaryParts.push(`${input.lthrLabel}: ${input.lthrValue}`);
  if (input.lt1Value) summaryParts.push(`${input.lt1Label}: ${input.lt1Value}`);
  if (summaryParts.length > 0) {
    lines.push(summaryParts.join(" | "));
  }
  lines.push("");
  for (const zone of input.zones) {
    const columns: string[] = [`${zone.code} ${zone.name}`];
    columns.push(
      zone.hrBpm ? `${zone.hrPercent} (${zone.hrBpm} bpm)` : zone.hrPercent,
    );
    if (zone.primaryMetric) columns.push(zone.primaryMetric);
    columns.push(zone.purpose);
    lines.push(columns.join(" | "));
  }
  return lines.join("\n");
}

export type ThresholdCalculatorState = {
  metric: ThresholdMetricMode;
  units: ThresholdUnitSystem;
  zoneModel: ThresholdZoneModel;
  racePreset: RacePresetKey;
  raceDistanceText: string;
  raceTimeText: string;
  avgHr20Text: string;
  hrPaceText: string;
  powerProtocol: PowerProtocol;
  avgPowerText: string;
  distanceText: string;
  timeText: string;
};

export const DEFAULT_THRESHOLD_STATE: ThresholdCalculatorState = {
  metric: "RACE",
  units: "metric",
  zoneModel: "5-zone",
  racePreset: "5k",
  raceDistanceText: "10",
  raceTimeText: "20:00",
  avgHr20Text: "172",
  hrPaceText: "",
  powerProtocol: "20MIN",
  avgPowerText: "260",
  distanceText: "10",
  timeText: "41:30",
};

const THRESHOLD_QUERY_KEYS = [
  "mode",
  "units",
  "zones",
  "preset",
  "rdist",
  "rtime",
  "hr",
  "hrpace",
  "protocol",
  "watts",
  "dist",
  "time",
] as const;

const MODE_TO_PARAM: Record<ThresholdMetricMode, string> = {
  RACE: "race",
  HEART_RATE: "hr",
  POWER: "power",
  PACE: "pace",
};

const PARAM_TO_MODE: Record<string, ThresholdMetricMode> = {
  race: "RACE",
  hr: "HEART_RATE",
  power: "POWER",
  pace: "PACE",
};

const ZONE_MODEL_TO_PARAM: Record<ThresholdZoneModel, string> = {
  "5-zone": "5z",
  "3-zone": "3z",
};

const PARAM_TO_ZONE_MODEL: Record<string, ThresholdZoneModel> = {
  "5z": "5-zone",
  "5-zone": "5-zone",
  "3z": "3-zone",
  "3-zone": "3-zone",
  polarized: "3-zone",
};

function isRacePresetValue(value: string | null): value is RacePresetKey {
  return (
    value === "5k" ||
    value === "10k" ||
    value === "half" ||
    value === "marathon" ||
    value === "custom"
  );
}

function isPowerProtocolValue(value: string | null): value is PowerProtocol {
  return value === "20MIN" || value === "8MIN" || value === "60MIN";
}

function cleanParam(value: string | null, maxLen = 24): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

export function isDefaultThresholdState(
  state: ThresholdCalculatorState,
): boolean {
  return (
    state.metric === DEFAULT_THRESHOLD_STATE.metric &&
    state.units === DEFAULT_THRESHOLD_STATE.units &&
    state.zoneModel === DEFAULT_THRESHOLD_STATE.zoneModel &&
    state.racePreset === DEFAULT_THRESHOLD_STATE.racePreset &&
    state.raceDistanceText === DEFAULT_THRESHOLD_STATE.raceDistanceText &&
    state.raceTimeText === DEFAULT_THRESHOLD_STATE.raceTimeText &&
    state.avgHr20Text === DEFAULT_THRESHOLD_STATE.avgHr20Text &&
    state.hrPaceText === DEFAULT_THRESHOLD_STATE.hrPaceText &&
    state.powerProtocol === DEFAULT_THRESHOLD_STATE.powerProtocol &&
    state.avgPowerText === DEFAULT_THRESHOLD_STATE.avgPowerText &&
    state.distanceText === DEFAULT_THRESHOLD_STATE.distanceText &&
    state.timeText === DEFAULT_THRESHOLD_STATE.timeText
  );
}

/**
 * Parse calculator state from URL query string.
 * Fresh visits with no calculator params get realistic runner defaults.
 * Shared links restore their exact inputs without injecting unrelated defaults.
 */
export function parseThresholdSearchParams(search: string): {
  state: ThresholdCalculatorState;
  fromUrl: boolean;
} {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const hasAny = THRESHOLD_QUERY_KEYS.some((key) => params.has(key));
  if (!hasAny) {
    return { state: { ...DEFAULT_THRESHOLD_STATE }, fromUrl: false };
  }

  const modeRaw = params.get("mode")?.trim().toLowerCase() ?? "";
  const metric = PARAM_TO_MODE[modeRaw] ?? DEFAULT_THRESHOLD_STATE.metric;
  const units: ThresholdUnitSystem =
    params.get("units")?.trim().toLowerCase() === "imperial"
      ? "imperial"
      : "metric";
  const zoneRaw = params.get("zones")?.trim().toLowerCase() ?? "";
  const zoneModel = PARAM_TO_ZONE_MODEL[zoneRaw] ?? "5-zone";
  const presetRaw = params.get("preset");
  const racePreset = isRacePresetValue(presetRaw)
    ? presetRaw
    : DEFAULT_THRESHOLD_STATE.racePreset;
  const protocolRaw = params.get("protocol");
  const powerProtocol = isPowerProtocolValue(protocolRaw)
    ? protocolRaw
    : DEFAULT_THRESHOLD_STATE.powerProtocol;

  const rdist = cleanParam(params.get("rdist"));
  const rtime = cleanParam(params.get("rtime"));
  const hr = cleanParam(params.get("hr"));
  const hrpace = cleanParam(params.get("hrpace"));
  const watts = cleanParam(params.get("watts"));
  const dist = cleanParam(params.get("dist"));
  const time = cleanParam(params.get("time"));

  // In a shared link, keep explicitly absent optional companion HR empty so we
  // do not fabricate an unentered LTHR for a shared race/power/pace link.
  const avgHr20Text =
    hr ?? (metric === "HEART_RATE" ? DEFAULT_THRESHOLD_STATE.avgHr20Text : "");

  return {
    fromUrl: true,
    state: {
      metric,
      units,
      zoneModel,
      racePreset,
      raceDistanceText: rdist ?? DEFAULT_THRESHOLD_STATE.raceDistanceText,
      raceTimeText: rtime ?? DEFAULT_THRESHOLD_STATE.raceTimeText,
      avgHr20Text,
      hrPaceText: hrpace ?? "",
      powerProtocol,
      avgPowerText: watts ?? DEFAULT_THRESHOLD_STATE.avgPowerText,
      distanceText: dist ?? DEFAULT_THRESHOLD_STATE.distanceText,
      timeText: time ?? DEFAULT_THRESHOLD_STATE.timeText,
    },
  };
}

/**
 * Serialize calculator state into URL query string, preserving unrelated params.
 * When `alwaysInclude` is false and state matches defaults, strips calculator params.
 */
export function buildThresholdSearchParams(
  state: ThresholdCalculatorState,
  currentSearch = "",
  alwaysInclude = false,
): string {
  const params = new URLSearchParams(
    currentSearch.startsWith("?") ? currentSearch.slice(1) : currentSearch,
  );
  for (const key of THRESHOLD_QUERY_KEYS) params.delete(key);

  if (!alwaysInclude && isDefaultThresholdState(state)) {
    const query = params.toString();
    return query ? `?${query}` : "";
  }

  params.set("mode", MODE_TO_PARAM[state.metric]);
  params.set("zones", ZONE_MODEL_TO_PARAM[state.zoneModel]);
  if (state.units === "imperial") params.set("units", "imperial");

  if (state.metric === "RACE") {
    params.set("preset", state.racePreset);
    if (state.racePreset === "custom" && state.raceDistanceText.trim()) {
      params.set("rdist", state.raceDistanceText.trim());
    }
    if (state.raceTimeText.trim()) params.set("rtime", state.raceTimeText.trim());
    if (state.avgHr20Text.trim()) params.set("hr", state.avgHr20Text.trim());
  } else if (state.metric === "HEART_RATE") {
    if (state.avgHr20Text.trim()) params.set("hr", state.avgHr20Text.trim());
    if (state.hrPaceText.trim()) params.set("hrpace", state.hrPaceText.trim());
  } else if (state.metric === "POWER") {
    params.set("protocol", state.powerProtocol);
    if (state.avgPowerText.trim()) params.set("watts", state.avgPowerText.trim());
    if (state.avgHr20Text.trim()) params.set("hr", state.avgHr20Text.trim());
  } else {
    if (state.distanceText.trim()) params.set("dist", state.distanceText.trim());
    if (state.timeText.trim()) params.set("time", state.timeText.trim());
    if (state.avgHr20Text.trim()) params.set("hr", state.avgHr20Text.trim());
  }

  const query = params.toString();
  return query ? `?${query}` : "";
}

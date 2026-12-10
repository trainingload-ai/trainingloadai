export const MIN_RPE_VALUE = 1;
export const MAX_RPE_VALUE = 10;
export const DEFAULT_RPE_VALUE = 6 as const;

export const MIN_DURATION_MIN = 1;
export const MAX_DURATION_MIN = 600;
export const DEFAULT_DURATION_MIN = 45;

export type RpeValue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export const RPE_VALUES: readonly RpeValue[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
] as const;

export type SrpeLoadTier = "recovery" | "moderate" | "hard" | "very_high";

export type RpeZoneKey =
  | "zone1"
  | "zone2"
  | "zone2_3"
  | "zone3_4"
  | "zone5"
  | "max";

export type RpeBandId =
  | "band_1"
  | "band_2_3"
  | "band_4_5"
  | "band_6_7"
  | "band_8_9"
  | "band_10";

export type RpeLevelKey =
  | "rpe1"
  | "rpe2"
  | "rpe3"
  | "rpe4"
  | "rpe5"
  | "rpe6"
  | "rpe7"
  | "rpe8"
  | "rpe9"
  | "rpe10";

export interface RpeLevelMapping {
  readonly rpe: RpeValue;
  readonly levelKey: RpeLevelKey;
  readonly bandId: RpeBandId;
  readonly borgMin: number;
  readonly borgMax: number;
  readonly borgDisplay: string;
  readonly approxHrMin: number;
  readonly approxHrMax: number;
  readonly approxHrDisplay: string;
  readonly hrPctMin: number;
  readonly hrPctMax: number;
  readonly hrPctDisplay: string;
  readonly zoneKey: RpeZoneKey;
}

export interface RpeBorgBandRow {
  readonly id: RpeBandId;
  readonly rpeRange: string;
  readonly rpeValues: readonly RpeValue[];
  readonly borgMin: number;
  readonly borgMax: number;
  readonly borgRange: string;
  readonly approxHrRange: string;
  readonly hrPctRange: string;
  readonly zoneKey: RpeZoneKey;
}

export interface RpeCalculatorState {
  readonly rpe: RpeValue;
  readonly durationMin: number;
}

export interface SessionRpeCalculation {
  readonly rpe: RpeValue;
  readonly durationMin: number;
  readonly srpeLoadAu: number;
  readonly loadTier: SrpeLoadTier;
  readonly mapping: RpeLevelMapping;
}

export const DEFAULT_RPE_CALCULATOR_STATE: RpeCalculatorState = {
  rpe: DEFAULT_RPE_VALUE,
  durationMin: DEFAULT_DURATION_MIN,
};

export const SRPE_LOAD_TIER_BOUNDS: readonly {
  readonly tier: SrpeLoadTier;
  readonly minInclusive: number;
  readonly maxInclusive: number | null;
  readonly rangeLabel: string;
}[] = [
  { tier: "recovery", minInclusive: 0, maxInclusive: 149, rangeLabel: "< 150 AU" },
  {
    tier: "moderate",
    minInclusive: 150,
    maxInclusive: 300,
    rangeLabel: "150–300 AU",
  },
  {
    tier: "hard",
    minInclusive: 301,
    maxInclusive: 500,
    rangeLabel: "301–500 AU",
  },
  {
    tier: "very_high",
    minInclusive: 501,
    maxInclusive: null,
    rangeLabel: "> 500 AU",
  },
] as const;

export const RPE_LEVEL_MAP: Readonly<Record<RpeValue, RpeLevelMapping>> = {
  1: {
    rpe: 1,
    levelKey: "rpe1",
    bandId: "band_1",
    borgMin: 6,
    borgMax: 7,
    borgDisplay: "6–7",
    approxHrMin: 60,
    approxHrMax: 70,
    approxHrDisplay: "60–70",
    hrPctMin: 50,
    hrPctMax: 60,
    hrPctDisplay: "50–60%",
    zoneKey: "zone1",
  },
  2: {
    rpe: 2,
    levelKey: "rpe2",
    bandId: "band_2_3",
    borgMin: 9,
    borgMax: 9,
    borgDisplay: "9",
    approxHrMin: 90,
    approxHrMax: 90,
    approxHrDisplay: "90",
    hrPctMin: 60,
    hrPctMax: 65,
    hrPctDisplay: "60–65%",
    zoneKey: "zone2",
  },
  3: {
    rpe: 3,
    levelKey: "rpe3",
    bandId: "band_2_3",
    borgMin: 10,
    borgMax: 11,
    borgDisplay: "10–11",
    approxHrMin: 100,
    approxHrMax: 110,
    approxHrDisplay: "100–110",
    hrPctMin: 65,
    hrPctMax: 70,
    hrPctDisplay: "65–70%",
    zoneKey: "zone2",
  },
  4: {
    rpe: 4,
    levelKey: "rpe4",
    bandId: "band_4_5",
    borgMin: 12,
    borgMax: 12,
    borgDisplay: "12",
    approxHrMin: 120,
    approxHrMax: 120,
    approxHrDisplay: "120",
    hrPctMin: 70,
    hrPctMax: 75,
    hrPctDisplay: "70–75%",
    zoneKey: "zone2_3",
  },
  5: {
    rpe: 5,
    levelKey: "rpe5",
    bandId: "band_4_5",
    borgMin: 13,
    borgMax: 13,
    borgDisplay: "13",
    approxHrMin: 130,
    approxHrMax: 130,
    approxHrDisplay: "130",
    hrPctMin: 75,
    hrPctMax: 80,
    hrPctDisplay: "75–80%",
    zoneKey: "zone2_3",
  },
  6: {
    rpe: 6,
    levelKey: "rpe6",
    bandId: "band_6_7",
    borgMin: 15,
    borgMax: 15,
    borgDisplay: "15",
    approxHrMin: 150,
    approxHrMax: 150,
    approxHrDisplay: "150",
    hrPctMin: 80,
    hrPctMax: 88,
    hrPctDisplay: "80–88%",
    zoneKey: "zone3_4",
  },
  7: {
    rpe: 7,
    levelKey: "rpe7",
    bandId: "band_6_7",
    borgMin: 16,
    borgMax: 16,
    borgDisplay: "16",
    approxHrMin: 160,
    approxHrMax: 160,
    approxHrDisplay: "160",
    hrPctMin: 85,
    hrPctMax: 90,
    hrPctDisplay: "85–90%",
    zoneKey: "zone3_4",
  },
  8: {
    rpe: 8,
    levelKey: "rpe8",
    bandId: "band_8_9",
    borgMin: 17,
    borgMax: 17,
    borgDisplay: "17",
    approxHrMin: 170,
    approxHrMax: 170,
    approxHrDisplay: "170",
    hrPctMin: 90,
    hrPctMax: 94,
    hrPctDisplay: "90–94%",
    zoneKey: "zone5",
  },
  9: {
    rpe: 9,
    levelKey: "rpe9",
    bandId: "band_8_9",
    borgMin: 18,
    borgMax: 18,
    borgDisplay: "18",
    approxHrMin: 180,
    approxHrMax: 180,
    approxHrDisplay: "180",
    hrPctMin: 94,
    hrPctMax: 97,
    hrPctDisplay: "94–97%",
    zoneKey: "zone5",
  },
  10: {
    rpe: 10,
    levelKey: "rpe10",
    bandId: "band_10",
    borgMin: 19,
    borgMax: 20,
    borgDisplay: "19–20",
    approxHrMin: 190,
    approxHrMax: 200,
    approxHrDisplay: "190–200",
    hrPctMin: 97,
    hrPctMax: 100,
    hrPctDisplay: "97–100%",
    zoneKey: "max",
  },
} as const;

export const RPE_BORG_BANDS: readonly RpeBorgBandRow[] = [
  {
    id: "band_1",
    rpeRange: "1",
    rpeValues: [1],
    borgMin: 6,
    borgMax: 7,
    borgRange: "6–7",
    approxHrRange: "60–70",
    hrPctRange: "50–60%",
    zoneKey: "zone1",
  },
  {
    id: "band_2_3",
    rpeRange: "2–3",
    rpeValues: [2, 3],
    borgMin: 9,
    borgMax: 11,
    borgRange: "9–11",
    approxHrRange: "90–110",
    hrPctRange: "60–70%",
    zoneKey: "zone2",
  },
  {
    id: "band_4_5",
    rpeRange: "4–5",
    rpeValues: [4, 5],
    borgMin: 12,
    borgMax: 13,
    borgRange: "12–13",
    approxHrRange: "120–130",
    hrPctRange: "70–80%",
    zoneKey: "zone2_3",
  },
  {
    id: "band_6_7",
    rpeRange: "6–7",
    rpeValues: [6, 7],
    borgMin: 14,
    borgMax: 16,
    borgRange: "14–16",
    approxHrRange: "140–160",
    hrPctRange: "80–90%",
    zoneKey: "zone3_4",
  },
  {
    id: "band_8_9",
    rpeRange: "8–9",
    rpeValues: [8, 9],
    borgMin: 17,
    borgMax: 18,
    borgRange: "17–18",
    approxHrRange: "170–180",
    hrPctRange: "90–97%",
    zoneKey: "zone5",
  },
  {
    id: "band_10",
    rpeRange: "10",
    rpeValues: [10],
    borgMin: 19,
    borgMax: 20,
    borgRange: "19–20",
    approxHrRange: "190–200",
    hrPctRange: "97–100%",
    zoneKey: "max",
  },
] as const;

export function isValidRpeValue(value: number | null): value is RpeValue {
  return (
    value != null &&
    Number.isInteger(value) &&
    value >= MIN_RPE_VALUE &&
    value <= MAX_RPE_VALUE
  );
}

export function isValidDurationMinutes(value: number | null): value is number {
  return (
    value != null &&
    Number.isFinite(value) &&
    value >= MIN_DURATION_MIN &&
    value <= MAX_DURATION_MIN
  );
}

export function getRpeLevelMapping(rpe: RpeValue): RpeLevelMapping {
  return RPE_LEVEL_MAP[rpe];
}

export function getBandIdForRpe(rpe: RpeValue): RpeBandId {
  return RPE_LEVEL_MAP[rpe].bandId;
}

/**
 * Foster (1998) Session RPE training load in Arbitrary Units (AU):
 *   sRPE Load = RPE (1–10) × Duration (minutes)
 */
export function calculateSessionRpeLoadAu(
  rpe: number,
  durationMin: number,
): number | null {
  if (!isValidRpeValue(rpe) || !isValidDurationMinutes(durationMin)) {
    return null;
  }
  return Math.round(rpe * durationMin);
}

/**
 * Contiguous Session RPE load tiers with zero gaps:
 *   < 150        -> recovery  (0–149 AU)
 *   150–300      -> moderate
 *   301–500      -> hard
 *   > 500        -> very_high
 */
export function classifySrpeLoadTier(srpeLoadAu: number): SrpeLoadTier {
  if (srpeLoadAu < 150) return "recovery";
  if (srpeLoadAu <= 300) return "moderate";
  if (srpeLoadAu <= 500) return "hard";
  return "very_high";
}

export function calculateSessionRpe(
  rpe: number,
  durationMin: number,
): SessionRpeCalculation | null {
  if (!isValidRpeValue(rpe) || !isValidDurationMinutes(durationMin)) {
    return null;
  }
  const srpeLoadAu = Math.round(rpe * durationMin);
  return {
    rpe,
    durationMin,
    srpeLoadAu,
    loadTier: classifySrpeLoadTier(srpeLoadAu),
    mapping: RPE_LEVEL_MAP[rpe],
  };
}

export function buildRpeScaleSearch(state: RpeCalculatorState): string {
  if (
    state.rpe === DEFAULT_RPE_VALUE &&
    state.durationMin === DEFAULT_DURATION_MIN
  ) {
    return "";
  }
  const params = new URLSearchParams();
  params.set("rpe", String(state.rpe));
  params.set("duration", String(state.durationMin));
  return `?${params.toString()}`;
}

export function parseRpeScaleQuery(
  input: string | URLSearchParams,
): RpeCalculatorState {
  const params =
    typeof input === "string" ? new URLSearchParams(input) : input;

  const rawRpe = params.get("rpe");
  const parsedRpe = rawRpe != null && rawRpe.trim() !== "" ? Number(rawRpe) : null;
  const rpe: RpeValue = isValidRpeValue(parsedRpe)
    ? parsedRpe
    : DEFAULT_RPE_VALUE;

  const rawDuration = params.get("duration");
  const parsedDuration =
    rawDuration != null && rawDuration.trim() !== ""
      ? Number(rawDuration)
      : null;
  const durationMin = isValidDurationMinutes(parsedDuration)
    ? parsedDuration
    : DEFAULT_DURATION_MIN;

  return { rpe, durationMin };
}

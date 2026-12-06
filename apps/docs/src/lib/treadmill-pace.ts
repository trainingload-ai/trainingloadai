import {
  KM_PER_MILE,
  RACE_DISTANCES_KM,
  formatClock,
  formatPaceClock,
  solveTimeSec,
} from "./running-pace";

export type TreadmillSpeedUnit = "mph" | "kph";

/**
 * ACSM metabolic running equation:
 * VO2 = 0.2 * v + 0.9 * v * grade + 3.5  (v in m/min, grade as decimal e.g. 0.01 = 1%)
 * Setting flat (grade = 0) VO2 equal to inclined VO2 yields:
 *   v_flat_eq = v_treadmill * (1 + 4.5 * grade)
 */
const ACSM_INCLINE_FACTOR = 4.5;

export function clampIncline(inclinePercent: number): number {
  if (!Number.isFinite(inclinePercent)) return 0;
  return Math.min(15, Math.max(0, Math.round(inclinePercent * 2) / 2));
}

export function speedToKph(speed: number, unit: TreadmillSpeedUnit): number {
  return unit === "mph" ? speed * KM_PER_MILE : speed;
}

export function kphToSpeed(kph: number, unit: TreadmillSpeedUnit): number {
  return unit === "mph" ? kph / KM_PER_MILE : kph;
}

/**
 * Convert a treadmill speed + incline into the equivalent flat road pace (sec/km).
 */
export function treadmillToRoadPaceSecPerKm(
  speed: number,
  unit: TreadmillSpeedUnit,
  inclinePercent = 0,
): number | null {
  if (!Number.isFinite(speed) || speed <= 0 || speed > 35) return null;
  const kph = speedToKph(speed, unit);
  if (kph < 2 || kph > 35) return null;
  const grade = clampIncline(inclinePercent) / 100;
  const equivalentFlatKph = kph * (1 + ACSM_INCLINE_FACTOR * grade);
  return 3600 / equivalentFlatKph;
}

/**
 * Inverse conversion: given a desired flat road pace (sec/km) and treadmill incline,
 * return the treadmill speed required in the chosen unit.
 */
export function roadPaceToTreadmillSpeed(
  roadPaceSecPerKm: number,
  inclinePercent: number,
  unit: TreadmillSpeedUnit,
): number | null {
  if (
    !Number.isFinite(roadPaceSecPerKm) ||
    roadPaceSecPerKm < 90 ||
    roadPaceSecPerKm > 1500
  ) {
    return null;
  }
  const flatKph = 3600 / roadPaceSecPerKm;
  const grade = clampIncline(inclinePercent) / 100;
  const treadmillKph = flatKph / (1 + ACSM_INCLINE_FACTOR * grade);
  return kphToSpeed(treadmillKph, unit);
}

export type TreadmillSpeedRow = {
  speed: number;
  speedLabel: string;
  altSpeedLabel: string;
  pacePerMile: string;
  pacePerKm: string;
  fiveK: string;
  tenK: string;
  half: string;
  marathon: string;
  isWhole: boolean;
};

export function buildTreadmillSpeedTable(
  unit: TreadmillSpeedUnit,
): TreadmillSpeedRow[] {
  const speeds: number[] =
    unit === "mph"
      ? [
          3.0, 3.5, 4.0, 4.5, 5.0, 5.2, 5.5, 5.8, 6.0, 6.2, 6.5, 6.8, 7.0, 7.2,
          7.5, 7.8, 8.0, 8.2, 8.5, 8.8, 9.0, 9.5, 10.0, 10.5, 11.0, 11.5, 12.0,
          12.5,
        ]
      : [
          5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0, 10.5, 11.0,
          11.5, 12.0, 12.5, 13.0, 13.5, 14.0, 14.5, 15.0, 15.5, 16.0, 16.5,
          17.0, 17.5, 18.0, 19.0, 20.0,
        ];

  return speeds.map((speed) => {
    const kph = speedToKph(speed, unit);
    const secPerKm = 3600 / kph;
    const secPerMile = secPerKm * KM_PER_MILE;
    const altSpeed =
      unit === "mph" ? `${kph.toFixed(1)} km/h` : `${(kph / KM_PER_MILE).toFixed(1)} mph`;
    const formatRace = (km: number) => {
      const sec = solveTimeSec(km, secPerKm);
      return sec != null ? formatClock(sec) : "—";
    };
    return {
      speed,
      speedLabel: unit === "mph" ? `${speed.toFixed(1)} mph` : `${speed.toFixed(1)} km/h`,
      altSpeedLabel: altSpeed,
      pacePerMile: formatPaceClock(secPerMile),
      pacePerKm: formatPaceClock(secPerKm),
      fiveK: formatRace(RACE_DISTANCES_KM["5k"]),
      tenK: formatRace(RACE_DISTANCES_KM["10k"]),
      half: formatRace(RACE_DISTANCES_KM.half),
      marathon: formatRace(RACE_DISTANCES_KM.marathon),
      isWhole: Math.abs(speed - Math.round(speed)) < 1e-6,
    };
  });
}

export const TREADMILL_INCLINE_COLUMNS = [0, 1, 2, 3, 4, 5, 6] as const;

export type TreadmillInclineRow = {
  speed: number;
  speedLabel: string;
  paces: string[];
};

export function buildTreadmillInclineMatrix(
  unit: TreadmillSpeedUnit,
): TreadmillInclineRow[] {
  const speeds =
    unit === "mph"
      ? [5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0]
      : [8.0, 9.0, 10.0, 11.0, 12.0, 13.0, 14.0, 15.0, 16.0];

  return speeds.map((speed) => ({
    speed,
    speedLabel:
      unit === "mph" ? `${speed.toFixed(1)} mph` : `${speed.toFixed(1)} km/h`,
    paces: TREADMILL_INCLINE_COLUMNS.map((incline) => {
      const roadSecPerKm = treadmillToRoadPaceSecPerKm(speed, unit, incline)!;
      const displaySec =
        unit === "mph" ? roadSecPerKm * KM_PER_MILE : roadSecPerKm;
      return formatPaceClock(displaySec);
    }),
  }));
}

import {
  KM_PER_MILE,
  RACE_DISTANCES_KM,
  formatClock,
  formatPaceClock,
  isValidPaceSecPerKm,
} from "./running-pace.ts";

export const PACE_CONVERSION_PATH = "/race-pace-conversion-chart";
export const PACE_CONVERSION_IMAGE =
  "/images/charts/race-pace-conversion-chart-km-to-miles.png";
export type ConversionUnit = "km" | "mi" | "kph" | "mph";

export const POPULAR_CONVERSIONS = [
  { unit: "km", value: "4:00", label: "4:00 /km" },
  { unit: "km", value: "4:30", label: "4:30 /km" },
  { unit: "km", value: "5:00", label: "5:00 /km" },
  { unit: "km", value: "5:30", label: "5:30 /km" },
  { unit: "km", value: "6:00", label: "6:00 /km" },
  { unit: "mi", value: "7:30", label: "7:30 /mi" },
  { unit: "mi", value: "8:00", label: "8:00 /mi" },
  { unit: "mi", value: "10:00", label: "10:00 /mi" },
] as const;

/** Keep the edited value authoritative; rounded display values never feed back into conversion. */
export function readConversionPace(
  unit: ConversionUnit,
  input: string,
): number | null {
  const value = input.trim();
  let secPerKm: number;
  if (unit === "km" || unit === "mi") {
    const match = /^(\d{1,2}):([0-5]\d)$/.exec(value);
    if (!match) return null;
    const seconds = Number(match[1]) * 60 + Number(match[2]);
    secPerKm = unit === "mi" ? seconds / KM_PER_MILE : seconds;
  } else {
    if (!/^\d{1,3}(?:\.\d{1,4})?$/.test(value)) return null;
    const speed = Number(value);
    secPerKm = 3600 / (unit === "mph" ? speed * KM_PER_MILE : speed);
  }
  return isValidPaceSecPerKm(secPerKm) ? secPerKm : null;
}

export function conversionValues(secPerKm: number) {
  return {
    km: formatPaceClock(secPerKm),
    mi: formatPaceClock(secPerKm * KM_PER_MILE),
    kph: (3600 / secPerKm).toFixed(2),
    mph: (3600 / (secPerKm * KM_PER_MILE)).toFixed(2),
  };
}

export function conversionRow(secPerKm: number) {
  const preset = POPULAR_CONVERSIONS.find(
    (item) =>
      Math.abs(readConversionPace(item.unit, item.value)! - secPerKm) <
      0.000001,
  );
  return {
    id: `pace-${secPerKm.toFixed(6).replace(".", "-")}`,
    secPerKm,
    ...conversionValues(secPerKm),
    races: Object.values(RACE_DISTANCES_KM).map((km) =>
      formatClock(km * secPerKm),
    ),
    popular: Boolean(preset),
    milePreset: preset?.unit === "mi",
  };
}

export type ConversionRow = ReturnType<typeof conversionRow> & {
  matchedUnit?: ConversionUnit;
};

export type ConversionSearchUnit = "" | "km" | "mi";

const SEARCH_UNITS: Record<ConversionSearchUnit, readonly ConversionUnit[]> = {
  "": ["km", "mi", "kph", "mph"],
  km: ["km", "kph"],
  mi: ["mi", "mph"],
};

/** Resolve complete values exactly instead of depending on rounded rows in the reference grid. */
export function searchConversionRows(
  rows: ConversionRow[],
  query: string,
  scope: ConversionSearchUnit = "",
) {
  const search = query.toLowerCase().replace(/\s+/g, "");
  const pace = /^(\d{1,2}:[0-5]\d)(?:(?:min)?\/(km|mi|mile|miles))?$/.exec(
    search,
  );
  const speed = /^(\d{1,3}(?:\.\d{1,4})?)(km\/h|kph|mph)?$/.exec(search);
  const allowed = SEARCH_UNITS[scope];
  if (pace || speed) {
    const value = pace?.[1] ?? speed![1];
    const units: ConversionUnit[] = pace
      ? pace[2]
        ? [pace[2] === "km" ? "km" : "mi"]
        : ["km", "mi"]
      : speed![2]
        ? [speed![2] === "mph" ? "mph" : "kph"]
        : ["kph", "mph"];
    return {
      exact: true,
      rows: units
        .filter((unit) => allowed.includes(unit))
        .flatMap((unit): ConversionRow[] => {
          const secPerKm = readConversionPace(unit, value);
          return secPerKm == null
            ? []
            : [
                {
                  ...conversionRow(secPerKm),
                  matchedUnit: unit,
                  milePreset: unit === "mi" || unit === "mph",
                },
              ];
        })
        .sort((a, b) => a.secPerKm - b.secPerKm),
    };
  }
  return {
    exact: false,
    rows: rows.filter((row) =>
      allowed.some((unit) => row[unit].includes(search)),
    ),
  };
}

export const PACE_CONVERSION_RANGES = [
  { value: "all", label: "All paces", min: null, max: null },
  { value: "fast", label: "Fast", min: 170, max: 270 },
  { value: "popular", label: "Popular", min: 270, max: 360 },
  { value: "easy", label: "Easy", min: 360, max: 585 },
].map((range) => ({
  ...range,
  details:
    range.min == null || range.max == null
      ? null
      : `${formatPaceClock(range.min)}–${formatPaceClock(range.max)} /km · ${formatPaceClock(range.min * KM_PER_MILE)}–${formatPaceClock(range.max * KM_PER_MILE)} /mile`,
}));

export function buildConversionRows(): ConversionRow[] {
  // Anchor the three-second grid to whole minutes, then include the lower endpoint and exact mile presets.
  const paces = new Set<number>([170]);
  for (let sec = 171; sec <= 585; sec += 3) paces.add(sec);
  for (const preset of POPULAR_CONVERSIONS)
    paces.add(readConversionPace(preset.unit, preset.value)!);
  return [...paces].sort((a, b) => a - b).map(conversionRow);
}

export function buildPrintableConversionRows(): ConversionRow[] {
  const paces = new Set<number>([225]);
  for (let sec = 180; sec <= 480; sec += 10) paces.add(sec);
  for (const preset of POPULAR_CONVERSIONS)
    paces.add(readConversionPace(preset.unit, preset.value)!);
  return [...paces].sort((a, b) => a - b).map(conversionRow);
}

/** Carry a rounded marathon time through the calculator's existing share protocol, retaining sub-second pace precision. */
export function conversionSplitsHref(secPerKm: number): string {
  const total = Math.round(secPerKm * RACE_DISTANCES_KM.marathon);
  const params = new URLSearchParams({
    solve: "pace",
    race: "marathon",
    unit: "km",
    pu: "km",
    chart: "marathon",
    h: String(Math.floor(total / 3600)),
    m: String(Math.floor((total % 3600) / 60)),
    s: String(total % 60),
  });
  return `/running-pace-calculator?${params}#splits`;
}

export const COMMON_RACE_DISTANCES = [
  { name: "3K", km: 3 },
  { name: "5K", km: 5, chart: "5k" },
  { name: "8K", km: 8 },
  { name: "10K", km: 10, chart: "10k" },
  { name: "12K", km: 12 },
  { name: "14K", km: 14 },
  { name: "15K", km: 15, chart: "15k" },
  { name: "10 miles", km: 10 * KM_PER_MILE, chart: "10-miles" },
  { name: "Half marathon", km: RACE_DISTANCES_KM.half, chart: "half-marathon" },
  { name: "25K", km: 25 },
  { name: "30K", km: 30 },
  { name: "Marathon", km: RACE_DISTANCES_KM.marathon, chart: "marathon" },
  { name: "50K", km: 50 },
  { name: "50 Miles", km: 50 * KM_PER_MILE },
  { name: "100K", km: 100 },
  { name: "100 Miles", km: 100 * KM_PER_MILE },
] as const;

export const ULTRA_100K_FINISH_HOURS = [8, 10, 12, 15, 18, 24] as const;

export type Ultra100kPaceRow = {
  hours: number;
  finishTime: string;
  secPerKm: number;
  paceKm: string;
  paceMi: string;
  speedKph: string;
  speedMph: string;
};

export function buildUltra100kPaceRows(): Ultra100kPaceRow[] {
  return ULTRA_100K_FINISH_HOURS.map((hours) => {
    const secPerKm = (hours * 3600) / 100;
    const values = conversionValues(secPerKm);
    return {
      hours,
      finishTime: `${hours}:00:00`,
      secPerKm,
      paceKm: values.km,
      paceMi: values.mi,
      speedKph: values.kph,
      speedMph: values.mph,
    };
  });
}

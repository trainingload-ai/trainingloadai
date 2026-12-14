import type {
  ActivityMesg,
  FileIdMesg,
  LapMesg,
  RecordMesg,
  SessionMesg,
} from "@garmin/fitsdk";

export const MAX_FIT_CSV_FILE_BYTES = 50 * 1024 * 1024;
export const PREVIEW_ROW_LIMIT = 20;
export const UTF8_BOM = "\uFEFF";

export type FitCsvDatasetId = "records" | "laps" | "session";

export type FitCsvSpeedUnit = "mps" | "kmh" | "min_km" | "min_mi";
export type FitCsvDistanceUnit = "metric" | "imperial";

export type FitCsvExportOptions = {
  speedUnit: FitCsvSpeedUnit;
  distanceUnit: FitCsvDistanceUnit;
  selectedColumns?: readonly string[];
  includeBom?: boolean;
};

export type FitCsvCellValue = string | number | boolean | null;

export type FitCsvRawRecord = {
  timestamp: string | null;
  elapsedSec: number | null;
  heartRate: number | null;
  power: number | null;
  cadence: number | null;
  speedMps: number | null;
  distanceM: number | null;
  altitudeM: number | null;
  positionLat: number | null;
  positionLong: number | null;
  temperatureC: number | null;
  gradePercent: number | null;
};

export type FitCsvRawLap = {
  lapIndex: number;
  startTime: string | null;
  timestamp: string | null;
  totalElapsedTimeS: number | null;
  totalTimerTimeS: number | null;
  totalDistanceM: number | null;
  avgSpeedMps: number | null;
  maxSpeedMps: number | null;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  avgPower: number | null;
  maxPower: number | null;
  avgCadence: number | null;
  totalAscentM: number | null;
  totalDescentM: number | null;
  totalCalories: number | null;
  lapTrigger: string | null;
};

export type FitCsvRawSession = {
  sport: string | null;
  subSport: string | null;
  startTime: string | null;
  timestamp: string | null;
  totalElapsedTimeS: number | null;
  totalTimerTimeS: number | null;
  totalDistanceM: number | null;
  avgSpeedMps: number | null;
  maxSpeedMps: number | null;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  avgPower: number | null;
  maxPower: number | null;
  normalizedPower: number | null;
  avgCadence: number | null;
  totalAscentM: number | null;
  totalDescentM: number | null;
  totalCalories: number | null;
  numLaps: number | null;
};

export type ParsedFitCsvFile = {
  id: string;
  fileName: string;
  fileSize: number;
  isSample: boolean;
  integrityPassed: boolean;
  decoderErrors: string[];
  sport: string | null;
  manufacturer: string | null;
  createdAt: string | null;
  records: FitCsvRawRecord[];
  laps: FitCsvRawLap[];
  sessions: FitCsvRawSession[];
};

export type FitCsvColumnDef = {
  key: string;
  label: string;
  csvHeader: (options: FitCsvExportOptions) => string;
  unitLabel: (options: FitCsvExportOptions) => string;
};

export type FitCsvTableResult = {
  columns: Array<{
    key: string;
    header: string;
    label: string;
    unit: string;
  }>;
  rows: FitCsvCellValue[][];
  totalRows: number;
};

const SEMICIRCLES_PER_DEGREE = 2 ** 31 / 180;
const METERS_PER_MILE = 1_609.344;
const FEET_PER_METER = 3.280839895;

export function semicirclesToDegrees(value: number): number {
  return value / SEMICIRCLES_PER_DEGREE;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function readFiniteNumber(
  source: Record<string, unknown>,
  ...keys: string[]
): number | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }
  return null;
}

function readIsoString(
  source: Record<string, unknown>,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const value = source[key];
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return value.toISOString();
    }
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return null;
}

function readScalarString(
  source: Record<string, unknown>,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }
  return null;
}

function readCadence(source: Record<string, unknown>, baseKey: string): number | null {
  const whole = readFiniteNumber(source, baseKey);
  if (whole === null) return null;
  const fractionalKey =
    baseKey === "cadence"
      ? "fractionalCadence"
      : baseKey === "avgCadence"
        ? "avgFractionalCadence"
        : null;
  const fractional = fractionalKey
    ? readFiniteNumber(source, fractionalKey)
    : null;
  return roundTo(whole + (fractional ?? 0), 2);
}

function readCoordinateDegrees(
  source: Record<string, unknown>,
  key: "positionLat" | "positionLong",
): number | null {
  const raw = readFiniteNumber(source, key);
  if (raw === null) return null;
  const degrees = semicirclesToDegrees(raw);
  const limit = key === "positionLat" ? 90 : 180;
  if (!Number.isFinite(degrees) || Math.abs(degrees) > limit) return null;
  return roundTo(degrees, 6);
}

export function formatSpeedValue(
  speedMps: number | null,
  unit: FitCsvSpeedUnit,
): FitCsvCellValue {
  if (speedMps === null || !Number.isFinite(speedMps) || speedMps < 0) {
    return null;
  }
  if (unit === "mps") {
    return roundTo(speedMps, 3);
  }
  if (unit === "kmh") {
    return roundTo(speedMps * 3.6, 2);
  }
  if (speedMps <= 0) {
    return null;
  }
  const secondsPerUnit =
    unit === "min_km" ? 1_000 / speedMps : METERS_PER_MILE / speedMps;
  if (!Number.isFinite(secondsPerUnit) || secondsPerUnit > 35_999) {
    return null;
  }
  const totalSeconds = Math.round(secondsPerUnit);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatDistanceValue(
  distanceM: number | null,
  unit: FitCsvDistanceUnit,
  asLargeUnit = false,
): number | null {
  if (distanceM === null || !Number.isFinite(distanceM)) return null;
  if (unit === "imperial") {
    return roundTo(distanceM / METERS_PER_MILE, 4);
  }
  if (asLargeUnit) {
    return roundTo(distanceM / 1_000, 3);
  }
  return roundTo(distanceM, 2);
}

export function formatElevationValue(
  meters: number | null,
  unit: FitCsvDistanceUnit,
): number | null {
  if (meters === null || !Number.isFinite(meters)) return null;
  if (unit === "imperial") {
    return roundTo(meters * FEET_PER_METER, 1);
  }
  return roundTo(meters, 1);
}

function speedHeaderSuffix(unit: FitCsvSpeedUnit) {
  if (unit === "kmh") return "km_h";
  if (unit === "min_km") return "min_km";
  if (unit === "min_mi") return "min_mi";
  return "m_s";
}

function speedUnitDisplay(unit: FitCsvSpeedUnit) {
  if (unit === "kmh") return "km/h";
  if (unit === "min_km") return "min/km";
  if (unit === "min_mi") return "min/mi";
  return "m/s";
}

export const RECORD_COLUMNS: readonly FitCsvColumnDef[] = [
  {
    key: "timestamp",
    label: "timestamp",
    csvHeader: () => "timestamp",
    unitLabel: () => "ISO-8601",
  },
  {
    key: "elapsed_s",
    label: "elapsed_s",
    csvHeader: () => "elapsed_s",
    unitLabel: () => "s",
  },
  {
    key: "heart_rate",
    label: "heart_rate",
    csvHeader: () => "heart_rate",
    unitLabel: () => "bpm",
  },
  {
    key: "power",
    label: "power",
    csvHeader: () => "power",
    unitLabel: () => "W",
  },
  {
    key: "cadence",
    label: "cadence",
    csvHeader: () => "cadence",
    unitLabel: () => "rpm",
  },
  {
    key: "speed",
    label: "speed",
    csvHeader: (opts) =>
      opts.speedUnit === "min_km" || opts.speedUnit === "min_mi"
        ? `pace_${speedHeaderSuffix(opts.speedUnit)}`
        : `speed_${speedHeaderSuffix(opts.speedUnit)}`,
    unitLabel: (opts) => speedUnitDisplay(opts.speedUnit),
  },
  {
    key: "distance",
    label: "distance",
    csvHeader: (opts) =>
      opts.distanceUnit === "imperial" ? "distance_mi" : "distance_m",
    unitLabel: (opts) => (opts.distanceUnit === "imperial" ? "mi" : "m"),
  },
  {
    key: "altitude",
    label: "altitude",
    csvHeader: (opts) =>
      opts.distanceUnit === "imperial" ? "altitude_ft" : "altitude_m",
    unitLabel: (opts) => (opts.distanceUnit === "imperial" ? "ft" : "m"),
  },
  {
    key: "position_lat",
    label: "position_lat",
    csvHeader: () => "position_lat",
    unitLabel: () => "deg",
  },
  {
    key: "position_long",
    label: "position_long",
    csvHeader: () => "position_long",
    unitLabel: () => "deg",
  },
  {
    key: "temperature",
    label: "temperature",
    csvHeader: () => "temperature",
    unitLabel: () => "°C",
  },
  {
    key: "grade",
    label: "grade",
    csvHeader: () => "grade",
    unitLabel: () => "%",
  },
];

export const LAP_COLUMNS: readonly FitCsvColumnDef[] = [
  {
    key: "lap_index",
    label: "lap_index",
    csvHeader: () => "lap_index",
    unitLabel: () => "#",
  },
  {
    key: "start_time",
    label: "start_time",
    csvHeader: () => "start_time",
    unitLabel: () => "ISO-8601",
  },
  {
    key: "timestamp",
    label: "timestamp",
    csvHeader: () => "timestamp",
    unitLabel: () => "ISO-8601",
  },
  {
    key: "total_elapsed_time_s",
    label: "total_elapsed_time_s",
    csvHeader: () => "total_elapsed_time_s",
    unitLabel: () => "s",
  },
  {
    key: "total_timer_time_s",
    label: "total_timer_time_s",
    csvHeader: () => "total_timer_time_s",
    unitLabel: () => "s",
  },
  {
    key: "total_distance",
    label: "total_distance",
    csvHeader: (opts) =>
      opts.distanceUnit === "imperial"
        ? "total_distance_mi"
        : "total_distance_km",
    unitLabel: (opts) => (opts.distanceUnit === "imperial" ? "mi" : "km"),
  },
  {
    key: "avg_speed",
    label: "avg_speed",
    csvHeader: (opts) =>
      opts.speedUnit === "min_km" || opts.speedUnit === "min_mi"
        ? `avg_pace_${speedHeaderSuffix(opts.speedUnit)}`
        : `avg_speed_${speedHeaderSuffix(opts.speedUnit)}`,
    unitLabel: (opts) => speedUnitDisplay(opts.speedUnit),
  },
  {
    key: "max_speed",
    label: "max_speed",
    csvHeader: (opts) =>
      opts.speedUnit === "min_km" || opts.speedUnit === "min_mi"
        ? `max_pace_${speedHeaderSuffix(opts.speedUnit)}`
        : `max_speed_${speedHeaderSuffix(opts.speedUnit)}`,
    unitLabel: (opts) => speedUnitDisplay(opts.speedUnit),
  },
  {
    key: "avg_heart_rate",
    label: "avg_heart_rate",
    csvHeader: () => "avg_heart_rate",
    unitLabel: () => "bpm",
  },
  {
    key: "max_heart_rate",
    label: "max_heart_rate",
    csvHeader: () => "max_heart_rate",
    unitLabel: () => "bpm",
  },
  {
    key: "avg_power",
    label: "avg_power",
    csvHeader: () => "avg_power",
    unitLabel: () => "W",
  },
  {
    key: "max_power",
    label: "max_power",
    csvHeader: () => "max_power",
    unitLabel: () => "W",
  },
  {
    key: "avg_cadence",
    label: "avg_cadence",
    csvHeader: () => "avg_cadence",
    unitLabel: () => "rpm",
  },
  {
    key: "total_ascent",
    label: "total_ascent",
    csvHeader: (opts) =>
      opts.distanceUnit === "imperial" ? "total_ascent_ft" : "total_ascent_m",
    unitLabel: (opts) => (opts.distanceUnit === "imperial" ? "ft" : "m"),
  },
  {
    key: "total_descent",
    label: "total_descent",
    csvHeader: (opts) =>
      opts.distanceUnit === "imperial" ? "total_descent_ft" : "total_descent_m",
    unitLabel: (opts) => (opts.distanceUnit === "imperial" ? "ft" : "m"),
  },
  {
    key: "total_calories",
    label: "total_calories",
    csvHeader: () => "total_calories",
    unitLabel: () => "kcal",
  },
  {
    key: "lap_trigger",
    label: "lap_trigger",
    csvHeader: () => "lap_trigger",
    unitLabel: () => "type",
  },
];

export const SESSION_COLUMNS: readonly FitCsvColumnDef[] = [
  {
    key: "sport",
    label: "sport",
    csvHeader: () => "sport",
    unitLabel: () => "type",
  },
  {
    key: "sub_sport",
    label: "sub_sport",
    csvHeader: () => "sub_sport",
    unitLabel: () => "type",
  },
  {
    key: "start_time",
    label: "start_time",
    csvHeader: () => "start_time",
    unitLabel: () => "ISO-8601",
  },
  {
    key: "timestamp",
    label: "timestamp",
    csvHeader: () => "timestamp",
    unitLabel: () => "ISO-8601",
  },
  {
    key: "total_elapsed_time_s",
    label: "total_elapsed_time_s",
    csvHeader: () => "total_elapsed_time_s",
    unitLabel: () => "s",
  },
  {
    key: "total_timer_time_s",
    label: "total_timer_time_s",
    csvHeader: () => "total_timer_time_s",
    unitLabel: () => "s",
  },
  {
    key: "total_distance",
    label: "total_distance",
    csvHeader: (opts) =>
      opts.distanceUnit === "imperial"
        ? "total_distance_mi"
        : "total_distance_km",
    unitLabel: (opts) => (opts.distanceUnit === "imperial" ? "mi" : "km"),
  },
  {
    key: "avg_speed",
    label: "avg_speed",
    csvHeader: (opts) =>
      opts.speedUnit === "min_km" || opts.speedUnit === "min_mi"
        ? `avg_pace_${speedHeaderSuffix(opts.speedUnit)}`
        : `avg_speed_${speedHeaderSuffix(opts.speedUnit)}`,
    unitLabel: (opts) => speedUnitDisplay(opts.speedUnit),
  },
  {
    key: "max_speed",
    label: "max_speed",
    csvHeader: (opts) =>
      opts.speedUnit === "min_km" || opts.speedUnit === "min_mi"
        ? `max_pace_${speedHeaderSuffix(opts.speedUnit)}`
        : `max_speed_${speedHeaderSuffix(opts.speedUnit)}`,
    unitLabel: (opts) => speedUnitDisplay(opts.speedUnit),
  },
  {
    key: "avg_heart_rate",
    label: "avg_heart_rate",
    csvHeader: () => "avg_heart_rate",
    unitLabel: () => "bpm",
  },
  {
    key: "max_heart_rate",
    label: "max_heart_rate",
    csvHeader: () => "max_heart_rate",
    unitLabel: () => "bpm",
  },
  {
    key: "avg_power",
    label: "avg_power",
    csvHeader: () => "avg_power",
    unitLabel: () => "W",
  },
  {
    key: "max_power",
    label: "max_power",
    csvHeader: () => "max_power",
    unitLabel: () => "W",
  },
  {
    key: "normalized_power",
    label: "normalized_power",
    csvHeader: () => "normalized_power",
    unitLabel: () => "W",
  },
  {
    key: "avg_cadence",
    label: "avg_cadence",
    csvHeader: () => "avg_cadence",
    unitLabel: () => "rpm",
  },
  {
    key: "total_ascent",
    label: "total_ascent",
    csvHeader: (opts) =>
      opts.distanceUnit === "imperial" ? "total_ascent_ft" : "total_ascent_m",
    unitLabel: (opts) => (opts.distanceUnit === "imperial" ? "ft" : "m"),
  },
  {
    key: "total_descent",
    label: "total_descent",
    csvHeader: (opts) =>
      opts.distanceUnit === "imperial" ? "total_descent_ft" : "total_descent_m",
    unitLabel: (opts) => (opts.distanceUnit === "imperial" ? "ft" : "m"),
  },
  {
    key: "total_calories",
    label: "total_calories",
    csvHeader: () => "total_calories",
    unitLabel: () => "kcal",
  },
  {
    key: "num_laps",
    label: "num_laps",
    csvHeader: () => "num_laps",
    unitLabel: () => "#",
  },
];

export function columnsForDataset(
  dataset: FitCsvDatasetId,
): readonly FitCsvColumnDef[] {
  if (dataset === "laps") return LAP_COLUMNS;
  if (dataset === "session") return SESSION_COLUMNS;
  return RECORD_COLUMNS;
}

function recordCell(
  row: FitCsvRawRecord,
  key: string,
  options: FitCsvExportOptions,
): FitCsvCellValue {
  switch (key) {
    case "timestamp":
      return row.timestamp;
    case "elapsed_s":
      return row.elapsedSec;
    case "heart_rate":
      return row.heartRate;
    case "power":
      return row.power;
    case "cadence":
      return row.cadence;
    case "speed":
      return formatSpeedValue(row.speedMps, options.speedUnit);
    case "distance":
      return formatDistanceValue(row.distanceM, options.distanceUnit, false);
    case "altitude":
      return formatElevationValue(row.altitudeM, options.distanceUnit);
    case "position_lat":
      return row.positionLat;
    case "position_long":
      return row.positionLong;
    case "temperature":
      return row.temperatureC;
    case "grade":
      return row.gradePercent;
    default:
      return null;
  }
}

function lapCell(
  row: FitCsvRawLap,
  key: string,
  options: FitCsvExportOptions,
): FitCsvCellValue {
  switch (key) {
    case "lap_index":
      return row.lapIndex;
    case "start_time":
      return row.startTime;
    case "timestamp":
      return row.timestamp;
    case "total_elapsed_time_s":
      return row.totalElapsedTimeS;
    case "total_timer_time_s":
      return row.totalTimerTimeS;
    case "total_distance":
      return formatDistanceValue(row.totalDistanceM, options.distanceUnit, true);
    case "avg_speed":
      return formatSpeedValue(row.avgSpeedMps, options.speedUnit);
    case "max_speed":
      return formatSpeedValue(row.maxSpeedMps, options.speedUnit);
    case "avg_heart_rate":
      return row.avgHeartRate;
    case "max_heart_rate":
      return row.maxHeartRate;
    case "avg_power":
      return row.avgPower;
    case "max_power":
      return row.maxPower;
    case "avg_cadence":
      return row.avgCadence;
    case "total_ascent":
      return formatElevationValue(row.totalAscentM, options.distanceUnit);
    case "total_descent":
      return formatElevationValue(row.totalDescentM, options.distanceUnit);
    case "total_calories":
      return row.totalCalories;
    case "lap_trigger":
      return row.lapTrigger;
    default:
      return null;
  }
}

function sessionCell(
  row: FitCsvRawSession,
  key: string,
  options: FitCsvExportOptions,
): FitCsvCellValue {
  switch (key) {
    case "sport":
      return row.sport;
    case "sub_sport":
      return row.subSport;
    case "start_time":
      return row.startTime;
    case "timestamp":
      return row.timestamp;
    case "total_elapsed_time_s":
      return row.totalElapsedTimeS;
    case "total_timer_time_s":
      return row.totalTimerTimeS;
    case "total_distance":
      return formatDistanceValue(row.totalDistanceM, options.distanceUnit, true);
    case "avg_speed":
      return formatSpeedValue(row.avgSpeedMps, options.speedUnit);
    case "max_speed":
      return formatSpeedValue(row.maxSpeedMps, options.speedUnit);
    case "avg_heart_rate":
      return row.avgHeartRate;
    case "max_heart_rate":
      return row.maxHeartRate;
    case "avg_power":
      return row.avgPower;
    case "max_power":
      return row.maxPower;
    case "normalized_power":
      return row.normalizedPower;
    case "avg_cadence":
      return row.avgCadence;
    case "total_ascent":
      return formatElevationValue(row.totalAscentM, options.distanceUnit);
    case "total_descent":
      return formatElevationValue(row.totalDescentM, options.distanceUnit);
    case "total_calories":
      return row.totalCalories;
    case "num_laps":
      return row.numLaps;
    default:
      return null;
  }
}

export function populatedColumnKeys(
  file: ParsedFitCsvFile,
  dataset: FitCsvDatasetId,
): string[] {
  return populatedColumnKeysForFiles([file], dataset);
}

export function populatedColumnKeysForFiles(
  files: readonly ParsedFitCsvFile[],
  dataset: FitCsvDatasetId,
): string[] {
  const defs = columnsForDataset(dataset);
  const sampleOpts: FitCsvExportOptions = {
    speedUnit: "mps",
    distanceUnit: "metric",
  };
  const present = defs
    .filter((col) =>
      files.some((file) => {
        if (dataset === "records") {
          return file.records.some(
            (row) => recordCell(row, col.key, sampleOpts) !== null,
          );
        }
        if (dataset === "laps") {
          return file.laps.some(
            (row) => lapCell(row, col.key, sampleOpts) !== null,
          );
        }
        return file.sessions.some(
          (row) => sessionCell(row, col.key, sampleOpts) !== null,
        );
      }),
    )
    .map((col) => col.key);
  return present.length > 0 ? present : defs.map((col) => col.key);
}

/**
 * RFC 4180 CSV cell escaping with spreadsheet formula-injection neutralization.
 * Numeric values (including negative GPS coordinates and temperatures) stay
 * unprefixed so Excel, Google Sheets, and pandas parse them as numbers.
 */
export function escapeCsvCell(value: FitCsvCellValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  let text = value;
  const isFormulaTrigger =
    /^[=+\-@\t\r]/.test(text) && !/^[+-]?\d+(?:\.\d+)?$/.test(text.trim());
  if (isFormulaTrigger) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text) || isFormulaTrigger) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

export function buildDatasetTable(
  file: ParsedFitCsvFile,
  dataset: FitCsvDatasetId,
  options: FitCsvExportOptions,
  rowLimit?: number,
): FitCsvTableResult {
  const allDefs = columnsForDataset(dataset);
  const selectedSet = options.selectedColumns
    ? new Set(options.selectedColumns)
    : null;
  const activeDefs = selectedSet
    ? allDefs.filter((col) => selectedSet.has(col.key))
    : allDefs;

  const columns = activeDefs.map((col) => ({
    key: col.key,
    header: col.csvHeader(options),
    label: col.label,
    unit: col.unitLabel(options),
  }));

  if (dataset === "records") {
    const slice =
      typeof rowLimit === "number"
        ? file.records.slice(0, rowLimit)
        : file.records;
    return {
      columns,
      totalRows: file.records.length,
      rows: slice.map((row) =>
        activeDefs.map((col) => recordCell(row, col.key, options)),
      ),
    };
  }

  if (dataset === "laps") {
    const slice =
      typeof rowLimit === "number" ? file.laps.slice(0, rowLimit) : file.laps;
    return {
      columns,
      totalRows: file.laps.length,
      rows: slice.map((row) =>
        activeDefs.map((col) => lapCell(row, col.key, options)),
      ),
    };
  }

  const slice =
    typeof rowLimit === "number"
      ? file.sessions.slice(0, rowLimit)
      : file.sessions;
  return {
    columns,
    totalRows: file.sessions.length,
    rows: slice.map((row) =>
      activeDefs.map((col) => sessionCell(row, col.key, options)),
    ),
  };
}

export function serializeDatasetToCsv(
  file: ParsedFitCsvFile,
  dataset: FitCsvDatasetId,
  options: FitCsvExportOptions,
): { fileName: string; content: string; rowCount: number } {
  const table = buildDatasetTable(file, dataset, options);
  const lines = [
    table.columns.map((col) => escapeCsvCell(col.header)).join(","),
    ...table.rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(",")),
  ];
  const prefix = options.includeBom === false ? "" : UTF8_BOM;
  const baseName = file.fileName.replace(/\.fit$/i, "") || "activity";
  return {
    fileName: `${baseName}.${dataset}.csv`,
    content: `${prefix}${lines.join("\r\n")}`,
    rowCount: table.totalRows,
  };
}

export function serializeCombinedFilesToCsv(
  files: readonly ParsedFitCsvFile[],
  dataset: FitCsvDatasetId,
  options: FitCsvExportOptions,
): { fileName: string; content: string; rowCount: number } {
  const allDefs = columnsForDataset(dataset);
  const selectedSet = options.selectedColumns
    ? new Set(options.selectedColumns)
    : null;
  const activeDefs = selectedSet
    ? allDefs.filter((col) => selectedSet.has(col.key))
    : allDefs;

  const headerLine = [
    escapeCsvCell("source_file"),
    ...activeDefs.map((col) => escapeCsvCell(col.csvHeader(options))),
  ].join(",");

  const dataLines: string[] = [];
  for (const file of files) {
    const table = buildDatasetTable(file, dataset, {
      ...options,
      selectedColumns: activeDefs.map((col) => col.key),
    });
    for (const row of table.rows) {
      dataLines.push(
        [
          escapeCsvCell(file.fileName),
          ...row.map((cell) => escapeCsvCell(cell)),
        ].join(","),
      );
    }
  }

  const prefix = options.includeBom === false ? "" : UTF8_BOM;
  return {
    fileName: `combined-${files.length}-files.${dataset}.csv`,
    content: `${prefix}${[headerLine, ...dataLines].join("\r\n")}`,
    rowCount: dataLines.length,
  };
}

export async function parseFitBufferToCsvData(
  fileName: string,
  buffer: ArrayBuffer,
  options?: { isSample?: boolean; id?: string },
): Promise<ParsedFitCsvFile> {
  if (buffer.byteLength === 0) {
    throw new Error("EMPTY_FILE");
  }
  if (buffer.byteLength > MAX_FIT_CSV_FILE_BYTES) {
    throw new Error("FILE_TOO_LARGE");
  }

  const { Decoder, Stream } = await import("@garmin/fitsdk");
  const stream = Stream.fromArrayBuffer(buffer);
  const decoder = new Decoder(stream);
  if (!decoder.isFIT()) {
    throw new Error("INVALID_FIT");
  }

  const integrityPassed = decoder.checkIntegrity();
  const decoded = decoder.read({ includeUnknownData: false });
  const messages = decoded.messages as unknown as Record<
    string,
    Array<Record<string, unknown>> | undefined
  >;

  const rawRecords = Array.isArray(messages.recordMesgs)
    ? messages.recordMesgs
    : [];
  const rawLaps = Array.isArray(messages.lapMesgs) ? messages.lapMesgs : [];
  const rawSessions = Array.isArray(messages.sessionMesgs)
    ? messages.sessionMesgs
    : [];
  const rawFileId = Array.isArray(messages.fileIdMesgs)
    ? messages.fileIdMesgs[0]
    : undefined;

  let firstTimestampMs: number | null = null;
  for (const record of rawRecords) {
    const iso = readIsoString(record, "timestamp");
    if (iso) {
      const parsed = Date.parse(iso);
      if (Number.isFinite(parsed)) {
        firstTimestampMs = parsed;
        break;
      }
    }
  }

  const records: FitCsvRawRecord[] = rawRecords.map((row) => {
    const timestamp = readIsoString(row, "timestamp");
    let elapsedSec: number | null = null;
    if (timestamp && firstTimestampMs !== null) {
      const parsed = Date.parse(timestamp);
      if (Number.isFinite(parsed) && parsed >= firstTimestampMs) {
        elapsedSec = roundTo((parsed - firstTimestampMs) / 1_000, 1);
      }
    }
    return {
      timestamp,
      elapsedSec,
      heartRate: readFiniteNumber(row, "heartRate"),
      power: readFiniteNumber(row, "power"),
      cadence: readCadence(row, "cadence"),
      speedMps: readFiniteNumber(row, "enhancedSpeed", "speed"),
      distanceM: readFiniteNumber(row, "distance"),
      altitudeM: readFiniteNumber(row, "enhancedAltitude", "altitude"),
      positionLat: readCoordinateDegrees(row, "positionLat"),
      positionLong: readCoordinateDegrees(row, "positionLong"),
      temperatureC: readFiniteNumber(row, "temperature"),
      gradePercent: readFiniteNumber(row, "grade"),
    };
  });

  const laps: FitCsvRawLap[] = rawLaps.map((row, index) => ({
    lapIndex: index + 1,
    startTime: readIsoString(row, "startTime"),
    timestamp: readIsoString(row, "timestamp"),
    totalElapsedTimeS: readFiniteNumber(row, "totalElapsedTime"),
    totalTimerTimeS: readFiniteNumber(row, "totalTimerTime"),
    totalDistanceM: readFiniteNumber(row, "totalDistance"),
    avgSpeedMps: readFiniteNumber(row, "enhancedAvgSpeed", "avgSpeed"),
    maxSpeedMps: readFiniteNumber(row, "enhancedMaxSpeed", "maxSpeed"),
    avgHeartRate: readFiniteNumber(row, "avgHeartRate"),
    maxHeartRate: readFiniteNumber(row, "maxHeartRate"),
    avgPower: readFiniteNumber(row, "avgPower"),
    maxPower: readFiniteNumber(row, "maxPower"),
    avgCadence: readCadence(row, "avgCadence"),
    totalAscentM: readFiniteNumber(row, "totalAscent"),
    totalDescentM: readFiniteNumber(row, "totalDescent"),
    totalCalories: readFiniteNumber(row, "totalCalories"),
    lapTrigger: readScalarString(row, "lapTrigger"),
  }));

  const sessions: FitCsvRawSession[] = rawSessions.map((row) => ({
    sport: readScalarString(row, "sport"),
    subSport: readScalarString(row, "subSport"),
    startTime: readIsoString(row, "startTime"),
    timestamp: readIsoString(row, "timestamp"),
    totalElapsedTimeS: readFiniteNumber(row, "totalElapsedTime"),
    totalTimerTimeS: readFiniteNumber(row, "totalTimerTime"),
    totalDistanceM: readFiniteNumber(row, "totalDistance"),
    avgSpeedMps: readFiniteNumber(row, "enhancedAvgSpeed", "avgSpeed"),
    maxSpeedMps: readFiniteNumber(row, "enhancedMaxSpeed", "maxSpeed"),
    avgHeartRate: readFiniteNumber(row, "avgHeartRate"),
    maxHeartRate: readFiniteNumber(row, "maxHeartRate"),
    avgPower: readFiniteNumber(row, "avgPower"),
    maxPower: readFiniteNumber(row, "maxPower"),
    normalizedPower: readFiniteNumber(row, "normalizedPower"),
    avgCadence: readCadence(row, "avgCadence"),
    totalAscentM: readFiniteNumber(row, "totalAscent"),
    totalDescentM: readFiniteNumber(row, "totalDescent"),
    totalCalories: readFiniteNumber(row, "totalCalories"),
    numLaps: readFiniteNumber(row, "numLaps") ?? (laps.length || null),
  }));

  const decoderErrors = decoded.errors.map((err) =>
    err instanceof Error ? err.message : String(err),
  );

  return {
    id:
      options?.id ??
      `${fileName}-${buffer.byteLength}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fileName,
    fileSize: buffer.byteLength,
    isSample: Boolean(options?.isSample),
    integrityPassed,
    decoderErrors,
    sport: sessions[0]?.sport ?? null,
    manufacturer: rawFileId
      ? readScalarString(rawFileId, "manufacturer")
      : null,
    createdAt: rawFileId ? readIsoString(rawFileId, "timeCreated") : null,
    records,
    laps,
    sessions,
  };
}

function degreesToSemicircles(degrees: number) {
  return Math.round(degrees * SEMICIRCLES_PER_DEGREE);
}

/**
 * Generates an authentic binary Garmin-compatible .FIT activity buffer in
 * memory via @garmin/fitsdk Encoder so "Try Sample FIT File" exercises the
 * exact same decoding path as a user-supplied .fit file.
 */
export async function buildSampleFitFileBuffer(): Promise<ArrayBuffer> {
  const { Encoder, Profile } = await import("@garmin/fitsdk");
  const encoder = new Encoder();
  const recordCount = 30;
  const startedAt = new Date("2026-11-15T07:30:00.000Z");
  const stepSeconds = 10;
  const endedAt = new Date(
    startedAt.getTime() + (recordCount - 1) * stepSeconds * 1_000,
  );

  const fileIdMesg: FileIdMesg = {
    manufacturer: "garmin",
    product: 4257,
    timeCreated: startedAt,
    type: "activity",
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);

  let cumulativeDistance = 0;
  for (let index = 0; index < recordCount; index += 1) {
    const phase = index < 10 ? 0 : index < 20 ? 1 : 2;
    const speed =
      phase === 0
        ? 3.72 + index * 0.02
        : phase === 1
          ? 4.18 + ((index - 10) % 4) * 0.03
          : 4.35 - (index - 20) * 0.015;
    if (index > 0) {
      cumulativeDistance += speed * stepSeconds;
    }
    const altitude = 22.4 + Math.sin(index / 6) * 7.5 + index * 0.25;
    const heartRate =
      phase === 0
        ? 142 + index
        : phase === 1
          ? 162 + Math.floor((index - 10) / 2)
          : 171 + Math.min(4, Math.floor((index - 20) / 3));
    const power =
      phase === 0
        ? 268 + index * 2
        : phase === 1
          ? 302 + ((index - 10) % 5) * 3
          : 314 - (index - 20);
    const cadence = phase === 0 ? 86 : phase === 1 ? 89 : 91;

    const recordMesg: RecordMesg = {
      timestamp: new Date(startedAt.getTime() + index * stepSeconds * 1_000),
      positionLat: degreesToSemicircles(37.7694 + index * 0.00028),
      positionLong: degreesToSemicircles(
        -122.4862 + Math.sin(index / 9) * 0.00045 + index * 0.00012,
      ),
      enhancedAltitude: roundTo(altitude, 1),
      enhancedSpeed: roundTo(speed, 3),
      distance: roundTo(cumulativeDistance, 1),
      heartRate,
      power,
      cadence,
      temperature: 14,
      grade: roundTo(Math.cos(index / 6) * 1.8, 1),
    };
    encoder.onMesg(Profile.MesgNum.RECORD, recordMesg);
  }

  const lapSpecs = [
    {
      startIdx: 0,
      endIdx: 9,
      distance: 356,
      avgSpeed: 3.81,
      maxSpeed: 3.92,
      avgHr: 147,
      maxHr: 152,
      avgPower: 277,
      maxPower: 288,
      avgCadence: 86,
      ascent: 8,
      descent: 2,
      calories: 28,
    },
    {
      startIdx: 10,
      endIdx: 19,
      distance: 422,
      avgSpeed: 4.22,
      maxSpeed: 4.28,
      avgHr: 165,
      maxHr: 169,
      avgPower: 308,
      maxPower: 315,
      avgCadence: 89,
      ascent: 11,
      descent: 5,
      calories: 34,
    },
    {
      startIdx: 20,
      endIdx: 29,
      distance: 429,
      avgSpeed: 4.29,
      maxSpeed: 4.35,
      avgHr: 173,
      maxHr: 175,
      avgPower: 309,
      maxPower: 314,
      avgCadence: 91,
      ascent: 9,
      descent: 6,
      calories: 35,
    },
  ];

  for (const lap of lapSpecs) {
    const lapMesg: LapMesg = {
      startTime: new Date(startedAt.getTime() + lap.startIdx * stepSeconds * 1_000),
      timestamp: new Date(startedAt.getTime() + (lap.endIdx + 1) * stepSeconds * 1_000),
      totalElapsedTime: 100,
      totalTimerTime: 100,
      totalDistance: lap.distance,
      enhancedAvgSpeed: lap.avgSpeed,
      enhancedMaxSpeed: lap.maxSpeed,
      avgHeartRate: lap.avgHr,
      maxHeartRate: lap.maxHr,
      avgPower: lap.avgPower,
      maxPower: lap.maxPower,
      avgCadence: lap.avgCadence,
      totalAscent: lap.ascent,
      totalDescent: lap.descent,
      totalCalories: lap.calories,
      lapTrigger: "distance",
    };
    encoder.onMesg(Profile.MesgNum.LAP, lapMesg);
  }

  const sessionMesg: SessionMesg = {
    startTime: startedAt,
    timestamp: endedAt,
    sport: "running",
    subSport: "street",
    totalElapsedTime: 300,
    totalTimerTime: 300,
    totalDistance: roundTo(cumulativeDistance, 1),
    enhancedAvgSpeed: 4.11,
    enhancedMaxSpeed: 4.35,
    avgHeartRate: 162,
    maxHeartRate: 175,
    avgPower: 298,
    maxPower: 315,
    normalizedPower: 303,
    avgCadence: 89,
    totalAscent: 28,
    totalDescent: 13,
    totalCalories: 97,
    numLaps: lapSpecs.length,
  };
  encoder.onMesg(Profile.MesgNum.SESSION, sessionMesg);

  const activityMesg: ActivityMesg = {
    timestamp: endedAt,
    totalTimerTime: 300,
    numSessions: 1,
    type: "manual",
    event: "activity",
    eventType: "stop",
  };
  encoder.onMesg(Profile.MesgNum.ACTIVITY, activityMesg);

  const bytes = encoder.close();
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

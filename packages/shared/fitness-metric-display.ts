/**
 * Shared human-readable display formatter for UserFitnessMetric values.
 * Consumed identically by server AI Coach tools (`metric.propose_mutation`)
 * and Web/Client UI confirmation cards (`CoachPendingProposalItems`).
 *
 * Guarantees:
 * - Zero raw 16-digit IEEE-754 floating-point leaks.
 * - `TP` and `CS` (stored in m/s) format as human pace (`m:ss/km`, `/mi`, `/100m`, `/100yd`)
 *   or speed (`km/h`/`mph` for CYCLING), completely hiding redundant legacy `TP.value2` (`s/km`).
 * - `AET_PACE` (stored in s/km) formats cleanly as `m:ss/km` or `m:ss/mi`.
 * - `VO2_MAX` rounds to 1 decimal place; HR/Power thresholds round to integers;
 *   `W_PRIME` / `CP.value2` formats as kJ (1 decimal) or integer J.
 */

export type FitnessMetricUnitSystem = "METRIC" | "IMPERIAL";
export type FitnessMetricSwimPoolUnit = "METER" | "YARD";

export type FitnessMetricDisplayOptions = {
  sportType?: string | null;
  unitSystem?: FitnessMetricUnitSystem | null;
  swimPoolLengthUnit?: FitnessMetricSwimPoolUnit | null;
  unit?: string | null;
  unit2?: string | null;
  /** When true on speed-backed pace metrics (TP/CS), appends 2-decimal m/s in parentheses. */
  includeSpeedMps?: boolean;
};

const METERS_PER_MILE = 1609.344;
const METERS_PER_100YD = 91.44;
const MPS_TO_KMH = 3.6;
const MPS_TO_MPH = MPS_TO_KMH / 1.609344;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPositiveFinite(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

function formatMmSs(totalSeconds: number): string {
  const rounded = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatTrimmedDecimal(value: number, maxDecimals: number): string {
  return Number(value.toFixed(maxDecimals)).toString();
}

function formatSpeedAsPaceOrSpeed(
  speedMps: number,
  options: {
    sportType?: string | null;
    unitSystem?: FitnessMetricUnitSystem | null;
    swimPoolLengthUnit?: FitnessMetricSwimPoolUnit | null;
  },
): string {
  const sport = String(options.sportType ?? "RUN")
    .trim()
    .toUpperCase();
  const unitSystem: FitnessMetricUnitSystem =
    options.unitSystem === "IMPERIAL" ? "IMPERIAL" : "METRIC";

  if (sport === "CYCLING") {
    const converted =
      unitSystem === "IMPERIAL"
        ? speedMps * MPS_TO_MPH
        : speedMps * MPS_TO_KMH;
    return `${converted.toFixed(1)} ${unitSystem === "IMPERIAL" ? "mph" : "km/h"}`;
  }

  if (sport === "SWIM") {
    const useYards =
      options.swimPoolLengthUnit === "YARD" ||
      (!options.swimPoolLengthUnit && unitSystem === "IMPERIAL");
    const baseMeters = useYards ? METERS_PER_100YD : 100;
    const suffix = useYards ? "/100yd" : "/100m";
    return `${formatMmSs(baseMeters / speedMps)}${suffix}`;
  }

  const baseMeters = unitSystem === "IMPERIAL" ? METERS_PER_MILE : 1000;
  const suffix = unitSystem === "IMPERIAL" ? "/mi" : "/km";
  return `${formatMmSs(baseMeters / speedMps)}${suffix}`;
}

function formatJoules(joules: number): string {
  if (Math.abs(joules) >= 1000) {
    return `${formatTrimmedDecimal(joules / 1000, 1)} kJ`;
  }
  return `${Math.round(joules)} J`;
}

export function formatFitnessMetricDisplay(
  metricType: string | null | undefined,
  value: number | null | undefined,
  value2?: number | null,
  options: FitnessMetricDisplayOptions = {},
): string {
  if (!isFiniteNumber(value)) return "—";

  const type = String(metricType ?? "")
    .trim()
    .toUpperCase();
  const unitSystem: FitnessMetricUnitSystem =
    options.unitSystem === "IMPERIAL" ? "IMPERIAL" : "METRIC";

  switch (type) {
    case "TP": {
      // Stored canonical value is speed in m/s (legacy rows may also store redundant value2 in s/km).
      // Normalize defensive s/km input (> 20) to m/s just like composed-user-profile.ts.
      const speedMps = value > 20 ? 1000 / value : value;
      if (!isPositiveFinite(speedMps)) return "—";
      const pace = formatSpeedAsPaceOrSpeed(speedMps, options);
      if (options.includeSpeedMps) {
        return `${pace} (${speedMps.toFixed(2)} m/s)`;
      }
      return pace;
    }

    case "CS": {
      if (!isPositiveFinite(value)) return "—";
      const pace = formatSpeedAsPaceOrSpeed(value, options);
      const extras: string[] = [];
      if (options.includeSpeedMps) {
        extras.push(`${value.toFixed(2)} m/s`);
      }
      if (isFiniteNumber(value2)) {
        extras.push(`D' ${Math.round(value2)} m`);
      }
      return extras.length > 0 ? `${pace} (${extras.join(", ")})` : pace;
    }

    case "AET_PACE": {
      if (!isPositiveFinite(value)) return "—";
      const paceSec =
        unitSystem === "IMPERIAL"
          ? value * (METERS_PER_MILE / 1000)
          : value;
      const suffix = unitSystem === "IMPERIAL" ? "/mi" : "/km";
      return `${formatMmSs(paceSec)}${suffix}`;
    }

    case "VO2_MAX": {
      return `${value.toFixed(1)} ml/kg/min`;
    }

    case "LTHR":
    case "MAX_HR":
    case "RESTING_HR":
    case "AET_HR": {
      return `${Math.round(value)} bpm`;
    }

    case "FTP":
    case "P_MAX": {
      return `${Math.round(value)} W`;
    }

    case "CP": {
      const primary = `${Math.round(value)} W`;
      if (isFiniteNumber(value2)) {
        return `${primary} (W' ${formatJoules(value2)})`;
      }
      return primary;
    }

    case "W_PRIME": {
      return formatJoules(value);
    }

    default: {
      // Fallback for unknown/custom metric types: avoid raw 16-digit float leaks.
      const resolvedUnit = options.unit?.trim() || null;
      const resolvedUnit2 = options.unit2?.trim() || null;
      if (resolvedUnit === "sec/km" && isPositiveFinite(value)) {
        const paceSec =
          unitSystem === "IMPERIAL"
            ? value * (METERS_PER_MILE / 1000)
            : value;
        const suffix = unitSystem === "IMPERIAL" ? "/mi" : "/km";
        return `${formatMmSs(paceSec)}${suffix}`;
      }
      const primary = `${formatTrimmedDecimal(value, 2)}${resolvedUnit ? ` ${resolvedUnit}` : ""}`;
      if (isFiniteNumber(value2)) {
        const secondary = `${formatTrimmedDecimal(value2, 2)}${resolvedUnit2 ? ` ${resolvedUnit2}` : ""}`;
        return `${primary} / ${secondary}`;
      }
      return primary;
    }
  }
}

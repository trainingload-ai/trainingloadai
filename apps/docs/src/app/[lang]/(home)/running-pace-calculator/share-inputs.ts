import {
  buildPaceCalculatorSearch,
  MAX_PACE_QUERY_LENGTH,
  paceStateFromParams,
  readPaceChart,
  type PaceCalculatorState,
} from "@/lib/running-pace";
import { hasPaceReferences } from "./reference-locales";

export type SharedPaceInputs = PaceCalculatorState & { gps?: 30 | 60 };

export function readGpsBuffer(value: string | null): SharedPaceInputs["gps"] {
  if (value === "30") return 30;
  if (value === "60") return 60;
}

export function readPaceCalculatorInputs(
  params: Record<string, string | string[] | undefined>,
  lang = "en",
): SharedPaceInputs {
  const values = Object.values(params).flatMap((value) =>
    typeof value === "string" ? [value] : [],
  );
  const totalLength = values.reduce((sum, value) => sum + value.length, 0);
  const read = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value : null;
  };
  const state = paceStateFromParams(read, totalLength);
  if (!hasPaceReferences(lang) || totalLength > MAX_PACE_QUERY_LENGTH)
    return state;
  // Legacy links can select a different split distance from the source race.
  const chart = readPaceChart(read("chart"));
  state.chart =
    chart === "custom" && state.solveFor !== "distance" && !state.distanceText
      ? state.preset
      : (chart ?? state.preset);
  const gps = readGpsBuffer(read("gps"));
  return gps ? { ...state, gps } : state;
}

// Keep the original goal and pace in the legacy fields. Only the margin is new.
export function buildReferenceSearch(
  search: string,
  state: PaceCalculatorState,
  buffer: number,
  full = false,
) {
  const params = new URLSearchParams(search);
  params.delete("gps");
  if (buffer) params.set("gps", String(buffer));
  return buildPaceCalculatorSearch(params.toString(), state, {
    // The compact serializer omits 5k, even if the source race is different.
    full:
      full ||
      buffer > 0 ||
      (state.chart === "5k" && state.chart !== state.preset),
  });
}

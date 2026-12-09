import type { ChartPalette } from "@/lib/chart-data-utils";

export interface PmcDualPanelPoint {
  date: string;
  fullDate: string;
  ctl: number;
  atl: number;
  tsb: number;
  tss: number;
}

/**
 * Compute an independent TSB Y-axis domain that always frames zero and the
 * optimal training zone (-30..-10) while expanding smoothly for extreme values.
 */
export function computeTsbPanelDomain(
  values: number[],
): [number, number] {
  const finite = values.filter((value) => Number.isFinite(value));
  if (finite.length === 0) {
    return [-35, 15];
  }
  const minVal = Math.min(...finite, -30);
  const maxVal = Math.max(...finite, 10);
  const paddedMin = Math.floor((minVal - 5) / 5) * 5;
  const paddedMax = Math.ceil((maxVal + 5) / 5) * 5;
  return [paddedMin, paddedMax];
}

/**
 * Compute an upper-bound scale for daily load bars on the top PMC panel so
 * bars remain grounded below the CTL/ATL curves without crowding them.
 */
export function computePmcLoadBarAxisMax(values: number[]): number {
  const maxLoad = values.reduce(
    (acc, value) => (Number.isFinite(value) && value > acc ? value : acc),
    0,
  );
  if (maxLoad <= 0) return 100;
  return Math.ceil((maxLoad * 2.2) / 10) * 10;
}

export function resolveTsbBarColor(
  tsb: number,
  colors: ChartPalette,
): string {
  if (tsb < -30) return colors.danger;
  if (tsb <= -10) return colors.recovery;
  if (tsb <= 5) return colors.form;
  return colors.fitness;
}

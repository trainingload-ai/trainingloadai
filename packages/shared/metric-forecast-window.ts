import type { VdotForecastResult } from "./vdot-forecast";

/** Overview range controls change history only. ISO date keys use UTC calendar arithmetic. */
export function metricForecastEnd(cutoff: string): string {
  const end = new Date(cutoff);
  if (!Number.isFinite(end.getTime()) || end.toISOString().slice(0, 10) !== cutoff) {
    return cutoff;
  }
  end.setUTCDate(end.getUTCDate() + 7);
  return end.toISOString().slice(0, 10);
}

/** Keep the chart endpoint, headline and interval on the same day, including weekly-only snapshots. */
export function vdotForecastWeek(result: VdotForecastResult | null | undefined) {
  if (result?.status !== "READY") return;
  const end = metricForecastEnd(result.cutoffDate);
  if (end <= result.cutoffDate) return;
  const week = result.forecasts.find(entry => entry.endDate === end);
  const daily = result.dailyForecasts ?? [];
  const estimate = week
    ? { date: end, point: week.point, lower80: week.lower80, upper80: week.upper80 }
    : daily.find(entry => entry.date === end);
  const points = daily.filter(entry => entry.date > result.cutoffDate && entry.date < end);
  if (estimate) points.push(estimate);
  return { points, estimate };
}

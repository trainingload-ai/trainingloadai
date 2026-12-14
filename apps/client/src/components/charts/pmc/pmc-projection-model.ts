import type {
  PmcProjectionPoint,
  PmcProjectionResult,
} from "@shared/pmc-projection";

export function projectionChartPoints(
  result: PmcProjectionResult,
): PmcProjectionPoint[] {
  return [...result.history, ...result.forecast];
}

export function hasPlottablePmcMetric(
  result: PmcProjectionResult,
  metric: "ctl" | "atl" | "tsb",
): boolean {
  return (
    result.history.some(
      (point) => point[metric] != null && Number.isFinite(point[metric]),
    ) ||
    result.forecast.some(
      (point) => point[metric] != null && Number.isFinite(point[metric]),
    )
  );
}

/** Format Y-axis ticks without duplicate integer labels when the scale range is narrow. */
export function formatUniquePmcAxisTicks(
  ticks: number[],
  formatNumber: (value: number, options: { maximumFractionDigits: number }) => string,
): string[] {
  const step = ticks.length >= 2 ? Math.abs(ticks[1] - ticks[0]) : 1;
  const maximumFractionDigits = step > 0 && step < 1 ? 1 : 0;
  const seen = new Set<string>();
  return ticks.map((tick) => {
    const label = formatNumber(tick, { maximumFractionDigits });
    if (seen.has(label)) return "";
    seen.add(label);
    return label;
  });
}

/** Keep actual and future values in different series, joined at the observed current point. */
export function projectionChartSeries(
  result: PmcProjectionResult,
  metric: "ctl" | "atl" | "tsb" | "load",
) {
  const points = projectionChartPoints(result);
  return {
    x: points.map((p) => Date.parse(`${p.date}T00:00:00Z`) / 1000),
    actual: points.map((p) => (p.basis === "ACTUAL" ? p[metric] : null)),
    future: points.map((p) =>
      p.date === result.today || p.basis !== "ACTUAL" ? p[metric] : null,
    ),
  };
}

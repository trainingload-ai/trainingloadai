import type { ChartRange, FitRecordTrendPoint } from "./fit-view-model";

export type AxisKey = ChartRange["axis"];

function finite(value: number | undefined) {
  return Number.isFinite(value) ? value : undefined;
}

export function axisValue(point: FitRecordTrendPoint, axis: AxisKey) {
  if (axis === "elapsed") return finite(point.elapsedSec);
  if (axis === "distance") {
    const meters = finite(point.distanceM);
    return meters === undefined ? undefined : meters / 1_000;
  }
  return point.index + 1;
}

// Reserve enough pixels for tabular labels and keep the actual sampled bounds.
// A step anchored at zero is stable across resizes and non-zero start distances.
export function axisTicks(
  axis: AxisKey,
  start: number,
  end: number,
  width: number,
) {
  const span = end - start;
  if (!(span > 0)) return [start];
  const pixels = width < 360 ? 52 : 64;
  const minimum = (span * pixels) / Math.max(width, pixels);
  const scale = 10 ** Math.floor(Math.log10(minimum));
  const steps =
    axis === "elapsed"
      ? [
          1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600,
          7200, 10800, 14400, 18000, 21600, 28800, 36000, 43200, 86400,
        ]
      : (scale < 1 ? [1, 2, 2.5, 5, 10] : [1, 2, 2.5, 4, 5, 10]).map(
          (n) => n * scale,
        );
  const step =
    steps.find(
      (n) => n >= minimum && (axis !== "index" || Number.isInteger(n)),
    ) ?? Math.ceil(minimum);
  const edge =
    (span * (axis === "distance" && end < 1 ? 42 : pixels)) /
    Math.max(1, width);
  const ticks = [start];
  for (let i = Math.ceil((start + edge) / step); i * step <= end - edge; i++) {
    ticks.push(Number((i * step).toPrecision(10)));
  }
  return [...ticks, end];
}

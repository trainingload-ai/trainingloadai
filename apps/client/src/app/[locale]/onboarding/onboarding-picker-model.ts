export type MeasurementKind = "weight" | "height";
export type PickerUnitSystem = "metric" | "imperial";

/** Display-unit bounds aligned with server body-metric validation (20–300 kg, 80–260 cm). */
export function measurementRuler(
  kind: MeasurementKind,
  raw: string,
  units: PickerUnitSystem,
) {
  const imperial = units === "imperial";
  const step = kind === "weight" || imperial ? 0.1 : 1;
  const parsed = Number(raw.replace(",", "."));
  const initial =
    raw.trim() && Number.isFinite(parsed) && parsed > 0
      ? parsed
      : kind === "weight"
        ? imperial
          ? 165.3
          : 75
        : imperial
          ? 68.9
          : 175;
  const usualMin =
    kind === "weight" ? (imperial ? 44.1 : 20) : imperial ? 31.5 : 80;
  const usualMax =
    kind === "weight" ? (imperial ? 661.4 : 300) : imperial ? 102.4 : 260;
  const outsideHigh = initial > usualMax;
  const outsideLow = initial < usualMin;
  return {
    initial,
    min: outsideHigh
      ? Math.max(step, Math.floor((initial - 50) / 10) * 10)
      : outsideLow
        ? Math.max(step, Math.floor((initial - 10) / 10) * 10)
        : usualMin,
    max: outsideHigh
      ? Math.ceil((initial + 50) / 10) * 10
      : usualMax,
    step,
    spacing: kind === "weight" ? 10 : 8,
    majorEvery: kind === "height" && !imperial ? 10 : 1,
  };
}

export type MeasurementRuler = ReturnType<typeof measurementRuler>;

export function measurementAtOffset(offset: number, ruler: MeasurementRuler) {
  const index = Math.round(Math.max(0, offset) / ruler.spacing);
  return Number(Math.min(ruler.max, ruler.min + index * ruler.step).toFixed(1));
}

export function measurementOffset(value: number, ruler: MeasurementRuler) {
  return (
    ((Math.max(ruler.min, Math.min(ruler.max, value)) - ruler.min) /
      ruler.step) *
    ruler.spacing
  );
}

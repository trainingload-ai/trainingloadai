export type StepSex = "average" | "female" | "male";

export type StepActivityMode =
  | "casual_walk"
  | "average_walk"
  | "brisk_walk"
  | "jog"
  | "run";

export type HeightUnit = "imperial" | "metric";
export type WeightUnit = "lbs" | "kg";
export type DistanceUnit = "mi" | "km";

export interface ActivityPreset {
  id: StepActivityMode;
  label: string;
  shortLabel: string;
  speedMph: number;
  speedKph: number;
  stepLengthMultiplier: number;
  met: number;
}

export const KM_PER_MILE = 1.609344;
export const METERS_PER_MILE = 1609.344;
export const FEET_PER_MILE = 5280;
export const CM_PER_INCH = 2.54;
export const INCHES_PER_FOOT = 12;
export const LBS_PER_KG = 2.2046226218;
export const MIN_HEIGHT_CM = 120;
export const MAX_HEIGHT_CM = 240;
export const MIN_STEP_LENGTH_CM = 20;
export const MAX_STEP_LENGTH_CM = 250;
export const MIN_WEIGHT_KG = 30;
export const MAX_WEIGHT_KG = 250;

const BASE_STEP_RATIO_BY_SEX: Readonly<Record<StepSex, number>> = {
  female: 0.413,
  average: 0.414,
  male: 0.415,
};

// 2024 Adult Compendium: walking codes 17352/17190/17200, running 12045/12070.
// https://pacompendium.com/walking/ and https://pacompendium.com/running/
export const ACTIVITY_PRESETS: readonly ActivityPreset[] = [
  {
    id: "casual_walk",
    label: "Casual Walk / Walking Pad",
    shortLabel: "Casual Walk",
    speedMph: 2.5,
    speedKph: 4.0,
    stepLengthMultiplier: 0.96,
    met: 3.5,
  },
  {
    id: "average_walk",
    label: "Everyday Walk",
    shortLabel: "Walk",
    speedMph: 3.0,
    speedKph: 4.8,
    stepLengthMultiplier: 1.0,
    met: 3.8,
  },
  {
    id: "brisk_walk",
    label: "Brisk Walk",
    shortLabel: "Brisk Walk",
    speedMph: 3.8,
    speedKph: 6.1,
    stepLengthMultiplier: 1.06,
    met: 4.8,
  },
  {
    id: "jog",
    label: "Easy Jog",
    shortLabel: "Jog",
    speedMph: 5.5,
    speedKph: 8.9,
    stepLengthMultiplier: 1.32,
    met: 9.0,
  },
  {
    id: "run",
    label: "Running",
    shortLabel: "Run",
    speedMph: 7.0,
    speedKph: 11.3,
    stepLengthMultiplier: 1.52,
    met: 11.0,
  },
] as const;

export const STEP_PRESETS = [2000, 5000, 7000, 8000, 10000, 15000] as const;
export const METRIC_STEP_PRESETS = [5000, 8000, 10000, 15000, 20000] as const;

export function getActivityPreset(mode: StepActivityMode): ActivityPreset {
  return (
    ACTIVITY_PRESETS.find((preset) => preset.id === mode) ?? ACTIVITY_PRESETS[1]
  );
}

export function feetInchesToCm(feet: number, inches: number): number {
  const totalInches = Math.max(0, feet) * INCHES_PER_FOOT + Math.max(0, inches);
  return totalInches * CM_PER_INCH;
}

export function cmToFeetInches(cm: number): { feet: number; inches: number } {
  const totalInches = Math.round(Math.max(0, cm) / CM_PER_INCH);
  return {
    feet: Math.floor(totalInches / INCHES_PER_FOOT),
    inches: totalInches % INCHES_PER_FOOT,
  };
}

export function formatHeightImperial(cm: number): string {
  const { feet, inches } = cmToFeetInches(cm);
  return `${feet}'${inches}"`;
}

export function estimateStepLengthCm(
  heightCm: number,
  sex: StepSex = "average",
  mode: StepActivityMode = "average_walk",
): number {
  const safeHeight = Math.min(MAX_HEIGHT_CM, Math.max(MIN_HEIGHT_CM, heightCm));
  const ratio = BASE_STEP_RATIO_BY_SEX[sex];
  const preset = getActivityPreset(mode);
  return safeHeight * ratio * preset.stepLengthMultiplier;
}

export interface StepsCalculationInput {
  steps: number;
  heightCm: number;
  sex?: StepSex;
  mode?: StepActivityMode;
  customStepLengthCm?: number | null;
  weightKg?: number;
}

export interface StepsCalculationResult {
  steps: number;
  stepLengthCm: number;
  stepLengthInches: number;
  miles: number;
  kilometers: number;
  stepsPerMile: number;
  stepsPerKm: number;
  durationMinutes: number;
  cadenceSpm: number;
  caloriesGross: number;
  caloriesNet: number;
  speedMph: number;
  speedKph: number;
}

export function calculateStepsToDistance(
  input: StepsCalculationInput,
): StepsCalculationResult | null {
  if (!Number.isSafeInteger(input.steps)) return null;
  return calculateForStepCount(input);
}

function resolveStepLength(
  input: Omit<StepsCalculationInput, "steps">,
): number | null {
  const custom = input.customStepLengthCm;
  if (custom != null) {
    return Number.isFinite(custom) &&
      custom >= MIN_STEP_LENGTH_CM &&
      custom <= MAX_STEP_LENGTH_CM
      ? custom
      : null;
  }
  if (
    !Number.isFinite(input.heightCm) ||
    input.heightCm < MIN_HEIGHT_CM ||
    input.heightCm > MAX_HEIGHT_CM
  )
    return null;
  return estimateStepLengthCm(input.heightCm, input.sex, input.mode);
}

function calculateForStepCount(
  input: StepsCalculationInput,
): StepsCalculationResult | null {
  if (
    !Number.isFinite(input.steps) ||
    input.steps <= 0 ||
    input.steps > Number.MAX_SAFE_INTEGER
  ) {
    return null;
  }

  const mode = input.mode ?? "average_walk";
  const preset = getActivityPreset(mode);
  const weightKg = input.weightKg ?? 72;
  if (
    !Number.isFinite(weightKg) ||
    weightKg < MIN_WEIGHT_KG ||
    weightKg > MAX_WEIGHT_KG
  )
    return null;
  const stepLengthCm = resolveStepLength(input);
  if (stepLengthCm == null) return null;

  const totalMeters = (input.steps * stepLengthCm) / 100;
  const miles = totalMeters / METERS_PER_MILE;
  const kilometers = totalMeters / 1000;
  const stepsPerMile = METERS_PER_MILE / (stepLengthCm / 100);
  const stepsPerKm = 1000 / (stepLengthCm / 100);

  const hours = miles / preset.speedMph;
  const durationMinutes = hours * 60;
  const cadenceSpm = durationMinutes > 0 ? input.steps / durationMinutes : 0;

  const caloriesGross = preset.met * weightKg * hours;
  const caloriesNet = Math.max(0, (preset.met - 1) * weightKg * hours);

  return {
    steps: Math.max(1, Math.round(input.steps)),
    stepLengthCm,
    stepLengthInches: stepLengthCm / CM_PER_INCH,
    miles,
    kilometers,
    stepsPerMile: Math.round(stepsPerMile),
    stepsPerKm: Math.round(stepsPerKm),
    durationMinutes,
    cadenceSpm: Math.round(cadenceSpm),
    caloriesGross: Math.round(caloriesGross),
    caloriesNet: Math.round(caloriesNet),
    speedMph: preset.speedMph,
    speedKph: preset.speedMph * KM_PER_MILE,
  };
}

export function calculateDistanceToSteps(input: {
  distance: number;
  unit: DistanceUnit;
  heightCm: number;
  sex?: StepSex;
  mode?: StepActivityMode;
  customStepLengthCm?: number | null;
  weightKg?: number;
}): StepsCalculationResult | null {
  if (!Number.isFinite(input.distance) || input.distance <= 0) {
    return null;
  }

  const stepLengthCm = resolveStepLength(input);
  if (stepLengthCm == null) return null;

  const meters =
    input.unit === "mi"
      ? input.distance * METERS_PER_MILE
      : input.distance * 1000;
  const steps = meters / (stepLengthCm / 100);

  return calculateForStepCount({
    steps,
    heightCm: input.heightCm,
    sex: input.sex,
    mode: input.mode,
    customStepLengthCm: stepLengthCm,
    weightKg: input.weightKg,
  });
}

export function formatDurationMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "—";
  const rounded = Math.round(minutes);
  if (rounded === 0) return "<1 min";
  if (rounded < 60) {
    return `${rounded} min`;
  }
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

export interface StepsReferenceRow {
  steps: number;
  miles: number;
  kilometers: number;
  durationMinutes: number;
  caloriesGross: number;
  caloriesNet: number;
  highlight: boolean;
}

export function buildStepsReferenceTable(params: {
  heightCm: number;
  sex: StepSex;
  mode: StepActivityMode;
  customStepLengthCm?: number | null;
  weightKg?: number;
}): StepsReferenceRow[] {
  const milestones = [
    1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 10000, 12000, 15000, 20000,
  ];
  return milestones
    .map((steps) => {
      const res = calculateStepsToDistance({
        steps,
        heightCm: params.heightCm,
        sex: params.sex,
        mode: params.mode,
        customStepLengthCm: params.customStepLengthCm,
        weightKg: params.weightKg,
      });
      if (!res) return null;
      return {
        steps,
        miles: res.miles,
        kilometers: res.kilometers,
        durationMinutes: res.durationMinutes,
        caloriesGross: res.caloriesGross,
        caloriesNet: res.caloriesNet,
        highlight: steps === 5000 || steps === 10000,
      };
    })
    .filter((row): row is StepsReferenceRow => row !== null);
}

export interface HeightReferenceRow {
  heightLabel: string;
  heightCm: number;
  walk5kMiles: number;
  walk5kKm: number;
  run5kMiles: number;
  walk10kMiles: number;
  stepsPerMileWalk: number;
}

export function buildHeightReferenceTable(): HeightReferenceRow[] {
  const inchesList = [60, 62, 63, 64, 66, 68, 69, 70, 72, 74, 76];
  return inchesList.map((totalInches) => {
    const heightCm = Math.round(totalInches * CM_PER_INCH);
    const feet = Math.floor(totalInches / INCHES_PER_FOOT);
    const inches = totalInches % INCHES_PER_FOOT;
    const walk5k = calculateStepsToDistance({
      steps: 5000,
      heightCm,
      sex: "average",
      mode: "average_walk",
    })!;
    const run5k = calculateStepsToDistance({
      steps: 5000,
      heightCm,
      sex: "average",
      mode: "run",
    })!;
    const walk10k = calculateStepsToDistance({
      steps: 10000,
      heightCm,
      sex: "average",
      mode: "average_walk",
    })!;

    return {
      heightLabel: `${feet}'${inches}" (${heightCm} cm)`,
      heightCm,
      walk5kMiles: walk5k.miles,
      walk5kKm: walk5k.kilometers,
      run5kMiles: run5k.miles,
      walk10kMiles: walk10k.miles,
      stepsPerMileWalk: walk5k.stepsPerMile,
    };
  });
}

export interface MetricHeightReferenceRow {
  heightCm: number;
  strideCm: number;
  walk5kKm: number;
  walk10kKm: number;
  run5kKm: number;
  stepsPerKmWalk: number;
}

export function buildMetricHeightReferenceTable(): MetricHeightReferenceRow[] {
  const cmList = [150, 155, 160, 165, 170, 175, 180, 185];
  return cmList.map((heightCm) => {
    const walk5k = calculateStepsToDistance({
      steps: 5000,
      heightCm,
      sex: "average",
      mode: "average_walk",
    })!;
    const walk10k = calculateStepsToDistance({
      steps: 10000,
      heightCm,
      sex: "average",
      mode: "average_walk",
    })!;
    const run5k = calculateStepsToDistance({
      steps: 5000,
      heightCm,
      sex: "average",
      mode: "run",
    })!;
    return {
      heightCm,
      strideCm: walk5k.stepLengthCm,
      walk5kKm: walk5k.kilometers,
      walk10kKm: walk10k.kilometers,
      run5kKm: run5k.kilometers,
      stepsPerKmWalk: walk5k.stepsPerKm,
    };
  });
}

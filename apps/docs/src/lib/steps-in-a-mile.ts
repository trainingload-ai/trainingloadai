import {
  CM_PER_INCH,
  KM_PER_MILE,
  METERS_PER_MILE,
  estimateStepLengthCm,
  type StepActivityMode,
  type StepSex,
} from "./steps-to-miles.ts";

export const STEPS_IN_A_MILE_IMAGE =
  "/images/charts/how-many-steps-in-a-mile-chart.png";
export const STEPS_IN_A_MILE_PATH = "/blog/how-many-steps-in-a-mile";

export type StepsPerMileResult = {
  stepLengthCm: number;
  stepLengthIn: number;
  stepsPerMile: number;
  stepsPerKm: number;
};

export function calculateStepsPerMileByHeight({
  heightCm,
  mode,
  sex = "average",
}: {
  heightCm: number;
  mode: StepActivityMode;
  sex?: StepSex;
}): StepsPerMileResult {
  const stepLengthCm = estimateStepLengthCm(heightCm, sex, mode);
  const stepLengthM = stepLengthCm / 100;
  return {
    stepLengthCm,
    stepLengthIn: stepLengthCm / CM_PER_INCH,
    stepsPerMile: Math.round(METERS_PER_MILE / stepLengthM),
    stepsPerKm: Math.round(1000 / stepLengthM),
  };
}

export function calculateStepsPerMileByPaceCadence({
  paceMinutesPerMile,
  cadenceSpm,
}: {
  paceMinutesPerMile: number;
  cadenceSpm: number;
}): StepsPerMileResult {
  const safePace = Math.max(3, Math.min(35, paceMinutesPerMile));
  const safeCadence = Math.max(60, Math.min(240, cadenceSpm));
  const stepsPerMile = Math.round(safePace * safeCadence);
  const stepsPerKm = Math.round(stepsPerMile / KM_PER_MILE);
  const stepLengthM = METERS_PER_MILE / stepsPerMile;
  const stepLengthCm = stepLengthM * 100;
  return {
    stepLengthCm,
    stepLengthIn: stepLengthCm / CM_PER_INCH,
    stepsPerMile,
    stepsPerKm,
  };
}

export type HeightStepsRow = {
  label: string;
  femaleWalk: number;
  maleWalk: number;
  easyJog: number;
  run: number;
};

export type PaceStepsRow = {
  activity: string;
  pacePerMile: string;
  pacePerKm: string;
  cadenceSpm: number;
  stepsPerMile: number;
  stepsPerKm: number;
};

export type DistanceStepsRow = {
  distanceLabel: string;
  walkRange: string;
  runRange: string;
};

const PACE_REFERENCE_ENTRIES: ReadonlyArray<{
  activity: string;
  paceMinPerMile: number;
  pacePerMile: string;
  pacePerKm: string;
  cadenceSpm: number;
}> = [
  {
    activity: "Casual walk (3.0 mph)",
    paceMinPerMile: 20,
    pacePerMile: "20:00 /mi",
    pacePerKm: "12:26 /km",
    cadenceSpm: 112,
  },
  {
    activity: "Brisk walk (3.5 mph)",
    paceMinPerMile: 17.14,
    pacePerMile: "17:09 /mi",
    pacePerKm: "10:39 /km",
    cadenceSpm: 122,
  },
  {
    activity: "Power walk (4.0 mph)",
    paceMinPerMile: 15,
    pacePerMile: "15:00 /mi",
    pacePerKm: "9:19 /km",
    cadenceSpm: 132,
  },
  {
    activity: "Easy jog (5.0 mph)",
    paceMinPerMile: 12,
    pacePerMile: "12:00 /mi",
    pacePerKm: "7:27 /km",
    cadenceSpm: 162,
  },
  {
    activity: "Steady run (6.0 mph)",
    paceMinPerMile: 10,
    pacePerMile: "10:00 /mi",
    pacePerKm: "6:13 /km",
    cadenceSpm: 168,
  },
  {
    activity: "Moderate run (6.7 mph)",
    paceMinPerMile: 9,
    pacePerMile: "9:00 /mi",
    pacePerKm: "5:36 /km",
    cadenceSpm: 172,
  },
  {
    activity: "Tempo run (7.5 mph)",
    paceMinPerMile: 8,
    pacePerMile: "8:00 /mi",
    pacePerKm: "4:58 /km",
    cadenceSpm: 176,
  },
  {
    activity: "Fast run (8.6 mph)",
    paceMinPerMile: 7,
    pacePerMile: "7:00 /mi",
    pacePerKm: "4:21 /km",
    cadenceSpm: 180,
  },
  {
    activity: "Race pace (10.0 mph)",
    paceMinPerMile: 6,
    pacePerMile: "6:00 /mi",
    pacePerKm: "3:44 /km",
    cadenceSpm: 186,
  },
];

const DISTANCE_REFERENCE_ENTRIES: ReadonlyArray<{
  label: string;
  miles: number;
}> = [
  { label: "1 Mile (1.61 km)", miles: 1 },
  { label: "2 Miles (3.22 km)", miles: 2 },
  { label: "3 Miles (4.83 km)", miles: 3 },
  { label: "5K (3.11 mi)", miles: 5 / KM_PER_MILE },
  { label: "5 Miles (8.05 km)", miles: 5 },
  { label: "10K (6.21 mi)", miles: 10 / KM_PER_MILE },
  { label: "10 Miles (16.09 km)", miles: 10 },
  { label: "Half Marathon (13.11 mi)", miles: 21.0975 / KM_PER_MILE },
  { label: "Marathon (26.22 mi)", miles: 42.195 / KM_PER_MILE },
];

function roundToNearest50(value: number): number {
  return Math.round(value / 50) * 50;
}

export function stepsInAMileTables(): {
  heights: HeightStepsRow[];
  paces: PaceStepsRow[];
  distances: DistanceStepsRow[];
} {
  // 11 rows from 4'10" (58 in) to 6'6" (78 in) in 2-inch increments
  const heights: HeightStepsRow[] = Array.from({ length: 11 }, (_, index) => {
    const inches = 58 + index * 2;
    const heightCm = inches * CM_PER_INCH;
    const femaleWalk = calculateStepsPerMileByHeight({
      heightCm,
      mode: "average_walk",
      sex: "female",
    }).stepsPerMile;
    const maleWalk = calculateStepsPerMileByHeight({
      heightCm,
      mode: "average_walk",
      sex: "male",
    }).stepsPerMile;
    const easyJog = calculateStepsPerMileByHeight({
      heightCm,
      mode: "jog",
      sex: "average",
    }).stepsPerMile;
    const run = calculateStepsPerMileByHeight({
      heightCm,
      mode: "run",
      sex: "average",
    }).stepsPerMile;
    return {
      label: `${Math.floor(inches / 12)}′${inches % 12}″ (${Math.round(heightCm)} cm)`,
      femaleWalk,
      maleWalk,
      easyJog,
      run,
    };
  });

  const paces: PaceStepsRow[] = PACE_REFERENCE_ENTRIES.map((entry) => {
    const res = calculateStepsPerMileByPaceCadence({
      paceMinutesPerMile: entry.paceMinPerMile,
      cadenceSpm: entry.cadenceSpm,
    });
    return {
      activity: entry.activity,
      pacePerMile: entry.pacePerMile,
      pacePerKm: entry.pacePerKm,
      cadenceSpm: entry.cadenceSpm,
      stepsPerMile: res.stepsPerMile,
      stepsPerKm: res.stepsPerKm,
    };
  });

  const distances: DistanceStepsRow[] = DISTANCE_REFERENCE_ENTRIES.map(
    ({ label, miles }) => {
      const walkLow = roundToNearest50(miles * 2050);
      const walkHigh = roundToNearest50(miles * 2400);
      const runLow = roundToNearest50(miles * 1450);
      const runHigh = roundToNearest50(miles * 1850);
      return {
        distanceLabel: label,
        walkRange: `${walkLow.toLocaleString("en-US")} – ${walkHigh.toLocaleString("en-US")}`,
        runRange: `${runLow.toLocaleString("en-US")} – ${runHigh.toLocaleString("en-US")}`,
      };
    },
  );

  return { heights, paces, distances };
}

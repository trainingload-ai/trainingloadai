export const RUNNING_STANDARDS_GENDERS = ["male", "female"] as const;
export type RunningStandardsGender = (typeof RUNNING_STANDARDS_GENDERS)[number];

export const RUNNING_STANDARDS_TIERS = [
  "beginner",
  "novice",
  "intermediate",
  "advanced",
  "elite",
] as const;
export type RunningStandardsTier = (typeof RUNNING_STANDARDS_TIERS)[number];

export const RUNNING_STANDARDS_DISTANCE_IDS = [
  "1k",
  "1-mile",
  "1-5-mile",
  "3k",
  "2-mile",
  "3-mile",
  "5k",
  "5-mile",
  "10k",
  "10-mile",
  "half-marathon",
  "marathon",
] as const;
export type RunningStandardsDistanceId =
  (typeof RUNNING_STANDARDS_DISTANCE_IDS)[number];

export type RunningStandardsPaceUnit = "km" | "mi";
export type RunningStandardsPredictorPreset =
  | "custom"
  | "5k"
  | "10k"
  | "half"
  | "marathon";

export const RUNNING_STANDARDS_MIN_AGE = 15;
export const RUNNING_STANDARDS_MAX_AGE = 80;

export const TABLE_AGES = [
  15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70,
] as const;
export type TableAge = (typeof TABLE_AGES)[number];

export const HALF_MARATHON_TABLE_AGES = [
  18, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70,
] as const;

export const MARATHON_TABLE_AGES = [
  18, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75,
] as const;
export type MarathonTableAge = (typeof MARATHON_TABLE_AGES)[number];
export type StandardsTableAge =
  | TableAge
  | (typeof HALF_MARATHON_TABLE_AGES)[number]
  | MarathonTableAge;
export type RunningStandardsTableAge = StandardsTableAge;

export type BostonQualifyingBracketId =
  | "18-34"
  | "35-39"
  | "40-44"
  | "45-49"
  | "50-54"
  | "55-59"
  | "60-64"
  | "65-69"
  | "70-74"
  | "75-79"
  | "80+";

export type BostonQualifyingBracket = {
  id: BostonQualifyingBracketId;
  minAge: number;
  maxAge: number | null;
  standardsSeconds: Readonly<Record<RunningStandardsGender, number>>;
};

/**
 * Official BAA 2026 Boston Marathon qualifying time standards (seconds).
 * Meeting the standard makes an athlete eligible to apply; actual acceptance
 * depends on the annual cut-off buffer set by the BAA.
 */
export const BOSTON_QUALIFYING_2026_STANDARDS: ReadonlyArray<BostonQualifyingBracket> =
  [
    {
      id: "18-34",
      minAge: 18,
      maxAge: 34,
      standardsSeconds: { male: 10500, female: 12300 },
    },
    {
      id: "35-39",
      minAge: 35,
      maxAge: 39,
      standardsSeconds: { male: 10800, female: 12600 },
    },
    {
      id: "40-44",
      minAge: 40,
      maxAge: 44,
      standardsSeconds: { male: 11100, female: 12900 },
    },
    {
      id: "45-49",
      minAge: 45,
      maxAge: 49,
      standardsSeconds: { male: 11700, female: 13500 },
    },
    {
      id: "50-54",
      minAge: 50,
      maxAge: 54,
      standardsSeconds: { male: 12000, female: 13800 },
    },
    {
      id: "55-59",
      minAge: 55,
      maxAge: 59,
      standardsSeconds: { male: 12600, female: 14400 },
    },
    {
      id: "60-64",
      minAge: 60,
      maxAge: 64,
      standardsSeconds: { male: 13800, female: 15600 },
    },
    {
      id: "65-69",
      minAge: 65,
      maxAge: 69,
      standardsSeconds: { male: 14700, female: 16500 },
    },
    {
      id: "70-74",
      minAge: 70,
      maxAge: 74,
      standardsSeconds: { male: 15600, female: 17400 },
    },
    {
      id: "75-79",
      minAge: 75,
      maxAge: 79,
      standardsSeconds: { male: 16500, female: 18300 },
    },
    {
      id: "80+",
      minAge: 80,
      maxAge: null,
      standardsSeconds: { male: 17400, female: 19200 },
    },
  ];

/**
 * WMA-style age-degradation time multipliers (1.00 = prime adult baseline 20–35).
 * Linear interpolation is applied between 5-year anchor ages from 15 to 80.
 */
export const AGE_FACTOR_ANCHORS: ReadonlyArray<{
  age: number;
  factor: number;
}> = [
  { age: 15, factor: 1.06 },
  { age: 20, factor: 1.0 },
  { age: 25, factor: 1.0 },
  { age: 30, factor: 1.0 },
  { age: 35, factor: 1.0 },
  { age: 40, factor: 1.02 },
  { age: 45, factor: 1.05 },
  { age: 50, factor: 1.09 },
  { age: 55, factor: 1.14 },
  { age: 60, factor: 1.2 },
  { age: 65, factor: 1.27 },
  { age: 70, factor: 1.36 },
  { age: 75, factor: 1.47 },
  { age: 80, factor: 1.6 },
];

export type TierBenchmarksSeconds = Readonly<
  Record<RunningStandardsTier, number>
>;

export type RunningStandardsMilestone = {
  id: string;
  timeSeconds: number;
  splitsHref?: string;
};

export type RunningStandardsDistanceConfig = {
  id: RunningStandardsDistanceId;
  path: string;
  chartImagePath: string;
  localizedChartImagePaths?: Partial<Record<string, string>>;
  ogImagePath: string;
  distanceMeters: number;
  distanceMiles: number;
  distanceKm: number;
  defaultPaceUnit: RunningStandardsPaceUnit;
  racePredictorPreset: RunningStandardsPredictorPreset;
  paceChartHref?: string;
  parameterizePaceChartHref?: boolean;
  trainingPlanHref?: string;
  showTrackLapSplit?: boolean;
  minAge?: number;
  minTimeSeconds: number;
  maxTimeSeconds: number;
  defaultInput: {
    gender: RunningStandardsGender;
    age: number;
    timeSeconds: number;
    timeText: string;
  };
  worldRecordSeconds: Readonly<Record<RunningStandardsGender, number>>;
  baselineAdultSeconds: Readonly<
    Record<RunningStandardsGender, TierBenchmarksSeconds>
  >;
  milestones?: ReadonlyArray<RunningStandardsMilestone>;
  tableAges?: readonly StandardsTableAge[];
  exactTableAges?: boolean;
};

export const RUNNING_STANDARDS_DISTANCES: Readonly<
  Record<RunningStandardsDistanceId, RunningStandardsDistanceConfig>
> = {
  "1k": {
    id: "1k",
    path: "/running-times/1k",
    chartImagePath: "/images/charts/average-1k-time-by-age-chart.png",
    ogImagePath: "/og/running-times-1k.png",
    exactTableAges: true,
    distanceMeters: 1000,
    distanceMiles: 1000 / 1609.344,
    distanceKm: 1,
    defaultPaceUnit: "km",
    racePredictorPreset: "custom",
    trainingPlanHref: "/5k-training-plan",
    showTrackLapSplit: true,
    minTimeSeconds: 120,
    maxTimeSeconds: 1200,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 240,
      timeText: "04:00",
    },
    worldRecordSeconds: {
      male: 131.96,
      female: 148.98,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 341,
        novice: 283,
        intermediate: 240,
        advanced: 209,
        elite: 186,
      },
      female: {
        beginner: 386,
        novice: 326,
        intermediate: 280,
        advanced: 246,
        elite: 221,
      },
    },
    milestones: [
      { id: "sub6", timeSeconds: 360 },
      { id: "sub5", timeSeconds: 300 },
      { id: "sub4", timeSeconds: 240 },
      { id: "sub330", timeSeconds: 210 },
      { id: "sub3", timeSeconds: 180 },
    ],
  },
  "1-mile": {
    id: "1-mile",
    path: "/running-times/1-mile",
    chartImagePath: "/images/charts/average-mile-time-by-age-chart.png",
    ogImagePath: "/og/running-times-1-mile.png",
    distanceMeters: 1609.344,
    distanceMiles: 1,
    distanceKm: 1.609344,
    defaultPaceUnit: "mi",
    racePredictorPreset: "custom",
    minTimeSeconds: 210,
    maxTimeSeconds: 1800,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 450,
      timeText: "07:30",
    },
    worldRecordSeconds: {
      male: 223.13,
      female: 247.64,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 565,
        novice: 468,
        intermediate: 398,
        advanced: 346,
        elite: 308,
      },
      female: {
        beginner: 640,
        novice: 540,
        intermediate: 464,
        advanced: 408,
        elite: 366,
      },
    },
  },
  "1-5-mile": {
    id: "1-5-mile",
    path: "/running-times/1-5-mile",
    chartImagePath: "/images/charts/average-1-5-mile-run-time-by-age-chart.png",
    ogImagePath: "/og/running-times-1-5-mile.png",
    exactTableAges: true,
    distanceMeters: 2414.016,
    distanceMiles: 1.5,
    distanceKm: 2.414016,
    defaultPaceUnit: "mi",
    racePredictorPreset: "custom",
    trainingPlanHref: "/5k-training-plan",
    showTrackLapSplit: true,
    minTimeSeconds: 330,
    maxTimeSeconds: 2700,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 660,
      timeText: "11:00",
    },
    worldRecordSeconds: {
      male: 347.52,
      female: 386.09,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 901,
        novice: 770,
        intermediate: 663,
        advanced: 576,
        elite: 500,
      },
      female: {
        beginner: 1052,
        novice: 898,
        intermediate: 774,
        advanced: 671,
        elite: 588,
      },
    },
    milestones: [
      { id: "sub15", timeSeconds: 900 },
      { id: "sub1330", timeSeconds: 810 },
      { id: "sub12", timeSeconds: 720 },
      { id: "sub1030", timeSeconds: 630 },
      { id: "sub9", timeSeconds: 540 },
    ],
  },
  "3k": {
    id: "3k",
    path: "/running-times/3k",
    chartImagePath: "/images/charts/average-3k-time-by-age-chart.png",
    ogImagePath: "/og/running-times-3k.png",
    exactTableAges: true,
    distanceMeters: 3000,
    distanceMiles: 3000 / 1609.344,
    distanceKm: 3,
    defaultPaceUnit: "km",
    racePredictorPreset: "custom",
    trainingPlanHref: "/5k-training-plan",
    showTrackLapSplit: true,
    minTimeSeconds: 420,
    maxTimeSeconds: 3600,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 840,
      timeText: "14:00",
    },
    worldRecordSeconds: {
      male: 437.55,
      female: 486.11,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 1135,
        novice: 970,
        intermediate: 835,
        advanced: 725,
        elite: 630,
      },
      female: {
        beginner: 1325,
        novice: 1130,
        intermediate: 975,
        advanced: 845,
        elite: 740,
      },
    },
    milestones: [
      { id: "sub18", timeSeconds: 1080 },
      { id: "sub15", timeSeconds: 900 },
      { id: "sub12", timeSeconds: 720 },
      { id: "sub10", timeSeconds: 600 },
    ],
  },
  "2-mile": {
    id: "2-mile",
    path: "/running-times/2-mile",
    chartImagePath: "/images/charts/average-2-mile-run-time-by-age-chart.png",
    ogImagePath: "/og/running-times-2-mile.png",
    exactTableAges: true,
    distanceMeters: 3218.688,
    distanceMiles: 2,
    distanceKm: 3.218688,
    defaultPaceUnit: "mi",
    racePredictorPreset: "custom",
    trainingPlanHref: "/5k-training-plan",
    showTrackLapSplit: true,
    minTimeSeconds: 450,
    maxTimeSeconds: 3600,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 900,
      timeText: "15:00",
    },
    worldRecordSeconds: {
      male: 471.43,
      female: 523.75,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 1223,
        novice: 1045,
        intermediate: 900,
        advanced: 781,
        elite: 679,
      },
      female: {
        beginner: 1428,
        novice: 1218,
        intermediate: 1050,
        advanced: 910,
        elite: 797,
      },
    },
    milestones: [
      { id: "sub20", timeSeconds: 1200 },
      { id: "sub18", timeSeconds: 1080 },
      { id: "sub16", timeSeconds: 960 },
      { id: "sub14", timeSeconds: 840 },
      { id: "sub12", timeSeconds: 720 },
    ],
  },
  "3-mile": {
    id: "3-mile",
    path: "/running-times/3-mile",
    chartImagePath: "/images/charts/average-3-mile-run-time-by-age-chart.png",
    ogImagePath: "/og/running-times-3-mile.png",
    exactTableAges: true,
    distanceMeters: 4828.032,
    distanceMiles: 3,
    distanceKm: 4.828032,
    defaultPaceUnit: "mi",
    racePredictorPreset: "custom",
    paceChartHref: "/pace-charts/5k",
    trainingPlanHref: "/5k-training-plan",
    minTimeSeconds: 720,
    maxTimeSeconds: 5400,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 1440,
      timeText: "24:00",
    },
    // Model the age-grading reference with the 5K anchors × (4828.032 / 5000)^1.06.
    worldRecordSeconds: {
      male: 727.85,
      female: 807.54,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 1920,
        novice: 1635,
        intermediate: 1410,
        advanced: 1225,
        elite: 1075,
      },
      female: {
        beginner: 2235,
        novice: 1905,
        intermediate: 1645,
        advanced: 1435,
        elite: 1270,
      },
    },
    milestones: [
      { id: "sub30", timeSeconds: 1800 },
      { id: "sub27", timeSeconds: 1620 },
      { id: "sub24", timeSeconds: 1440 },
      { id: "sub21", timeSeconds: 1260 },
      { id: "sub18", timeSeconds: 1080 },
    ],
  },
  "5k": {
    id: "5k",
    path: "/running-times/5k",
    chartImagePath: "/images/charts/average-5k-time-by-age-chart.png",
    localizedChartImagePaths: {
      ja: "/images/charts/average-5k-time-by-age-chart-ja.png",
    },
    ogImagePath: "/og/running-times-5k.png",
    distanceMeters: 5000,
    distanceMiles: 5 / 1.609344,
    distanceKm: 5,
    defaultPaceUnit: "km",
    racePredictorPreset: "5k",
    paceChartHref: "/pace-charts/5k",
    parameterizePaceChartHref: true,
    trainingPlanHref: "/5k-training-plan",
    minTimeSeconds: 750,
    maxTimeSeconds: 5400,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 1500,
      timeText: "25:00",
    },
    worldRecordSeconds: {
      male: 755.36,
      female: 838.06,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 1838,
        novice: 1578,
        intermediate: 1361,
        advanced: 1186,
        elite: 1050,
      },
      female: {
        beginner: 2223,
        novice: 1908,
        intermediate: 1639,
        advanced: 1418,
        elite: 1242,
      },
    },
    milestones: [
      { id: "sub30", timeSeconds: 1800 },
      { id: "sub25", timeSeconds: 1500 },
      { id: "sub22", timeSeconds: 1320 },
      { id: "sub20", timeSeconds: 1200 },
      { id: "sub18", timeSeconds: 1080 },
    ],
  },
  "5-mile": {
    id: "5-mile",
    path: "/running-times/5-mile",
    chartImagePath: "/images/charts/average-5-mile-run-time-by-age-chart.png",
    ogImagePath: "/og/running-times-5-mile.png",
    exactTableAges: true,
    distanceMeters: 8046.72,
    distanceMiles: 5,
    distanceKm: 8.04672,
    defaultPaceUnit: "mi",
    racePredictorPreset: "custom",
    paceChartHref: "/pace-charts/10k",
    trainingPlanHref: "/10k-training-plan",
    minTimeSeconds: 1200,
    maxTimeSeconds: 9000,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 2310,
      timeText: "38:30",
    },
    worldRecordSeconds: {
      male: 1258.09,
      female: 1370.87,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 3110,
        novice: 2680,
        intermediate: 2310,
        advanced: 2005,
        elite: 1763,
      },
      female: {
        beginner: 3606,
        novice: 3102,
        intermediate: 2680,
        advanced: 2338,
        elite: 2070,
      },
    },
    milestones: [
      { id: "sub50", timeSeconds: 3000 },
      { id: "sub45", timeSeconds: 2700 },
      { id: "sub40", timeSeconds: 2400 },
      { id: "sub35", timeSeconds: 2100 },
      { id: "sub30", timeSeconds: 1800 },
    ],
  },
  "10k": {
    id: "10k",
    path: "/running-times/10k",
    chartImagePath: "/images/charts/average-10k-time-by-age-chart.png",
    localizedChartImagePaths: {
      ja: "/images/charts/average-10k-time-by-age-chart-ja.png",
    },
    ogImagePath: "/og/running-times-10k.png",
    distanceMeters: 10000,
    distanceMiles: 10000 / 1609.344,
    distanceKm: 10,
    defaultPaceUnit: "km",
    racePredictorPreset: "10k",
    paceChartHref: "/pace-charts/10k",
    minTimeSeconds: 1500,
    maxTimeSeconds: 10800,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 3000,
      timeText: "50:00",
    },
    worldRecordSeconds: {
      male: 1584,
      female: 1726,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 3916,
        novice: 3374,
        intermediate: 2908,
        advanced: 2525,
        elite: 2220,
      },
      female: {
        beginner: 4540,
        novice: 3906,
        intermediate: 3374,
        advanced: 2944,
        elite: 2606,
      },
    },
  },
  "10-mile": {
    id: "10-mile",
    path: "/running-times/10-mile",
    chartImagePath: "/images/charts/average-10-mile-run-time-by-age-chart.png",
    ogImagePath: "/og/running-times-10-mile.png",
    exactTableAges: true,
    distanceMeters: 16093.44,
    distanceMiles: 10,
    distanceKm: 16.09344,
    defaultPaceUnit: "mi",
    racePredictorPreset: "custom",
    paceChartHref: "/pace-charts/10-miles",
    trainingPlanHref: "/half-marathon-training-plan",
    minTimeSeconds: 2520,
    maxTimeSeconds: 18000,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 4800,
      timeText: "1:20:00",
    },
    worldRecordSeconds: {
      male: 2623.03,
      female: 2858.17,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 6485,
        novice: 5587,
        intermediate: 4816,
        advanced: 4181,
        elite: 3676,
      },
      female: {
        beginner: 7518,
        novice: 6468,
        intermediate: 5587,
        advanced: 4875,
        elite: 4315,
      },
    },
    milestones: [
      { id: "sub140", timeSeconds: 6000 },
      { id: "sub130", timeSeconds: 5400 },
      { id: "sub120", timeSeconds: 4800 },
      { id: "sub110", timeSeconds: 4200 },
      { id: "sub60", timeSeconds: 3600 },
    ],
  },
  "half-marathon": {
    id: "half-marathon",
    path: "/running-times/half-marathon",
    chartImagePath:
      "/images/charts/average-half-marathon-time-by-age-chart.png",
    localizedChartImagePaths: {
      ja: "/images/charts/average-half-marathon-time-by-age-chart-ja.png",
    },
    ogImagePath: "/og/running-times-half-marathon.png",
    distanceMeters: 21097.5,
    distanceMiles: 21097.5 / 1609.344,
    distanceKm: 21.0975,
    defaultPaceUnit: "km",
    racePredictorPreset: "half",
    paceChartHref: "/pace-charts/half-marathon",
    trainingPlanHref: "/half-marathon-training-plan",
    minTimeSeconds: 3300,
    maxTimeSeconds: 21600,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 6900,
      timeText: "1:55:00",
    },
    worldRecordSeconds: {
      male: 3450,
      female: 3772,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 8613,
        novice: 7361,
        intermediate: 6348,
        advanced: 5550,
        elite: 4934,
      },
      female: {
        beginner: 9896,
        novice: 8515,
        intermediate: 7378,
        advanced: 6470,
        elite: 5763,
      },
    },
    tableAges: HALF_MARATHON_TABLE_AGES,
    milestones: [
      { id: "sub215", timeSeconds: 8100 },
      {
        id: "sub200",
        timeSeconds: 7200,
        splitsHref: "/pace-charts/half-marathon/2-00",
      },
      {
        id: "sub145",
        timeSeconds: 6300,
        splitsHref: "/pace-charts/half-marathon/1-45",
      },
      { id: "sub130", timeSeconds: 5400 },
      { id: "sub120", timeSeconds: 4800 },
    ],
  },
  marathon: {
    id: "marathon",
    path: "/running-times/marathon",
    chartImagePath: "/images/charts/average-marathon-time-by-age-chart.png",
    localizedChartImagePaths: {
      ja: "/images/charts/average-marathon-time-by-age-chart-ja.png",
    },
    ogImagePath: "/og/running-times-marathon.png",
    distanceMeters: 42195,
    distanceMiles: 42195 / 1609.344,
    distanceKm: 42.195,
    defaultPaceUnit: "km",
    racePredictorPreset: "marathon",
    paceChartHref: "/pace-charts/marathon",
    trainingPlanHref: "/marathon-training-plan",
    minAge: 18,
    tableAges: MARATHON_TABLE_AGES,
    minTimeSeconds: 7200,
    maxTimeSeconds: 36000,
    defaultInput: {
      gender: "male",
      age: 35,
      timeSeconds: 14100,
      timeText: "3:55:00",
    },
    worldRecordSeconds: {
      male: 7235,
      female: 7796,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 18721,
        novice: 15750,
        intermediate: 13359,
        advanced: 11491,
        elite: 10062,
      },
      female: {
        beginner: 21282,
        novice: 18170,
        intermediate: 15546,
        advanced: 13419,
        elite: 11748,
      },
    },
    milestones: [
      { id: "sub430", timeSeconds: 16200, splitsHref: "/pace-charts/marathon" },
      {
        id: "sub400",
        timeSeconds: 14400,
        splitsHref: "/pace-charts/marathon/4-00",
      },
      {
        id: "sub345",
        timeSeconds: 13500,
        splitsHref: "/pace-charts/marathon/3-45",
      },
      {
        id: "sub330",
        timeSeconds: 12600,
        splitsHref: "/pace-charts/marathon/3-30",
      },
      {
        id: "sub300",
        timeSeconds: 10800,
        splitsHref: "/pace-charts/marathon/3-00",
      },
    ],
  },
};

export function getTableAgesForDistance(
  distanceId?: RunningStandardsDistanceId,
): readonly StandardsTableAge[] {
  if (!distanceId) return TABLE_AGES;
  return RUNNING_STANDARDS_DISTANCES[distanceId].tableAges ?? TABLE_AGES;
}

export function getDistanceConfig(
  distanceId: RunningStandardsDistanceId,
): RunningStandardsDistanceConfig {
  return RUNNING_STANDARDS_DISTANCES[distanceId];
}

export function getChartImagePathForLocale(
  distanceId: RunningStandardsDistanceId,
  lang: string,
): string {
  const config = getDistanceConfig(distanceId);
  return config.localizedChartImagePaths?.[lang] ?? config.chartImagePath;
}

export function clampAge(age: number): number {
  if (!Number.isFinite(age)) return 30;
  return Math.min(
    RUNNING_STANDARDS_MAX_AGE,
    Math.max(RUNNING_STANDARDS_MIN_AGE, Math.round(age)),
  );
}

/**
 * Returns the WMA-style age time-multiplier for any age between 15 and 80
 * using linear interpolation between 5-year anchor points.
 */
export function getAgeFactor(age: number): number {
  const safeAge = clampAge(age);
  const first = AGE_FACTOR_ANCHORS[0];
  const last = AGE_FACTOR_ANCHORS[AGE_FACTOR_ANCHORS.length - 1];
  if (safeAge <= first.age) return first.factor;
  if (safeAge >= last.age) return last.factor;

  for (let i = 0; i < AGE_FACTOR_ANCHORS.length - 1; i += 1) {
    const low = AGE_FACTOR_ANCHORS[i];
    const high = AGE_FACTOR_ANCHORS[i + 1];
    if (safeAge >= low.age && safeAge <= high.age) {
      const ratio = (safeAge - low.age) / (high.age - low.age);
      return Number(
        (low.factor + ratio * (high.factor - low.factor)).toFixed(4),
      );
    }
  }
  return 1.0;
}

export function getAgeTierBenchmarks(
  distanceId: RunningStandardsDistanceId,
  gender: RunningStandardsGender,
  age: number,
): TierBenchmarksSeconds {
  const config = getDistanceConfig(distanceId);
  const baseline = config.baselineAdultSeconds[gender];
  const factor = getAgeFactor(age);

  return {
    beginner: Math.round(baseline.beginner * factor),
    novice: Math.round(baseline.novice * factor),
    intermediate: Math.round(baseline.intermediate * factor),
    advanced: Math.round(baseline.advanced * factor),
    elite: Math.round(baseline.elite * factor),
  };
}

export type StandardsTableRow = {
  age: StandardsTableAge;
  isPlusBracket: boolean;
  benchmarks: TierBenchmarksSeconds;
};

export function buildStandardsTableRows(
  distanceId: RunningStandardsDistanceId,
  gender: RunningStandardsGender,
): StandardsTableRow[] {
  const ages = getTableAgesForDistance(distanceId);
  const { exactTableAges } = getDistanceConfig(distanceId);
  const lastAge = ages[ages.length - 1];
  return ages.map((age) => ({
    age,
    isPlusBracket: !exactTableAges && age === lastAge,
    benchmarks: getAgeTierBenchmarks(distanceId, gender, age),
  }));
}

export function formatTimeMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

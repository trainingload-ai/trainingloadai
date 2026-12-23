import {
  KM_PER_MILE,
  RACE_DISTANCES_KM,
  formatClock,
  formatPaceClock,
  secPerKmToPace,
  type RacePreset,
} from "./running-pace.ts";

export type PaceChartSlug =
  | "5k"
  | "10k"
  | "15k"
  | "10-miles"
  | "half-marathon"
  | "marathon";

export type PaceChartRow = {
  id: string;
  timeSec: number;
  finishTime: string;
  secPerKm: number;
  pacePerKm: string;
  pacePerMile: string;
  splits: string[];
  isHighlight: boolean;
  badge?: string;
};

export type PaceChartFaq = {
  question: string;
  answer: string;
  bullets?: string[];
  link?: { label: string; href: string };
};

export type PaceChartConfig = {
  slug: PaceChartSlug;
  shortTitle: string;
  preset: RacePreset | null;
  distanceKm: number;
  distanceLabelEn: string;
  defaultCustomHours: string;
  defaultCustomMinutes: string;
  splitCheckpointsKm: readonly { label: string; km: number }[];
  goalTimesSec: readonly number[];
  highlightMap: Readonly<Record<number, string>>;
  pngQuick: string;
  pngMiles: string;
  pngKm: string;
  relatedPlanHref: string;
  relatedPlanLabelEn: string;
  siblingSlugs: readonly PaceChartSlug[];
  metadata: {
    title: string;
    description: string;
    keywords: string[];
  };
  h1: string;
  subtitle: string;
  faqs: readonly PaceChartFaq[];
};

function rangeSeconds(
  startMin: number,
  endMin: number,
  stepMin: number,
  extraMinutes: readonly number[] = [],
): number[] {
  const set = new Set<number>();
  for (let m = startMin; m <= endMin; m += stepMin) {
    set.add(m * 60);
  }
  for (const m of extraMinutes) {
    set.add(m * 60);
  }
  return [...set].sort((a, b) => a - b);
}

export const PACE_CHART_CONFIGS: Record<PaceChartSlug, PaceChartConfig> = {
  "5k": {
    slug: "5k",
    shortTitle: "5K",
    preset: "5k",
    distanceKm: RACE_DISTANCES_KM["5k"],
    distanceLabelEn: "5K (5 km / 3.11 mi)",
    defaultCustomHours: "0",
    defaultCustomMinutes: "24",
    splitCheckpointsKm: [
      { label: "1K", km: 1 },
      { label: "2K", km: 2 },
      { label: "3K", km: 3 },
      { label: "4K", km: 4 },
    ],
    goalTimesSec: rangeSeconds(14, 45, 1), // 14:00 to 45:00 (32 rows)
    highlightMap: {
      [20 * 60]: "Sub-20",
      [25 * 60]: "Sub-25",
      [30 * 60]: "Sub-30",
    },
    pngQuick: "/images/charts/5k-pace-chart-quick.png",
    pngMiles: "/images/charts/5k-pace-chart-miles.png",
    pngKm: "/images/charts/5k-pace-chart-km.png",
    relatedPlanHref: "/5k-training-plan",
    relatedPlanLabelEn: "5K training plan",
    siblingSlugs: ["10k", "10-miles", "half-marathon", "marathon"],
    metadata: {
      title: "5K Pace Chart (Miles & KM) — Finish Times 14 to 45 Min",
      description:
        "5K pace chart for 20:00 (6:26/mi), 25:00 (8:03/mi), 30:00 (9:39/mi) & every finish from 14:00–45:00. Instant min/mi & min/km splits + printable pace band.",
      keywords: [
        "5k pace chart",
        "5k pace chart miles",
        "5k pace chart km",
        "20 minute 5k pace",
        "25 minute 5k pace",
        "30 minute 5k pace",
      ],
    },
    h1: "5K Pace Chart",
    subtitle:
      "Every 5K finish time from 14 to 45 minutes with exact min/mile and min/km paces, 1K–4K splits, expandable breakdowns, and printable race pace bands.",
    faqs: [
      {
        question: "What pace do I need for a 20 minute 5K?",
        answer:
          "A 20:00 5K requires an average pace of 4:00 min/km or 6:26 min/mile (15.00 km/h / 9.32 mph), passing 1K in 4:00 and 3K in 12:00.",
      },
      {
        question: "What pace do I need for a 25 minute 5K?",
        answer:
          "To finish a 5K in 25:00, hold an average pace of 5:00 min/km or 8:03 min/mile (12.00 km/h / 7.46 mph).",
      },
      {
        question: "What pace do I need for a 30 minute 5K?",
        answer:
          "A 30:00 5K equals 6:00 min/km or 9:39 min/mile (10.00 km/h / 6.21 mph).",
      },
      {
        question: "What is the best pacing strategy for a 5K?",
        answer:
          "Resist sprinting the opening kilometer so you can stay strong through kilometer 4:",
        bullets: [
          "Kilometer 1: start 3–5s slower than goal pace while adrenaline settles.",
          "Kilometers 2–3: lock into target pace and stay relaxed.",
          "Kilometer 4: hold focus as fatigue peaks.",
          "Final kilometer: lift cadence and empty the tank over the last 400 m.",
        ],
        link: {
          label: "Explore the 5K training plan",
          href: "/5k-training-plan",
        },
      },
    ],
  },
  "10k": {
    slug: "10k",
    shortTitle: "10K",
    preset: "10k",
    distanceKm: RACE_DISTANCES_KM["10k"],
    distanceLabelEn: "10K (10 km / 6.21 mi)",
    defaultCustomHours: "0",
    defaultCustomMinutes: "48",
    splitCheckpointsKm: [
      { label: "2K", km: 2 },
      { label: "5K", km: 5 },
      { label: "8K", km: 8 },
    ],
    goalTimesSec: rangeSeconds(30, 80, 2, [45, 55]), // 30:00 to 1:20:00 (28 rows incl. 45:00 & 55:00)
    highlightMap: {
      [40 * 60]: "Sub-40",
      [45 * 60]: "45:00",
      [50 * 60]: "Sub-50",
      [60 * 60]: "Sub-60",
    },
    pngQuick: "/images/charts/10k-pace-chart-quick.png",
    pngMiles: "/images/charts/10k-pace-chart-miles.png",
    pngKm: "/images/charts/10k-pace-chart-km.png",
    relatedPlanHref: "/10k-training-plan",
    relatedPlanLabelEn: "10K training plan",
    siblingSlugs: ["5k", "15k", "half-marathon", "marathon"],
    metadata: {
      title: "10K Pace Chart (Miles & KM) — Goal Splits 30 to 80 Min",
      description:
        "10K pace chart for 40:00 (6:26/mi), 50:00 (8:03/mi), 60:00 (9:39/mi) & every goal from 30:00–1:20:00. Instant min/mi & min/km splits + printable pace band.",
      keywords: [
        "10k pace chart",
        "10k pace chart miles",
        "10k pace chart km",
        "45 minute 10k pace",
        "50 minute 10k pace",
        "60 minute 10k pace",
      ],
    },
    h1: "10K Pace Chart",
    subtitle:
      "Every 10K finish time from 30 to 80 minutes in min/mile and min/km, with 2K/5K/8K splits, expandable lap breakdowns, and printable pace bands.",
    faqs: [
      {
        question: "What pace do I need for a 45 minute 10K?",
        answer:
          "A 45:00 10K requires an average pace of 4:30 min/km or 7:15 min/mile, passing 5K in 22:30.",
      },
      {
        question: "What pace do I need for a 50 minute 10K?",
        answer:
          "To run a 50:00 10K, average 5:00 min/km or 8:03 min/mile (12.00 km/h / 7.46 mph), crossing halfway in 25:00.",
      },
      {
        question: "What pace do I need for a 60 minute 10K?",
        answer:
          "A 1-hour 10K equals 6:00 min/km or 9:39 min/mile, passing 5K in 30:00.",
      },
      {
        question: "How should I pace a 10K race?",
        answer:
          "A mild negative split keeps lactate under control through the middle miles:",
        bullets: [
          "0–3 km (miles 0–2): start ~5s/km easier than goal pace.",
          "4–7 km (miles 2–4.5): settle into target pace and cruise rhythmically.",
          "7–10 km (last 1.7 mi): gradually press faster and kick hard in the last kilometer.",
        ],
        link: {
          label: "Explore the 10K training plan",
          href: "/10k-training-plan",
        },
      },
    ],
  },
  "15k": {
    slug: "15k",
    shortTitle: "15K",
    preset: null,
    distanceKm: 15,
    distanceLabelEn: "15K (15 km / 9.32 mi)",
    defaultCustomHours: "1",
    defaultCustomMinutes: "15",
    splitCheckpointsKm: [
      { label: "5K Split", km: 5 },
      { label: "10K Split", km: 10 },
    ],
    goalTimesSec: [
      ...rangeSeconds(45, 90, 2, [50, 60, 70, 80, 90]),
      ...rangeSeconds(95, 135, 5),
    ],
    highlightMap: {
      [3600]: "1 hour",
      [4500]: "1:15 goal",
      [5400]: "1:30 goal",
    },
    pngQuick: "/images/charts/15k-pace-chart-quick.png",
    pngMiles: "/images/charts/15k-pace-chart-miles-km.png",
    pngKm: "/images/charts/15k-pace-chart-miles-km.png",
    relatedPlanHref: "/half-marathon-training-plan",
    relatedPlanLabelEn: "Half marathon training plan",
    siblingSlugs: ["10k", "10-miles", "half-marathon", "marathon"],
    metadata: {
      title: "15K Pace Chart (9.32 Miles) — Splits, Finish Times & PDF",
      description:
        "A 15K is 9.32 miles (15 km). Use our pace chart and calculator for min/mile and min/km splits from 45:00 to 2:15:00, goal times, and a printable chart.",
      keywords: [
        "15k pace chart",
        "15k to miles",
        "15k in miles",
        "how many miles is a 15k",
        "15k pace calculator",
      ],
    },
    h1: "15K Pace Chart (15 km = 9.32 Miles)",
    subtitle:
      "A 15K is 15 kilometers, or 9.32 miles. Find your goal pace, compare 5K and 10K checkpoints, and build kilometer or mile splits with a printable pace band.",
    faqs: [
      {
        question: "How many miles is a 15K run?",
        answer:
          "A 15K is 15 kilometers, or about 9.320568 miles, usually rounded to 9.32 miles. That is 15,000 meters or 37.5 laps of a standard 400-meter track, measured in lane one.",
      },
      {
        question: "How long does it take to run a 15K?",
        answer:
          "Your finish time depends on the pace you can sustain. At 5:00/km a 15K takes 1:15:00; at 6:00/km it takes 1:30:00; at 7:00/km it takes 1:45:00. Use a recent race or training run to help choose your goal.",
      },
      {
        question: "What pace do I need for a 1-hour 15K?",
        answer:
          "A 60-minute 15K requires 4:00 min/km or 6:26 min/mile. At an even pace, pass 5K in 20:00 and 10K in 40:00.",
      },
      {
        question: "What pace do I need for a 1:15 15K?",
        answer:
          "A 1:15:00 15K requires 5:00 min/km or 8:03 min/mile, with 5K in 25:00 and 10K in 50:00. Speed is 12.00 km/h or 7.46 mph.",
      },
      {
        question: "Is a 15K good preparation for a half marathon?",
        answer:
          "A 15K covers about 71% of the half marathon distance. It can help you practice pacing, race gear and fueling. Allow recovery time in your training plan based on how hard you run it.",
        link: {
          label: "Compare half marathon goal paces",
          href: "/pace-charts/half-marathon",
        },
      },
    ],
  },
  "10-miles": {
    slug: "10-miles",
    shortTitle: "10 Miles",
    preset: null,
    distanceKm: 10 * KM_PER_MILE,
    distanceLabelEn: "10 Miles (16.09 km)",
    defaultCustomHours: "1",
    defaultCustomMinutes: "20",
    splitCheckpointsKm: [
      { label: "5-Mile Split", km: 5 * KM_PER_MILE },
      { label: "10K Split", km: 10 },
    ],
    goalTimesSec: [
      ...rangeSeconds(50, 100, 2),
      ...rangeSeconds(105, 150, 5),
    ],
    highlightMap: {
      [60 * 60]: "Sub-60 · 6:00/mi",
      [70 * 60]: "Sub-70 · 7:00/mi",
      [80 * 60]: "1:20 · 8:00/mi",
      [90 * 60]: "Sub-90 · 9:00/mi",
      [100 * 60]: "1:40 · 10:00/mi",
    },
    pngQuick: "/images/charts/10-miles-pace-chart-quick.png",
    pngMiles: "/images/charts/10-mile-pace-chart-miles-km.png",
    pngKm: "/images/charts/10-mile-pace-chart-miles-km.png",
    relatedPlanHref: "/half-marathon-training-plan",
    relatedPlanLabelEn: "Half marathon training plan",
    siblingSlugs: ["10k", "15k", "half-marathon", "marathon"],
    metadata: {
      title: "10 Mile Pace Chart (16.09 km) — Splits, Finish Times & PDF",
      description:
        "10 miles is 16.09 km. Use our 10-mile pace chart & calculator for min/mile and min/km splits from 50:00 to 2:30:00, pace bands, and printable PDF charts.",
      keywords: [
        "10 mile pace chart",
        "10 miles to km",
        "10 mile run pace",
        "10 mile race pace",
        "10 minute mile pace",
      ],
    },
    h1: "10 Mile Pace Chart (10 Miles = 16.09 km)",
    subtitle:
      "10 miles equals 16.09 kilometers (not a 10K, which is 6.21 miles). Find your goal pace from 50:00 to 2:30:00, expand per-mile or per-km splits, and print a race pace band.",
    faqs: [
      {
        question: "How many kilometers is 10 miles?",
        answer:
          "10 miles equals 16.09344 kilometers, commonly rounded to 16.09 km. By comparison, a 10K race is 10 kilometers (6.21 miles), so a 10-mile race is roughly 61% longer than a 10K.",
        link: {
          label: "Looking for a 10K pace chart (6.21 mi)?",
          href: "/pace-charts/10k",
        },
      },
      {
        question: "What is a good 10-mile run time?",
        answer:
          "A typical beginner finishes 10 miles in 1:30:00–1:50:00 (9:00–11:00/mile), intermediate runners often target 1:10:00–1:30:00 (7:00–9:00/mile), and competitive or elite runners finish under 55:00.",
      },
      {
        question: "What pace is an 80-minute (1:20) 10-mile run?",
        answer:
          "An 80-minute (1:20:00) 10-mile run is exactly 8:00 min/mile or 4:58 min/km (7.50 mph / 12.07 km/h), passing the halfway 5-mile mark in 40:00 and 10K in 49:43.",
      },
      {
        question: "What is a 10-minute mile pace for 10 miles?",
        answer:
          "Holding a 10:00 min/mile pace (6:13 min/km or 6.00 mph) for a 10-mile race gives a finish time of exactly 1:40:00, with a 5-mile split of 50:00 and a 10K split of 1:02:08.",
      },
      {
        question: "How does a 10-mile race predict my half marathon time?",
        answer:
          "Using the Riegel formula (T2 = T1 × (21.0975 / 16.09344)^1.06), multiply your 10-mile finish time by roughly 1.333 to estimate an equivalent half marathon time. For example, a 1:20:00 10-mile race projects to roughly 1:46:40 for a half marathon.",
        link: {
          label: "Calculate your exact half marathon prediction",
          href: "/race-time-predictor",
        },
      },
    ],
  },
  "half-marathon": {
    slug: "half-marathon",
    shortTitle: "Half Marathon",
    preset: "half",
    distanceKm: RACE_DISTANCES_KM.half,
    distanceLabelEn: "Half Marathon (21.1 km / 13.1 mi)",
    defaultCustomHours: "1",
    defaultCustomMinutes: "55",
    splitCheckpointsKm: [
      { label: "5K", km: 5 },
      { label: "10K", km: 10 },
      { label: "15K", km: 15 },
    ],
    goalTimesSec: rangeSeconds(70, 195, 5), // 1:10:00 to 3:15:00 (26 rows)
    highlightMap: {
      [90 * 60]: "Sub-1:30",
      [100 * 60]: "1:40",
      [105 * 60]: "Sub-1:45",
      [120 * 60]: "Sub-2:00",
      [135 * 60]: "Sub-2:15",
      [150 * 60]: "Sub-2:30",
    },
    pngQuick: "/images/charts/half-marathon-pace-chart-quick.png",
    pngMiles: "/images/charts/half-marathon-pace-chart-miles.png",
    pngKm: "/images/charts/half-marathon-pace-chart-km.png",
    relatedPlanHref: "/half-marathon-training-plan",
    relatedPlanLabelEn: "Half marathon training plan",
    siblingSlugs: ["5k", "10k", "15k", "marathon"],
    metadata: {
      title: "Half Marathon Pace Chart (Miles & KM) — Goal Splits",
      description:
        "Half marathon pace chart for 1:45 (8:01/mi), 2:00 (9:09/mi), 2:15 (10:18/mi) & every goal from 1:10–3:15. Instant min/mi & min/km splits + printable band.",
      keywords: [
        "half marathon pace chart",
        "pace chart for half marathon",
        "half marathon pace chart miles",
        "half marathon pace chart km",
        "2 hour half marathon pace",
        "1:45 half marathon pace",
        "printable half marathon pace chart",
      ],
    },
    h1: "Half Marathon Pace Chart",
    subtitle:
      "Find your exact min/mile and min/km pace for every half marathon finish time from 1:10 to 3:15. Click any row to expand full splits and download a printable pace band.",
    faqs: [
      {
        question: "What pace do I need for a 2-hour half marathon?",
        answer:
          "To finish a half marathon (21.0975 km / 13.11 miles) in 2:00:00, you need an average pace of 5:41 min/km or 9:09 min/mile, passing 5K in 28:26 and 10K in 56:53.",
        link: {
          label: "View full 2-hour half marathon split chart",
          href: "/pace-charts/half-marathon/2-00",
        },
      },
      {
        question: "What pace do I need for a 1:45 half marathon?",
        answer:
          "A 1:45:00 half marathon requires an average pace of 4:59 min/km or 8:01 min/mile, passing 5K in 24:53 and 10K in 49:46.",
        link: {
          label: "View full 1:45 half marathon split chart",
          href: "/pace-charts/half-marathon/1-45",
        },
      },
      {
        question: "What pace do I need for a 1:30 half marathon?",
        answer:
          "To run a 1:30:00 half marathon, hold 4:16 min/km or 6:52 min/mile. Aim for 4:14–4:15 min/km to build a small buffer for aid stations and corners.",
      },
      {
        question: "How should I pace a half marathon on race day?",
        answer:
          "Starting slightly conservatively protects your legs for the final 6 km:",
        bullets: [
          "0–5 km (miles 0–3): run 5–8s/km easier than goal pace while traffic clears.",
          "5–15 km (miles 3–9.3): lock into goal pace and take gels/water on schedule.",
          "15–21.1 km (last 3.8 mi): hold form through 19 km, then close fast if you have reserves.",
        ],
        link: {
          label: "Explore the half marathon training plan",
          href: "/half-marathon-training-plan",
        },
      },
    ],
  },
  marathon: {
    slug: "marathon",
    shortTitle: "Marathon",
    preset: "marathon",
    distanceKm: RACE_DISTANCES_KM.marathon,
    distanceLabelEn: "Marathon (42.2 km / 26.2 mi)",
    defaultCustomHours: "3",
    defaultCustomMinutes: "45",
    splitCheckpointsKm: [
      { label: "10K", km: 10 },
      { label: "Half (21.1K)", km: RACE_DISTANCES_KM.half },
      { label: "30K", km: 30 },
      { label: "40K", km: 40 },
    ],
    goalTimesSec: rangeSeconds(150, 345, 5), // 2:30:00 to 5:45:00 (40 rows)
    highlightMap: {
      [175 * 60]: "2:55 · BQ",
      [180 * 60]: "Sub-3 · BQ",
      [195 * 60]: "3:15 · BQ",
      [210 * 60]: "3:30 · BQ",
      [225 * 60]: "3:45",
      [240 * 60]: "Sub-4",
      [270 * 60]: "4:30",
      [300 * 60]: "Sub-5",
    },
    pngQuick: "/images/charts/marathon-pace-chart-quick.png",
    pngMiles: "/images/charts/marathon-pace-chart-miles.png",
    pngKm: "/images/charts/marathon-pace-chart-km.png",
    relatedPlanHref: "/marathon-training-plan",
    relatedPlanLabelEn: "Marathon training plan",
    siblingSlugs: ["5k", "10k", "half-marathon"],
    metadata: {
      title: "Marathon Pace Chart (Miles & KM) — Splits & BQ Times",
      description:
        "Complete marathon pace chart from 2:30 to 5:45 in min/mile and min/km. Highlighted Sub-3, 3:30, Sub-4, and BQ paces with expandable splits and pace bands.",
      keywords: [
        "marathon pace chart",
        "marathon mile pace chart",
        "marathon pace chart by mile",
        "marathon pace chart km",
        "4 hour marathon pace",
        "3:30 marathon pace",
        "sub 3 marathon pace",
      ],
    },
    h1: "Marathon Pace Chart",
    subtitle:
      "Every marathon goal time from 2:30 to 5:45 with exact min/mile and min/km paces, 10K/Half/30K/40K checkpoints, and printable race pace bands.",
    faqs: [
      {
        question: "What pace do I need for a 4-hour marathon?",
        answer:
          "A 4:00:00 marathon (42.195 km / 26.22 miles) requires 5:41 min/km or 9:09 min/mile, crossing halfway in 2:00:00 and 30K in 2:50:38.",
        link: {
          label: "Open the full 4-Hour Marathon Pace Chart",
          href: "/pace-charts/marathon/4-00",
        },
      },
      {
        question: "What pace do I need for a 3:30 marathon?",
        answer:
          "To run a 3:30:00 marathon, average 4:59 min/km or 8:01 min/mile, reaching 10K in 49:46 and halfway in 1:45:00.",
      },
      {
        question: "What pace do I need for a sub-3 hour marathon?",
        answer:
          "A 3:00:00 marathon equals 4:16 min/km or 6:52 min/mile. Most sub-3 runners aim for 4:14–4:15 min/km to account for tangents and aid stations.",
      },
      {
        question: "How do I avoid hitting the wall at 30K?",
        answer:
          "Pair realistic pacing with early fueling so glycogen lasts through 42.2 km:",
        bullets: [
          "0–10 km (miles 0–6): hold 5–10s/km easier than goal pace.",
          "10–30 km (miles 6–18.6): cruise at goal pace and take 60–90g carbs/hour.",
          "30–42.2 km (last 7.6 mi): lock in cadence one kilometer at a time.",
        ],
        link: {
          label: "Explore the marathon training plan",
          href: "/marathon-training-plan",
        },
      },
    ],
  },
};

export const PACE_CHART_SLUGS = Object.keys(
  PACE_CHART_CONFIGS,
) as PaceChartSlug[];

export function isPaceChartSlug(value: string): value is PaceChartSlug {
  return Object.hasOwn(PACE_CHART_CONFIGS, value);
}

export function buildRaceChartRows(slug: PaceChartSlug): PaceChartRow[] {
  const cfg = PACE_CHART_CONFIGS[slug];
  return cfg.goalTimesSec.map((timeSec) => {
    const secPerKm = timeSec / cfg.distanceKm;
    const secPerMile = secPerKmToPace(secPerKm, "min_per_mi");
    const badge = cfg.highlightMap[timeSec];
    return {
      id: `${slug}-${timeSec}`,
      timeSec,
      finishTime: formatClock(timeSec),
      secPerKm,
      pacePerKm: formatPaceClock(secPerKm),
      pacePerMile: formatPaceClock(secPerMile),
      splits: cfg.splitCheckpointsKm.map((cp) => formatClock(secPerKm * cp.km)),
      isHighlight: Boolean(badge),
      badge,
    };
  });
}

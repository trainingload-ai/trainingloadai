import {
  KM_PER_MILE,
  RACE_DISTANCES_KM,
  formatClock,
  formatPaceClock,
  formatSplitTable,
  type DisplaySplitRow,
  type DistanceUnit,
  type SplitRow,
} from "./running-pace.ts";

export type MarathonTargetSlug = "3-00" | "3-30" | "4-00";

export type MarathonPacingStrategy = "even" | "negative" | "buffer";

export type MarathonBenchmark = {
  distance: string;
  targetRange: string;
  note: string;
};

export type MarathonTrainingPace = {
  zone: string;
  pacePerMile: string;
  pacePerKm: string;
  purpose: string;
};

export type MarathonPacingTip = {
  title: string;
  body: string;
  link?: { label: string; href: string };
};

export type MarathonTargetFaq = {
  question: string;
  answer: string;
  link?: { label: string; href: string };
};

export type MarathonTargetConfig = {
  slug: MarathonTargetSlug;
  shortLabel: string;
  breadcrumbLabel: string;
  /** Exact target total seconds (e.g. 10799 for 2:59:59 Sub-3, 12600 for 3:30:00). */
  targetSeconds: number;
  /** Buffer preset seconds (e.g. 2:59:30 or 3:29:30) to absorb GPS drift and tangents. */
  bufferSeconds: number;
  /** Negative-split first-half elapsed seconds (second half completes negativeTargetSeconds or targetSeconds). */
  negativeFirstHalfSec: number;
  /** Optional total finish seconds for the negative-split preset when targeting sub-X (e.g. 3:59:59 vs 4:00:00 even split). */
  negativeTargetSeconds?: number;
  vdotApprox: string;
  roundingNoteTitle: string;
  roundingNoteBody: string;
  quickChartPng: string;
  ogImage: string;
  metadata: {
    title: string;
    description: string;
    keywords: string[];
  };
  h1: string;
  subtitle: string;
  benchmarks: readonly MarathonBenchmark[];
  trainingPaces: readonly MarathonTrainingPace[];
  tips: readonly MarathonPacingTip[];
  faqs: readonly MarathonTargetFaq[];
  siblingTargets: readonly { slug: MarathonTargetSlug; label: string }[];
};

export const MARATHON_KM = RACE_DISTANCES_KM.marathon; // 42.195
export const MARATHON_MILES = MARATHON_KM / KM_PER_MILE; // 26.218757...

export function formatExactPace(secPerUnit: number): string {
  const safe = Math.max(0, secPerUnit);
  const mins = Math.floor(safe / 60);
  const secs = safe - mins * 60;
  const formattedSecs = secs.toFixed(1).padStart(4, "0");
  if (formattedSecs === "60.0") {
    return `${mins + 1}:00.0`;
  }
  return `${mins}:${formattedSecs}`;
}

export function getMarathonTargetMetrics(targetSeconds: number) {
  const secPerKm = targetSeconds / MARATHON_KM;
  const secPerMile = targetSeconds / MARATHON_MILES;
  const speedKph = 3600 / secPerKm;
  const speedMph = 3600 / secPerMile;
  return {
    targetSeconds,
    finishClock: formatClock(targetSeconds),
    secPerKm,
    secPerMile,
    exactPacePerKm: formatExactPace(secPerKm),
    exactPacePerMile: formatExactPace(secPerMile),
    roundedPacePerKm: formatPaceClock(secPerKm),
    roundedPacePerMile: formatPaceClock(secPerMile),
    speedKph: speedKph.toFixed(2),
    speedMph: speedMph.toFixed(2),
    halfwayClock: formatClock(targetSeconds / 2),
    checkpoints: [
      { label: "5K", elapsed: formatClock(secPerKm * 5) },
      { label: "10K", elapsed: formatClock(secPerKm * 10) },
      { label: "Half (21.1K)", elapsed: formatClock(targetSeconds / 2) },
      { label: "30K", elapsed: formatClock(secPerKm * 30) },
      { label: "40K", elapsed: formatClock(secPerKm * 40) },
      { label: "Finish", elapsed: formatClock(targetSeconds) },
    ],
  };
}

export type MarathonTargetSplitRow = DisplaySplitRow & {
  checkpointTag?: string;
};

/**
 * Build exact per-mile (1–26 + 26.22) or per-km (1–42 + 42.20) marathon splits
 * without intermediate rounding drift.
 */
export function buildMarathonTargetSplits(
  config: MarathonTargetConfig,
  unit: DistanceUnit,
  strategy: MarathonPacingStrategy,
): MarathonTargetSplitRow[] {
  const totalSeconds =
    strategy === "buffer"
      ? config.bufferSeconds
      : strategy === "negative"
        ? (config.negativeTargetSeconds ?? config.targetSeconds)
        : config.targetSeconds;
  const halfKm = MARATHON_KM / 2;
  const firstHalfSec =
    strategy === "negative" ? config.negativeFirstHalfSec : totalSeconds / 2;
  const secondHalfSec = totalSeconds - firstHalfSec;
  const firstHalfPaceKm = firstHalfSec / halfKm;
  const secondHalfPaceKm = secondHalfSec / halfKm;

  const elapsedAtKm = (km: number): number => {
    if (km <= halfKm) return km * firstHalfPaceKm;
    return firstHalfSec + (km - halfKm) * secondHalfPaceKm;
  };

  const stepKm = unit === "mi" ? KM_PER_MILE : 1;
  const fullSteps = Math.floor(MARATHON_KM / stepKm);
  const rawRows: SplitRow[] = [];
  let prevElapsed = 0;

  for (let i = 1; i <= fullSteps; i++) {
    const distanceKm = i * stepKm;
    const elapsedSec = elapsedAtKm(distanceKm);
    rawRows.push({
      label: unit === "mi" ? `Mile ${i}` : `${i} km`,
      distanceKm,
      elapsedSec,
      splitSec: elapsedSec - prevElapsed,
      isFinish: false,
    });
    prevElapsed = elapsedSec;
  }

  rawRows.push({
    label: unit === "mi" ? "26.22 mi (Finish)" : "42.20 km (Finish)",
    distanceKm: MARATHON_KM,
    elapsedSec: totalSeconds,
    splitSec: totalSeconds - prevElapsed,
    isFinish: true,
  });

  const formatted = formatSplitTable(rawRows);
  return formatted.map((row, idx) => {
    let checkpointTag: string | undefined;
    if (row.isFinish) {
      checkpointTag = "Finish";
    } else if (unit === "km") {
      const km = idx + 1;
      if (km === 5) checkpointTag = "5K";
      else if (km === 10) checkpointTag = "10K";
      else if (km === 21) checkpointTag = "Halfway (~21.1K)";
      else if (km === 30) checkpointTag = "30K";
      else if (km === 40) checkpointTag = "40K";
    } else {
      const mi = idx + 1;
      if (mi === 5) checkpointTag = "5 mi";
      else if (mi === 10) checkpointTag = "10 mi";
      else if (mi === 13) checkpointTag = "Halfway (~13.1 mi)";
      else if (mi === 20) checkpointTag = "20 mi";
    }
    return {
      ...row,
      checkpointTag,
    };
  });
}

export const MARATHON_TARGET_CONFIGS: Record<
  MarathonTargetSlug,
  MarathonTargetConfig
> = {
  "3-00": {
    slug: "3-00",
    shortLabel: "Sub-3 Marathon",
    breadcrumbLabel: "Sub-3 (3:00)",
    targetSeconds: 10799, // 2:59:59
    bufferSeconds: 10770, // 2:59:30
    negativeFirstHalfSec: 5430, // 1:30:30 -> second half 1:29:29
    vdotApprox: "~53.5",
    roundingNoteTitle: "Watch out for the 2-second rounding trap",
    roundingNoteBody:
      "A 2:59:59 marathon requires 4:15.9/km (6:51.9/mile). If you run exactly 4:16/km or 6:52/mile for the whole race, you finish in 3:00:02—missing sub-3 by 2 seconds. Most runners pace for 2:59:30 (4:15.2/km or 6:50.8/mile) to absorb GPS drift and course tangents.",
    quickChartPng: "/images/charts/sub-3-marathon-pace-chart-quick.png",
    ogImage: "/og/sub-3-marathon-pace-chart.png",
    metadata: {
      title: "Sub-3 Hour Marathon Pace Chart — 6:52/mi & 4:16/km Splits",
      description:
        "To run a sub-3 hour marathon (2:59:59), average 6:51.9/mile or 4:15.9/km. Get full mile & km splits, negative split strategy, VDOT paces, and printable band.",
      keywords: [
        "sub 3 hour marathon pace",
        "sub 3 marathon pace",
        "3 hour marathon pace",
        "3:00 marathon pace",
        "sub 3 hour marathon training plan",
      ],
    },
    h1: "Sub-3 Hour Marathon Pace Chart (2:59:59)",
    subtitle:
      "Exact mile and kilometer splits for breaking 3 hours in the marathon, including even vs. negative split pacing, a 2:59:30 GPS buffer preset, VDOT training paces, and a printable wristband.",
    benchmarks: [
      {
        distance: "5K",
        targetRange: "18:30 – 18:50",
        note: "Speed reserve benchmark (~3:44/km or 6:00/mi)",
      },
      {
        distance: "10K",
        targetRange: "38:20 – 39:00",
        note: "Aerobic threshold indicator (~3:52/km or 6:13/mi)",
      },
      {
        distance: "Half Marathon",
        targetRange: "1:24:00 – 1:25:30",
        note: "Strongest predictor with solid marathon volume",
      },
    ],
    trainingPaces: [
      {
        zone: "Easy / Recovery",
        pacePerMile: "7:50 – 8:25 /mi",
        pacePerKm: "4:52 – 5:14 /km",
        purpose: "Aerobic base, capillary growth, recovery between sessions",
      },
      {
        zone: "Marathon Pace (MP)",
        pacePerMile: "6:51 – 6:52 /mi",
        pacePerKm: "4:15 – 4:16 /km",
        purpose: "Race-specific economy and fueling practice",
      },
      {
        zone: "Lactate Threshold (T)",
        pacePerMile: "6:25 – 6:30 /mi",
        pacePerKm: "3:59 – 4:02 /km",
        purpose: "Cruise intervals and 20–40 min tempo blocks",
      },
      {
        zone: "VO2max Intervals (I)",
        pacePerMile: "5:55 – 6:02 /mi",
        pacePerKm: "3:41 – 3:45 /km",
        purpose: "800m–1200m repeats to lift aerobic ceiling",
      },
    ],
    tips: [
      {
        title: "Hold back in the opening 5K",
        body: "Start no faster than 4:17–4:18/km (6:54–6:55/mi) for the first 3 miles. Banking 30 seconds early almost always costs 2–3 minutes after 32K.",
      },
      {
        title: "Fuel early at 60–90 g carbs per hour",
        body: "Take your first gel by 25–30 minutes and stay on a fixed schedule before glycogen runs low. Practice both your pre-race breakfast and race-day gels during long runs.",
        link: {
          label: "See our pre-run fueling & carb guide",
          href: "/blog/what-to-eat-before-running",
        },
      },
      {
        title: "Pacing buffer for GPS drift",
        body: "Course tangents and tall-building GPS drift typically add 200–400 meters to your watch total. Use the 2:59:30 buffer toggle above and cross-check manual lap splits against official mile/km markers.",
      },
    ],
    faqs: [
      {
        question: "What pace is a sub-3 hour marathon?",
        answer:
          "To finish in 2:59:59, you must average 6:51.9 per mile or 4:15.9 per kilometer (8.74 mph / 14.07 km/h). Running an exact 6:52/mi or 4:16/km finishes in 3:00:02, so target 6:51/mi or 4:15/km.",
      },
      {
        question: "What half marathon time do I need for a sub-3 marathon?",
        answer:
          "Most runners who break 3 hours run a 1:24:00 to 1:25:30 half marathon alongside consistent weekly mileage (typically 55–75 miles / 90–120 km per week at peak).",
        link: {
          label: "Check your prediction in the Race Time Predictor",
          href: "/race-time-predictor",
        },
      },
      {
        question: "What VDOT is a 3-hour marathon?",
        answer:
          "A 2:59:59 marathon corresponds to roughly VDOT 53.5 on the Jack Daniels scale, which sets threshold pace around 4:00/km (6:26/mi) and easy runs around 4:52–5:14/km.",
        link: {
          label: "Calculate exact VDOT training paces",
          href: "/vdot-calculator",
        },
      },
      {
        question: "Should I run an even split or negative split for sub-3?",
        answer:
          "A slight negative split (for example, 1:30:30 first half and 1:29:29 second half) or dead-even 1:30:00 / 1:29:59 minimizes early glycogen depletion and gives you the highest odds of holding pace from 32K to the finish.",
      },
      {
        question: "How long does it take to train for a sub-3 marathon?",
        answer:
          "A dedicated marathon block typically runs 16 to 18 weeks once you already have a consistent aerobic base and can comfortably handle 45+ miles (70+ km) per week.",
        link: {
          label: "Build a structured marathon training plan",
          href: "/marathon-training-plan",
        },
      },
    ],
    siblingTargets: [{ slug: "3-30", label: "3:30 Marathon Pace Chart →" }],
  },
  "3-30": {
    slug: "3-30",
    shortLabel: "3:30 Marathon",
    breadcrumbLabel: "3:30 Marathon",
    targetSeconds: 12600, // 3:30:00
    bufferSeconds: 12570, // 3:29:30
    negativeFirstHalfSec: 6345, // 1:45:45 -> second half 1:44:15
    vdotApprox: "~44.7",
    roundingNoteTitle: "Why 8:00/mile and 4:58/km are ideal mental anchors",
    roundingNoteBody:
      "A 3:30:00 marathon averages 8:00.6/mile (4:58.6/km). Holding a clean 8:00/mile brings you home in 3:29:45 (15-second cushion), and holding 4:58/km finishes in 3:29:34 (26-second cushion for GPS drift and aid stations).",
    quickChartPng: "/images/charts/3-30-marathon-pace-chart-quick.png",
    ogImage: "/og/3-30-marathon-pace-chart.png",
    metadata: {
      title: "3:30 Marathon Pace Chart — 8:01/mi & 4:59/km Splits & Band",
      description:
        "A 3:30 marathon requires an 8:00.6/mile or 4:58.6/km pace. View full mile & km splits, even vs. negative split chart, VDOT training paces & printable band.",
      keywords: [
        "3:30 marathon pace",
        "3 30 marathon pace",
        "pace for 3 30 marathon",
        "what pace is a 3:30 marathon",
        "sub 3:30 marathon pace",
      ],
    },
    h1: "3:30 Marathon Pace Chart (3 Hours 30 Minutes)",
    subtitle:
      "Exact mile and kilometer splits for a 3:30:00 marathon, including even vs. negative split pacing, a 3:29:30 buffer preset, VDOT ~44.7 training paces, and a printable race wristband.",
    benchmarks: [
      {
        distance: "5K",
        targetRange: "21:45 – 22:15",
        note: "Speed reserve indicator (~4:23/km or 7:03/mi)",
      },
      {
        distance: "10K",
        targetRange: "45:00 – 46:00",
        note: "Threshold fitness benchmark (~4:33/km or 7:19/mi)",
      },
      {
        distance: "Half Marathon",
        targetRange: "1:38:00 – 1:40:00",
        note: "Ideal tune-up range 4–6 weeks before race day",
      },
    ],
    trainingPaces: [
      {
        zone: "Easy / Recovery",
        pacePerMile: "9:05 – 9:45 /mi",
        pacePerKm: "5:39 – 6:04 /km",
        purpose: "Build aerobic durability without accumulating excess fatigue",
      },
      {
        zone: "Marathon Pace (MP)",
        pacePerMile: "8:00 – 8:01 /mi",
        pacePerKm: "4:58 – 4:59 /km",
        purpose: "Dial in rhythm and race-day fueling tolerance",
      },
      {
        zone: "Lactate Threshold (T)",
        pacePerMile: "7:28 – 7:35 /mi",
        pacePerKm: "4:38 – 4:43 /km",
        purpose: "Tempo runs and cruise intervals to raise sustainable pace",
      },
      {
        zone: "VO2max Intervals (I)",
        pacePerMile: "6:54 – 7:02 /mi",
        pacePerKm: "4:17 – 4:22 /km",
        purpose: "3–5 minute repeats to improve running economy",
      },
    ],
    tips: [
      {
        title: "Lock onto 8:00/mile or 4:58/km after mile 2",
        body: "Use the first 2 miles (3 km) to settle in at 8:05–8:10/mi (5:02–5:05/km) while the pack thins out, then cruise smoothly on 8:00/mi or 4:58/km.",
      },
      {
        title: "Checkpoints to memorize on race day",
        body: "Even-split checkpoints are 5K in 24:53, 10K in 49:46, Halfway in 1:45:00, 30K in 2:29:18, and 40K in 3:19:05. Print the wristband above so you never do mental math at mile 22.",
      },
      {
        title: "Fuel steadily before the 30K wall",
        body: "Aim for 60 g of carbohydrates per hour starting around 30 minutes in, paired with water at aid stations. Pair your pacing with a tested pre-race meal.",
        link: {
          label: "Read the pre-run carb & timing guide",
          href: "/blog/what-to-eat-before-running",
        },
      },
    ],
    faqs: [
      {
        question: "What pace is a 3:30 marathon?",
        answer:
          "A 3:30:00 marathon requires an average pace of 8:00.6 per mile or 4:58.6 per kilometer (7.49 mph / 12.06 km/h). Holding an even 8:00/mile finishes in 3:29:45, giving you a 15-second cushion.",
      },
      {
        question: "What are the halfway and 30K splits for a 3:30 marathon?",
        answer:
          "On even splits, pass 5K in 24:53, 10K in 49:46, halfway (21.1K / 13.1 mi) in 1:45:00, 30K in 2:29:18, and 40K in 3:19:05.",
      },
      {
        question: "What half marathon time do I need to run a 3:30 marathon?",
        answer:
          "Most runners targeting 3:30 run a half marathon between 1:38:00 and 1:40:00 during their build, backed by long runs up to 18–20 miles (29–32 km).",
        link: {
          label: "Estimate your marathon time from a recent race",
          href: "/race-time-predictor",
        },
      },
      {
        question: "What VDOT corresponds to a 3:30 marathon?",
        answer:
          "A 3:30:00 marathon is roughly VDOT 44.7, which sets easy pace around 9:05–9:45/mi (5:39–6:04/km) and lactate threshold around 7:30/mi (4:40/km).",
        link: {
          label: "Open the VDOT Training Pace Calculator",
          href: "/vdot-calculator",
        },
      },
      {
        question: "Is 3:30 a Boston Marathon qualifying (BQ) time?",
        answer:
          "Yes for several women's and masters age groups (check the latest BAA cutoff buffer for your exact age division). Using the 3:29:30 buffer preset helps protect against course tangents and gun-to-chip delays.",
        link: {
          label: "Explore our Marathon Training Plan",
          href: "/marathon-training-plan",
        },
      },
    ],
    siblingTargets: [
      { slug: "3-00", label: "← Sub-3 Marathon Pace Chart" },
      { slug: "4-00", label: "4-Hour Marathon Pace Chart →" },
    ],
  },
  "4-00": {
    slug: "4-00",
    shortLabel: "4-Hour Marathon",
    breadcrumbLabel: "4:00 Marathon",
    targetSeconds: 14400, // 4:00:00
    bufferSeconds: 14346, // 3:59:06 (5:40/km safe buffer)
    negativeFirstHalfSec: 7260, // 2:01:00 -> second half 1:58:59
    negativeTargetSeconds: 14399, // 3:59:59 sub-4 finish
    vdotApprox: "~38.0",
    roundingNoteTitle: "Target 5:40/km or 9:08/mile for a safe Sub-4 cushion",
    roundingNoteBody:
      "A 4:00:00 marathon averages 9:09.2/mile (5:41.3/km), leaving zero margin for GPS drift, crowded start corrals, or aid stations if you want an official sub-4 (3:59:59). Holding 5:40/km finishes in 3:59:06 (54-second cushion), and holding 9:08/mile brings you home in 3:59:27 (33-second cushion).",
    quickChartPng: "/images/charts/4-hour-marathon-pace-chart-quick.png",
    ogImage: "/og/4-hour-marathon-pace-chart.png",
    metadata: {
      title: "4-Hour Marathon Pace Chart — 9:09/mi & 5:41/km Splits & Band",
      description:
        "To run a sub-4 hour marathon (3:59:59), average 9:09/mile or 5:41/km. Get full mile & km splits, negative split plan, VDOT training paces & printable band.",
      keywords: [
        "4 hour marathon pace",
        "pace for 4 hour marathon",
        "sub 4 hour marathon pace",
        "what pace is a 4 hour marathon",
        "4 hour marathon pace per mile",
        "sub 4 hour marathon pace chart",
      ],
    },
    h1: "4-Hour Marathon Pace Chart (Sub-4 Splits)",
    subtitle:
      "Exact mile and kilometer splits for a 4-hour and sub-4 marathon (3:59:59), including even pacing (9:09/mi · 5:41/km), a 2:01:00 / 1:58:59 negative split plan, a 5:40/km GPS buffer, VDOT ~38.0 training paces, and a printable race wristband.",
    benchmarks: [
      {
        distance: "5K",
        targetRange: "25:00 – 25:30",
        note: "Speed reserve benchmark (~5:03/km or 8:08/mi)",
      },
      {
        distance: "10K",
        targetRange: "52:00 – 53:00",
        note: "Aerobic threshold indicator (~5:15/km or 8:27/mi)",
      },
      {
        distance: "Half Marathon",
        targetRange: "1:52:00 – 1:55:00",
        note: "Strongest sub-4 predictor alongside steady long runs",
      },
    ],
    trainingPaces: [
      {
        zone: "Easy / Recovery",
        pacePerMile: "10:15 – 11:00 /mi",
        pacePerKm: "6:22 – 6:50 /km",
        purpose: "Build aerobic durability and recover between key workouts",
      },
      {
        zone: "Marathon Pace (MP)",
        pacePerMile: "9:08 – 9:09 /mi",
        pacePerKm: "5:40 – 5:41 /km",
        purpose: "Lock in sub-4 rhythm and rehearse race-day fueling",
      },
      {
        zone: "Lactate Threshold (T)",
        pacePerMile: "8:33 – 8:45 /mi",
        pacePerKm: "5:19 – 5:26 /km",
        purpose: "20–30 minute tempo blocks and cruise intervals",
      },
      {
        zone: "VO2max Intervals (I)",
        pacePerMile: "7:43 – 8:00 /mi",
        pacePerKm: "4:48 – 4:58 /km",
        purpose: "800m–1000m repeats to lift aerobic ceiling and economy",
      },
    ],
    tips: [
      {
        title: "Stay patient through the opening 10K",
        body: "Aim for 9:14–9:16/mi (5:44–5:46/km) for the first 3 miles while crowds thin out. Passing halfway at 2:01:00 sets up a controlled 1:58:59 negative split without blowing up at mile 20.",
      },
      {
        title: "Memorize the key even-split checkpoints",
        body: "Even 4:00:00 splits pass 5K in 28:26, 10K in 56:53, Halfway (21.1K) in 2:00:00, 30K in 2:50:38, and 40K in 3:47:31. Use the printable Sub-4 pace band above so you do not have to calculate splits late in the race.",
      },
      {
        title: "Fuel early to beat the 30K wall",
        body: "Start taking carbohydrates around 30 minutes in and target 60 g/hour with water at aid stations. Pair your race-day gels with a tested high-carb pre-race breakfast.",
        link: {
          label: "Read our pre-run fueling & carb guide",
          href: "/blog/what-to-eat-before-running",
        },
      },
    ],
    faqs: [
      {
        question: "What pace is a 4 hour marathon?",
        answer:
          "A 4:00:00 marathon requires an average pace of 9:09.2 per mile or 5:41.3 per kilometer (6.55 mph / 10.55 km/h). On even splits, you cross 5K in 28:26, 10K in 56:53, halfway in 2:00:00, 30K in 2:50:38, and 40K in 3:47:31.",
      },
      {
        question: "What pace is a sub-4 hour marathon?",
        answer:
          "To break 4 hours (3:59:59 or faster), average under 9:09/mile or 5:41/km. Running 9:08/mile finishes in 3:59:27 (33-second cushion), while holding 5:40/km finishes in 3:59:06 (54-second cushion for GPS drift and water stops).",
      },
      {
        question: "Should I run even splits or a negative split for sub-4?",
        answer:
          "A modest negative split—such as 2:01:00 for the first half and 1:58:59 for the second half—conserves glycogen in the first 13.1 miles and leaves room to accelerate gently once the course opens up after 30K.",
      },
      {
        question: "What half marathon time and VDOT do I need for a 4-hour marathon?",
        answer:
          "Most sub-4 finishers run a 1:52:00 to 1:55:00 half marathon, a 52:00 to 53:00 10K, or a 25:00 to 25:30 5K (roughly VDOT 38.0), backed by consistent weekly mileage and long runs up to 18–20 miles.",
        link: {
          label: "Calculate exact VDOT ~38.0 training paces",
          href: "/vdot-calculator",
        },
      },
      {
        question: "How long does it take to train for a sub-4 marathon?",
        answer:
          "Plan for a 16- to 18-week structured marathon build once you can comfortably run 20–25 miles (32–40 km) per week, peaking around 35–45 miles (55–72 km) per week with a 2–3 week taper.",
        link: {
          label: "Follow our structured Marathon Training Plan",
          href: "/marathon-training-plan",
        },
      },
    ],
    siblingTargets: [{ slug: "3-30", label: "← 3:30 Marathon Pace Chart" }],
  },
};

export const MARATHON_TARGET_SLUGS = Object.keys(
  MARATHON_TARGET_CONFIGS,
) as MarathonTargetSlug[];

export function isMarathonTargetSlug(
  value: string,
): value is MarathonTargetSlug {
  return Object.hasOwn(MARATHON_TARGET_CONFIGS, value);
}

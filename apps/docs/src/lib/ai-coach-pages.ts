export const aiCoachSlugs = ["running-coach", "cycling-coach"] as const;

export type AiCoachSlug = (typeof aiCoachSlugs)[number];

export function isAiCoachSlug(value: string): value is AiCoachSlug {
  return (aiCoachSlugs as readonly string[]).includes(value);
}

export type AiCoachPlatformId =
  | "garmin"
  | "wahoo"
  | "intervals"
  | "strava"
  | "appleHealth"
  | "coros"
  | "suunto"
  | "polar";

export const AI_COACH_SPORT_PLATFORMS: Record<
  AiCoachSlug,
  ReadonlyArray<{ id: AiCoachPlatformId; name: string }>
> = {
  "running-coach": [
    { id: "garmin", name: "Garmin" },
    { id: "strava", name: "Strava" },
    { id: "appleHealth", name: "Apple Health" },
    { id: "coros", name: "COROS" },
    { id: "intervals", name: "Intervals.icu" },
    { id: "suunto", name: "Suunto" },
    { id: "polar", name: "Polar" },
  ],
  "cycling-coach": [
    { id: "garmin", name: "Garmin" },
    { id: "wahoo", name: "Wahoo" },
    { id: "intervals", name: "Intervals.icu" },
    { id: "strava", name: "Strava" },
    { id: "appleHealth", name: "Apple Health" },
    { id: "coros", name: "COROS" },
    { id: "suunto", name: "Suunto" },
    { id: "polar", name: "Polar" },
  ],
};

export function resolveCoachScreenshotLocale(
  lang: string,
): "en" | "zh" | "zh-hant" | "ja" {
  if (lang === "zh" || lang === "zh-hant" || lang === "ja") {
    return lang;
  }
  return "en";
}

export type AiCoachMetricChip = {
  label: string;
  value: string;
};

export type AiCoachBentoItem = {
  title: string;
  body: string;
};

export type AiCoachCrossLink = {
  label: string;
  href: string;
};

export type AiCoachPage = {
  slug: AiCoachSlug;
  sport: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string[];
  title: string;
  subtitle: string;
  primaryCta: string;
  parentLinkLabel: string;
  heroCard: {
    telemetry: [
      AiCoachMetricChip,
      AiCoachMetricChip,
      AiCoachMetricChip,
      AiCoachMetricChip,
    ];
    athletePrompt: string;
    coachReply: string;
    workout: {
      endurance: string;
      intervals: string;
      longRun?: string;
    };
    previewSummary: string;
    confirmedSummary: string;
    skippedSummary: string;
  };
  bentoTitle: string;
  bentoSubtitle: string;
  bentoItems: [AiCoachBentoItem, AiCoachBentoItem, AiCoachBentoItem];
  showcaseTitle: string;
  showcaseSubtitle: string;
  showcaseCoachAlt: string;
  showcaseCalendarAlt: string;
  platformsEyebrow: string;
  platformsNote: string;
  mcpLine: string;
  mcpLinkLabel: string;
  relatedLinks: AiCoachCrossLink[];
  faqTitle: string;
  faq: [
    [string, string],
    [string, string],
    [string, string],
    [string, string],
    [string, string],
  ];
  closingTitle: string;
  closingSubtitle: string;
};

export type AiCoachPageLabels = {
  home: string;
  aiCoach: string;
  breadcrumbAria: string;
  athleteLabel: string;
  coachLabel: string;
  previewPrefix: string;
  syncedPrefix: string;
  skippedPrefix: string;
  skipButton: string;
  confirmButton: string;
  resetButton: string;
  showcaseTabAria: string;
  showcaseCoachTab: string;
  showcaseCalendarTab: string;
};

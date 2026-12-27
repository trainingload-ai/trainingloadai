export type DocsDiagramAssetPair = {
  light: string;
  dark: string;
};

export type DocsDiagramEntry = {
  id: string;
  width: number;
  height: number;
  assets: {
    en: DocsDiagramAssetPair;
    zh: DocsDiagramAssetPair;
  };
};

export const DOCS_DIAGRAMS = {
  "workout-sync-7day-rolling-window": {
    id: "workout-sync-7day-rolling-window",
    width: 2400,
    height: 1200,
    assets: {
      en: {
        light: "/docs/diagrams/en/workout-sync-7day-rolling-window.webp",
        dark: "/docs/diagrams/en/workout-sync-7day-rolling-window-dark.webp",
      },
      zh: {
        light: "/docs/diagrams/zh/workout-sync-7day-rolling-window.webp",
        dark: "/docs/diagrams/zh/workout-sync-7day-rolling-window-dark.webp",
      },
    },
  },
  "calendar-sync-status-legend": {
    id: "calendar-sync-status-legend",
    width: 2400,
    height: 1368,
    assets: {
      en: {
        light: "/docs/diagrams/en/calendar-sync-status-legend.webp",
        dark: "/docs/diagrams/en/calendar-sync-status-legend-dark.webp",
      },
      zh: {
        light: "/docs/diagrams/zh/calendar-sync-status-legend.webp",
        dark: "/docs/diagrams/zh/calendar-sync-status-legend-dark.webp",
      },
    },
  },
  "garmin-where-to-find-workouts": {
    id: "garmin-where-to-find-workouts",
    width: 2400,
    height: 1220,
    assets: {
      en: {
        light: "/docs/diagrams/en/garmin-where-to-find-workouts.webp",
        dark: "/docs/diagrams/en/garmin-where-to-find-workouts-dark.webp",
      },
      zh: {
        light: "/docs/diagrams/zh/garmin-where-to-find-workouts.webp",
        dark: "/docs/diagrams/zh/garmin-where-to-find-workouts-dark.webp",
      },
    },
  },
  "workout-sync-lifecycle-flow": {
    id: "workout-sync-lifecycle-flow",
    width: 2400,
    height: 1044,
    assets: {
      en: {
        light: "/docs/diagrams/en/workout-sync-lifecycle-flow.webp",
        dark: "/docs/diagrams/en/workout-sync-lifecycle-flow-dark.webp",
      },
      zh: {
        light: "/docs/diagrams/zh/workout-sync-lifecycle-flow.webp",
        dark: "/docs/diagrams/zh/workout-sync-lifecycle-flow-dark.webp",
      },
    },
  },
} as const satisfies Record<string, DocsDiagramEntry>;

export type DocsDiagramId = keyof typeof DOCS_DIAGRAMS;

export type ResolvedDocsDiagram = {
  id: DocsDiagramId;
  width: number;
  height: number;
  lightSrc: string;
  darkSrc: string;
};

export function resolveDocsDiagram({
  id,
  locale,
}: {
  id: string;
  locale: string;
}): ResolvedDocsDiagram | undefined {
  const entry = (DOCS_DIAGRAMS as Record<string, DocsDiagramEntry>)[id];
  if (!entry) return undefined;
  const variant = locale === "zh" ? entry.assets.zh : entry.assets.en;
  return {
    id: entry.id as DocsDiagramId,
    width: entry.width,
    height: entry.height,
    lightSrc: variant.light,
    darkSrc: variant.dark,
  };
}

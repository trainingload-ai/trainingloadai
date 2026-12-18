export const FEATURES_ANCHORS = [
  { id: "planning-push", number: "01" },
  { id: "load-recovery", number: "02" },
  { id: "ai-mcp", number: "03" },
  { id: "analytics-ecosystem", number: "04" },
] as const;

export type FeaturesAnchorId = (typeof FEATURES_ANCHORS)[number]["id"];

export const FEATURES_AUTO_PUSH_PLATFORMS = [
  { id: "garmin", name: "Garmin" },
  { id: "intervals", name: "Intervals.icu" },
  { id: "wahoo", name: "Wahoo" },
  { id: "coros", name: "COROS" },
  { id: "suunto", name: "Suunto" },
] as const;

export type FeaturesAutoPushPlatformId =
  (typeof FEATURES_AUTO_PUSH_PLATFORMS)[number]["id"];

export const FEATURES_IMPORT_SOURCES = [
  { id: "strava", name: "Strava" },
  { id: "appleHealth", name: "Apple Health" },
  { id: "files", name: ".FIT / .GPX / .TCX" },
] as const;

export type FeaturesImportSourceId =
  (typeof FEATURES_IMPORT_SOURCES)[number]["id"];

export type FeaturesPlatformIconId =
  | FeaturesAutoPushPlatformId
  | FeaturesImportSourceId;

export const FEATURES_MCP_CLIENTS = [
  { id: "gemini", name: "Gemini" },
  { id: "grok", name: "Grok" },
  { id: "codex", name: "Codex" },
  { id: "dsh", name: "DSH" },
  { id: "workbuddy", name: "WorkBuddy" },
  { id: "claude", name: "Claude" },
  { id: "chatgpt", name: "ChatGPT" },
  { id: "cursor", name: "Cursor" },
  { id: "vscode", name: "VS Code" },
  { id: "opencode", name: "OpenCode" },
] as const;

export type FeaturesMcpClientId = (typeof FEATURES_MCP_CLIENTS)[number]["id"];

export const FEATURES_MCP_FACTS = {
  toolsCount: 23,
  resourcesCount: 6,
  promptsCount: 5,
  oauthScopesCount: 11,
  serverName: "trainingloadai",
  endpointUrl: "https://api.trainingload.ai/mcp",
  setupGuideUrl: "https://api.trainingload.ai/mcp/setup.md",
  writeTools: [
    "apply_calendar_change",
    "apply_memory_change",
    "apply_delivery",
  ],
} as const;

export const FEATURES_DEEP_ANALYTICS_PAGES = [
  { id: "pmc", href: "/features/pmc-fitness-chart", tag: "PMC" },
  { id: "ctlAtlTsb", href: "/features/fitness-fatigue-form", tag: "CTL / ATL / TSB" },
  { id: "thresholds", href: "/features/cp-ftp-lthr-estimator", tag: "CP / FTP / LTHR" },
  { id: "zones", href: "/features/custom-zones", tag: "HR / Pace / Power" },
  { id: "powerCurve", href: "/features/power-curve", tag: "MMP" },
  { id: "powerRankings", href: "/features/power-rankings", tag: "W/kg" },
  { id: "vo2max", href: "/features/effective-vo2max-trend", tag: "VO2max" },
  { id: "bestEfforts", href: "/features/best-efforts", tag: "PRs" },
] as const;

export type FeaturesDeepAnalyticsId =
  (typeof FEATURES_DEEP_ANALYTICS_PAGES)[number]["id"];

export const FEATURES_AI_COACH_PILLAR_IDS = [
  "dailyGuidance",
  "workoutReview",
  "confirmableEdits",
  "controllableMemory",
] as const;

export type FeaturesAiCoachPillarId =
  (typeof FEATURES_AI_COACH_PILLAR_IDS)[number];

export const FEATURES_SPOTLIGHT_TOOLS = [
  { id: "fitViewer", href: "/fit-file-viewer" },
  { id: "tcxToFit", href: "/tcx-to-fit" },
  { id: "gpxToFit", href: "/gpx-to-fit" },
  { id: "runningPace", href: "/running-pace-calculator" },
  { id: "racePredictor", href: "/race-time-predictor" },
  { id: "lactateThreshold", href: "/lactate-threshold-calculator" },
] as const;

export type FeaturesSpotlightToolId =
  (typeof FEATURES_SPOTLIGHT_TOOLS)[number]["id"];

export const FEATURES_PLATFORM_SURFACE_IDS = [
  "web",
  "mobileWeb",
  "iphone",
  "macosSelfHost",
] as const;

export type FeaturesPlatformSurfaceId =
  (typeof FEATURES_PLATFORM_SURFACE_IDS)[number];

export const FEATURES_SCREENSHOT_CAPTURES = {
  aiCoach: "coach-pending-changes-grouped",
  closingShowcase: "getting-started-web-home",
} as const;

export const FEATURES_FACTUAL_COUNTS = {
  freeToolsLabel: "57+",
  officialPlansCount: 12,
  autoPushPlatformsCount: 5,
  autoPushHorizonDays: 7,
  mcpClientsCount: 10,
} as const;

export function featuresAppSignupHref(lang: string) {
  return `https://app.trainingload.ai/${lang}`;
}

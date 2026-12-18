import type {
  EnduranceAiClientIconId,
  EndurancePlatformIconId,
} from "@/components/endurance-hub/EnduranceHubBrandIcons";

export const AI_COACH_AUTO_PUSH_PLATFORMS: ReadonlyArray<{
  id: Exclude<EndurancePlatformIconId, "strava" | "appleHealth" | "files">;
  name: string;
}> = [
  { id: "garmin", name: "Garmin" },
  { id: "intervals", name: "Intervals.icu" },
  { id: "wahoo", name: "Wahoo" },
  { id: "coros", name: "COROS" },
  { id: "suunto", name: "Suunto" },
];

export const AI_COACH_IMPORT_SOURCES: ReadonlyArray<{
  id: "strava" | "appleHealth" | "files";
  name: string;
}> = [
  { id: "strava", name: "Strava" },
  { id: "appleHealth", name: "Apple Health" },
  { id: "files", name: ".FIT / .GPX / .TCX" },
];

export const AI_COACH_MCP_CLIENTS: ReadonlyArray<{
  id: EnduranceAiClientIconId;
  name: string;
}> = [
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
];

export const AI_COACH_MCP_FACTS = {
  serverId: "trainingloadai",
  endpoint: "https://api.trainingload.ai/mcp",
  setupGuide: "https://api.trainingload.ai/mcp/setup.md",
  tools: 23,
  resources: 6,
  prompts: 5,
  scopes: 11,
} as const;

export const AI_COACH_ANCHORS = [
  { id: "how-it-works", key: "howItWorks" },
  { id: "scenarios", key: "scenarios" },
  { id: "memory-mcp", key: "memoryMcp" },
  { id: "faq", key: "faq" },
] as const;

export type AiCoachAnchorKey = (typeof AI_COACH_ANCHORS)[number]["key"];

export type AiCoachScenarioItem = {
  id: "running" | "cycling" | "triathlon";
  sport: string;
  title: string;
  summary: string;
  statusTags?: string[];
  steps: Array<{
    stage: string;
    detail: string;
  }>;
  specialistHref?: "/ai-coach/running-coach" | "/ai-coach/cycling-coach";
  specialistCta?: string;
};

export type AiCoachHubCollectionCopy = {
  metaTitle: string;
  metaDescription: string;
  keywords: string[];
  breadcrumbAria: string;
  title: string;
  subtitle: string;
  primary: string;
  secondary: string;
  heroScreenshotAlt: string;
  anchorsAria: string;
  anchors: Record<AiCoachAnchorKey, string>;
  loop: {
    eyebrow: string;
    title: string;
    subtitle: string;
    autoPushLabel: string;
    importLabel: string;
    freeReviewCta: string;
    confirmPreviewTitle: string;
    confirmPreviewSummary: string;
    confirmPreviewConfirm: string;
    confirmPreviewDiscard: string;
    steps: Array<{
      index: string;
      title: string;
      body: string;
      highlights: string[];
    }>;
  };
  scenarios: {
    eyebrow: string;
    title: string;
    subtitle: string;
    lifeTagsLabel: string;
    lifeTags: string[];
    specialistsLabel: string;
    runningCta: string;
    cyclingCta: string;
    items: AiCoachScenarioItem[];
  };
  memoryMcp: {
    eyebrow: string;
    title: string;
    subtitle: string;
    memory: {
      eyebrow: string;
      title: string;
      body: string;
      controls: Array<{ title: string; detail: string }>;
    };
    mcp: {
      eyebrow: string;
      title: string;
      body: string;
      stats: {
        tools: string;
        resources: string;
        prompts: string;
        scopes: string;
      };
      serverLabel: string;
      endpointLabel: string;
      setupLabel: string;
      writeSafetyNote: string;
      clientsLabel: string;
      cta: string;
    };
  };
  faqEyebrow: string;
  faqTitle: string;
  faqSubtitle: string;
  faq: Array<[string, string]>;
  relatedLinks: {
    trainingLoad: string;
    features: string;
    pricing: string;
  };
  closing: {
    eyebrow: string;
    title: string;
    subtitle: string;
    primary: string;
    secondary: string;
    screenshotAlt: string;
  };
};

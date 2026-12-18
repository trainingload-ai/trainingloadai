import {
  AI_COACH_AUTO_PUSH_PLATFORMS,
  AI_COACH_IMPORT_SOURCES,
  AI_COACH_MCP_CLIENTS,
  AI_COACH_MCP_FACTS,
} from "@/lib/ai-coach-hub";

export const TRAINING_LOAD_AUTO_PUSH_PLATFORMS = AI_COACH_AUTO_PUSH_PLATFORMS;
export const TRAINING_LOAD_IMPORT_SOURCES = AI_COACH_IMPORT_SOURCES;
export const TRAINING_LOAD_MCP_CLIENTS = AI_COACH_MCP_CLIENTS;
export const TRAINING_LOAD_MCP_FACTS = AI_COACH_MCP_FACTS;

export const TRAINING_LOAD_ANCHORS = [
  { id: "load-model", key: "loadModel" },
  { id: "unified-sources", key: "unifiedSources" },
  { id: "load-recovery-matrix", key: "loadRecoveryMatrix" },
  { id: "faq", key: "faq" },
] as const;

export type TrainingLoadAnchorKey =
  (typeof TRAINING_LOAD_ANCHORS)[number]["key"];

export const TRAINING_LOAD_DEEP_DIVES = [
  { id: "pmc", href: "/features/pmc-fitness-chart" },
  { id: "fff", href: "/features/fitness-fatigue-form" },
  { id: "thresholds", href: "/features/cp-ftp-lthr-estimator" },
  { id: "zones", href: "/features/custom-zones" },
  { id: "vo2max", href: "/features/effective-vo2max-trend" },
  { id: "bestEfforts", href: "/features/best-efforts" },
] as const;

export type TrainingLoadDeepDiveId =
  (typeof TRAINING_LOAD_DEEP_DIVES)[number]["id"];

export type TrainingLoadHubCopy = {
  metadata: {
    title: string;
    description: string;
    keywords: string[];
  };
  definition: string;
  ui: {
    breadcrumbAria: string;
    breadcrumbLabel: string;
    title: string;
    subtitle: string;
    primary: string;
    secondary: string;
    heroScreenshotAlt: string;
    anchorsAria: string;
    anchors: Record<TrainingLoadAnchorKey, string>;
    lastUpdatedDate: string;
  };
  loadModel: {
    eyebrow: string;
    title: string;
    subtitle: string;
    viewsLabel: string;
    views: string[];
    metrics: Array<{
      code: string;
      name: string;
      description: string;
      rangeHint: string;
    }>;
    engineCapabilities: Array<{
      title: string;
      body: string;
    }>;
    deepDivesLabel: string;
    deepDives: Record<
      TrainingLoadDeepDiveId,
      { title: string; summary: string }
    >;
    guideLinkLabel: string;
    calculatorLinkLabel: string;
  };
  unifiedSources: {
    eyebrow: string;
    title: string;
    subtitle: string;
    fragmentationTitle: string;
    fragmentationBody: string;
    autoPushLabel: string;
    autoPushNote: string;
    importLabel: string;
    importNote: string;
    mcpCard: {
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
      clientsLabel: string;
      cta: string;
    };
  };
  recoveryMatrix: {
    eyebrow: string;
    title: string;
    subtitle: string;
    signalsLabel: string;
    signals: Array<{
      label: string;
      detail: string;
    }>;
    states: Array<{
      id: "build" | "hold" | "recover";
      badge: string;
      title: string;
      loadSignal: string;
      recoverySignal: string;
      coachAction: string;
    }>;
    coachHandoffTitle: string;
    coachHandoffBody: string;
    coachHandoffCta: string;
  };
  faqEyebrow: string;
  faqTitle: string;
  faqSubtitle: string;
  faq: Array<[string, string]>;
  faqLinks: {
    tssDocs: string;
    tools: string;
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

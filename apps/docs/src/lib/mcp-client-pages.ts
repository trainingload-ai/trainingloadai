import {
  MCP_ENDPOINT_URL,
  MCP_SETUP_GUIDE_URL,
  type McpClientSnippet,
  type McpDiagramClientId,
  type McpDiagramSourceId,
  type McpOptInScope,
  type McpToolName,
} from "@/lib/mcp-landing";
import { FEATURES_SCREENSHOT_CAPTURES } from "@/lib/features-overview";

export const MCP_CLIENT_PAGE_SLUGS = [
  "claude-code",
  "codex",
  "gemini",
] as const;

export type McpClientPageSlug = (typeof MCP_CLIENT_PAGE_SLUGS)[number];

export const MCP_CLIENT_PAGE_PATHS = MCP_CLIENT_PAGE_SLUGS.map(
  (slug) => `/features/mcp/${slug}` as const,
);

export const MCP_CLIENT_CLOSING_SCREENSHOT_ID =
  FEATURES_SCREENSHOT_CAPTURES.closingShowcase;

export const MCP_CLIENT_WATCH_PUSH_ICONS = [
  "garmin",
  "intervals",
  "coros",
  "suunto",
] as const satisfies readonly McpDiagramSourceId[];

export type McpClientDemoScenarioId =
  | "planWeek"
  | "fueling"
  | "fatigueDrift"
  | "confirmWatch";

export type McpClientDemoScenarioConfig = {
  id: McpClientDemoScenarioId;
  tools: readonly McpToolName[];
  confirmTools?: readonly McpToolName[];
};

export const MCP_CLIENT_DEMO_SCENARIOS: readonly [
  McpClientDemoScenarioConfig,
  McpClientDemoScenarioConfig,
  McpClientDemoScenarioConfig,
  McpClientDemoScenarioConfig,
] = [
  {
    id: "planWeek",
    tools: ["read_calendar", "review_training", "project_training_load"],
  },
  {
    id: "fueling",
    tools: ["find_activities", "inspect_activity", "analyze_intervals"],
  },
  {
    id: "fatigueDrift",
    tools: ["review_training", "get_training_day", "get_health_summary"],
  },
  {
    id: "confirmWatch",
    tools: ["read_calendar", "preview_workouts"],
    confirmTools: ["apply_calendar_change", "apply_delivery"],
  },
] as const;

export type McpClientOutcomePillarId =
  | "weeklyPlan"
  | "raceFueling"
  | "fatigueDiagnosis"
  | "confirmableWatchSync";

export const MCP_CLIENT_OUTCOME_PILLAR_IDS: readonly McpClientOutcomePillarId[] =
  [
    "weeklyPlan",
    "raceFueling",
    "fatigueDiagnosis",
    "confirmableWatchSync",
  ] as const;

export type McpClientPromptId =
  | "weeklyPlan"
  | "raceFueling"
  | "sleepHrvAudit"
  | "longRunDrift"
  | "confirmableReschedule"
  | "monthlyComparison";

export type McpClientPromptConfig = {
  id: McpClientPromptId;
  tools: readonly McpToolName[];
  optInScope?: McpOptInScope;
};

export const MCP_CLIENT_PROMPTS: readonly McpClientPromptConfig[] = [
  {
    id: "weeklyPlan",
    tools: ["read_calendar", "review_training", "project_training_load"],
  },
  {
    id: "raceFueling",
    tools: ["find_activities", "inspect_activity", "analyze_intervals"],
  },
  {
    id: "sleepHrvAudit",
    tools: ["get_health_summary", "get_training_day", "review_training"],
    optInScope: "health:read",
  },
  {
    id: "longRunDrift",
    tools: ["find_activities", "inspect_activity", "analyze_intervals"],
  },
  {
    id: "confirmableReschedule",
    tools: [
      "read_calendar",
      "preview_workouts",
      "apply_calendar_change",
      "apply_delivery",
    ],
    optInScope: "plan:propose",
  },
  {
    id: "monthlyComparison",
    tools: ["review_training", "compare_activities", "get_fitness_trends"],
  },
] as const;

export type McpClientRelatedLinkId =
  | "overview"
  | "claude-code"
  | "codex"
  | "gemini"
  | "aiCoach"
  | "trainingLoad"
  | "clientDocs";

export type McpClientRelatedLinkConfig = {
  id: McpClientRelatedLinkId;
  href: string;
};

export const MCP_DIAGRAM_SUBPAGE_HREFS: Partial<
  Record<McpDiagramClientId, `/features/mcp/${McpClientPageSlug}`>
> = {
  claude: "/features/mcp/claude-code",
  codex: "/features/mcp/codex",
  gemini: "/features/mcp/gemini",
};

export type McpClientPageConfig = {
  slug: McpClientPageSlug;
  routePath: `/features/mcp/${McpClientPageSlug}`;
  iconId: Extract<McpDiagramClientId, "claude" | "codex" | "gemini">;
  serverId: "trainingloadai";
  endpointUrl: typeof MCP_ENDPOINT_URL;
  setupGuideUrl: typeof MCP_SETUP_GUIDE_URL;
  cliCommand: string;
  docsGuideHref: string;
  manualSnippets: readonly McpClientSnippet[];
  relatedLinks: readonly McpClientRelatedLinkConfig[];
};

const ALL_CLIENT_LINKS: Record<McpClientPageSlug, McpClientRelatedLinkConfig> =
  {
    "claude-code": { id: "claude-code", href: "/features/mcp/claude-code" },
    codex: { id: "codex", href: "/features/mcp/codex" },
    gemini: { id: "gemini", href: "/features/mcp/gemini" },
  };

const CLIENT_DOCS_HREFS: Record<McpClientPageSlug, string> = {
  "claude-code": "/docs/mcp/clients/claude-code",
  codex: "/docs/mcp/clients/codex",
  gemini: "/docs/mcp/connect",
};

function buildRelatedLinks(
  current: McpClientPageSlug,
): readonly McpClientRelatedLinkConfig[] {
  const siblings = MCP_CLIENT_PAGE_SLUGS.filter((slug) => slug !== current).map(
    (slug) => ALL_CLIENT_LINKS[slug],
  );
  return [
    { id: "overview", href: "/features/mcp" },
    ...siblings,
    { id: "aiCoach", href: "/ai-coach" },
    { id: "trainingLoad", href: "/training-load" },
    { id: "clientDocs", href: CLIENT_DOCS_HREFS[current] },
  ];
}

export const MCP_CLIENT_PAGE_CONFIGS: Record<
  McpClientPageSlug,
  McpClientPageConfig
> = {
  "claude-code": {
    slug: "claude-code",
    routePath: "/features/mcp/claude-code",
    iconId: "claude",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    cliCommand: `claude mcp add --transport http --scope user trainingloadai ${MCP_ENDPOINT_URL}`,
    docsGuideHref: CLIENT_DOCS_HREFS["claude-code"],
    manualSnippets: [
      {
        id: "claude-code-cli",
        fileLabel: "Terminal",
        language: "bash",
        code: [
          `claude mcp add --transport http --scope user trainingloadai ${MCP_ENDPOINT_URL}`,
          "claude mcp list",
        ].join("\n"),
      },
      {
        id: "claude-code-json",
        fileLabel: ".mcp.json",
        language: "json",
        code: JSON.stringify(
          {
            mcpServers: {
              trainingloadai: {
                type: "http",
                url: MCP_ENDPOINT_URL,
              },
            },
          },
          null,
          2,
        ),
      },
      {
        id: "claude-code-url",
        fileLabel: "Endpoint",
        language: "url",
        code: MCP_ENDPOINT_URL,
      },
    ],
    relatedLinks: buildRelatedLinks("claude-code"),
  },
  codex: {
    slug: "codex",
    routePath: "/features/mcp/codex",
    iconId: "codex",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    cliCommand: `codex mcp add trainingloadai --url ${MCP_ENDPOINT_URL}`,
    docsGuideHref: CLIENT_DOCS_HREFS.codex,
    manualSnippets: [
      {
        id: "codex-cli",
        fileLabel: "Terminal",
        language: "bash",
        code: [
          `codex mcp add trainingloadai --url ${MCP_ENDPOINT_URL}`,
          "codex mcp login trainingloadai",
          "codex mcp list",
        ].join("\n"),
      },
      {
        id: "codex-toml",
        fileLabel: "~/.codex/config.toml",
        language: "toml",
        code: [
          "[mcp_servers.trainingloadai]",
          `url = "${MCP_ENDPOINT_URL}"`,
        ].join("\n"),
      },
      {
        id: "codex-url",
        fileLabel: "Endpoint",
        language: "url",
        code: MCP_ENDPOINT_URL,
      },
    ],
    relatedLinks: buildRelatedLinks("codex"),
  },
  gemini: {
    slug: "gemini",
    routePath: "/features/mcp/gemini",
    iconId: "gemini",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    cliCommand: `gemini mcp add --transport http trainingloadai ${MCP_ENDPOINT_URL}`,
    docsGuideHref: CLIENT_DOCS_HREFS.gemini,
    manualSnippets: [
      {
        id: "gemini-cli",
        fileLabel: "Terminal",
        language: "bash",
        code: [
          `gemini mcp add --transport http trainingloadai ${MCP_ENDPOINT_URL}`,
          "# Inside Gemini CLI: /mcp auth trainingloadai",
        ].join("\n"),
      },
      {
        id: "gemini-settings",
        fileLabel: "~/.gemini/settings.json",
        language: "json",
        code: JSON.stringify(
          {
            mcpServers: {
              trainingloadai: {
                httpUrl: MCP_ENDPOINT_URL,
              },
            },
          },
          null,
          2,
        ),
      },
      {
        id: "gemini-app-url",
        fileLabel: "Gemini Connectors",
        language: "url",
        code: MCP_ENDPOINT_URL,
      },
    ],
    relatedLinks: buildRelatedLinks("gemini"),
  },
} as const;

export function isMcpClientPageSlug(
  value: string | null | undefined,
): value is McpClientPageSlug {
  return Boolean(
    value && (MCP_CLIENT_PAGE_SLUGS as readonly string[]).includes(value),
  );
}

export function collectClientPageSnippets(
  config: McpClientPageConfig,
): McpClientSnippet[] {
  return [...config.manualSnippets];
}

export function mcpClientAccountHref(slug: McpClientPageSlug): string {
  return `https://app.trainingload.ai/en?from=features-mcp-${slug}`;
}

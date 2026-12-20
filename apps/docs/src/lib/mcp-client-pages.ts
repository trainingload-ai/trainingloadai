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

export type McpClientDemoScenarioId = "fatigue" | "confirmEdit" | "longRun";

export type McpClientDemoScenarioConfig = {
  id: McpClientDemoScenarioId;
  tools: readonly McpToolName[];
  confirmTools?: readonly McpToolName[];
};

export const MCP_CLIENT_DEMO_SCENARIOS: readonly [
  McpClientDemoScenarioConfig,
  McpClientDemoScenarioConfig,
  McpClientDemoScenarioConfig,
] = [
  {
    id: "fatigue",
    tools: ["review_training", "get_training_day"],
  },
  {
    id: "confirmEdit",
    tools: ["read_calendar", "preview_workouts"],
    confirmTools: ["apply_calendar_change", "apply_delivery"],
  },
  {
    id: "longRun",
    tools: ["find_activities", "inspect_activity", "analyze_intervals"],
  },
] as const;

export type McpClientScenarioCardId =
  | "deterministicLoad"
  | "splitDiagnostics"
  | "confirmableWatchSync"
  | "sharedAiState";

export const MCP_CLIENT_SCENARIO_CARD_IDS: readonly McpClientScenarioCardId[] = [
  "deterministicLoad",
  "splitDiagnostics",
  "confirmableWatchSync",
  "sharedAiState",
] as const;

export type McpClientPromptId =
  | "morningReadiness"
  | "weeklyFatigue"
  | "sessionSplits"
  | "confirmableSchedule"
  | "raceTaper"
  | "sleepHrv";

export type McpClientPromptConfig = {
  id: McpClientPromptId;
  tools: readonly McpToolName[];
  optInScope?: McpOptInScope;
};

export const MCP_CLIENT_PROMPTS: readonly McpClientPromptConfig[] = [
  {
    id: "morningReadiness",
    tools: ["get_training_day", "read_calendar"],
  },
  {
    id: "weeklyFatigue",
    tools: ["review_training", "project_training_load"],
  },
  {
    id: "sessionSplits",
    tools: ["find_activities", "inspect_activity", "analyze_intervals"],
  },
  {
    id: "confirmableSchedule",
    tools: [
      "read_calendar",
      "preview_workouts",
      "apply_calendar_change",
      "apply_delivery",
    ],
    optInScope: "plan:propose",
  },
  {
    id: "raceTaper",
    tools: ["review_training", "compare_activities", "get_fitness_trends"],
  },
  {
    id: "sleepHrv",
    tools: ["get_health_summary", "get_training_day"],
    optInScope: "health:read",
  },
] as const;

export type McpClientRelatedLinkId =
  | "overview"
  | "claude-code"
  | "codex"
  | "gemini"
  | "connectDocs"
  | "toolsDocs"
  | "securityDocs";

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

function buildRelatedLinks(
  current: McpClientPageSlug,
): readonly McpClientRelatedLinkConfig[] {
  const siblings = MCP_CLIENT_PAGE_SLUGS.filter((slug) => slug !== current).map(
    (slug) => ALL_CLIENT_LINKS[slug],
  );
  return [
    { id: "overview", href: "/features/mcp" },
    ...siblings,
    { id: "connectDocs", href: "/docs/mcp/connect" },
    { id: "toolsDocs", href: "/docs/mcp/tools" },
    { id: "securityDocs", href: "/docs/mcp/security" },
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
    docsGuideHref: "/docs/mcp/clients/claude-code",
    manualSnippets: [
      {
        id: "claude-code-v2-cli",
        fileLabel: "Terminal",
        language: "bash",
        code: [
          `claude mcp add --transport http --scope user trainingloadai ${MCP_ENDPOINT_URL}`,
          "claude mcp list",
        ].join("\n"),
      },
      {
        id: "claude-code-v2-json",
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
        id: "claude-code-v2-url",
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
    docsGuideHref: "/docs/mcp/clients/codex",
    manualSnippets: [
      {
        id: "codex-v2-cli",
        fileLabel: "Terminal",
        language: "bash",
        code: [
          `codex mcp add trainingloadai --url ${MCP_ENDPOINT_URL}`,
          "codex mcp login trainingloadai",
          "codex mcp list",
        ].join("\n"),
      },
      {
        id: "codex-v2-toml",
        fileLabel: "~/.codex/config.toml",
        language: "toml",
        code: [
          "[mcp_servers.trainingloadai]",
          `url = "${MCP_ENDPOINT_URL}"`,
        ].join("\n"),
      },
      {
        id: "codex-v2-url",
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
    docsGuideHref: "/docs/mcp/connect",
    manualSnippets: [
      {
        id: "gemini-v2-cli",
        fileLabel: "Terminal",
        language: "bash",
        code: [
          `gemini mcp add --transport http trainingloadai ${MCP_ENDPOINT_URL}`,
          "# Inside Gemini CLI: /mcp auth trainingloadai",
        ].join("\n"),
      },
      {
        id: "gemini-v2-settings",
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
        id: "gemini-v2-app-url",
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

import {
  MCP_ENDPOINT_URL,
  MCP_SETUP_GUIDE_URL,
  type McpClientSnippet,
  type McpDiagramClientId,
  type McpDiagramSourceId,
  type McpOptInScope,
  type McpToolName,
} from "@/lib/mcp-landing";

export const MCP_CLIENT_PAGE_SLUGS = [
  "claude-code",
  "codex",
  "gemini",
] as const;

export type McpClientPageSlug = (typeof MCP_CLIENT_PAGE_SLUGS)[number];

export const MCP_CLIENT_PAGE_PATHS = MCP_CLIENT_PAGE_SLUGS.map(
  (slug) => `/mcp/${slug}` as const,
);

export const MCP_HUB_FLOW_SOURCE_ICONS = [
  "garmin",
  "coros",
  "strava",
  "intervals",
  "appleHealth",
  "fitFiles",
] as const satisfies readonly McpDiagramSourceId[];

export type McpClientSetupModeConfig = {
  id: string;
  snippets: readonly McpClientSnippet[];
};

export type McpClientPromptConfig = {
  id: string;
  tools: readonly McpToolName[];
  optInScope?: McpOptInScope;
};

export type McpClientRelatedLinkId =
  | "hub"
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

export type McpClientPageConfig = {
  slug: McpClientPageSlug;
  routePath: `/mcp/${McpClientPageSlug}`;
  iconId: Extract<McpDiagramClientId, "claude" | "codex" | "gemini">;
  serverId: "trainingloadai";
  endpointUrl: typeof MCP_ENDPOINT_URL;
  setupGuideUrl: typeof MCP_SETUP_GUIDE_URL;
  heroCommand: string;
  docsGuideHref: string;
  setupModes: readonly [McpClientSetupModeConfig, McpClientSetupModeConfig];
  prompts: readonly [
    McpClientPromptConfig,
    McpClientPromptConfig,
    McpClientPromptConfig,
    McpClientPromptConfig,
  ];
  relatedLinks: readonly McpClientRelatedLinkConfig[];
};

const ALL_CLIENT_LINKS: Record<McpClientPageSlug, McpClientRelatedLinkConfig> =
  {
    "claude-code": { id: "claude-code", href: "/mcp/claude-code" },
    codex: { id: "codex", href: "/mcp/codex" },
    gemini: { id: "gemini", href: "/mcp/gemini" },
  };

function buildRelatedLinks(
  current: McpClientPageSlug,
): readonly McpClientRelatedLinkConfig[] {
  const siblings = MCP_CLIENT_PAGE_SLUGS.filter((slug) => slug !== current).map(
    (slug) => ALL_CLIENT_LINKS[slug],
  );
  return [
    { id: "hub", href: "/features/mcp" },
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
    routePath: "/mcp/claude-code",
    iconId: "claude",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    heroCommand: `claude mcp add --transport http --scope user trainingloadai ${MCP_ENDPOINT_URL}`,
    docsGuideHref: "/docs/mcp/clients/claude-code",
    setupModes: [
      {
        id: "cli",
        snippets: [
          {
            id: "claude-code-page-cli",
            fileLabel: "Terminal",
            language: "bash",
            code: [
              `claude mcp add --transport http --scope user trainingloadai ${MCP_ENDPOINT_URL}`,
              "claude mcp list",
            ].join("\n"),
          },
        ],
      },
      {
        id: "config",
        snippets: [
          {
            id: "claude-code-page-json",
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
        ],
      },
    ],
    prompts: [
      {
        id: "weeklyLoadAudit",
        tools: ["review_training", "get_training_day"],
      },
      {
        id: "postWorkoutBreakdown",
        tools: ["find_activities", "inspect_activity", "analyze_intervals"],
      },
      {
        id: "raceWeekTaper",
        tools: [
          "read_calendar",
          "preview_workouts",
          "apply_calendar_change",
          "apply_delivery",
        ],
        optInScope: "plan:propose",
      },
      {
        id: "trainingBlockComparison",
        tools: ["review_training", "compare_activities", "get_fitness_trends"],
      },
    ],
    relatedLinks: buildRelatedLinks("claude-code"),
  },
  codex: {
    slug: "codex",
    routePath: "/mcp/codex",
    iconId: "codex",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    heroCommand: `codex mcp add trainingloadai --url ${MCP_ENDPOINT_URL}`,
    docsGuideHref: "/docs/mcp/clients/codex",
    setupModes: [
      {
        id: "cli",
        snippets: [
          {
            id: "codex-page-cli",
            fileLabel: "Terminal",
            language: "bash",
            code: [
              `codex mcp add trainingloadai --url ${MCP_ENDPOINT_URL}`,
              "codex mcp login trainingloadai",
              "codex mcp list",
            ].join("\n"),
          },
        ],
      },
      {
        id: "config",
        snippets: [
          {
            id: "codex-page-toml",
            fileLabel: "~/.codex/config.toml",
            language: "toml",
            code: [
              "[mcp_servers.trainingloadai]",
              `url = "${MCP_ENDPOINT_URL}"`,
            ].join("\n"),
          },
        ],
      },
    ],
    prompts: [
      {
        id: "morningReadiness",
        tools: ["get_training_day", "read_calendar"],
      },
      {
        id: "aerobicEfficiency",
        tools: ["review_training", "analyze_intervals", "get_fitness_trends"],
      },
      {
        id: "rescheduleMissed",
        tools: [
          "read_calendar",
          "project_training_load",
          "preview_workouts",
          "apply_calendar_change",
        ],
        optInScope: "plan:propose",
      },
      {
        id: "blockRetrospective",
        tools: ["review_training", "find_activities", "get_personal_bests"],
      },
    ],
    relatedLinks: buildRelatedLinks("codex"),
  },
  gemini: {
    slug: "gemini",
    routePath: "/mcp/gemini",
    iconId: "gemini",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    heroCommand: `gemini mcp add --transport http trainingloadai ${MCP_ENDPOINT_URL}`,
    docsGuideHref: "/docs/mcp/connect",
    setupModes: [
      {
        id: "cli",
        snippets: [
          {
            id: "gemini-page-cli",
            fileLabel: "Terminal",
            language: "bash",
            code: [
              `gemini mcp add --transport http trainingloadai ${MCP_ENDPOINT_URL}`,
              "# Inside Gemini CLI: /mcp auth trainingloadai",
            ].join("\n"),
          },
          {
            id: "gemini-page-settings",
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
        ],
      },
      {
        id: "app",
        snippets: [
          {
            id: "gemini-page-app-url",
            fileLabel: "Gemini Connectors",
            language: "url",
            code: MCP_ENDPOINT_URL,
          },
        ],
      },
    ],
    prompts: [
      {
        id: "weeklyLoadSummary",
        tools: ["review_training", "get_training_day"],
      },
      {
        id: "marathonReadiness",
        tools: ["find_activities", "analyze_intervals", "project_training_load"],
      },
      {
        id: "travelScheduleAdjust",
        tools: [
          "read_calendar",
          "preview_workouts",
          "apply_calendar_change",
          "apply_delivery",
        ],
        optInScope: "plan:propose",
      },
      {
        id: "hrvSleepContext",
        tools: ["get_health_summary", "get_training_day", "review_training"],
        optInScope: "health:read",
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
  return config.setupModes.flatMap((mode) => [...mode.snippets]);
}

export function mcpClientAccountHref(slug: McpClientPageSlug): string {
  return `https://app.trainingload.ai/en?from=mcp-${slug}`;
}

export const MCP_ENDPOINT_URL = "https://api.trainingload.ai/mcp" as const;

export const MCP_CAPABILITY_COUNTS = {
  tools: 25,
  resources: 3,
  prompts: 3,
} as const;

/**
 * Complete read-only tool inventory verified against origin/main
 * (content/docs/en/mcp/tools.mdx and managed-server mcp-tools.current.json).
 */
export const MCP_VERIFIED_TOOL_NAMES = [
  "get_training_snapshot",
  "get_athlete_profile",
  "list_activities",
  "get_activity",
  "get_activity_zones",
  "get_activity_splits",
  "get_activity_statistics",
  "get_training_load",
  "compare_training_periods",
  "get_training_breakdown",
  "get_training_consistency",
  "get_training_readiness",
  "get_fitness_trends",
  "get_training_zones",
  "get_personal_bests",
  "list_training_plans",
  "get_training_plan",
  "get_plan_summary",
  "list_planned_workouts",
  "get_planned_workout",
  "get_plan_adherence",
  "list_competitions",
  "get_competition",
  "get_health_summary",
  "get_integration_status",
] as const;

export type McpToolName = (typeof MCP_VERIFIED_TOOL_NAMES)[number];

export type McpClientId =
  | "gemini"
  | "grok"
  | "codex"
  | "dsh"
  | "workbuddy"
  | "claude"
  | "chatgpt"
  | "cursor"
  | "vscode"
  | "opencode";

export type McpClientSnippet = {
  id: string;
  fileLabel?: string;
  language: "bash" | "json" | "toml" | "yaml" | "url";
  code: string;
};

export type McpClientVariantConfig = {
  id: string;
  guideHref: string;
  snippets: readonly McpClientSnippet[];
};

export type McpClientConfig = {
  id: McpClientId;
  name: string;
  badge?: string;
  guideHref: string;
  snippets?: readonly McpClientSnippet[];
  variants?: readonly [McpClientVariantConfig, McpClientVariantConfig];
};

export const MCP_CLIENTS: readonly McpClientConfig[] = [
  {
    id: "gemini",
    name: "Gemini",
    guideHref: "/docs/mcp/connect",
    variants: [
      {
        id: "app",
        guideHref: "/docs/mcp/connect",
        snippets: [
          {
            id: "gemini-app-url",
            language: "url",
            code: MCP_ENDPOINT_URL,
          },
        ],
      },
      {
        id: "cli",
        guideHref: "/docs/mcp/connect",
        snippets: [
          {
            id: "gemini-cli-cmd",
            fileLabel: "Terminal",
            language: "bash",
            code: `gemini mcp add --transport http --scope user trainingload ${MCP_ENDPOINT_URL}`,
          },
          {
            id: "gemini-cli-json",
            fileLabel: "~/.gemini/settings.json",
            language: "json",
            code: JSON.stringify(
              {
                mcpServers: {
                  trainingload: {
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
    ],
  },
  {
    id: "grok",
    name: "Grok",
    guideHref: "/docs/mcp/connect",
    snippets: [
      {
        id: "grok-url",
        fileLabel: "grok.com/connectors",
        language: "url",
        code: MCP_ENDPOINT_URL,
      },
    ],
  },
  {
    id: "codex",
    name: "Codex",
    guideHref: "/docs/mcp/clients/codex",
    snippets: [
      {
        id: "codex-cli",
        fileLabel: "Terminal",
        language: "bash",
        code: [
          `codex mcp add trainingload --url ${MCP_ENDPOINT_URL}`,
          "codex mcp login trainingload",
          "codex mcp list",
        ].join("\n"),
      },
      {
        id: "codex-toml",
        fileLabel: "~/.codex/config.toml",
        language: "toml",
        code: [
          "[mcp_servers.trainingload]",
          `url = "${MCP_ENDPOINT_URL}"`,
        ].join("\n"),
      },
    ],
  },
  {
    id: "dsh",
    name: "DSH",
    badge: "DeepSeek Harness",
    guideHref: "/docs/mcp/connect",
    snippets: [
      {
        id: "dsh-yaml",
        fileLabel: "~/.dsh/profiles/web/cordis.patch.yml",
        language: "yaml",
        code: [
          "- insert:",
          "    - id: trainingload-mcp",
          "      name: '@deepseek-ai/dsh-mcp-client'",
          "      config:",
          "        serverName: trainingload",
          "        transport: streamable-http",
          `        url: ${MCP_ENDPOINT_URL}`,
        ].join("\n"),
      },
    ],
  },
  {
    id: "workbuddy",
    name: "WorkBuddy",
    guideHref: "/docs/mcp/connect",
    snippets: [
      {
        id: "workbuddy-json",
        fileLabel: "~/.workbuddy/mcp.json",
        language: "json",
        code: JSON.stringify(
          {
            mcpServers: {
              trainingload: {
                type: "streamableHttp",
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
  {
    id: "claude",
    name: "Claude",
    guideHref: "/docs/mcp/clients/claude-desktop",
    variants: [
      {
        id: "desktop",
        guideHref: "/docs/mcp/clients/claude-desktop",
        snippets: [
          {
            id: "claude-desktop-url",
            fileLabel: "Customize → Connectors",
            language: "url",
            code: MCP_ENDPOINT_URL,
          },
        ],
      },
      {
        id: "code",
        guideHref: "/docs/mcp/clients/claude-code",
        snippets: [
          {
            id: "claude-code-cli",
            fileLabel: "Terminal",
            language: "bash",
            code: [
              `claude mcp add --transport http --scope user trainingload ${MCP_ENDPOINT_URL}`,
              "claude mcp list",
            ].join("\n"),
          },
        ],
      },
    ],
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    guideHref: "/docs/mcp/clients/chatgpt",
    snippets: [
      {
        id: "chatgpt-url",
        fileLabel: "Plugins → Add custom MCP server",
        language: "url",
        code: MCP_ENDPOINT_URL,
      },
    ],
  },
  {
    id: "cursor",
    name: "Cursor",
    guideHref: "/docs/mcp/clients/cursor",
    snippets: [
      {
        id: "cursor-json",
        fileLabel: "~/.cursor/mcp.json",
        language: "json",
        code: JSON.stringify(
          {
            mcpServers: {
              trainingload: {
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
  {
    id: "vscode",
    name: "VS Code",
    guideHref: "/docs/mcp/clients/vscode",
    snippets: [
      {
        id: "vscode-json",
        fileLabel: ".mcp.json",
        language: "json",
        code: JSON.stringify(
          {
            mcpServers: {
              trainingload: {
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
  {
    id: "opencode",
    name: "OpenCode",
    guideHref: "/docs/mcp/clients/opencode",
    snippets: [
      {
        id: "opencode-json",
        fileLabel: "opencode.json",
        language: "json",
        code: JSON.stringify(
          {
            $schema: "https://opencode.ai/config.json",
            mcp: {
              trainingload: {
                type: "remote",
                url: MCP_ENDPOINT_URL,
                enabled: true,
              },
            },
          },
          null,
          2,
        ),
      },
      {
        id: "opencode-cli",
        fileLabel: "Terminal",
        language: "bash",
        code: [
          "opencode mcp auth trainingload",
          "opencode mcp list",
        ].join("\n"),
      },
    ],
  },
] as const;

export const MCP_CLIENT_IDS = MCP_CLIENTS.map((client) => client.id);

export function isMcpClientId(value: string | null | undefined): value is McpClientId {
  return Boolean(value && (MCP_CLIENT_IDS as readonly string[]).includes(value));
}

export type McpDataSourceId = "garmin" | "coros" | "strava" | "intervals" | "files";

export type McpDataSourceConfig = {
  id: McpDataSourceId;
  /** Reserved for future dedicated /mcp/<name> landing pages. */
  href?: string;
  guideHref?: string;
  toolLinks?: readonly { id: "fitViewer" | "tcxToFit" | "gpxToFit"; href: string }[];
};

export const MCP_DATA_SOURCES: readonly McpDataSourceConfig[] = [
  {
    id: "garmin",
    guideHref: "/docs/guide/connect-third-party-platforms",
  },
  {
    id: "coros",
    guideHref: "/docs/self-host/coros-mcp",
  },
  {
    id: "strava",
    guideHref: "/docs/guide/connect-third-party-platforms",
  },
  {
    id: "intervals",
    guideHref: "/docs/guide/connect-third-party-platforms",
  },
  {
    id: "files",
    toolLinks: [
      { id: "fitViewer", href: "/fit-file-viewer" },
      { id: "tcxToFit", href: "/tcx-to-fit" },
      { id: "gpxToFit", href: "/gpx-to-fit" },
    ],
  },
] as const;

export type McpPromptCardId =
  | "weeklyFatigue"
  | "racePrep"
  | "blockComparison"
  | "sessionReview"
  | "planAdherence"
  | "healthReadiness";

export type McpPromptCardConfig = {
  id: McpPromptCardId;
  tools: readonly McpToolName[];
  optInScope?: "health:read";
};

export const MCP_PROMPT_CARDS: readonly McpPromptCardConfig[] = [
  {
    id: "weeklyFatigue",
    tools: ["get_training_snapshot", "compare_training_periods"],
  },
  {
    id: "racePrep",
    tools: ["list_competitions", "list_planned_workouts", "get_training_load"],
  },
  {
    id: "blockComparison",
    tools: ["compare_training_periods", "get_training_breakdown"],
  },
  {
    id: "sessionReview",
    tools: ["get_activity", "get_activity_zones", "get_activity_splits"],
  },
  {
    id: "planAdherence",
    tools: [
      "get_plan_adherence",
      "list_planned_workouts",
      "get_training_consistency",
    ],
  },
  {
    id: "healthReadiness",
    tools: ["get_health_summary", "get_training_readiness"],
    optInScope: "health:read",
  },
] as const;

export type McpClusterLinkId =
  | "connect"
  | "tools"
  | "useCases"
  | "coachComparison"
  | "fitViewer"
  | "tcxToFit";

export type McpClusterLinkConfig = {
  id: McpClusterLinkId;
  href: string;
  /** True when the destination exists only in English so non-EN pages avoid 404s. */
  englishOnly?: boolean;
};

export const MCP_CLUSTER_LINKS: readonly McpClusterLinkConfig[] = [
  { id: "connect", href: "/docs/mcp/connect" },
  { id: "tools", href: "/docs/mcp/tools" },
  { id: "useCases", href: "/docs/mcp/use-cases" },
  {
    id: "coachComparison",
    href: "/docs/guide/chatgpt-and-claude-alternative-for-training-load",
    englishOnly: true,
  },
  { id: "fitViewer", href: "/fit-file-viewer" },
  { id: "tcxToFit", href: "/tcx-to-fit" },
] as const;

export const MCP_HERO_FLOW_SOURCES = [
  "Garmin → TrainingLoad.ai Hub → Gemini / Claude",
  "COROS → TrainingLoad.ai Hub → Codex / Grok",
  "Strava & FIT → TrainingLoad.ai Hub → ChatGPT / Cursor",
] as const;

export function mcpAppAccountHref(lang: string): string {
  return `https://app.trainingload.ai/${lang}?from=features-mcp`;
}

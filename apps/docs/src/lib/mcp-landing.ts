export const MCP_ENDPOINT_URL = "https://api.trainingload.ai/mcp" as const;
export const MCP_SETUP_GUIDE_URL =
  "https://api.trainingload.ai/mcp/setup.md" as const;
export const MCP_GPT_ACTIONS_OPENAPI_URL =
  "https://api.trainingload.ai/agent/gpt-actions/v1/openapi.json" as const;

export const MCP_CAPABILITY_COUNTS = {
  tools: 23,
  resources: 6,
  prompts: 5,
  scopes: 11,
} as const;

/**
 * Complete MCP v4 tool inventory verified against origin/main
 * (apps/docs/content/docs/en/mcp/tools.mdx).
 */
export const MCP_VERIFIED_TOOL_NAMES = [
  "review_training",
  "get_training_day",
  "find_activities",
  "inspect_activity",
  "read_calendar",
  "get_athlete_profile",
  "get_health_summary",
  "read_athlete_memory",
  "get_connection_status",
  "get_updates",
  "preview_workouts",
  "apply_calendar_change",
  "apply_memory_change",
  "apply_delivery",
  "get_change_status",
  "analyze_intervals",
  "compare_activities",
  "get_strength_summary",
  "get_fitness_trends",
  "get_personal_bests",
  "get_bridge_guide",
  "get_delivery_status",
  "project_training_load",
] as const;

export type McpToolName = (typeof MCP_VERIFIED_TOOL_NAMES)[number];

/**
 * Confirmation-gated direct-write tools in MCP v4 (opt-in write scopes, off by default).
 */
export const MCP_WRITE_TOOL_NAMES = [
  "apply_calendar_change",
  "apply_memory_change",
  "apply_delivery",
] as const satisfies readonly McpToolName[];

/**
 * Verified MCP v4 tool chains for the 3 Hero animated terminal demo scenarios.
 */
export const MCP_HERO_DEMO_TOOL_CHAINS = [
  ["review_training", "get_training_day", "read_calendar"],
  ["read_calendar", "preview_workouts", "apply_calendar_change"],
  ["find_activities", "inspect_activity", "get_fitness_trends"],
] as const satisfies readonly (readonly McpToolName[])[];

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
            code: [
              `gemini mcp add --transport http trainingloadai ${MCP_ENDPOINT_URL}`,
              "# /mcp auth trainingloadai",
            ].join("\n"),
          },
          {
            id: "gemini-cli-json",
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
          "codex mcp list",
          `codex mcp add trainingloadai --url ${MCP_ENDPOINT_URL}`,
          "# Only if OAuth does not start automatically:",
          "# codex mcp login trainingloadai",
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
            fileLabel: "Customize → Connectors → Add → Custom → Web",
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
              `claude mcp add --transport http --scope user trainingloadai ${MCP_ENDPOINT_URL}`,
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
        fileLabel: "chatgpt.com/plugins → + → Add custom MCP server",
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
              trainingloadai: {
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
              trainingloadai: {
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
          `opencode mcp add trainingloadai --url ${MCP_ENDPOINT_URL}`,
          "opencode mcp auth trainingloadai",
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
          "- id: mcp-trainingloadai",
          "  name: '@deepseek-ai/dsh-mcp-client'",
          "  config:",
          "    serverName: trainingloadai",
          "    transport: streamable-http",
          `    url: ${MCP_ENDPOINT_URL}`,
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

export type McpOptInScope = "health:read" | "plan:propose";

export type McpPromptCardConfig = {
  id: McpPromptCardId;
  tools: readonly McpToolName[];
  optInScope?: McpOptInScope;
};

export const MCP_PROMPT_CARDS: readonly McpPromptCardConfig[] = [
  {
    id: "weeklyFatigue",
    tools: ["review_training", "get_training_day"],
  },
  {
    id: "racePrep",
    tools: ["read_calendar", "review_training", "project_training_load"],
  },
  {
    id: "blockComparison",
    tools: ["review_training", "get_fitness_trends"],
  },
  {
    id: "sessionReview",
    tools: ["find_activities", "inspect_activity", "analyze_intervals"],
  },
  {
    id: "planAdherence",
    tools: ["read_calendar", "preview_workouts", "apply_calendar_change"],
    optInScope: "plan:propose",
  },
  {
    id: "healthReadiness",
    tools: ["get_health_summary", "get_training_day"],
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
  "Garmin → TrainingLoad.ai → Gemini / Claude",
  "TrainingLoad.ai → Codex / Claude → Calendar (EXTERNAL_AI)",
  "COROS & Strava → TrainingLoad.ai → Grok / ChatGPT",
] as const;

export type McpDiagramSourceId =
  | "garmin"
  | "coros"
  | "strava"
  | "intervals"
  | "appleHealth"
  | "wahoo"
  | "polar"
  | "suunto"
  | "fitFiles";

export type McpDiagramClientId =
  | "gemini"
  | "grok"
  | "codex"
  | "claude"
  | "chatgpt"
  | "cursor"
  | "claude-code"
  | "dsh"
  | "workbuddy"
  | "anyMcp";

const diagramSources: readonly {
  homeOnly?: boolean;
  id: McpDiagramSourceId;
  fixedLabel?: string;
}[] = [
  { id: "garmin", fixedLabel: "Garmin" },
  { id: "coros", fixedLabel: "COROS" },
  { id: "strava", fixedLabel: "Strava" },
  { id: "intervals", fixedLabel: "Intervals.icu" },
  { id: "appleHealth", fixedLabel: "Apple Health" },
  { id: "wahoo", fixedLabel: "Wahoo", homeOnly: true },
  { id: "polar", fixedLabel: "Polar" },
  { id: "suunto", fixedLabel: "Suunto" },
  { id: "fitFiles" },
] as const;

const diagramClients: readonly {
  homeOnly?: boolean;
  id: McpDiagramClientId;
  clientId?: McpClientId;
  fixedLabel?: string;
}[] = [
  { id: "gemini", clientId: "gemini", fixedLabel: "Gemini" },
  { id: "grok", clientId: "grok", fixedLabel: "Grok" },
  { id: "codex", clientId: "codex", fixedLabel: "Codex" },
  { id: "claude", clientId: "claude", fixedLabel: "Claude" },
  { id: "chatgpt", clientId: "chatgpt", fixedLabel: "ChatGPT" },
  { id: "cursor", fixedLabel: "Cursor", homeOnly: true },
  { id: "claude-code", fixedLabel: "Claude Code", homeOnly: true },
  { id: "dsh", clientId: "dsh", fixedLabel: "DSH" },
  { id: "workbuddy", clientId: "workbuddy", fixedLabel: "WorkBuddy" },
  { id: "anyMcp" },
] as const;

export const MCP_DIAGRAM_SOURCES = diagramSources.filter((node) => !node.homeOnly);
export const MCP_DIAGRAM_CLIENTS = diagramClients.filter((node) => !node.homeOnly);
export const MCP_HOME_SOURCES = diagramSources;
export const MCP_HOME_CLIENTS = diagramClients;

export const MCP_SELECT_CLIENT_EVENT = "trainingload:mcp-select-client" as const;

export function mcpAppAccountHref(lang: string): string {
  return `https://app.trainingload.ai/${lang}?from=features-mcp`;
}

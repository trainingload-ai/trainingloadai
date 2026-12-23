import {
  MCP_ENDPOINT_URL,
  MCP_SETUP_GUIDE_URL,
  type McpClientId,
  type McpClientSnippet,
  type McpDiagramClientId,
  type McpDiagramSourceId,
} from "@/lib/mcp-landing";

export const MCP_AI_CLIENT_PAGE_SLUGS = [
  "claude-code",
  "codex",
  "gemini",
  "claude",
  "chatgpt",
  "grok",
  "cursor",
  "deepseek",
] as const;

export const MCP_DATA_SOURCE_PAGE_SLUGS = [
  "garmin",
  "coros",
  "apple-health",
  "intervals-icu",
  "strava",
  "wahoo",
] as const;

export const MCP_CLIENT_PAGE_SLUGS = [
  ...MCP_AI_CLIENT_PAGE_SLUGS,
  ...MCP_DATA_SOURCE_PAGE_SLUGS,
] as const;

export type McpAiClientPageSlug = (typeof MCP_AI_CLIENT_PAGE_SLUGS)[number];
export type McpDataSourcePageSlug = (typeof MCP_DATA_SOURCE_PAGE_SLUGS)[number];
export type McpClientPageSlug = (typeof MCP_CLIENT_PAGE_SLUGS)[number];

export const MCP_CLIENT_PAGE_PATHS = MCP_CLIENT_PAGE_SLUGS.map(
  (slug) => `/features/mcp/${slug}` as const,
);

export const MCP_DIAGRAM_SUBPAGE_HREFS: Partial<
  Record<McpDiagramClientId | McpClientId, `/features/mcp/${McpAiClientPageSlug}`>
> = {
  claude: "/features/mcp/claude",
  codex: "/features/mcp/codex",
  gemini: "/features/mcp/gemini",
  chatgpt: "/features/mcp/chatgpt",
  grok: "/features/mcp/grok",
  cursor: "/features/mcp/cursor",
  "claude-code": "/features/mcp/claude-code",
  dsh: "/features/mcp/deepseek",
};

export const MCP_DIAGRAM_SOURCE_SUBPAGE_HREFS: Partial<
  Record<McpDiagramSourceId, `/features/mcp/${McpDataSourcePageSlug}`>
> = {
  garmin: "/features/mcp/garmin",
  coros: "/features/mcp/coros",
  strava: "/features/mcp/strava",
  intervals: "/features/mcp/intervals-icu",
  appleHealth: "/features/mcp/apple-health",
  wahoo: "/features/mcp/wahoo",
};

export type McpClientVisualKey = "week" | "fuel" | "recovery";

export type McpClientPageConfig = {
  slug: McpClientPageSlug;
  kind: "client" | "data-source";
  routePath: `/features/mcp/${McpClientPageSlug}`;
  iconId: Extract<
    McpClientId | McpDiagramClientId,
    "claude" | "codex" | "gemini" | "chatgpt" | "grok" | "cursor" | "dsh" | "anyMcp"
  >;
  sourceIconId?: McpDiagramSourceId;
  serverId: "trainingloadai";
  endpointUrl: typeof MCP_ENDPOINT_URL;
  setupGuideUrl: typeof MCP_SETUP_GUIDE_URL;
  cliCommand?: string;
  docsGuideHref: string;
  relatedPageHref?: `/features/mcp/${McpClientPageSlug}`;
  visualOrder?: readonly [
    McpClientVisualKey,
    McpClientVisualKey,
    McpClientVisualKey,
  ];
  manualSnippets: readonly McpClientSnippet[];
};

const CLIENT_DOCS_HREFS: Record<McpClientPageSlug, string> = {
  "claude-code": "/docs/mcp/clients/claude-code",
  codex: "/docs/mcp/clients/codex",
  gemini: "/docs/mcp/connect",
  claude: "/docs/mcp/clients/claude-desktop",
  chatgpt: "/docs/mcp/clients/chatgpt",
  grok: "/docs/mcp/connect",
  cursor: "/docs/mcp/clients/cursor",
  deepseek: "/docs/mcp/connect",
  garmin: "/docs/guide/connect-third-party-platforms",
  coros: "/docs/guide/connect-third-party-platforms",
  "apple-health": "/docs/guide/workout-sync-to-devices",
  "intervals-icu": "/docs/guide/connect-third-party-platforms",
  strava: "/docs/guide/connect-third-party-platforms",
  wahoo: "/docs/guide/connect-third-party-platforms",
};

function createDataSourceSnippets(slug: McpDataSourcePageSlug): readonly McpClientSnippet[] {
  return [
    {
      id: `${slug}-endpoint-url`,
      fileLabel: "Claude · ChatGPT · Gemini · Grok",
      language: "url",
      code: MCP_ENDPOINT_URL,
    },
    {
      id: `${slug}-mcp-json`,
      fileLabel: ".mcp.json / ~/.cursor/mcp.json",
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
  ];
}

export const MCP_CLIENT_PAGE_CONFIGS: Record<
  McpClientPageSlug,
  McpClientPageConfig
> = {
  "claude-code": {
    slug: "claude-code",
    kind: "client",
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
  },
  codex: {
    slug: "codex",
    kind: "client",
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
  },
  gemini: {
    slug: "gemini",
    kind: "client",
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
  },
  claude: {
    slug: "claude",
    kind: "client",
    routePath: "/features/mcp/claude",
    iconId: "claude",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    docsGuideHref: CLIENT_DOCS_HREFS.claude,
    relatedPageHref: "/features/mcp/claude-code",
    manualSnippets: [
      {
        id: "claude-desktop-url",
        fileLabel: "Customize → Connectors → Add → Custom → Web",
        language: "url",
        code: MCP_ENDPOINT_URL,
      },
    ],
  },
  chatgpt: {
    slug: "chatgpt",
    kind: "client",
    routePath: "/features/mcp/chatgpt",
    iconId: "chatgpt",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    docsGuideHref: CLIENT_DOCS_HREFS.chatgpt,
    visualOrder: ["recovery", "week", "fuel"],
    manualSnippets: [
      {
        id: "chatgpt-url",
        fileLabel: "chatgpt.com/plugins → + → Add custom MCP server",
        language: "url",
        code: MCP_ENDPOINT_URL,
      },
    ],
  },
  grok: {
    slug: "grok",
    kind: "client",
    routePath: "/features/mcp/grok",
    iconId: "grok",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    docsGuideHref: CLIENT_DOCS_HREFS.grok,
    manualSnippets: [
      {
        id: "grok-url",
        fileLabel: "grok.com/connectors",
        language: "url",
        code: MCP_ENDPOINT_URL,
      },
    ],
  },
  cursor: {
    slug: "cursor",
    kind: "client",
    routePath: "/features/mcp/cursor",
    iconId: "cursor",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    docsGuideHref: CLIENT_DOCS_HREFS.cursor,
    visualOrder: ["recovery", "week", "fuel"],
    manualSnippets: [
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
      {
        id: "cursor-url",
        fileLabel: "Endpoint",
        language: "url",
        code: MCP_ENDPOINT_URL,
      },
    ],
  },
  deepseek: {
    slug: "deepseek",
    kind: "client",
    routePath: "/features/mcp/deepseek",
    iconId: "dsh",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    docsGuideHref: CLIENT_DOCS_HREFS.deepseek,
    visualOrder: ["week", "fuel", "recovery"],
    manualSnippets: [
      {
        id: "deepseek-dsh-yaml",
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
      {
        id: "deepseek-mcp-json",
        fileLabel: "Cherry Studio · Cline · Cursor · OpenCode",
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
      {
        id: "deepseek-url",
        fileLabel: "Streamable HTTP Endpoint",
        language: "url",
        code: MCP_ENDPOINT_URL,
      },
    ],
  },
  garmin: {
    slug: "garmin",
    kind: "data-source",
    routePath: "/features/mcp/garmin",
    iconId: "anyMcp",
    sourceIconId: "garmin",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    docsGuideHref: CLIENT_DOCS_HREFS.garmin,
    visualOrder: ["week", "fuel", "recovery"],
    manualSnippets: createDataSourceSnippets("garmin"),
  },
  coros: {
    slug: "coros",
    kind: "data-source",
    routePath: "/features/mcp/coros",
    iconId: "anyMcp",
    sourceIconId: "coros",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    docsGuideHref: CLIENT_DOCS_HREFS.coros,
    visualOrder: ["week", "fuel", "recovery"],
    manualSnippets: createDataSourceSnippets("coros"),
  },
  "apple-health": {
    slug: "apple-health",
    kind: "data-source",
    routePath: "/features/mcp/apple-health",
    iconId: "anyMcp",
    sourceIconId: "appleHealth",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    docsGuideHref: CLIENT_DOCS_HREFS["apple-health"],
    visualOrder: ["recovery", "week", "fuel"],
    manualSnippets: createDataSourceSnippets("apple-health"),
  },
  "intervals-icu": {
    slug: "intervals-icu",
    kind: "data-source",
    routePath: "/features/mcp/intervals-icu",
    iconId: "anyMcp",
    sourceIconId: "intervals",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    docsGuideHref: CLIENT_DOCS_HREFS["intervals-icu"],
    visualOrder: ["week", "recovery", "fuel"],
    manualSnippets: createDataSourceSnippets("intervals-icu"),
  },
  strava: {
    slug: "strava",
    kind: "data-source",
    routePath: "/features/mcp/strava",
    iconId: "anyMcp",
    sourceIconId: "strava",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    docsGuideHref: CLIENT_DOCS_HREFS.strava,
    visualOrder: ["week", "fuel", "recovery"],
    manualSnippets: createDataSourceSnippets("strava"),
  },
  wahoo: {
    slug: "wahoo",
    kind: "data-source",
    routePath: "/features/mcp/wahoo",
    iconId: "anyMcp",
    sourceIconId: "wahoo",
    serverId: "trainingloadai",
    endpointUrl: MCP_ENDPOINT_URL,
    setupGuideUrl: MCP_SETUP_GUIDE_URL,
    docsGuideHref: CLIENT_DOCS_HREFS.wahoo,
    visualOrder: ["week", "fuel", "recovery"],
    manualSnippets: createDataSourceSnippets("wahoo"),
  },
} as const;

export function isMcpClientPageSlug(
  value: string | null | undefined,
): value is McpClientPageSlug {
  return Boolean(
    value && (MCP_CLIENT_PAGE_SLUGS as readonly string[]).includes(value),
  );
}

export function isMcpDataSourcePageSlug(
  value: string | null | undefined,
): value is McpDataSourcePageSlug {
  return Boolean(
    value && (MCP_DATA_SOURCE_PAGE_SLUGS as readonly string[]).includes(value),
  );
}

export function collectClientPageSnippets(
  config: McpClientPageConfig,
): McpClientSnippet[] {
  return [...config.manualSnippets];
}

export const MCP_CLIENT_ACCOUNT_HREF = "https://app.trainingload.ai/en/signup";

export function mcpClientAccountHref(lang: string): string {
  return `https://app.trainingload.ai/${lang}/signup`;
}

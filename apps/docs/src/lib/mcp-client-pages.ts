import {
  MCP_ENDPOINT_URL,
  MCP_SETUP_GUIDE_URL,
  type McpClientId,
  type McpClientSnippet,
  type McpDiagramClientId,
} from "@/lib/mcp-landing";

export const MCP_CLIENT_PAGE_SLUGS = [
  "claude-code",
  "codex",
  "gemini",
  "claude",
  "chatgpt",
  "grok",
  "cursor",
] as const;

export type McpClientPageSlug = (typeof MCP_CLIENT_PAGE_SLUGS)[number];

export const MCP_CLIENT_PAGE_PATHS = MCP_CLIENT_PAGE_SLUGS.map(
  (slug) => `/features/mcp/${slug}` as const,
);

export const MCP_DIAGRAM_SUBPAGE_HREFS: Partial<
  Record<McpDiagramClientId | McpClientId, `/features/mcp/${McpClientPageSlug}`>
> = {
  claude: "/features/mcp/claude",
  codex: "/features/mcp/codex",
  gemini: "/features/mcp/gemini",
  chatgpt: "/features/mcp/chatgpt",
  grok: "/features/mcp/grok",
  cursor: "/features/mcp/cursor",
};

export type McpClientVisualKey = "week" | "fuel" | "recovery";

export type McpClientPageConfig = {
  slug: McpClientPageSlug;
  routePath: `/features/mcp/${McpClientPageSlug}`;
  iconId: Extract<
    McpClientId,
    "claude" | "codex" | "gemini" | "chatgpt" | "grok" | "cursor"
  >;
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
};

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
  },
  claude: {
    slug: "claude",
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

export const MCP_CLIENT_ACCOUNT_HREF = "https://app.trainingload.ai/en/signup";

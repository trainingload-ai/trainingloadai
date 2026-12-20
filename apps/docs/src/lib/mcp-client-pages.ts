import {
  MCP_ENDPOINT_URL,
  MCP_SETUP_GUIDE_URL,
  type McpClientSnippet,
  type McpDiagramClientId,
} from "@/lib/mcp-landing";

export const MCP_CLIENT_PAGE_SLUGS = [
  "claude-code",
  "codex",
  "gemini",
] as const;

export type McpClientPageSlug = (typeof MCP_CLIENT_PAGE_SLUGS)[number];

export const MCP_CLIENT_PAGE_PATHS = MCP_CLIENT_PAGE_SLUGS.map(
  (slug) => `/features/mcp/${slug}` as const,
);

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
};

const CLIENT_DOCS_HREFS: Record<McpClientPageSlug, string> = {
  "claude-code": "/docs/mcp/clients/claude-code",
  codex: "/docs/mcp/clients/codex",
  gemini: "/docs/mcp/connect",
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

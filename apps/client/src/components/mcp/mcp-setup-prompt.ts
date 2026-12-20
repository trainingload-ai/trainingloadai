import { dshBearerFragment } from "@shared/dsh-setup";

const DEFAULT_PUBLIC_API_ORIGIN = "https://api.trainingload.ai";

function normalizeHttpOrigin(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export type ResolvedMcpEndpoints = {
  apiOrigin: string;
  mcpUrl: string;
  setupGuideUrl: string;
  openApiUrl: string;
};

/**
 * Resolves MCP server, public setup guide, and OpenAPI URLs strictly from
 * trusted deployment environment configuration (never from browser query
 * parameters and never hardcoding test tunnel domains).
 */
export function resolveMcpEndpoints(options?: {
  apiUrl?: string;
}): ResolvedMcpEndpoints {
  const configured =
    options?.apiUrl !== undefined
      ? options.apiUrl
      : process.env.NEXT_PUBLIC_API_URL;
  const apiOrigin =
    normalizeHttpOrigin(configured) ?? DEFAULT_PUBLIC_API_ORIGIN;

  return {
    apiOrigin,
    mcpUrl: `${apiOrigin}/mcp`,
    setupGuideUrl: `${apiOrigin}/mcp/setup.md`,
    openApiUrl: `${apiOrigin}/agent/gpt-actions/v1/openapi.json`,
  };
}

export function isLoopbackOriginUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]"
    );
  } catch {
    return false;
  }
}

export function isLanInsecureHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" && !isLoopbackOriginUrl(rawUrl);
  } catch {
    return false;
  }
}

export type LocalClientTabId =
  | "claudeCode"
  | "codex"
  | "cursor"
  | "gemini"
  | "workbuddy"
  | "deepseek"
  | "cherryStudio";

export const LOCAL_CLIENT_TABS: readonly LocalClientTabId[] = [
  "claudeCode",
  "codex",
  "cursor",
  "gemini",
  "workbuddy",
  "deepseek",
  "cherryStudio",
];

export function buildLocalClientSnippet(
  tab: LocalClientTabId,
  mcpEndpoint: string,
): string {
  switch (tab) {
    case "claudeCode":
      return [
        'export TRAININGLOADAI_MCP_TOKEN="tl_mcp_..."',
        `claude mcp add --transport http --scope user trainingloadai ${mcpEndpoint} --header "Authorization: Bearer \${TRAININGLOADAI_MCP_TOKEN}"`,
      ].join("\n");
    case "codex":
      return [
        "# ~/.codex/config.toml",
        "[mcp_servers.trainingloadai]",
        `url = "${mcpEndpoint}"`,
        'bearer_token_env_var = "TRAININGLOADAI_MCP_TOKEN"',
      ].join("\n");
    case "cursor":
      return JSON.stringify(
        {
          mcpServers: {
            trainingloadai: {
              url: mcpEndpoint,
              headers: {
                Authorization: "Bearer ${env:TRAININGLOADAI_MCP_TOKEN}",
              },
            },
          },
        },
        null,
        2,
      );
    case "gemini":
      return JSON.stringify(
        {
          mcpServers: {
            trainingloadai: {
              httpUrl: mcpEndpoint,
              headers: {
                Authorization: "Bearer ${TRAININGLOADAI_MCP_TOKEN}",
              },
            },
          },
        },
        null,
        2,
      );
    case "workbuddy":
      return JSON.stringify(
        {
          mcpServers: {
            trainingloadai: {
              type: "http",
              url: mcpEndpoint,
              headers: {
                Authorization: "Bearer ${TRAININGLOADAI_MCP_TOKEN}",
              },
            },
          },
        },
        null,
        2,
      );
    case "deepseek":
      return dshBearerFragment(mcpEndpoint);
    case "cherryStudio":
      return JSON.stringify(
        {
          mcpServers: {
            trainingloadai: {
              type: "streamableHttp",
              url: mcpEndpoint,
              headers: {
                Authorization: "Bearer ${TRAININGLOADAI_MCP_TOKEN}",
              },
            },
          },
        },
        null,
        2,
      );
  }
}

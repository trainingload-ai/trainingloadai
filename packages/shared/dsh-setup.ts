// Minimal Streamable HTTP MCP fragment for DeepSeek Harness (dsh) OAuth 2.1.
export function dshFragment(endpoint: string) {
  return [
    "# DeepSeek Harness (dsh) — Streamable HTTP MCP (OAuth 2.1)",
    "- id: mcp-trainingloadai",
    "  name: '@deepseek-ai/dsh-mcp-client'",
    "  config:",
    "    serverName: trainingloadai",
    "    transport: streamable-http",
    "    url: " + endpoint,
    "",
  ].join("\n");
}

// Minimal Streamable HTTP MCP fragment for DeepSeek Harness (dsh) Bearer Token (Desktop / Self-host).
export function dshBearerFragment(endpoint: string) {
  return [
    "- id: mcp-trainingloadai",
    "  name: '@deepseek-ai/dsh-mcp-client'",
    "  config:",
    "    serverName: trainingloadai",
    "    transport: streamable-http",
    "    url: " + endpoint,
    "    headers:",
    "      Authorization: Bearer ${TRAININGLOADAI_MCP_TOKEN}",
    "",
  ].join("\n");
}

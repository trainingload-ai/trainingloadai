import { dshBearerFragment } from '@shared/dsh-setup';
import { basicAnalysis, codexLogin } from '@shared/mcp-permissions';
import { agentGuide } from './mcp-agent-guide';
import type { McpDeploymentMode } from './ports/agent-capabilities-extensions.port';

function normalizeOrigin(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function isLoopbackOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]'
    );
  } catch {
    return false;
  }
}

export function resolveSetupGuideAppOrigin(
  apiOrigin: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const configuredApp = normalizeOrigin(env.NEXT_PUBLIC_APP_URL);
  if (configuredApp) return configuredApp;

  const normalizedApi = normalizeOrigin(apiOrigin);
  if (normalizedApi === 'https://api.trainingload.ai') {
    return 'https://app.trainingload.ai';
  }
  return normalizedApi ?? 'https://app.trainingload.ai';
}

function buildLocalMcpSetupGuideMarkdown(options: {
  apiOrigin: string;
  appOrigin: string;
}): string {
  const mcpUrl = `${options.apiOrigin}/mcp`;
  const settingsUrl = `${options.appOrigin}/settings/mcp`;
  const loopback = isLoopbackOrigin(options.apiOrigin);

  return [
    '# TrainingLoad.ai Local MCP Setup Guide for AI Agents',
    '',
    'Use this guide to connect **the exact local AI client/host you are currently running inside** to this local / self-hosted **TrainingLoad.ai** instance via MCP (Model Context Protocol) using a Personal Access Token (`Authorization: Bearer`).',
    '',
    '## Connection Details',
    '',
    `- **MCP Server Name**: \`trainingloadai\``,
    `- **MCP Server URL**: \`${mcpUrl}\``,
    '- **Transport**: Streamable HTTP',
    '- **Authentication**: Personal Access Token (`Authorization: Bearer ${TRAININGLOADAI_MCP_TOKEN}` — `tl_mcp_...`). Local / self-hosted mode does not use OAuth 2.1 Dynamic Client Registration.',
    `- **Token Management & Permissions**: \`${settingsUrl}\``,
    ...(loopback
      ? [
          '- **Localhost Note**: This endpoint binds to local loopback (`127.0.0.1` / `localhost`). Local desktop and CLI AI clients on this machine can connect directly; cloud web AI hosts (ChatGPT Web, Claude Web, Gemini Web, Grok Web) cannot reach `127.0.0.1` directly.',
        ]
      : []),
    '',
    '## Mandatory Rules for the AI Agent',
    '',
    '1. **Configure ONLY your own host client**: Inspect your own runtime environment and local config files first. Never open a browser to configure another web AI.',
    `2. **Inspect and reuse existing config**: Before adding anything, check whether an MCP server pointing to \`${mcpUrl}\` is already configured. Reuse it instead of adding a duplicate.`,
    '3. **Never overwrite unrelated configs**: If a server named `trainingloadai` already exists and points to a different URL (for example the cloud `https://api.trainingload.ai/mcp`), never overwrite it—ask the user or use a distinct name such as `trainingloadai-local`.',
    '4. **Never ask for or log raw tokens in chat**: Ask the user to create a personal token (`tl_mcp_...`) at `' +
      settingsUrl +
      '` and store it privately in `TRAININGLOADAI_MCP_TOKEN` or the client’s local config/secret store.',
    '5. **Read-only post-connect verification only**: Call `tools/list` and `get_connection_status` to confirm the token’s granted scopes. Never mutate calendar or memory during setup.',
    '',
    '## Client-Specific Setup (Bearer Token)',
    '',
    'First ask the user to export their personal token locally (or fill it directly in the local client config):',
    '```sh',
    'export TRAININGLOADAI_MCP_TOKEN="tl_mcp_..."',
    '```',
    '',
    '### Claude Code (CLI)',
    '```sh',
    `claude mcp add --transport http --scope user trainingloadai ${mcpUrl} --header "Authorization: Bearer \${TRAININGLOADAI_MCP_TOKEN}"`,
    '```',
    '',
    '### Codex (CLI)',
    'Add to `~/.codex/config.toml`:',
    '```toml',
    '[mcp_servers.trainingloadai]',
    `url = "${mcpUrl}"`,
    'bearer_token_env_var = "TRAININGLOADAI_MCP_TOKEN"',
    '```',
    '',
    '### DeepSeek Harness (dsh)',
    'Assumes `@deepseek-ai/dsh-mcp-client` is already installed. Add the minimal entry to your local `dsh` config:',
    '```yaml',
    dshBearerFragment(mcpUrl),
    '```',
    '',
    '### Cursor',
    'Add to `~/.cursor/mcp.json` (preserving existing entries):',
    '```json',
    '{',
    '  "mcpServers": {',
    '    "trainingloadai": {',
    `      "url": "${mcpUrl}",`,
    '      "headers": {',
    '        "Authorization": "Bearer ${env:TRAININGLOADAI_MCP_TOKEN}"',
    '      }',
    '    }',
    '  }',
    '}',
    '```',
    '',
    '### Gemini CLI',
    'Add to `~/.gemini/settings.json` (preserving existing entries):',
    '```json',
    '{',
    '  "mcpServers": {',
    '    "trainingloadai": {',
    `      "httpUrl": "${mcpUrl}",`,
    '      "headers": {',
    '        "Authorization": "Bearer ${TRAININGLOADAI_MCP_TOKEN}"',
    '      }',
    '    }',
    '  }',
    '}',
    '```',
    '',
    '### WorkBuddy / Local JSON MCP Clients',
    'Add to `~/.workbuddy/mcp.json` or your host’s `mcp_config.json` (preserving existing entries):',
    '```json',
    '{',
    '  "mcpServers": {',
    '    "trainingloadai": {',
    '      "type": "http",',
    `      "url": "${mcpUrl}",`,
    '      "headers": {',
    '        "Authorization": "Bearer ${TRAININGLOADAI_MCP_TOKEN}"',
    '      }',
    '    }',
    '  }',
    '}',
    '```',
    '',
    '### Cherry Studio / Streamable HTTP Clients',
    `- **Type**: \`streamableHttp\``,
    `- **URL**: \`${mcpUrl}\``,
    '- **Header**: `Authorization: Bearer <your tl_mcp_... token>`',
    '',
    '## Verification Checklist',
    '',
    agentGuide(),
  ].join('\n');
}

export function buildMcpSetupGuideMarkdown(options: {
  apiOrigin: string;
  appOrigin?: string;
  mode?: McpDeploymentMode;
}): string {
  const apiOrigin =
    normalizeOrigin(options.apiOrigin) ?? 'https://api.trainingload.ai';
  const appOrigin =
    normalizeOrigin(options.appOrigin) ?? resolveSetupGuideAppOrigin(apiOrigin);

  if (options.mode === 'local') {
    return buildLocalMcpSetupGuideMarkdown({ apiOrigin, appOrigin });
  }

  const mcpUrl = `${apiOrigin}/mcp`;
  const protectedResourceUrl = `${apiOrigin}/.well-known/oauth-protected-resource/mcp`;
  const authServerMetadataUrl = `${apiOrigin}/.well-known/oauth-authorization-server`;
  const openApiUrl = `${apiOrigin}/agent/gpt-actions/v1/openapi.json`;
  const settingsUrl = `${appOrigin}/settings/mcp`;

  return [
    '# TrainingLoad.ai MCP Setup Guide for AI Agents',
    '',
    'Use this guide to connect **the exact AI client/host you are currently running inside** to TrainingLoad.ai via MCP (Model Context Protocol).',
    '',
    '## Step 1: Identify Yourself (Your Current Host Client) First',
    '',
    '**CRITICAL**: You are configuring **ONLY yourself — the exact local client, desktop app, CLI, or web UI currently running this conversation** (for example: **DeepSeek Harness / `dsh`**, **Antigravity**, **Codex CLI**, **Claude Code / Desktop**, **Cursor**, **VS Code**, **Gemini CLI**, **opencode**, **WorkBuddy**, or a web-only chat UI).',
    '',
    '- **Verify your own host identity before acting**: Inspect your own runtime environment variables, running process, and local config/plugin directories to confirm which host you are running inside:',
    '  - **DeepSeek Harness (`dsh` desktop / CLI)**: Look for `~/.dsh`, `cordis.patch.yml` / `cordis.yml`, desktop `dsh` plugin/MCP configuration, `@deepseek-ai/dsh-mcp-client`, or `DSH_*` / Cordis runtime signals → **Jump directly to `### DeepSeek Harness (dsh)` below.**',
    '  - **WorkBuddy**: Look for `~/.workbuddy/mcp.json` → **Jump to `### WorkBuddy`.**',
    '  - **Antigravity / Local JSON MCP hosts (Antigravity, local JSON desktop agents)**: Look for your host’s local `mcp_config.json` (or JSON MCP settings) → **Jump to `### Antigravity / Local JSON MCP Clients`.**',
    '  - **Codex CLI**: Look for `~/.codex` or `codex mcp list` → **Jump to `### Codex (CLI)`.**',
    '  - **Claude Code / Claude Desktop**: Look for `claude mcp list`, `~/.claude`, or Claude Desktop MCP config → **Jump to `### Claude Code (CLI)` or `### Claude (Web / Desktop)`.**',
    '  - **Cursor**: Look for `~/.cursor/mcp.json` → **Jump to `### Cursor`.**',
    '  - **Gemini CLI**: Look for `~/.gemini/settings.json` or `/mcp auth` → **Jump to `### Gemini CLI`.**',
    '  - **VS Code**: Running inside VS Code MCP host → **Jump to `### VS Code`.**',
    '  - **opencode**: Look for `opencode.json` → **Jump to `### opencode`.**',
    '  - **Web-only chat UI (ChatGPT Web, Claude Web, Gemini Web, Grok Web — no shell/file access)**: Follow ONLY the matching web section below, give the user the exact manual steps, and wait for confirmation.',
    '- **NEVER use browser automation to configure a different web AI**: Even if you have a browser tool (Chrome / Playwright / headless browser) and even if Chrome happens to have ChatGPT, Gemini, Claude, or Grok open in a tab, **NEVER open Chrome or click through another web AI’s settings to configure MCP on its behalf**. You are NOT that browser tab—configure your own host (or stop and tell the user the exact manual steps for your own host if you cannot edit its config directly).',
    '',
    '## Connection Details',
    '',
    `- **MCP Server URL**: \`${mcpUrl}\``,
    '- **Transport**: Streamable HTTP',
    '- **Authentication**: OAuth 2.1 (PKCE S256 + Dynamic Client Registration). Personal Access Token (`Authorization: Bearer`) is only for clients that do not support OAuth.',
    `- **Protected Resource Metadata**: \`${protectedResourceUrl}\``,
    `- **OAuth Authorization Server Metadata**: \`${authServerMetadataUrl}\``,
    `- **Custom GPT Actions OpenAPI 3.1**: \`${openApiUrl}\``,
    `- **User Settings & Token Page**: \`${settingsUrl}\``,
    '',
    '## Mandatory Rules for the AI Agent',
    '',
    '1. **Configure ONLY your own host client (Step 1 above)**: Confirm your host identity from your own environment/config directory first, and determine whether you can natively run CLI commands or edit your own host’s local MCP config/plugin files. Never hijack Chrome or a browser tool to configure another web AI (such as Gemini Web or ChatGPT Web).',
    `2. **Inspect and reuse existing config**: Before adding anything, check whether an MCP server pointing to \`${mcpUrl}\` is already configured. If found, reuse it instead of adding a duplicate.`,
    '3. **Never overwrite unrelated configs**: If a server named `trainingloadai` already exists and points to a different URL, never overwrite it—ask the user or use a distinct name such as `trainingload-ai`.',
    '4. **Never pretend setup succeeded**: If you cannot add the MCP server directly (for example in ChatGPT Web, Claude Web, Gemini Web, Grok Web, or a desktop host whose MCP config is locked), give the user the exact manual steps for your own client and wait for them to confirm.',
    '5. **User completes OAuth; never ask for secrets**: Let the user sign in and approve OAuth permissions themselves in their browser. Never ask the user to paste passwords, OAuth tokens, personal access tokens, or account credentials into chat.',
    '6. **Read-only post-connect verification only**: Use tools/list and get_connection_status to verify the actual scopes. Never write or sync workouts during setup.',
    '',
    'OAuth discovery advertises all 11 supported MCP scopes while keeping sensitive and write scopes unchecked by default on the TrainingLoad.ai consent page.',
    '- **Clients that configure only the MCP URL without a `--scopes` flag (Antigravity, Gemini CLI, Cursor, VS Code, Claude Code/Desktop, opencode, WorkBuddy)**: Save the MCP URL (reusing any existing entry for this URL), then ask the user to click **Authenticate** / **Connect** (or run `/mcp` / `/mcp auth`) and select their target preset or permission switches directly on the TrainingLoad.ai consent page. Never block, refuse authorization, or tell the user to switch clients because `--scopes` is not supported in config.',
    '- **Web-only chat UIs without local config access (Gemini Web, ChatGPT Web, Claude Web, Grok Web)**: Give clear manual steps to add the MCP URL and select the desired permissions on the TrainingLoad.ai consent page, then wait for confirmation.',
    '- **CLIs with explicit `--scopes` (Codex CLI)**: Adding the URL starts OAuth discovery automatically; pass `--scopes` with `codex mcp login` only when requesting a narrower scope set or updating permissions with user approval.',
    'Do not log out, replace credentials or retry writes automatically.',
    `If a client shows only 403 or TOOL_AGENT_CONSENT_MISSING, check the matching connection and call log at ${settingsUrl}. With approval, reconnect in the original client or replace a personal token. Never replay writes automatically. If a response is lost, check saved data and delivery status first.`,
    'If changing permissions, include the grants the user wants to keep. Consent replaces the previous selection. Request additional scopes only with user approval.',
    '',
    '## Client-Specific Setup',
    '',
    '### DeepSeek Harness (dsh)',
    '1. First inspect your local DeepSeek Harness (`dsh`) MCP configuration (for example `~/.dsh`, `cordis.patch.yml`, `cordis.yml`, or the desktop app’s MCP plugin config). Do NOT open Chrome or try to configure Gemini Web / ChatGPT Web.',
    `2. Reuse an existing entry pointing to \`${mcpUrl}\`, or add one \`@deepseek-ai/dsh-mcp-client\` entry (\`serverName: trainingloadai\`, \`transport: streamable-http\`, \`url: ${mcpUrl}\`) and let the user complete browser OAuth sign-in on the TrainingLoad.ai consent page.`,
    `3. Only if an older \`dsh\` build does not support OAuth, ask the user to create a short-lived personal token at ${settingsUrl} and load it privately via a local \`TRAININGLOADAI_MCP_TOKEN\` environment variable. Never paste tokens into chat or shared config.`,
    '',
    '### WorkBuddy',
    '1. Inspect `~/.workbuddy/mcp.json` and preserve all existing entries.',
    `2. Reuse an existing entry pointing to \`${mcpUrl}\`, or add \`trainingloadai\` without overwriting an unrelated \`trainingloadai\` entry (\`"type": "http"\` or \`"type": "streamableHttp"\` both work):`,
    '```json',
    '{',
    '  "mcpServers": {',
    '    "trainingloadai": {',
    '      "type": "http",',
    `      "url": "${mcpUrl}"`,
    '    }',
    '  }',
    '}',
    '```',
    '3. Ask the user to click **Connect / 连接** on the `trainingloadai` card in WorkBuddy to complete OAuth sign-in and choose their desired preset or switches on the TrainingLoad.ai consent page.',
    '',
    '### Antigravity / Local JSON MCP Clients',
    '1. Inspect the client’s MCP config file (for example `mcp_config.json`) and preserve all existing entries.',
    `2. Reuse an existing entry pointing to \`${mcpUrl}\`, or add \`trainingloadai\` with that URL (using the client’s supported URL field such as \`serverUrl\` or \`url\`) without overwriting an unrelated \`trainingloadai\` entry.`,
    '3. Ask the user to click **Authenticate** / **Connect** in the client UI and choose their desired preset or switches on the TrainingLoad.ai consent page (all 11 MCP scopes are selectable there, with sensitive and write permissions off by default). Do not refuse authorization or ask the user to switch clients because `--scopes` is unsupported.',
    '',
    '### Codex (CLI)',
    '1. Check existing servers with `codex mcp list`.',
    '2. If not already configured for this URL, run:',
    '```sh',
    `codex mcp add trainingloadai --url ${mcpUrl}`,
    '```',
    '3. Adding a server can start OAuth automatically. Do not run login again if authentication succeeded. Reuse the existing server and check access with an approved read. Listed tools may still require additional permission.',
    `4. Only if sign-in did not start, credentials expired or permissions must change, ask the user first. Run \`${codexLogin(basicAnalysis)}\` with the actual server name and the exact scopes the user wants to keep and add. Check the consent page before approving. A new registration can create a separate connection. Never silently log out.`,
    '',
    '5. Respect enabled_tools and disabled_tools. A weekly-only allowlist needs review_training. Never broaden it without permission.',
    '',
    '### Claude Code (CLI)',
    '1. Check existing servers with `claude mcp list`.',
    '2. If not already configured for this URL, run:',
    '```sh',
    `claude mcp add --transport http --scope user trainingloadai ${mcpUrl}`,
    '```',
    '3. If OAuth sign-in does not start automatically, run `/mcp` inside Claude Code and choose the server to authenticate.',
    '',
    '### Gemini CLI',
    'Use httpUrl and an explicit includeTools allowlist such as ["review_training"]. Keep trust off. Check existing names and URLs before adding. Use /mcp auth with the actual server name if authorization is needed, and select the desired permissions directly on the TrainingLoad.ai consent page.',
    '',
    '### Cursor',
    '1. Inspect `~/.cursor/mcp.json` and preserve all existing entries.',
    '2. Add a remote entry without overwriting an unrelated `trainingloadai` entry:',
    '```json',
    '{',
    '  "mcpServers": {',
    '    "trainingloadai": {',
    `      "url": "${mcpUrl}"`,
    '    }',
    '  }',
    '}',
    '```',
    '3. Reload MCP servers and let the user complete OAuth sign-in.',
    '',
    '### VS Code',
    '1. Open the Command Palette and run **MCP: Add Server** → **HTTP**.',
    `2. Enter \`${mcpUrl}\` and complete OAuth sign-in when prompted.`,
    '',
    '### opencode',
    '1. Inspect `opencode.json` and preserve existing entries.',
    `2. Add \`mcp.trainingloadai\` with \`"type": "remote"\` and \`"url": "${mcpUrl}"\` (or run \`opencode mcp add trainingloadai --url ${mcpUrl}\`), then run \`opencode mcp auth trainingloadai\` if OAuth sign-in does not start automatically.`,
    '',
    '### Other Remote HTTP MCP Hosts (Windsurf, Cline, Roo Code, Zed, Kiro, Cherry Studio, Qwen Code, Goose, Raycast, Perplexity)',
    `- **Windsurf**: In \`mcp_config.json\`, use \`"serverUrl": "${mcpUrl}"\` (not \`url\`) under \`mcpServers.trainingloadai\`, then complete OAuth sign-in.`,
    `- **Cline / Roo Code**: Add a remote \`"type": "streamable-http"\` server pointing to \`${mcpUrl}\` (or \`cline mcp add trainingloadai ${mcpUrl} --transport http\`) and click **Authenticate**.`,
    `- **Zed**: In \`settings.json\`, add \`"context_servers": { "trainingloadai": { "url": "${mcpUrl}" } }\` (omit static \`Authorization\` header to trigger OAuth 2.1).`,
    `- **Kiro**: Add \`mcpServers.trainingloadai\` with \`"url": "${mcpUrl}"\` in \`~/.kiro/settings/mcp.json\` and complete browser OAuth sign-in.`,
    `- **Qwen Code**: Run \`qwen mcp add --transport http trainingloadai ${mcpUrl}\` or set \`"httpUrl": "${mcpUrl}"\` (not \`url\`) in \`~/.qwen/settings.json\`, then authenticate via \`/mcp\`.`,
    `- **Goose**: In \`~/.config/goose/config.yaml\`, add an extension with \`type: streamable_http\` and \`uri: "${mcpUrl}"\` (not \`url\`), then complete OAuth sign-in.`,
    `- **Cherry Studio / Chatbox**: Add a Streamable HTTP server (\`"type": "streamableHttp"\`) pointing to \`${mcpUrl}\`. Use OAuth if supported by your build; otherwise create a short-lived personal token at ${settingsUrl}.`,
    `- **Raycast**: Run **Install MCP Server** → **HTTP** → \`${mcpUrl}\` with **Dynamic** OAuth.`,
    `- **Perplexity (Web / Mac app)**: Open **Connectors → Add custom → Add MCP connector (Remote)**, enter \`${mcpUrl}\` with Streamable HTTP + OAuth.`,
    '',
    '### ChatGPT (Web — ONLY if you are running inside chatgpt.com)',
    '1. Open `https://chatgpt.com/plugins`, click **`+`**, and choose **Add custom MCP server** (older menus may list this under **Settings → Apps & Connectors**).',
    `2. Enter a name (for example \`TrainingLoad.ai\`), set the server URL to \`${mcpUrl}\`, choose **OAuth** authentication, confirm creation, then install and complete OAuth authorization.`,
    '3. In a new chat, select the TrainingLoad.ai plugin from the composer/plugins picker before sending your prompt.',
    '4. If the `+` / **Add custom MCP server** entry is missing, note that custom MCP connectors depend on account and workspace policy. Business requires an admin or owner. Enterprise/Edu may delegate creation.',
    `5. Custom GPT Actions is separate and requires independent import and callback testing. Import the OpenAPI 3.1 schema URL \`${openApiUrl}\`.`,
    '6. If newly added tools do not appear later, open **Plugins → Manage app → Refresh tools** or reconnect.',
    '   - Official references: `https://developers.openai.com/plugins/build/app-quickstart#connect-your-mcp-server-in-chatgpt` and `https://help.openai.com/en/articles/12584461`.',
    '',
    '### Claude (Web / Desktop — ONLY if you are running inside Claude)',
    '1. Open **Customize → Connectors → Add → Custom → Web** (older versions may show **Customize → Connectors → Add custom connector**).',
    `2. Enter URL: \`${mcpUrl}\` and approve the requested OAuth permissions.`,
    '   - Official reference: `https://support.claude.com/en/articles/11176164`.',
    '',
    '### Gemini (Web, then mobile — ONLY if you are running inside gemini.google.com)',
    'A personal US account, age 18+, History on and English are required. Connect on the web, then use @ to select the app in chat.',
    '1. Open `gemini.google.com` → **Settings → Connected Apps** (in some accounts nested inside **Personal Intelligence**) → **Custom apps** (older menus may show **Customize → Connectors → + Custom**).',
    `2. Enter URL: \`${mcpUrl}\`, click **Next**, and complete OAuth sign-in.`,
    '3. With user approval only, if permissions changed, access was revoked or the app no longer prompts, disconnect the custom app in Gemini, then select Add or Connect on the existing entry. Verify the URL and approve again. A saved entry alone does not grant access.',
    '   - Official reference: `https://support.google.com/gemini/answer/17209137?hl=en`.',
    '',
    '### Grok (Web — ONLY if you are running inside grok.com)',
    '1. Open `grok.com` → **Connectors → Add Custom MCP Server**.',
    `2. Enter URL: \`${mcpUrl}\` and complete OAuth sign-in.`,
    '',
    '### Clients without OAuth or setup access',
    `Ask the user to create a short-lived personal token at ${settingsUrl} with the minimal scopes needed (such as activity:read for a weekly review; write permissions are off by default). Configure it locally in the client’s secret store. Never paste tokens into chat.`,
    '',
    '## Verification Checklist',
    '',
    agentGuide(),
  ].join('\n');
}

import {
  allowedTokenScopes,
  defaultTokenScopes,
} from '@shared/mcp-permissions';

export const MCP_ACCESS_TOKEN_PREFIX = 'tl_mcp_';
export const MCP_ACCESS_TOKEN_RANDOM_BYTES = 32;
export const MCP_ACCESS_TOKEN_DISPLAY_PREFIX_LENGTH = 15;
export const MCP_ACCESS_TOKEN_REGEX = /^tl_mcp_[A-Za-z0-9_-]{43}$/;

export const MCP_PAT_MAX_ACTIVE_TOKENS_PER_USER = 20;
export const MCP_PAT_DEFAULT_EXPIRES_IN_DAYS = 90;
export const MCP_PAT_MAX_EXPIRES_IN_DAYS = 365;
export const MCP_PAT_LAST_USED_THROTTLE_MS = 60_000;

export const MCP_PAT_ALLOWED_SCOPES = allowedTokenScopes;

export const MCP_PAT_ALLOWED_SCOPE_SET: ReadonlySet<string> = new Set(
  MCP_PAT_ALLOWED_SCOPES,
);

/**
 * Default read-only scopes for newly minted Personal MCP Access Tokens.
 * Sensitive reads and proposals require affirmative selection.
 */
export const MCP_PAT_DEFAULT_SCOPES: readonly string[] = defaultTokenScopes;

export function settingsMcpTokensUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const origin =
    env.CLIENT_PUBLIC_URL?.trim() ||
    env.SELF_HOST_SITE_ADDRESS?.trim() ||
    env.NEXT_PUBLIC_APP_URL?.trim() ||
    'https://www.trainingload.ai';
  try {
    return new URL('/settings/mcp', origin).href;
  } catch {
    return 'https://www.trainingload.ai/settings/mcp';
  }
}

export type PersonalTokenScopeErrorDetails = {
  message: string;
  details: {
    authMethod: 'personal_access_token';
    requiredScopes: string[];
    agentNextAction: 'ask_user_to_reissue_personal_token';
    settingsUrl: string;
    requiredUserSteps: string[];
  };
};

export function buildPersonalTokenScopeError(
  missingScopes: readonly string[],
): PersonalTokenScopeErrorDetails {
  const scopes = [...new Set(missingScopes)];
  const scopeList = scopes.join(', ') || 'required scope';
  const settingsUrl = settingsMcpTokensUrl();
  return {
    message: `Your personal MCP access token is missing required scope(s): ${scopeList}. Personal access tokens have fixed scopes and cannot use OAuth step-up authorization. Create a new personal MCP access token with ${scopeList} enabled at ${settingsUrl}, update your client Bearer token, and retry.`,
    details: {
      authMethod: 'personal_access_token',
      requiredScopes: scopes,
      agentNextAction: 'ask_user_to_reissue_personal_token',
      settingsUrl,
      requiredUserSteps: [
        `Open Trainingload.ai MCP access token settings: ${settingsUrl}`,
        `Create a new personal MCP access token with ${scopeList} enabled.`,
        'Replace the Authorization Bearer token in your agent client configuration and retry.',
      ],
    },
  };
}

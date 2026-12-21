export const MCP_ANALYTICS_PORT = Symbol('MCP_ANALYTICS_PORT');

export const NON_BUSINESS_MCP_TOOLS = [
  'get_connection_status',
  'get_bridge_guide',
] as const;

const NON_BUSINESS_TOOL_SET = new Set<string>(NON_BUSINESS_MCP_TOOLS);

export function isBusinessMcpTool(toolName: string): boolean {
  return !NON_BUSINESS_TOOL_SET.has(toolName);
}

export type McpInitializedAnalyticsEvent = {
  userId: string;
  clientId: string | null;
  tokenId?: string;
  clientName: string;
  clientVersion?: string;
  protocolVersion?: string;
  authMethod: 'oauth2' | 'personal_access_token';
  requestId?: string;
};

export type McpToolCalledAnalyticsEvent = {
  userId: string;
  clientId: string | null;
  tokenId?: string;
  clientName?: string;
  userAgent?: string;
  toolName: string;
  authMethod: 'oauth2' | 'personal_access_token';
  outcome: 'success' | 'error';
  errorCode?: string;
  durationMs: number;
  requestId?: string;
  isBusinessTool: boolean;
};

export type McpAuthFailedAnalyticsEvent = {
  reason: 'invalid_token' | 'insufficient_scope' | 'verification_unavailable';
  authMethod: 'oauth2' | 'personal_access_token' | 'unknown';
  missingScopeCount: number;
  requestId?: string;
};

export interface McpAnalyticsPort {
  trackInitialized(event: McpInitializedAnalyticsEvent): void | Promise<void>;
  trackToolCalled(event: McpToolCalledAnalyticsEvent): void | Promise<void>;
  trackAuthFailed(event: McpAuthFailedAnalyticsEvent): void | Promise<void>;
}

export const NOOP_MCP_ANALYTICS_PORT: McpAnalyticsPort = {
  trackInitialized() {},
  trackToolCalled() {},
  trackAuthFailed() {},
};

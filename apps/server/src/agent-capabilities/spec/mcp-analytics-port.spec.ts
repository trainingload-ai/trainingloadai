import { describe, expect, it, jest } from '@jest/globals';

jest.mock('better-auth/oauth2', () => ({
  verifyBearerToken: jest.fn(),
}));
jest.mock('@thallesp/nestjs-better-auth', () => ({
  AllowAnonymous: () => () => undefined,
}));

import {
  isBusinessMcpTool,
  NOOP_MCP_ANALYTICS_PORT,
  type McpAnalyticsPort,
} from '../ports/mcp-analytics.port';
import { McpController } from '../mcp.controller';
import { CapabilityExecutorService } from '../capability-executor.service';
import { CapabilityObservabilityService } from '../capability-observability.service';
import { McpServerService } from '../mcp-server.service';
import { runWithRequestContext } from '@/observability/request-context';
import { z } from 'zod';

describe('MCP_ANALYTICS_PORT & requestId propagation', () => {
  it('classifies connection checks and bridge guides as non-business tools', () => {
    expect(isBusinessMcpTool('get_connection_status')).toBe(false);
    expect(isBusinessMcpTool('get_bridge_guide')).toBe(false);
    expect(isBusinessMcpTool('review_training')).toBe(true);
    expect(isBusinessMcpTool('list_activities')).toBe(true);
  });

  it('defaults to a silent no-op port with zero external calls', async () => {
    await expect(
      NOOP_MCP_ANALYTICS_PORT.trackInitialized({
        userId: 'u1',
        clientId: null,
        clientName: 'claude',
        authMethod: 'personal_access_token',
      }),
    ).toBeUndefined();
    await expect(
      NOOP_MCP_ANALYTICS_PORT.trackToolCalled({
        userId: 'u1',
        clientId: null,
        toolName: 'review_training',
        authMethod: 'personal_access_token',
        outcome: 'success',
        durationMs: 12,
        isBusinessTool: true,
      }),
    ).toBeUndefined();
    await expect(
      NOOP_MCP_ANALYTICS_PORT.trackAuthFailed({
        reason: 'invalid_token',
        authMethod: 'personal_access_token',
        missingScopeCount: 0,
      }),
    ).toBeUndefined();
  });

  it('reports MCP auth failures without exposing bearer tokens and carries requestId', async () => {
    const analytics: McpAnalyticsPort = {
      trackInitialized: jest.fn(),
      trackToolCalled: jest.fn(),
      trackAuthFailed: jest.fn(),
    };
    const bearer = {
      verifyRequestDetailed: jest.fn(async () => ({
        ok: false as const,
        reason: 'insufficient_scope' as const,
        authMethod: 'oauth2' as const,
        missingScopes: ['plan:read', 'health:read'],
      })),
      unauthorizedHeader: jest.fn(() => 'Bearer error="insufficient_scope"'),
      hasOAuthSupport: () => true,
    };
    const controller = new McpController(
      bearer as never,
      { handle: jest.fn() } as never,
      'cloud',
      analytics,
    );

    const status = jest.fn().mockReturnThis();
    const setHeader = jest.fn().mockReturnThis();
    const json = jest.fn().mockReturnThis();

    await runWithRequestContext(
      { requestId: 'mcp-auth-req-001', startedAt: Date.now() },
      () =>
        controller.handle(
          'Bearer tl_mcp_TOP_SECRET_CANARY_999',
          {
            headers: {
              'content-type': 'application/json',
              host: 'api.trainingload.ai',
            },
          } as never,
          { status, setHeader, json } as never,
        ),
    );

    expect(status).toHaveBeenCalledWith(403);
    expect(analytics.trackAuthFailed).toHaveBeenCalledWith({
      reason: 'insufficient_scope',
      authMethod: 'oauth2',
      missingScopeCount: 2,
      requestId: 'mcp-auth-req-001',
    });
    expect(JSON.stringify((analytics.trackAuthFailed as jest.Mock).mock.calls)).not.toContain(
      'tl_mcp_TOP_SECRET_CANARY_999',
    );
  });

  it('reports tool executions asynchronously without blocking or including raw tool arguments', async () => {
    let releaseAnalytics!: () => void;
    const analytics: McpAnalyticsPort = {
      trackInitialized: jest.fn(),
      trackToolCalled: jest.fn(
        () =>
          new Promise<void>((resolve) => {
            releaseAnalytics = resolve;
          }),
      ),
      trackAuthFailed: jest.fn(),
    };
    const definition = {
      name: 'review_training',
      title: 'Review training',
      description: 'Review training load',
      inputSchema: z.object({ note: z.string().optional() }),
      outputSchema: z.object({ summary: z.string() }),
      requiredScopes: ['training:read'],
      execute: jest.fn(async () => ({ summary: 'private athlete summary' })),
    };
    const catalog = {
      get: () => definition,
    };
    const policy = {
      evaluate: () => ({ allowed: true }),
    };
    const results = {
      success: (_definition: unknown, structuredContent: Record<string, unknown>) => ({
        content: [{ type: 'text' as const, text: JSON.stringify(structuredContent) }],
        structuredContent,
      }),
      error: (code: string, message: string) => ({
        isError: true,
        content: [{ type: 'text' as const, text: `${code}: ${message}` }],
      }),
      validationMessage: () => 'invalid',
    };
    const guard = {
      enter: async () => ({ release: async () => undefined }),
      runPlanWrite: async (_c: unknown, _n: string, _a: unknown, fn: () => unknown) => fn(),
    };
    const audit = {
      record: jest.fn(async () => undefined),
    };
    const executor = new CapabilityExecutorService(
      catalog as never,
      policy as never,
      results as never,
      guard as never,
      audit as never,
      new CapabilityObservabilityService(),
      analytics,
    );

    const result = await executor.call(
      'review_training',
      { note: 'secret athlete journal text' },
      {
        userId: 'user-1',
        clientId: 'claude-client',
        clientName: 'Claude Desktop',
        scopes: ['training:read'],
        authMethod: 'oauth2',
        requestId: 'mcp-exec-req-002',
        authChallenge: () => 'Bearer',
      },
    );

    // Must have returned even though trackToolCalled promise is still pending!
    expect(result.isError).toBeUndefined();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({ requestId: 'mcp-exec-req-002' }),
        toolName: 'review_training',
        outcome: 'success',
      }),
    );
    expect(analytics.trackToolCalled).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        clientId: 'claude-client',
        clientName: 'Claude Desktop',
        toolName: 'review_training',
        authMethod: 'oauth2',
        outcome: 'success',
        requestId: 'mcp-exec-req-002',
        isBusinessTool: true,
      }),
    );
    const serialized = JSON.stringify(
      (analytics.trackToolCalled as jest.Mock).mock.calls,
    );
    expect(serialized).not.toContain('secret athlete journal text');
    expect(serialized).not.toContain('private athlete summary');
    releaseAnalytics();
  });

  it('reports initialize handshake metadata and propagates ALS x-request-id in McpServerService', async () => {
    const analytics: McpAnalyticsPort = {
      trackInitialized: jest.fn(),
      trackToolCalled: jest.fn(),
      trackAuthFailed: jest.fn(),
    };
    const service = new McpServerService(
      {} as never,
      { definitions: () => [], listTools: () => [] } as never,
      {} as never,
      analytics,
    );

    const request = new Request('http://localhost:3001/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'user-agent': 'ClaudeDesktop/1.2.3',
        // Invalid inbound header must never override normalized ALS requestId.
        'x-request-id': 'bad id with spaces!?',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'Claude Desktop', version: '1.2.3' },
        },
      }),
    });

    const response = await runWithRequestContext(
      { requestId: 'mcp-init-req-003', startedAt: Date.now() },
      () =>
        service.fetch(
          request,
          {
            user: { id: 'user-init' },
            clientId: 'claude-oauth',
            scopes: ['profile:read'],
            authMethod: 'oauth2',
          } as never,
          {
            token: 'unused',
            clientId: 'claude-oauth',
            scopes: ['profile:read'],
          },
        ),
    );
    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(analytics.trackInitialized).toHaveBeenCalledWith({
      userId: 'user-init',
      clientId: 'claude-oauth',
      tokenId: undefined,
      clientName: 'Claude Desktop',
      clientVersion: '1.2.3',
      protocolVersion: '2025-11-25',
      authMethod: 'oauth2',
      requestId: 'mcp-init-req-003',
    });
    await service.onModuleDestroy();
  });
});

import { describe, expect, it, jest } from '@jest/globals';

jest.mock('better-auth/oauth2', () => ({
  verifyBearerToken: jest.fn(),
}));
jest.mock('@thallesp/nestjs-better-auth', () => ({
  AllowAnonymous: () => () => undefined,
}));
import {
  allPermissions,
  basicAnalysis,
  canApproveMcp,
  defaultTokenScopes,
  effectiveMcpScopes,
  readOnly,
} from '@shared/mcp-permissions';
import { dshBearerFragment, dshFragment } from '@shared/dsh-setup';
import { AgentBearerAuthService } from '../auth/agent-bearer-auth.service';
import { settingsMcpTokensUrl } from '../auth/mcp-access-token.constants';
import { PlanSyncPlatformRegistry } from '../plan-sync/plan-sync-platform.registry';
import { planSyncPlatformCapabilitiesSchema } from '../plan-sync/plan-sync.contract';
import { settingsIntegrationsUrl } from '../plan-sync/plan-sync-error.mapper';
import { InMemoryCapabilityAdmissionStore } from '../capability-admission.store';
import { buildMcpSetupGuideMarkdown } from '../mcp-setup-guide.builder';
import {
  isLocalMcpHostAllowed,
  isLocalMcpOriginAllowed,
} from '../mcp.controller';
import { CapabilityError } from '../capability.types';

describe('Local MCP Core units', () => {
  describe('shared permissions & dsh setup', () => {
    it('enforces online permission presets and write prerequisites', () => {
      expect(basicAnalysis).toContain('activity:read');
      expect(readOnly).toEqual(
        expect.arrayContaining(['health:read', 'memory:read']),
      );
      expect(allPermissions).toEqual(
        expect.arrayContaining([
          'memory:propose',
          'plan:propose',
          'delivery:propose',
        ]),
      );
      expect(canApproveMcp(defaultTokenScopes)).toBe(true);
      expect(canApproveMcp(['memory:propose'])).toBe(false);
      expect(canApproveMcp(['memory:read', 'memory:propose'])).toBe(true);
      expect(canApproveMcp(['plan:propose'])).toBe(false);
      expect(canApproveMcp(['plan:read', 'plan:propose'])).toBe(true);
      expect(canApproveMcp(['plan:read', 'delivery:propose'])).toBe(false);
      expect(
        canApproveMcp(['plan:read', 'profile:read', 'delivery:propose']),
      ).toBe(true);
      expect(effectiveMcpScopes(['memory:propose'])).toEqual([]);
      expect(effectiveMcpScopes(['memory:read', 'memory:propose'])).toEqual([
        'memory:read',
        'memory:propose',
      ]);
    });

    it('renders minimal dsh Bearer fragment with TrainingLoad.ai AI-qualified identifiers', () => {
      const localYaml = dshBearerFragment('http://127.0.0.1:43211/mcp');
      expect(localYaml).toContain('serverName: trainingloadai');
      expect(localYaml).toContain('transport: streamable-http');
      expect(localYaml).toContain('url: http://127.0.0.1:43211/mcp');
      expect(localYaml).toContain(
        'Authorization: Bearer ${TRAININGLOADAI_MCP_TOKEN}',
      );
      expect(localYaml).not.toContain('!!js');

      const cloudYaml = dshFragment('https://api.trainingload.ai/mcp');
      expect(cloudYaml).toContain('serverName: trainingloadai');
      expect(cloudYaml).toContain('url: https://api.trainingload.ai/mcp');
    });
  });

  describe('InMemoryCapabilityAdmissionStore (PGlite / Desktop)', () => {
    it('enforces per-window rate limits and resets once window expires', async () => {
      let nowMs = 1_000_000;
      const store = new InMemoryCapabilityAdmissionStore(() => nowMs);
      const rates = new Map([['user:u1', { limit: 2, windowMs: 60_000 }]]);
      const limits = { total: 10, tool: 5, source: 2 };

      const lease1 = await store.admit('u1', 'review_training', rates, limits);
      await lease1.release();
      const lease2 = await store.admit('u1', 'review_training', rates, limits);
      await lease2.release();

      await expect(
        store.admit('u1', 'review_training', rates, limits),
      ).rejects.toMatchObject({
        code: 'RATE_LIMITED',
      });

      nowMs += 60_001;
      const lease3 = await store.admit('u1', 'review_training', rates, limits);
      await lease3.release();
    });

    it('enforces concurrency seats and releases them cleanly', async () => {
      const store = new InMemoryCapabilityAdmissionStore();
      const rates = new Map([['user:u1', { limit: 20, windowMs: 60_000 }]]);
      const limits = { total: 10, tool: 5, source: 1 };

      const active = await store.admit('u1', 'apply_calendar_change', rates, limits);
      await expect(
        store.admit('u1', 'apply_calendar_change', rates, limits),
      ).rejects.toBeInstanceOf(CapabilityError);

      await active.release();
      const next = await store.admit('u1', 'apply_calendar_change', rates, limits);
      await next.release();
    });
  });

  describe('Local MCP Host / Origin anti-DNS-Rebinding checks', () => {
    it('allows loopback and configured public hosts while rejecting rebinding hosts', () => {
      const env = {
        NEXT_PUBLIC_API_URL: 'https://coach.myhome.example/api',
        TRUSTED_ORIGINS: 'http://192.168.1.50:3000',
      };
      expect(isLocalMcpHostAllowed('127.0.0.1:43211', env)).toBe(true);
      expect(isLocalMcpHostAllowed('localhost:43211', env)).toBe(true);
      expect(isLocalMcpHostAllowed('[::1]:43211', env)).toBe(true);
      expect(isLocalMcpHostAllowed('coach.myhome.example', env)).toBe(true);
      expect(isLocalMcpHostAllowed('192.168.1.50:3000', env)).toBe(true);
      expect(isLocalMcpHostAllowed('evil.rebind.test', env)).toBe(false);
      expect(isLocalMcpHostAllowed(undefined, env)).toBe(false);
    });

    it('allows missing Origin or trusted/loopback Origins while rejecting untrusted sites', () => {
      const env = {
        NEXT_PUBLIC_APP_URL: 'https://coach.myhome.example',
        TRUSTED_ORIGINS: 'http://192.168.1.50:3000',
      };
      expect(isLocalMcpOriginAllowed(undefined, env)).toBe(true);
      expect(isLocalMcpOriginAllowed('http://localhost:3000', env)).toBe(true);
      expect(isLocalMcpOriginAllowed('http://127.0.0.1:43211', env)).toBe(true);
      expect(isLocalMcpOriginAllowed('https://coach.myhome.example', env)).toBe(
        true,
      );
      expect(isLocalMcpOriginAllowed('https://evil.example.test', env)).toBe(
        false,
      );
    });
  });

  describe('Local vs Cloud /mcp/setup.md builder', () => {
    it('renders Bearer-only local guide with AI branding and localhost warning', () => {
      const md = buildMcpSetupGuideMarkdown({
        apiOrigin: 'http://127.0.0.1:43211',
        appOrigin: 'http://127.0.0.1:43210',
        mode: 'local',
      });
      expect(md).toContain('# TrainingLoad.ai Local MCP Setup Guide');
      expect(md).toContain('http://127.0.0.1:43211/mcp');
      expect(md).toContain('TRAININGLOADAI_MCP_TOKEN');
      expect(md).toContain('serverName: trainingloadai');
      expect(md).toContain('http://127.0.0.1:43210/settings/mcp');
      expect(md).toContain('ChatGPT Web, Claude Web, Gemini Web, Grok Web');
      expect(md).not.toContain('oauth-protected-resource');
      expect(md).not.toContain('/agent/gpt-actions/v1/openapi.json');
    });

    it('preserves Cloud OAuth 2.1 guide when mode is cloud or omitted', () => {
      const md = buildMcpSetupGuideMarkdown({
        apiOrigin: 'https://api.trainingload.ai',
        appOrigin: 'https://app.trainingload.ai',
      });
      expect(md).toContain('OAuth 2.1 (PKCE S256 + Dynamic Client Registration)');
      expect(md).toContain(
        'https://api.trainingload.ai/.well-known/oauth-protected-resource/mcp',
      );
      expect(md).toContain(
        'https://api.trainingload.ai/agent/gpt-actions/v1/openapi.json',
      );
    });
  });

  describe('AgentBearerAuthService without OAuth verifier (local mode)', () => {
    it('rejects non-PAT tokens cleanly without advertising OAuth metadata', async () => {
      const oauthBearer = {
        parseBearerToken: (header?: string | string[]) => {
          const value = Array.isArray(header) ? header[0] : header;
          return value?.startsWith('Bearer ') ? value.slice(7).trim() : null;
        },
        getResourceUrl: () => 'http://127.0.0.1:43211/mcp',
        getBaseUrl: () => 'http://127.0.0.1:43211',
        unauthorizedHeader: () => 'should-not-be-called',
        getProtectedResourceMetadataUrl: () => 'should-not-be-called',
      } as never;
      const accessTokens = {
        isPersonalTokenFormat: (token: string) => token.startsWith('tl_mcp_'),
      } as never;
      const service = new AgentBearerAuthService(oauthBearer, accessTokens);

      expect(service.hasOAuthSupport()).toBe(false);
      expect(
        service.getProtectedResourceMetadataUrl({} as never, '/mcp'),
      ).toBeUndefined();

      const missing = await service.verifyRequestDetailed(
        { headers: {} } as never,
        undefined,
        { resourcePath: '/mcp' },
      );
      expect(missing).toEqual({
        ok: false,
        reason: 'invalid_token',
        authMethod: 'personal_access_token',
      });

      const jwtAttempt = await service.verifyRequestDetailed(
        { headers: { authorization: 'Bearer eyJhbGciOiJFUzI1NiJ9.fake.sig' } } as never,
        'Bearer eyJhbGciOiJFUzI1NiJ9.fake.sig',
        { resourcePath: '/mcp' },
      );
      expect(jwtAttempt).toEqual({
        ok: false,
        reason: 'invalid_token',
        authMethod: 'personal_access_token',
      });

      const challenge = service.unauthorizedHeader({} as never);
      expect(challenge).toContain('TrainingLoad.ai');
      expect(challenge).not.toContain('resource_metadata');
    });
  });

  describe('settingsMcpTokensUrl', () => {
    const saved = {
      CLIENT_PUBLIC_URL: process.env.CLIENT_PUBLIC_URL,
      SELF_HOST_SITE_ADDRESS: process.env.SELF_HOST_SITE_ADDRESS,
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    };

    afterEach(() => {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });

    it('prefers CLIENT_PUBLIC_URL and SELF_HOST_SITE_ADDRESS over NEXT_PUBLIC_APP_URL', () => {
      process.env.CLIENT_PUBLIC_URL = 'http://127.0.0.1:43212';
      process.env.SELF_HOST_SITE_ADDRESS = 'http://127.0.0.1:43210';
      process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:43212';
      expect(settingsMcpTokensUrl()).toBe('http://127.0.0.1:43212/settings/mcp');

      delete process.env.CLIENT_PUBLIC_URL;
      expect(settingsMcpTokensUrl()).toBe('http://127.0.0.1:43210/settings/mcp');

      delete process.env.SELF_HOST_SITE_ADDRESS;
      expect(settingsMcpTokensUrl()).toBe('http://localhost:43212/settings/mcp');
    });

    it('resolves local settingsIntegrationsUrl and keeps unavailable adapters schema-compliant', async () => {
      process.env.CLIENT_PUBLIC_URL = 'http://127.0.0.1:43212';
      expect(settingsIntegrationsUrl()).toBe(
        'http://127.0.0.1:43212/settings/integrations',
      );

      const registry = new PlanSyncPlatformRegistry(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      for (const provider of ['garmin', 'coros', 'suunto', 'wahoo'] as const) {
        const caps = await registry.get(provider).describeCapabilities('user-1');
        expect(() => planSyncPlatformCapabilitiesSchema.parse(caps)).not.toThrow();
        expect(caps.supported).toBe(false);
        expect(caps.syncMode).toBe('unsupported');
        expect(caps.maxBatchSize).toBeNull();
        expect(caps.settingsUrl).toBe(
          'http://127.0.0.1:43212/settings/integrations',
        );
      }
    });
  });
});

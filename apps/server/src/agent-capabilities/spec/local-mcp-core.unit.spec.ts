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
import { BadRequestException } from '@nestjs/common';
import { AgentBearerAuthService } from '../auth/agent-bearer-auth.service';
import { settingsMcpTokensUrl } from '../auth/mcp-access-token.constants';
import { McpAccessTokenController } from '../auth/mcp-access-token.controller';
import { McpAccessTokenService } from '../auth/mcp-access-token.service';
import { isAllowedChangeOrigin } from '../changes/memory-changes.controller';
import { profileOutput } from '../context/contract';
import { TrainingContextService } from '../context/training-context.service';
import { CoreWorkoutDeliveryPolicyService } from '../delivery/core-workout-delivery-policy.service';
import {
  PlanSyncPlatformRegistry,
  mappingSyncStateToResult,
} from '../plan-sync/plan-sync-platform.registry';
import {
  PLAN_SYNC_PROVIDERS,
  planSyncPlatformCapabilitiesSchema,
} from '../plan-sync/plan-sync.contract';
import { deliveryFacts } from '../preview/delivery-facts';
import { settingsIntegrationsUrl } from '../plan-sync/plan-sync-error.mapper';
import { InMemoryCapabilityAdmissionStore } from '../capability-admission.store';
import { buildMcpSetupGuideMarkdown } from '../mcp-setup-guide.builder';
import {
  McpController,
  isLocalMcpHostAllowed,
  isLocalMcpOriginAllowed,
  resolveLocalPublicOrigin,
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
      expect(isLocalMcpHostAllowed('[::1].evil.com', env)).toBe(false);
      expect(isLocalMcpHostAllowed('localhost:43211/path', env)).toBe(false);
      expect(isLocalMcpHostAllowed(' 127.0.0.1:43211 ', env)).toBe(false);
      expect(isLocalMcpHostAllowed(undefined, env)).toBe(false);
    });

    it('allows missing Origin or trusted/loopback Origins while rejecting untrusted or malformed sites', () => {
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
      expect(isLocalMcpOriginAllowed('http://127.0.0.1:43211/evil', env)).toBe(
        false,
      );
      expect(isLocalMcpOriginAllowed(' http://127.0.0.1:43211', env)).toBe(
        false,
      );
      expect(isLocalMcpOriginAllowed('', env)).toBe(false);
    });

    it('fails closed in local mode when Host header is missing on McpController', async () => {
      const ctrl = new McpController({} as never, {} as never, 'local');
      const status = jest.fn().mockReturnThis();
      const json = jest.fn().mockReturnThis();
      await ctrl.handle(
        undefined,
        { headers: {} } as never,
        { status, json } as never,
      );
      expect(status).toHaveBeenCalledWith(403);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'forbidden_host' }),
      );
    });

    it('resolves local public origin in CLIENT_PUBLIC_URL -> SELF_HOST_SITE_ADDRESS -> NEXT_PUBLIC_APP_URL order', () => {
      expect(
        resolveLocalPublicOrigin({
          CLIENT_PUBLIC_URL: 'https://client.example.test/',
          SELF_HOST_SITE_ADDRESS: 'https://site.example.test/',
          NEXT_PUBLIC_APP_URL: 'https://app.example.test/',
        }),
      ).toBe('https://client.example.test');
      expect(
        resolveLocalPublicOrigin({
          SELF_HOST_SITE_ADDRESS: 'https://site.example.test/',
          NEXT_PUBLIC_APP_URL: 'https://app.example.test/',
        }),
      ).toBe('https://site.example.test');
      expect(
        resolveLocalPublicOrigin({
          NEXT_PUBLIC_APP_URL: 'https://app.example.test/',
        }),
      ).toBe('https://app.example.test');
    });

    it('validates MemoryChangesController Origin against allowed local and trusted origins', () => {
      const localEnv = {
        DEPLOYMENT_MODE: 'self-host',
        SELF_HOST_SITE_ADDRESS: 'http://127.0.0.1:43210',
        TRUSTED_ORIGINS: 'http://192.168.1.50:43210',
      };
      expect(isAllowedChangeOrigin(undefined, localEnv)).toBe(false);
      expect(isAllowedChangeOrigin('http://127.0.0.1:43210', localEnv)).toBe(
        true,
      );
      expect(isAllowedChangeOrigin('http://localhost:43210', localEnv)).toBe(
        true,
      );
      expect(isAllowedChangeOrigin('http://192.168.1.50:43210', localEnv)).toBe(
        true,
      );
      expect(isAllowedChangeOrigin('http://127.0.0.1:43210/path', localEnv)).toBe(
        false,
      );
      expect(isAllowedChangeOrigin('https://evil.example.test', localEnv)).toBe(
        false,
      );
    });
  });

  describe('P1-1: Cloud vs Local never-expiring PAT enforcement', () => {
    function makePrismaMock() {
      return {
        mcpAccessToken: {
          count: jest.fn(async () => 0),
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: 'tok-1',
            name: data.name,
            tokenPrefix: data.tokenPrefix,
            scopes: data.scopes,
            expiresAt: data.expiresAt,
            lastUsedAt: null,
            extendedCatalog: false,
            revokedAt: null,
            createdAt: new Date('2026-12-20T00:00:00Z'),
          })),
          findMany: jest.fn(async () => []),
        },
      };
    }

    it('rejects expiresInDays: null in cloud mode and allows it in local mode', async () => {
      const cloudService = new McpAccessTokenService(
        makePrismaMock() as never,
        'cloud',
      );
      expect(cloudService.allowsNeverExpire()).toBe(false);
      await expect(
        cloudService.createToken('u1', {
          name: 'Cloud Never',
          expiresInDays: null,
        }),
      ).rejects.toThrow(BadRequestException);

      const localService = new McpAccessTokenService(
        makePrismaMock() as never,
        'local',
      );
      expect(localService.allowsNeverExpire()).toBe(true);
      const created = await localService.createToken('u1', {
        name: 'Desktop Local',
        expiresInDays: null,
      });
      expect(created.accessToken.expiresAt).toBeNull();

      const audit = {
        withActivity: jest.fn(async (_u: string, rows: unknown[]) => rows),
      };
      const cloudList = await new McpAccessTokenController(
        cloudService,
        audit as never,
      ).list('u1');
      expect(cloudList.allowNeverExpire).toBe(false);

      const localList = await new McpAccessTokenController(
        localService,
        audit as never,
      ).list('u1');
      expect(localList.allowNeverExpire).toBe(true);
    });
  });

  describe('P1-5: mappingSyncStateToResult status and compatibility semantics', () => {
    it('maps SYNCED (unknown), LOCAL_DELETED, REMOTE_DELETED/remoteDeletedAt, LOCAL_CHANGED, and FAILED cleanly', () => {
      const synced = mappingSyncStateToResult({
        provider: 'intervals_icu',
        workoutId: 'w1',
        scheduledDate: '2026-12-21',
        mapping: { syncState: 'SYNCED', externalEventId: 'ev-1' },
      });
      expect(synced.status).toBe('synced');
      expect(synced.compatibility).toBe('unknown');

      const localDeleted = mappingSyncStateToResult({
        provider: 'intervals_icu',
        workoutId: 'w1',
        scheduledDate: '2026-12-21',
        mapping: { syncState: 'LOCAL_DELETED' },
      });
      expect(localDeleted.status).toBe('deleted');
      expect(localDeleted.alreadyAbsent).toBeUndefined();

      const remoteDeleted = mappingSyncStateToResult({
        provider: 'intervals_icu',
        workoutId: 'w1',
        scheduledDate: '2026-12-21',
        mapping: {
          syncState: 'PENDING',
          remoteDeletedAt: new Date('2026-12-20T00:00:00Z'),
        },
      });
      expect(remoteDeleted.status).toBe('deleted');
      expect(remoteDeleted.alreadyAbsent).toBe(true);

      const localChanged = mappingSyncStateToResult({
        provider: 'intervals_icu',
        workoutId: 'w1',
        scheduledDate: '2026-12-21',
        mapping: { syncState: 'LOCAL_CHANGED' },
      });
      expect(localChanged.status).toBe('queued');
      expect(localChanged.error).toBeNull();

      const failed = mappingSyncStateToResult({
        provider: 'garmin',
        workoutId: 'w1',
        scheduledDate: '2026-12-21',
        mapping: { syncState: 'FAILED', lastError: 'GARMIN_CUSTOM_ERR' },
        extraErrorMapper: () => ({
          code: 'PROVIDER_TEMPORARY_ERROR',
          provider_code: 'GARMIN_CUSTOM_MAPPED',
          category: 'transient_retryable',
          agent_next_action: 'retry_failed_items_after_delay',
          message: 'Mapped Garmin error',
          retryable: true,
        }),
      });
      expect(failed.status).toBe('failed');
      expect(failed.error?.provider_code).toBe('GARMIN_CUSTOM_MAPPED');
    });
  });

  describe('P1-6: CoreWorkoutDeliveryPolicyService guards', () => {
    it('blocks THIRD_PARTY origin, fails closed for EXTERNAL_AI without policy, and allows WITHDRAW when export is disabled', async () => {
      const makeService = (overrides: {
        workouts?: Array<{ id: string; origin: string }>;
        policies?: unknown[];
        connection?: unknown;
      }) =>
        new CoreWorkoutDeliveryPolicyService({
          planWorkout: {
            findMany: jest.fn(async () => overrides.workouts ?? []),
          },
          workoutDeliveryPolicy: {
            findMany: jest.fn(async () => overrides.policies ?? []),
          },
          externalProviderConnection: {
            findFirst: jest.fn(async () => overrides.connection ?? null),
          },
        } as never);

      const thirdPartyDecision = await makeService({
        workouts: [{ id: 'w-tp', origin: 'THIRD_PARTY' }],
      }).evaluate({
        userId: 'u1',
        workoutId: 'w-tp',
        provider: 'intervals_icu',
        connectionId: 'conn-1',
        action: 'SEND',
        trigger: 'explicit',
      });
      expect(thirdPartyDecision).toMatchObject({
        decision: 'BLOCK',
        reasons: ['THIRD_PARTY_ORIGIN_READ_ONLY'],
      });

      const externalAiNoPolicy = await makeService({
        workouts: [{ id: 'w-ai', origin: 'EXTERNAL_AI' }],
        policies: [],
      }).evaluate({
        userId: 'u1',
        workoutId: 'w-ai',
        provider: 'intervals_icu',
        connectionId: 'conn-1',
        action: 'SEND',
        trigger: 'near_term',
      });
      expect(externalAiNoPolicy).toMatchObject({
        decision: 'PRESERVE',
        reasons: ['DELIVERY_LOCAL_ONLY'],
        policyMode: 'LOCAL',
      });

      const withdrawWithExportOff = await makeService({
        workouts: [{ id: 'w-wd', origin: 'EXTERNAL_AI' }],
        policies: [
          {
            workoutId: 'w-wd',
            workoutRevision: 2,
            mode: 'LOCAL',
            allowedTargets: [],
            explicitWithdrawTargets: [
              {
                connectionId: 'conn-1',
                provider: 'intervals_icu',
                externalAthleteId: 'ath-1',
                authEpoch: null,
              },
            ],
            suppressedTargets: [],
          },
        ],
        connection: {
          id: 'conn-1',
          status: 'ACTIVE',
          externalAthleteId: 'ath-1',
          metadata: { planSync: { exportPlannedWorkouts: false } },
        },
      }).evaluate({
        userId: 'u1',
        workoutId: 'w-wd',
        workoutRevision: 2,
        provider: 'intervals_icu',
        connectionId: 'conn-1',
        action: 'WITHDRAW',
        trigger: 'explicit',
      });
      expect(withdrawWithExportOff).toMatchObject({
        decision: 'ALLOW_WITHDRAW',
        reasons: [],
      });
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

      const ipv6Md = buildMcpSetupGuideMarkdown({
        apiOrigin: 'http://[::1]:43211',
        appOrigin: 'http://[::1]:43211',
        mode: 'local',
      });
      expect(ipv6Md).toContain('ChatGPT Web, Claude Web, Gemini Web, Grok Web');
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
      for (const provider of [
        'garmin',
        'coros',
        'suunto',
        'wahoo',
        'hevy',
        'lyfta',
        'wger',
      ] as const) {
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

  describe('P0-NEW: get_athlete_profile outputSchema compatibility with SSOT readProfileSections', () => {
    it('accepts preferences unitSystem/zoneModels/loadSources, thresholds defaultZoneReadiness, and default derived zones with null updatedAt and formatted pace bounds', async () => {
      const recordedAt = new Date('2026-12-18T08:00:00.000Z');
      const profileUpdatedAt = new Date('2026-12-19T10:00:00.000Z');
      const tx = {
        userBodyMetric: {
          findFirst: jest.fn(async () => ({ value: 'Asia/Shanghai' })),
        },
        userProfile: {
          findUnique: jest.fn(async () => ({
            preferredSports: 'RUN',
            loadSources: 'HEART_RATE,PACE',
            heartRateZoneModel: 'MHR',
            paceZoneModel: 'DANIELS',
            powerZoneModel: 'FRIEL',
            updatedAt: profileUpdatedAt,
          })),
        },
        userSetting: {
          findMany: jest.fn(async () => [
            {
              category: 'UNIT_SYSTEM',
              value: 'METRIC',
              updatedAt: profileUpdatedAt,
            },
          ]),
        },
        userFitnessMetric: {
          findMany: jest.fn(async () => [
            {
              sport: 'RUN',
              type: 'MAX_HR',
              source: 'MANUAL',
              value: 190,
              value2: null,
              recordedAt,
              changeSource: 'USER_EDIT',
              originProvider: null,
            },
            {
              sport: 'RUN',
              type: 'VO2_MAX',
              source: 'MANUAL',
              value: 52,
              value2: null,
              recordedAt,
              changeSource: 'USER_EDIT',
              originProvider: null,
            },
          ]),
        },
        userZoneSetting: {
          // No explicit saved zone settings -> forces SSOT default derived zones with updatedAt: null
          findMany: jest.fn(async () => []),
        },
      };
      const prisma = {
        $transaction: jest.fn(
          async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
        ),
      };
      const service = new TrainingContextService(
        prisma as never,
        {} as never,
        {} as never,
      );

      const raw = await service.profile(
        {
          userId: 'user-ssot-1',
          clientId: 'local-pat',
          scopes: ['profile:read'],
          authChallenge: () => '',
          signal: new AbortController().signal,
        },
        { sport: 'RUN' },
      );

      // CapabilityResultService JSON-serializes before validating outputSchema.
      const sanitized = JSON.parse(JSON.stringify(raw)) as unknown;
      const parsed = profileOutput.parse(sanitized);

      const pref = parsed.items.find((item) => item.section === 'preferences');
      expect(pref).toMatchObject({
        section: 'preferences',
        preferredSports: ['RUN'],
        unitSystem: 'METRIC',
        zoneModels: { heartRate: 'MHR', pace: 'DANIELS', power: 'FRIEL' },
        loadSources: ['HEART_RATE', 'PACE'],
      });

      const threshold = parsed.items.find(
        (item) => item.section === 'thresholds',
      );
      expect(threshold).toMatchObject({
        section: 'thresholds',
        sport: 'RUN',
        status: 'READY',
        defaultZoneReadiness: {
          heartRate: true,
          pace: true,
          power: false,
        },
      });

      const paceZones = parsed.items.filter(
        (item) => item.section === 'zones' && item.zoneType === 'PACE',
      );
      expect(paceZones.length).toBeGreaterThan(0);
      expect(paceZones[0]).toMatchObject({
        section: 'zones',
        sportType: 'RUN',
        zoneType: 'PACE',
        source: 'default',
        model: 'DANIELS',
        unit: 'sec_per_meter',
        paceSemantics: 'LOWER_VALUE_IS_FASTER',
        updatedAt: null,
      });
      expect(
        paceZones.some(
          (z) =>
            z.section === 'zones' &&
            typeof z.displayRange === 'string' &&
            typeof z.paceRangePerKm === 'string',
        ),
      ).toBe(true);
    });
  });

  describe('deliveryFacts optional strength provider feature-gate fail-closed', () => {
    it('hides disabled hevy/lyfta/wger connections from targets and rejects explicit requests with INTEGRATION_DISABLED', async () => {
      expect(PLAN_SYNC_PROVIDERS).toEqual(
        expect.arrayContaining(['hevy', 'lyfta', 'wger']),
      );
      const tx = {
        externalProviderConnection: {
          findMany: jest.fn(async () => [
            {
              id: 'conn-hevy-1',
              provider: 'hevy',
              status: 'ACTIVE',
              region: 'global',
              externalAthleteId: 'hevy-u1',
              metadata: { planSync: { exportPlannedWorkouts: true } },
              updatedAt: new Date('2026-12-24T00:00:00.000Z'),
              planSyncState: null,
            },
            {
              id: 'conn-intervals-1',
              provider: 'intervals_icu',
              status: 'ACTIVE',
              region: 'global',
              externalAthleteId: 'icu-u1',
              metadata: { planSync: { exportPlannedWorkouts: true } },
              updatedAt: new Date('2026-12-24T00:00:00.000Z'),
              planSyncState: null,
            },
          ]),
        },
        planWorkoutExternalMapping: {
          findMany: jest.fn(async () => []),
        },
        userSetting: {
          findUnique: jest.fn(async () => null),
        },
      };

      const disabledConfig = {
        get: jest.fn(() => false),
      };
      const factsDisabled = await deliveryFacts(
        tx as never,
        'u-1',
        ['pw-1'],
        disabledConfig as never,
      );
      expect(factsDisabled.targetSnapshots.map((t) => t.connectionId)).toEqual([
        'conn-intervals-1',
      ]);
      const editDisabled = factsDisabled.forEdit('pw-1', {
        mode: 'only',
        targets: ['conn-hevy-1'],
      });
      expect(editDisabled.reasons).toContain('INTEGRATION_DISABLED');
      expect(editDisabled.platforms.map((p) => p.targetId)).toEqual([
        'conn-intervals-1',
      ]);

      const enabledConfig = {
        get: jest.fn((key: string) => key === 'hevy.enabled'),
      };
      const factsEnabled = await deliveryFacts(
        tx as never,
        'u-1',
        ['pw-1'],
        enabledConfig as never,
        {
          extraCompilers: {
            compile: async () => null,
            loadDeliveryFactsContext: async () => ({
              extraBindingParts: [null],
              resolveRegion: (_p, c) => c.region,
              isAutomaticExportEnabled: () => true,
              resolveAuthEpoch: () => null,
              resolveBindingEpoch: () => undefined,
              isInFlight: () => false,
              isTrackedWorkout: () => false,
              assessUnavailable: ({ provider, config: cfg }) =>
                provider === 'hevy' && cfg?.get<boolean>('hevy.enabled') !== true
                  ? ['PROVIDER_DISABLED']
                  : [],
            }),
          },
        },
      );
      expect(factsEnabled.targetSnapshots.map((t) => t.connectionId)).toEqual([
        'conn-hevy-1',
        'conn-intervals-1',
      ]);
      const editEnabled = factsEnabled.forEdit('pw-1', {
        mode: 'only',
        targets: ['conn-hevy-1'],
      });
      expect(editEnabled.reasons).toEqual([]);
      expect(
        editEnabled.platforms.find((p) => p.targetId === 'conn-hevy-1'),
      ).toMatchObject({
        provider: 'hevy',
        selected: true,
      });
    });
  });
});

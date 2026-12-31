import { Logger } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';
import { THIRD_PARTY_ERRORS } from '@/integrations/external-provider/external-provider-errors';
import { IntervalsIcuApiError } from '@/integrations/intervals-icu/intervals-icu.client';
import { IntervalsIcuService } from '../intervals-icu.service';

describe('IntervalsIcuService', () => {
  function createService() {
    const prisma = {
      importBatchJob: {
        findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      },
      externalProviderConnection: {
        findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        update: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        updateMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        upsert: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      },
    };
    const intervalsIcuClient = {
      getAthlete: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      listActivities: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      listWellness: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      getProfile: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      exchangeOAuthCode: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    };
    const intervalsIcuCredentials = {
      decrypt: jest.fn((value: string) => `plain:${value}`),
      encrypt: jest.fn((value: string) => `cipher:${value}`),
      fingerprint: jest.fn((value: string) => `fingerprint:${value}`),
      last4: jest.fn((value: string) => value.slice(-4)),
      resolveConnectionCredential: jest.fn(function (connection: {
        credentialCiphertext: string;
      }) {
        return intervalsIcuCredentials.decrypt(connection.credentialCiphertext);
      }),
    };
    const importBatchService = {
      getLatestProviderBatchProgress:
        jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      createIntervalsIcuImportBatch:
        jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    };
    const notificationDomain = {
      ensureNotification: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    };
    const intervalsIcuPlanSync = {
      getPlanSyncFlags: jest.fn(() => ({
        syncPlannedWorkouts: false,
        exportPlannedWorkouts: false,
      })),
      syncConnectionWeek: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      syncInboundWindow: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => ({ enabled: true, import: { created: 0 } }),
      ),
    };
    const oauthStateRows = new Map<
      string,
      { userId: string; payload: unknown }
    >();
    const oauthStates = {
      issue: jest.fn(async (args: { userId: string; payload: unknown }) => {
        const state = `state-${oauthStateRows.size + 1}`;
        oauthStateRows.set(state, {
          userId: args.userId,
          payload: args.payload,
        });
        return state;
      }),
      consume: jest.fn(async (_provider: string, state: string) => {
        const row = oauthStateRows.get(state);
        if (!row) throw new Error('Invalid OAuth state');
        oauthStateRows.delete(state);
        return row;
      }),
    };
    const healthDataIngest = {
      ingestCandidates: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      replaceProviderDailyCandidates:
        jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    };
    const i18n = {
      resolveLanguage: jest.fn(() => 'en'),
      t: jest.fn((key: string) => {
        const messages: Record<string, string> = {
          'common.notification.intervalsIcu.titleSyncCompleted':
            'Intervals.icu sync completed',
          'common.notification.intervalsIcu.bodyNoNewActivitiesRecent60Days':
            'No new Intervals.icu activities to sync in the last 30 days.',
          'common.notification.intervalsIcu.bodyNoNewActivitiesYesterday':
            'No new Intervals.icu activities to sync for yesterday.',
        };
        return messages[key] ?? key;
      }),
    };
    const userService = {
      isNewUser: jest.fn(async () => false),
      getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      getPreferredLocale: jest.fn(async () => 'en'),
      upsertImportedFitnessMetric: jest.fn(async () => ({ id: 'metric-1' })),
      upsertZoneSetting: jest.fn(async () => ({ id: 'zone-1' })),
      upsertImportedBodyMetrics: jest.fn(async () => ['weight']),
      getComposedUserProfile: jest.fn(async () => null),
      getUserFitnessMetric: jest.fn(async () => null),
      updateUserProfile: jest.fn(async () => undefined),
    };
    const configValues: Record<string, string> = {
      'intervalsIcu.oauth.clientID': '539',
      'intervalsIcu.oauth.clientSecret': 'test-client-secret',
      'intervalsIcu.oauth.redirectUri':
        'http://localhost:3001/intervals-icu/oauth/callback',
      'intervalsIcu.oauth.authorizeUrl':
        'https://intervals.icu/oauth/authorize',
      EXTERNAL_PROVIDER_CREDENTIAL_SECRET: 'test-state-secret',
    };
    const configService = {
      get: jest.fn((key: string) => configValues[key]),
    };

    return {
      configService,
      configValues,
      importBatchService,
      intervalsIcuClient,
      intervalsIcuCredentials,
      intervalsIcuPlanSync,
      oauthStates,
      healthDataIngest,
      i18n,
      userService,
      notificationDomain,
      prisma,
      service: new IntervalsIcuService(
        prisma as never,
        intervalsIcuClient as never,
        intervalsIcuCredentials as never,
        importBatchService as never,
        notificationDomain as never,
        intervalsIcuPlanSync as never,
        oauthStates as never,
        { model: () => prisma.externalProviderConnection } as never,
        configService as never,
        healthDataIngest as never,
        i18n as never,
        userService as never,
      ),
    };
  }

  function connection(overrides?: Record<string, unknown>) {
    return {
      id: 'connection-1',
      userId: 'user-1',
      provider: 'intervals_icu',
      status: 'ACTIVE',
      credentialCiphertext: 'cipher-key',
      externalAthleteId: 'athlete-1',
      credentialFingerprint: 'generation-1',
      syncScheduledActivities: true,
      ...overrides,
    };
  }

  it('rejects syncLatest when Intervals.icu is not connected or missing credentials', async () => {
    const disconnected = createService();
    disconnected.prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(
      null,
    );

    await expect(disconnected.service.syncLatest('user-1')).rejects.toThrow(
      THIRD_PARTY_ERRORS.INTERVALS_ICU.NOT_CONNECTED.key,
    );
    expect(
      disconnected.intervalsIcuClient.listActivities,
    ).not.toHaveBeenCalled();

    const missingCredential = createService();
    missingCredential.prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(
      connection({ credentialCiphertext: '' }),
    );
    await expect(
      missingCredential.service.syncLatest('user-1'),
    ).rejects.toThrow(THIRD_PARTY_ERRORS.INTERVALS_ICU.CREDENTIAL_MISSING.key);
    expect(
      missingCredential.intervalsIcuClient.listActivities,
    ).not.toHaveBeenCalled();
  });

  it('starts OAuth authorization with minimal unidirectional scopes and one-time state', async () => {
    const { oauthStates, service } = createService();

    const result = await service.startOAuth('user-1', {
      syncActivities: true,
      exportPlannedWorkouts: true,
      returnUrl: 'http://localhost:3002/zh/account?tab=connections',
    });

    const url = new URL(result.authorizationUrl);
    expect(url.origin + url.pathname).toBe(
      'https://intervals.icu/oauth/authorize',
    );
    expect(url.searchParams.get('client_id')).toBe('539');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3001/intervals-icu/oauth/callback',
    );
    expect(url.searchParams.get('scope')).toBe(
      [
        'ACTIVITY:READ',
        'CALENDAR:WRITE',
        'WELLNESS:READ',
        'SETTINGS:READ',
      ].join(','),
    );
    expect(url.searchParams.get('state')).toBe('state-1');
    expect(oauthStates.issue).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        provider: 'intervals_icu',
        payload: expect.objectContaining({
          returnUrl: 'http://localhost:3002/zh/account?tab=connections',
        }),
      }),
    );
    expect(result.scopes).toEqual([
      'ACTIVITY:READ',
      'CALENDAR:WRITE',
      'WELLNESS:READ',
      'SETTINGS:READ',
    ]);
  });

  it('correlates token failure and repeated state rejection without leaking credentials', async () => {
    const { intervalsIcuClient, service } = createService();
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    try {
      const start = await service.startOAuth('user-1', {
        syncActivities: false,
      });
      const state = new URL(start.authorizationUrl).searchParams.get('state')!;
      intervalsIcuClient.exchangeOAuthCode.mockRejectedValueOnce(
        new IntervalsIcuApiError(
          400,
          'secret-error-message',
          JSON.stringify({
            error: 'invalid_grant',
            error_description: 'secret-description',
            access_token: 'secret-token',
          }),
        ),
      );
      const first = new URL(
        await service.completeOAuthCallback({ code: 'secret-code', state }),
      );
      await service.completeOAuthCallback({ code: 'secret-code', state });
      expect(first.searchParams.get('reason')).toBe('oauth_failed');
      expect(intervalsIcuClient.exchangeOAuthCode).toHaveBeenCalledTimes(1);
      expect(JSON.parse(warn.mock.calls[0][0] as string)).toMatchObject({
        stage: 'exchange_token',
        category: 'http',
        httpStatus: 400,
        oauthError: 'invalid_grant',
        outcome: 'failed',
      });
      expect(JSON.parse(warn.mock.calls[1][0] as string)).toMatchObject({
        stage: 'consume_state',
        category: 'state_rejected',
      });
      const a = JSON.parse(warn.mock.calls[0][0] as string);
      const b = JSON.parse(warn.mock.calls[1][0] as string);
      expect(a.stateRef).toBe(b.stateRef);
      expect(a.callbackId).not.toBe(b.callbackId);
      const logged = JSON.stringify(warn.mock.calls);
      for (const secret of [
        state,
        'secret-code',
        'secret-token',
        'secret-description',
        'secret-error-message',
      ])
        expect(logged).not.toContain(secret);
    } finally {
      warn.mockRestore();
    }
  });

  it('exchanges OAuth callback code and stores an OAuth connection', async () => {
    const {
      intervalsIcuClient,
      intervalsIcuCredentials,
      intervalsIcuPlanSync,
      prisma,
      service,
    } = createService();
    const start = await service.startOAuth('user-1', {
      syncActivities: false,
      syncScheduledActivities: false,
      returnUrl: 'http://localhost:3002/zh/account',
    });
    const state = new URL(start.authorizationUrl).searchParams.get('state');
    if (!state) throw new Error('Missing OAuth state in test setup');

    intervalsIcuClient.exchangeOAuthCode.mockResolvedValueOnce({
      access_token: 'oauth-access-token',
      token_type: 'Bearer',
      scope: 'ACTIVITY:READ',
      athlete: { id: 'athlete-42', name: 'Victor' },
    });
    prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(null);
    prisma.externalProviderConnection.upsert.mockResolvedValueOnce(
      connection({
        externalAthleteId: 'athlete-42',
        credentialCiphertext: 'cipher:oauth-access-token',
        credentialLast4: 'oken',
        metadata: {
          authType: 'oauth',
        },
      }),
    );

    await expect(
      service.completeOAuthCallback({
        code: 'code-123',
        state,
      }),
    ).resolves.toBe(
      'http://localhost:3002/zh/account?intervals_icu_oauth=connected',
    );

    expect(intervalsIcuClient.exchangeOAuthCode).toHaveBeenCalledWith({
      clientId: '539',
      clientSecret: 'test-client-secret',
      code: 'code-123',
      redirectUri: 'http://localhost:3001/intervals-icu/oauth/callback',
    });
    expect(intervalsIcuCredentials.encrypt).toHaveBeenCalledWith(
      'oauth-access-token',
    );
    expect(prisma.externalProviderConnection.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          userId: 'user-1',
          provider: 'intervals_icu',
          externalAthleteId: 'athlete-42',
          credentialCiphertext: 'cipher:oauth-access-token',
          credentialLast4: 'oken',
          credentialFingerprint: 'fingerprint:oauth-access-token',
          status: 'ACTIVE',
          syncActivities: false,
          syncScheduledActivities: false,
          metadata: expect.objectContaining({
            authType: 'oauth',
            oauth: expect.objectContaining({
              tokenType: 'Bearer',
              grantedScopes: ['ACTIVITY:READ'],
              athlete: { id: 'athlete-42', name: 'Victor' },
            }),
          }),
        }),
      }),
    );
    expect(intervalsIcuClient.listActivities).not.toHaveBeenCalled();
    expect(intervalsIcuPlanSync.syncConnectionWeek).not.toHaveBeenCalled();
  });

  it('rejects OAuth binding immediately when the Intervals.icu account belongs to another user', async () => {
    const { intervalsIcuClient, prisma, service } = createService();
    const start = await service.startOAuth('user-1', {
      syncActivities: false,
      returnUrl: 'http://localhost:3002/zh/account',
    });
    const state = new URL(start.authorizationUrl).searchParams.get('state');
    if (!state) throw new Error('Missing OAuth state in test setup');

    intervalsIcuClient.exchangeOAuthCode.mockResolvedValueOnce({
      access_token: 'oauth-access-token',
      athlete: { id: 'athlete-42', name: 'Victor' },
    });
    prisma.externalProviderConnection.findFirst.mockResolvedValueOnce(
      connection({ userId: 'user-2', externalAthleteId: 'athlete-42' }),
    );

    const result = await service.completeOAuthCallback({
      code: 'code-123',
      state,
    });

    const callbackUrl = new URL(result);
    expect(callbackUrl.searchParams.get('intervals_icu_oauth')).toBe('error');
    expect(callbackUrl.searchParams.get('reason')).toBe(
      'account_already_connected',
    );
    expect(prisma.externalProviderConnection.findFirst).toHaveBeenCalledWith({
      where: {
        provider: 'intervals_icu',
        externalAthleteId: 'athlete-42',
        status: 'ACTIVE',
        userId: { not: 'user-1' },
      },
      select: { userId: true },
    });
    expect(prisma.externalProviderConnection.upsert).not.toHaveBeenCalled();
  });

  it('rejects API key binding when the Intervals.icu account belongs to another user', async () => {
    const { intervalsIcuClient, prisma, service } = createService();
    prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(null);
    intervalsIcuClient.getProfile.mockResolvedValueOnce({
      athlete: { id: 'athlete-42' },
    });
    prisma.externalProviderConnection.findFirst.mockResolvedValueOnce(
      connection({ userId: 'user-2', externalAthleteId: 'athlete-42' }),
    );

    await expect(
      service.connect('user-1', {
        apiKey: 'new-api-key',
        syncActivities: false,
      }),
    ).rejects.toThrow(
      THIRD_PARTY_ERRORS.INTERVALS_ICU.ACCOUNT_ALREADY_CONNECTED.key,
    );
    expect(prisma.externalProviderConnection.upsert).not.toHaveBeenCalled();
  });

  it('replaces an OAuth connection with API key credentials when confirmed', async () => {
    const { intervalsIcuClient, prisma, service } = createService();
    const existingOAuthConnection = connection({
      credentialCiphertext: 'cipher:oauth-access-token',
      credentialFingerprint: 'fingerprint:oauth-access-token',
      metadata: {
        authType: 'oauth',
        oauth: {
          tokenType: 'Bearer',
          grantedScopes: ['ACTIVITY:READ'],
        },
      },
    });
    const apiKeyConnection = connection({
      credentialCiphertext: 'cipher:new-api-key',
      credentialFingerprint: 'fingerprint:new-api-key',
      credentialLast4: '-key',
      metadata: {
        authType: 'api_key',
        oauth: null,
      },
    });
    prisma.externalProviderConnection.findUnique
      .mockResolvedValueOnce(existingOAuthConnection)
      .mockResolvedValueOnce(apiKeyConnection);
    prisma.externalProviderConnection.upsert.mockResolvedValueOnce(
      apiKeyConnection,
    );
    intervalsIcuClient.getProfile.mockResolvedValueOnce({
      athlete: { id: 'athlete-99' },
    });

    await expect(
      service.connect('user-1', {
        apiKey: 'new-api-key',
        replaceCredentialConfirmed: true,
        syncActivities: false,
      }),
    ).resolves.toMatchObject({
      connected: true,
      authType: 'api_key',
      credentialLast4: '-key',
    });

    expect(prisma.externalProviderConnection.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          credentialCiphertext: 'cipher:new-api-key',
          credentialLast4: '-key',
          credentialFingerprint: 'fingerprint:new-api-key',
          metadata: expect.objectContaining({
            authType: 'api_key',
            oauth: null,
          }),
        }),
      }),
    );
  });

  it('updates saved settings without replacing Intervals.icu credentials', async () => {
    const { intervalsIcuClient, prisma, service } = createService();
    const existingConnection = connection({
      credentialLast4: 'oken',
      syncWellness: false,
      exportActivities: false,
      exportWellness: false,
      syncSportSettings: false,
      metadata: {
        authType: 'oauth',
        oauth: {
          tokenType: 'Bearer',
          grantedScopes: ['ACTIVITY:WRITE'],
        },
        planSync: {
          syncPlannedWorkouts: true,
          exportPlannedWorkouts: false,
          lastCompletedAt: '2026-07-01T00:00:00.000Z',
        },
      },
    });
    const updatedConnection = {
      ...existingConnection,
      syncScheduledActivities: false,
      exportActivities: false,
      metadata: {
        ...((existingConnection as { metadata?: Record<string, unknown> })
          .metadata ?? {}),
        planSync: {
          syncPlannedWorkouts: true,
          exportPlannedWorkouts: true,
          lastCompletedAt: '2026-07-01T00:00:00.000Z',
        },
      },
    };
    prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(
      existingConnection,
    );
    prisma.externalProviderConnection.update.mockResolvedValueOnce(
      updatedConnection,
    );

    await expect(
      service.updateSettings('user-1', {
        syncScheduledActivities: false,
        syncPlannedWorkouts: true,
        exportActivities: true,
        exportPlannedWorkouts: true,
      }),
    ).resolves.toMatchObject({
      connected: true,
      authType: 'oauth',
      syncScheduledActivities: false,
      exportActivities: false,
      syncPlannedWorkouts: true,
      exportPlannedWorkouts: true,
    });

    expect(prisma.externalProviderConnection.update).toHaveBeenCalledWith({
      where: { id: 'connection-1' },
      data: {
        syncScheduledActivities: false,
        syncWellness: false,
        exportActivities: false,
        exportWellness: false,
        syncSportSettings: false,
        exportSportSettings: false,
        metadata: expect.objectContaining({
          authType: 'oauth',
          planSync: {
            syncPlannedWorkouts: true,
            exportPlannedWorkouts: true,
            lastCompletedAt: '2026-07-01T00:00:00.000Z',
          },
        }),
      },
    });
    expect(intervalsIcuClient.getProfile).not.toHaveBeenCalled();
    expect(intervalsIcuClient.exchangeOAuthCode).not.toHaveBeenCalled();
    expect(prisma.externalProviderConnection.upsert).not.toHaveBeenCalled();
  });

  it('syncs recent activities, queues an import batch, and updates sync timestamps', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-07-06T10:30:00.000Z'));
    const {
      importBatchService,
      intervalsIcuClient,
      intervalsIcuCredentials,
      prisma,
      service,
    } = createService();
    const row = connection();
    const activities = [
      { id: 'activity-1', name: 'Run' },
      { id: 'activity-2', name: 'Ride' },
    ];
    prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(row);
    prisma.externalProviderConnection.updateMany.mockResolvedValue({});
    intervalsIcuClient.listActivities.mockResolvedValueOnce(activities);
    importBatchService.createIntervalsIcuImportBatch.mockResolvedValueOnce({
      batch: { id: 'batch-1' },
      totalDiscovered: 2,
      queuedCount: 2,
      skippedCount: 0,
      directlyQueued: 2,
      routedToOrigin: 0,
      mirrorsCreated: 0,
      alreadyResolved: 0,
      duplicateOrRunning: 0,
    });

    try {
      await expect(
        service.syncLatest('user-1', { newest: '2026-07-06' }),
      ).resolves.toEqual({
        window: {
          oldest: '2026-06-06',
          newest: '2026-07-06',
        },
        totalFetched: 2,
        batch: { id: 'batch-1' },
        totalDiscovered: 2,
        queuedCount: 2,
        skippedCount: 0,
        directlyQueued: 2,
        routedToOrigin: 0,
        mirrorsCreated: 0,
        alreadyResolved: 0,
        duplicateOrRunning: 0,
        plannedWorkouts: null,
      });

      expect(prisma.externalProviderConnection.findUnique).toHaveBeenCalledWith(
        {
          where: {
            userId_provider_region: {
              userId: 'user-1',
              provider: 'intervals_icu',
              region: '',
            },
          },
        },
      );
      expect(
        prisma.externalProviderConnection.updateMany,
      ).toHaveBeenNthCalledWith(1, {
        where: expect.objectContaining({ id: 'connection-1' }),
        data: {
          lastSyncStartedAt: new Date('2026-07-06T10:30:00.000Z'),
          lastError: null,
        },
      });
      expect(intervalsIcuCredentials.decrypt).toHaveBeenCalledWith(
        'cipher-key',
      );
      expect(intervalsIcuClient.listActivities).toHaveBeenCalledWith(
        'plain:cipher-key',
        {
          oldest: '2026-06-06',
          newest: '2026-07-06',
        },
      );
      expect(
        importBatchService.createIntervalsIcuImportBatch,
      ).toHaveBeenCalledWith({
        userId: 'user-1',
        connectionId: 'connection-1',
        authorization: {
          connectionId: 'connection-1',
          userId: 'user-1',
          athleteId: 'athlete-1',
          revision: 'generation-1',
        },
        activities,
        reason: 'manual',
        discoveryWindow: {
          start: new Date('2026-06-05T00:00:00.000Z'),
          end: new Date('2026-07-08T00:00:00.000Z'),
        },
      });
      expect(
        prisma.externalProviderConnection.updateMany,
      ).toHaveBeenNthCalledWith(2, {
        where: expect.objectContaining({ id: 'connection-1' }),
        data: {
          lastSyncCompletedAt: new Date('2026-07-06T10:30:00.000Z'),
          lastSyncedActivityAt: new Date('2026-07-06T00:00:00.000Z'),
          lastError: null,
        },
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('syncs wellness into provider-neutral health metrics when enabled', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-07-06T10:30:00.000Z'));
    const {
      healthDataIngest,
      importBatchService,
      intervalsIcuClient,
      prisma,
      service,
    } = createService();
    const row = connection({
      externalAthleteId: 'athlete-1',
      syncActivities: false,
      syncWellness: true,
      metadata: {},
    });
    prisma.externalProviderConnection.findUnique
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce({ metadata: {} });
    prisma.externalProviderConnection.updateMany.mockResolvedValue({});
    intervalsIcuClient.listActivities.mockResolvedValueOnce([]);
    importBatchService.createIntervalsIcuImportBatch.mockResolvedValueOnce({
      batch: null,
      totalDiscovered: 0,
      queuedCount: 0,
      skippedCount: 0,
      directlyQueued: 0,
      routedToOrigin: 0,
      mirrorsCreated: 0,
      alreadyResolved: 0,
      duplicateOrRunning: 0,
    });
    intervalsIcuClient.listWellness.mockResolvedValueOnce([
      {
        id: '2026-07-06',
        updated: '2026-07-07T00:30:00+08:00',
        weight: 70,
        restingHR: 48,
        hrvSDNN: 52,
        sleepSecs: 28800,
        sleepScore: 81,
        avgSleepingHR: 55,
        steps: 10000,
      },
    ]);
    healthDataIngest.replaceProviderDailyCandidates.mockResolvedValueOnce({
      sampleCount: 7,
      projectedCount: 7,
      metricTypes: [
        'BODY_MASS_KG',
        'HRV_SDNN_MS',
        'RESTING_HEART_RATE_BPM',
        'SLEEP_ASLEEP_SECONDS',
        'SLEEP_AVG_HEART_RATE_BPM',
        'SLEEP_SCORE',
        'STEP_COUNT',
      ],
      dates: ['2026-07-06'],
    });

    try {
      await expect(
        service.syncLatest('user-1', { newest: '2026-07-06' }),
      ).resolves.toMatchObject({
        window: {
          oldest: '2026-06-06',
          newest: '2026-07-06',
        },
        totalFetched: 0,
        queuedCount: 0,
        wellness: {
          enabled: true,
          window: {
            oldest: '2026-06-06',
            newest: '2026-07-06',
          },
          totalFetched: 1,
          totalSamples: 7,
          projectedCount: 7,
        },
      });

      expect(intervalsIcuClient.listActivities).toHaveBeenCalled();
      expect(
        importBatchService.createIntervalsIcuImportBatch,
      ).toHaveBeenCalled();
      expect(intervalsIcuClient.listWellness).toHaveBeenCalledWith(
        'plain:cipher-key',
        expect.objectContaining({
          oldest: '2026-06-06',
          newest: '2026-07-06',
          fields: expect.arrayContaining([
            'id',
            'updated',
            'hrv',
            'hrvSDNN',
            'spO2',
            'respiration',
            'floorsClimbed',
            'bodyFat',
          ]),
        }),
      );
      expect(
        healthDataIngest.replaceProviderDailyCandidates,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          provider: 'INTERVALS_ICU',
          connectionId: 'connection-1',
          localDate: new Date('2026-07-06T00:00:00.000Z'),
          candidates: expect.arrayContaining([
            expect.objectContaining({
              provider: 'INTERVALS_ICU',
              connectionId: 'connection-1',
              metricType: 'BODY_MASS_KG',
              timezone: 'Asia/Shanghai',
              startTime: new Date('2026-07-05T16:00:00.000Z'),
              endTime: new Date('2026-07-06T16:00:00.000Z'),
              sourceUpdatedAt: new Date('2026-07-06T16:30:00.000Z'),
            }),
            expect.objectContaining({
              metricType: 'SLEEP_SCORE',
            }),
          ]),
        }),
      );
      expect(
        prisma.externalProviderConnection.updateMany,
      ).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'connection-1' }),
          data: expect.objectContaining({
            lastSyncCompletedAt: new Date('2026-07-06T10:30:00.000Z'),
            lastError: null,
          }),
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('notifies when sync completes with no new Intervals.icu activities', async () => {
    const {
      importBatchService,
      intervalsIcuClient,
      notificationDomain,
      prisma,
      service,
    } = createService();
    const row = connection();
    prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(row);
    prisma.externalProviderConnection.updateMany.mockResolvedValue({});
    intervalsIcuClient.listActivities.mockResolvedValueOnce([
      { id: 'activity-1' },
    ]);
    importBatchService.createIntervalsIcuImportBatch.mockResolvedValueOnce({
      batch: null,
      totalDiscovered: 1,
      queuedCount: 0,
      skippedCount: 1,
      directlyQueued: 0,
      routedToOrigin: 0,
      mirrorsCreated: 0,
      alreadyResolved: 0,
      duplicateOrRunning: 1,
    });

    await expect(
      service.syncLatest('user-1', { newest: '2026-07-06' }),
    ).resolves.toMatchObject({
      batch: null,
      totalFetched: 1,
      queuedCount: 0,
      skippedCount: 1,
    });

    expect(notificationDomain.ensureNotification).toHaveBeenCalledWith({
      userId: 'user-1',
      kind: 'IMPORT_BATCH_COMPLETED',
      dedupeKey:
        'intervals-icu-sync:connection-1:manual:2026-06-06:2026-07-06:no-new-activities',
      title: 'Intervals.icu sync completed',
      bodyMarkdown:
        'No new Intervals.icu activities to sync in the last 30 days.',
      data: {
        connectionId: 'connection-1',
        window: {
          oldest: '2026-06-06',
          newest: '2026-07-06',
        },
        totalFetched: 1,
        totalDiscovered: 1,
        queuedCount: 0,
        skippedCount: 1,
      },
      digestId: undefined,
    });
  });

  it('does not call a routed origin activity "no new activities"', async () => {
    const {
      importBatchService,
      intervalsIcuClient,
      notificationDomain,
      prisma,
      service,
    } = createService();
    prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(
      connection(),
    );
    prisma.externalProviderConnection.updateMany.mockResolvedValue({});
    intervalsIcuClient.listActivities.mockResolvedValueOnce([
      { id: 'activity-1', source: 'STRAVA' },
    ]);
    importBatchService.createIntervalsIcuImportBatch.mockResolvedValueOnce({
      batch: null,
      totalDiscovered: 1,
      queuedCount: 0,
      skippedCount: 1,
      directlyQueued: 0,
      routedToOrigin: 1,
      mirrorsCreated: 0,
      alreadyResolved: 0,
      duplicateOrRunning: 0,
    });

    await service.syncLatest('user-1', { newest: '2026-07-06' });

    expect(notificationDomain.ensureNotification).not.toHaveBeenCalled();
  });

  it('marks the connection invalid when Intervals.icu rejects credentials', async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const { intervalsIcuClient, prisma, service } = createService();
    const row = connection();
    prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(row);
    prisma.externalProviderConnection.updateMany.mockResolvedValue({});
    intervalsIcuClient.listActivities.mockRejectedValueOnce(
      new IntervalsIcuApiError(401, 'unauthorized'),
    );

    try {
      await expect(service.syncLatest('user-1')).rejects.toThrow(
        'unauthorized',
      );

      expect(
        prisma.externalProviderConnection.updateMany,
      ).toHaveBeenLastCalledWith({
        where: expect.objectContaining({ id: 'connection-1' }),
        data: {
          status: 'INVALID',
          lastError: 'unauthorized',
        },
      });
      expect(errorSpy).toHaveBeenCalledWith(
        '[Intervals.icu] 同步失败：unauthorized',
      );
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('runs inbound planned workout compensation sync on scheduled sync when syncPlannedWorkouts is enabled without coupling outbound sync', async () => {
    const { intervalsIcuPlanSync, prisma, service } = createService();
    const row = connection({ syncScheduledActivities: false });
    intervalsIcuPlanSync.getPlanSyncFlags.mockReturnValueOnce({
      syncPlannedWorkouts: true,
      exportPlannedWorkouts: false,
    });
    prisma.externalProviderConnection.updateMany.mockResolvedValue({});

    await expect(
      service.syncConnectionLatest({
        connection: row,
        reason: 'scheduled',
        timezone: 'Asia/Shanghai',
      }),
    ).resolves.toMatchObject({
      plannedWorkouts: { enabled: true, import: { created: 0 } },
    });

    expect(intervalsIcuPlanSync.syncInboundWindow).toHaveBeenCalledWith({
      userId: 'user-1',
      connection: row,
      timezone: 'Asia/Shanghai',
      trigger: 'scheduled',
    });
    expect(intervalsIcuPlanSync.syncConnectionWeek).not.toHaveBeenCalled();
  });
  it('maps a concurrent database ownership conflict to the existing binding error', async () => {
    const h = createService();
    h.intervalsIcuClient.getProfile.mockResolvedValueOnce({
      athlete: { id: 'remote' },
    });
    h.prisma.externalProviderConnection.upsert.mockRejectedValueOnce({
      code: 'P2002',
      meta: { target: ['external_athlete_id'] },
    });
    await expect(
      h.service.connect('user-1', {
        apiKey: 'test-key',
        syncActivities: false,
      }),
    ).rejects.toThrow('intervals_icu_account_already_connected');
  });

  it('reports discovery and failed activity import independently of connection status', async () => {
    const h = createService();
    h.prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(
      connection(),
    );
    h.importBatchService.getLatestProviderBatchProgress.mockResolvedValueOnce({
      id: 'batch',
      status: 'FAILED',
      totalCount: 1,
      successCount: 0,
      failedCount: 1,
      skippedCount: 0,
      postProcessJobs: [],
    });
    expect(await h.service.getStatus('user-1')).toMatchObject({
      connected: true,
      activitySync: { status: 'FAILED', failedCount: 1 },
    });
    expect(
      h.importBatchService.getLatestProviderBatchProgress,
    ).toHaveBeenCalledWith({
      userId: 'user-1',
      sourceKind: 'INTERVALS_ICU',
      connectionId: 'connection-1',
    });
  });

  it('consumes a failed OAuth attempt once and never exchanges the same code twice', async () => {
    const h = createService();
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    try {
      const start = await h.service.startOAuth('user-1', {
        syncActivities: false,
      });
      const state = new URL(start.authorizationUrl).searchParams.get('state')!;
      h.intervalsIcuClient.exchangeOAuthCode.mockRejectedValueOnce(
        new IntervalsIcuApiError(
          400,
          'must-not-log-code',
          '{"error":"invalid_grant","error_description":"must-not-log-token"}',
        ),
      );
      const first = await h.service.completeOAuthCallback({
        code: 'must-not-log-code',
        state,
      });
      await h.service.completeOAuthCallback({
        code: 'must-not-log-code',
        state,
      });
      expect(new URL(first).searchParams.get('intervals_icu_oauth')).toBe(
        'error',
      );
      expect(h.intervalsIcuClient.exchangeOAuthCode).toHaveBeenCalledTimes(1);
      const logs = JSON.stringify(warn.mock.calls);
      expect(logs).toContain('invalid_grant');
      expect(logs).toContain('exchange_token');
      expect(logs).not.toContain('must-not-log');
      expect(logs).not.toContain(state);
    } finally {
      warn.mockRestore();
    }
  });

  it('clears historical inboundPermissionError and lastInboundError when reauthorizing OAuth or updating API Key', async () => {
    const h = createService();
    const staleErrorConnection = connection({
      metadata: {
        authType: 'oauth',
        planSync: {
          syncPlannedWorkouts: false,
          exportPlannedWorkouts: false,
          inboundPermissionError: 'CALENDAR_READ_REQUIRED',
          lastInboundError: 'CALENDAR_READ_REQUIRED',
        },
      },
    });

    // 1. OAuth reauthorization clears stale inboundPermissionError & lastInboundError
    const { authorizationUrl } = await h.service.startOAuth('user-1', {
      syncActivities: false,
      syncPlannedWorkouts: false,
      exportPlannedWorkouts: false,
    });
    const state = new URL(authorizationUrl).searchParams.get('state')!;
    h.intervalsIcuClient.exchangeOAuthCode.mockResolvedValueOnce({
      access_token: 'fresh-oauth-token',
      scope: 'ACTIVITY:READ,CALENDAR:WRITE,WELLNESS:READ,SETTINGS:READ',
      athlete: { id: 'athlete-42', name: 'Victor' },
    });
    h.prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(
      staleErrorConnection,
    );
    h.prisma.externalProviderConnection.upsert.mockImplementationOnce(
      async ({ update }: { update: Record<string, unknown> }) => ({
        ...staleErrorConnection,
        ...update,
      }),
    );

    await h.service.completeOAuthCallback({ code: 'fresh-code', state });
    const oauthUpsertArgs =
      h.prisma.externalProviderConnection.upsert.mock.calls[0][0];
    expect(oauthUpsertArgs).toHaveProperty('update.metadata.planSync', expect.objectContaining({
      inboundPermissionError: null,
      lastInboundError: null,
    }));

    // 2. API Key replacement clears stale inboundPermissionError & lastInboundError
    h.prisma.externalProviderConnection.upsert.mockClear();
    h.prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(
      staleErrorConnection,
    );
    h.intervalsIcuClient.getProfile.mockResolvedValueOnce({
      athlete: { id: 'athlete-42' },
    });
    h.prisma.externalProviderConnection.upsert.mockImplementationOnce(
      async ({ update }: { update: Record<string, unknown> }) => ({
        ...staleErrorConnection,
        ...update,
      }),
    );
    h.prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(null);

    await h.service.connect('user-1', {
      apiKey: 'fresh-api-key-1234',
      replaceCredentialConfirmed: true,
      syncActivities: false,
      syncPlannedWorkouts: false,
      exportPlannedWorkouts: false,
    });
    const apiKeyUpsertArgs =
      h.prisma.externalProviderConnection.upsert.mock.calls[0][0];
    expect(apiKeyUpsertArgs).toHaveProperty('update.metadata.planSync', expect.objectContaining({
      inboundPermissionError: null,
      lastInboundError: null,
    }));
  });

  it('runs initial 30-day wellness and sport-settings sync on OAuth connect when checked, and skips both when unchecked', async () => {
    const h = createService();
    h.userService.isNewUser.mockResolvedValue(true);
    const startEnabled = await h.service.startOAuth('user-1', {
      syncActivities: false,
      syncWellness: true,
      syncSportSettings: true,
      returnUrl: 'http://localhost:3002/zh/onboarding',
    });
    const stateEnabled = new URL(startEnabled.authorizationUrl).searchParams.get('state')!;

    h.intervalsIcuClient.exchangeOAuthCode.mockResolvedValueOnce({
      access_token: 'oauth-token-1',
      token_type: 'Bearer',
      scope: 'ACTIVITY:READ,WELLNESS:READ,SETTINGS:READ',
      athlete: { id: 'athlete-42', name: 'Victor' },
    });
    h.prisma.externalProviderConnection.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    h.prisma.externalProviderConnection.upsert.mockResolvedValueOnce(
      connection({
        syncActivities: false,
        syncWellness: true,
        syncSportSettings: true,
        credentialCiphertext: 'cipher:oauth-token-1',
      }),
    );
    h.intervalsIcuClient.getAthlete.mockResolvedValueOnce({
      id: 'athlete-42',
      icu_weight: 68.5,
      icu_resting_hr: 48,
      timezone: 'Asia/Shanghai',
      sportSettings: [
        {
          types: ['Ride'],
          ftp: 265,
          lthr: 172,
          max_hr: 190,
          power_zones: [55, 75, 90, 105, 120, 150, 999],
          hr_zones: [147, 163, 171, 182, 190],
        },
        {
          types: ['Run'],
          threshold_pace: 4.1,
          pace_zones: [78, 88, 94, 100, 112, 999],
          hr_zones: [154, 163, 172, 182, 190],
        },
      ],
    });
    h.intervalsIcuClient.listWellness.mockResolvedValueOnce([
      {
        id: '2026-12-30',
        weight: 68.5,
        restingHR: 48,
        hrv: 62,
        sleepSecs: 27000,
      },
    ]);

    const redirectEnabled = await h.service.completeOAuthCallback({
      code: 'code-enabled',
      state: stateEnabled,
    });
    expect(redirectEnabled).toBe(
      'http://localhost:3002/zh/onboarding?intervals_icu_oauth=connected',
    );
    // Single /athlete/0 call reused across sport-settings import and onboarding prefill
    expect(h.intervalsIcuClient.getAthlete).toHaveBeenCalledTimes(1);
    expect(h.userService.upsertImportedFitnessMetric).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        type: 'FTP',
        value: 265,
        sportType: 'CYCLING',
        externalId: 'sport-settings:FTP:CYCLING',
      }),
    );
    expect(h.userService.upsertImportedFitnessMetric).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        type: 'TP',
        value: 4.1,
        sportType: 'RUN',
        externalId: 'sport-settings:TP:RUN',
      }),
    );
    expect(h.userService.upsertZoneSetting).toHaveBeenCalledWith(
      'user-1',
      'CYCLING',
      'POWER',
      expect.arrayContaining([
        expect.objectContaining({ min: 0, max: 55 }),
        expect.objectContaining({ min: 150, max: null }),
      ]),
      'FTP',
      expect.objectContaining({
        originProvider: 'intervals_icu',
        originExternalId: 'sport-settings:POWER:CYCLING',
      }),
    );
    expect(h.userService.upsertZoneSetting).toHaveBeenCalledWith(
      'user-1',
      'CYCLING',
      'HEART_RATE',
      expect.any(Array),
      'CUSTOM',
      expect.objectContaining({
        originExternalId: 'sport-settings:HEART_RATE:CYCLING',
      }),
    );
    expect(h.userService.upsertZoneSetting).toHaveBeenCalledWith(
      'user-1',
      'RUN',
      'PACE',
      expect.any(Array),
      'TP',
      expect.objectContaining({
        originExternalId: 'sport-settings:PACE:RUN',
      }),
    );
    expect(h.intervalsIcuClient.listWellness).toHaveBeenCalledTimes(1);
    const wellnessArgs = h.intervalsIcuClient.listWellness.mock.calls[0]?.[1] as {
      oldest: string;
      newest: string;
    };
    const windowDays = Math.round(
      (Date.parse(wellnessArgs.newest) - Date.parse(wellnessArgs.oldest)) /
        86_400_000,
    );
    expect(windowDays).toBe(30);
    expect(h.healthDataIngest.replaceProviderDailyCandidates).toHaveBeenCalledTimes(1);

    // Unchecked path: existing user with syncWellness=false & syncSportSettings=false
    h.intervalsIcuClient.getAthlete.mockClear();
    h.intervalsIcuClient.listWellness.mockClear();
    h.userService.upsertImportedFitnessMetric.mockClear();
    h.userService.upsertZoneSetting.mockClear();
    h.userService.isNewUser.mockResolvedValue(false);

    const startDisabled = await h.service.startOAuth('user-1', {
      syncActivities: false,
      syncWellness: false,
      syncSportSettings: false,
      returnUrl: 'http://localhost:3002/zh/account',
    });
    const stateDisabled = new URL(startDisabled.authorizationUrl).searchParams.get('state')!;
    h.intervalsIcuClient.exchangeOAuthCode.mockResolvedValueOnce({
      access_token: 'oauth-token-2',
      athlete: { id: 'athlete-42', name: 'Victor' },
    });
    h.prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(null);
    h.prisma.externalProviderConnection.upsert.mockResolvedValueOnce(
      connection({
        syncActivities: false,
        syncWellness: false,
        syncSportSettings: false,
      }),
    );

    await h.service.completeOAuthCallback({
      code: 'code-disabled',
      state: stateDisabled,
    });
    expect(h.intervalsIcuClient.getAthlete).not.toHaveBeenCalled();
    expect(h.intervalsIcuClient.listWellness).not.toHaveBeenCalled();
    expect(h.userService.upsertImportedFitnessMetric).not.toHaveBeenCalled();
    expect(h.userService.upsertZoneSetting).not.toHaveBeenCalled();
  });

  it('runs initial 30-day wellness and sport-settings sync on API Key connect when checked, and fails open on upstream errors', async () => {
    const h = createService();
    h.userService.isNewUser.mockResolvedValue(false);
    h.prisma.externalProviderConnection.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    h.intervalsIcuClient.getProfile.mockResolvedValueOnce({
      athlete: { id: 'athlete-99' },
    });
    h.prisma.externalProviderConnection.upsert.mockResolvedValueOnce(
      connection({
        externalAthleteId: 'athlete-99',
        syncActivities: false,
        syncWellness: true,
        syncSportSettings: true,
      }),
    );
    h.intervalsIcuClient.getAthlete.mockResolvedValueOnce({
      id: 'athlete-99',
      sportSettings: [{ types: ['Ride'], ftp: 280 }],
    });
    h.intervalsIcuClient.listWellness.mockResolvedValueOnce([
      { id: '2026-12-30', restingHR: 50, hrv: 70 },
    ]);

    const connected = await h.service.connect('user-1', {
      apiKey: 'api-key-valid-9999',
      syncActivities: false,
      syncWellness: true,
      syncSportSettings: true,
    });
    expect(connected.connected).toBe(true);
    expect(h.intervalsIcuClient.getAthlete).toHaveBeenCalledTimes(1);
    expect(h.userService.upsertImportedFitnessMetric).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'FTP',
        value: 280,
        sportType: 'CYCLING',
      }),
    );
    expect(h.intervalsIcuClient.listWellness).toHaveBeenCalledTimes(1);

    // Fail-open when both sport-settings and wellness upstream calls throw
    h.intervalsIcuClient.getAthlete.mockReset();
    h.intervalsIcuClient.listWellness.mockReset();
    h.prisma.externalProviderConnection.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    h.intervalsIcuClient.getProfile.mockResolvedValueOnce({
      athlete: { id: 'athlete-100' },
    });
    h.prisma.externalProviderConnection.upsert.mockResolvedValueOnce(
      connection({
        externalAthleteId: 'athlete-100',
        syncActivities: false,
        syncWellness: true,
        syncSportSettings: true,
      }),
    );
    h.intervalsIcuClient.getAthlete.mockRejectedValueOnce(
      new IntervalsIcuApiError(503, 'upstream unavailable'),
    );
    h.intervalsIcuClient.listWellness.mockRejectedValueOnce(
      new IntervalsIcuApiError(503, 'wellness unavailable'),
    );

    const failOpenResult = await h.service.connect('user-1', {
      apiKey: 'api-key-fail-open',
      syncActivities: false,
      syncWellness: true,
      syncSportSettings: true,
    });
    expect(failOpenResult.connected).toBe(true);
  });

  it('does not mark connection INVALID or overwrite top-level lastError on wellness HTTP 403 for OAuth or API Key', async () => {
    // 1. OAuth initial wellness 403
    const hOAuth = createService();
    hOAuth.userService.isNewUser.mockResolvedValue(false);
    const start = await hOAuth.service.startOAuth('user-1', {
      syncActivities: false,
      syncWellness: true,
      syncSportSettings: false,
      returnUrl: 'http://localhost:3002/zh/onboarding',
    });
    const state = new URL(start.authorizationUrl).searchParams.get('state')!;
    hOAuth.intervalsIcuClient.exchangeOAuthCode.mockResolvedValueOnce({
      access_token: 'oauth-token-403',
      athlete: { id: 'athlete-403', name: 'Athlete 403' },
    });
    const activeConn = connection({
      externalAthleteId: 'athlete-403',
      syncActivities: false,
      syncWellness: true,
      syncSportSettings: false,
      status: 'ACTIVE',
      lastError: null,
      metadata: { authType: 'oauth' },
    });
    hOAuth.prisma.externalProviderConnection.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(activeConn);
    hOAuth.prisma.externalProviderConnection.upsert.mockResolvedValueOnce(
      activeConn,
    );
    hOAuth.intervalsIcuClient.listWellness.mockRejectedValueOnce(
      new IntervalsIcuApiError(403, 'missing WELLNESS:READ scope'),
    );

    const redirect = await hOAuth.service.completeOAuthCallback({
      code: 'code-403',
      state,
    });
    expect(redirect).toContain('intervals_icu_oauth=connected');
    const oauthUpdates = hOAuth.prisma.externalProviderConnection.updateMany.mock.calls.map(
      (call) => (call[0] as { data?: Record<string, unknown> })?.data ?? {},
    );
    expect(oauthUpdates.some((d) => d.status === 'INVALID')).toBe(false);
    expect(oauthUpdates.some((d) => 'lastError' in d)).toBe(false);
    expect(oauthUpdates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          metadata: expect.objectContaining({
            wellnessSync: expect.objectContaining({
              permissionError: expect.stringContaining('WELLNESS:READ'),
            }),
          }),
        }),
      ]),
    );

    // 2. API Key initial & manual wellness 403 must keep connection ACTIVE without top-level lastError
    const hKey = createService();
    const keyConn = connection({
      externalAthleteId: 'athlete-403-key',
      syncActivities: false,
      syncWellness: true,
      syncSportSettings: false,
      status: 'ACTIVE',
      lastError: null,
      metadata: { authType: 'api_key' },
    });
    hKey.prisma.externalProviderConnection.findUnique
      .mockResolvedValueOnce(keyConn)
      .mockResolvedValueOnce(keyConn);
    hKey.intervalsIcuClient.listActivities.mockResolvedValueOnce([]);
    hKey.importBatchService.createIntervalsIcuImportBatch.mockResolvedValueOnce({
      batch: { id: 'batch-empty' },
      queuedCount: 0,
      skippedCount: 0,
    });
    hKey.intervalsIcuClient.listWellness.mockRejectedValueOnce(
      new IntervalsIcuApiError(403, 'forbidden wellness'),
    );

    await expect(hKey.service.syncLatest('user-1')).rejects.toThrow(
      'forbidden wellness',
    );
    const keyUpdates = hKey.prisma.externalProviderConnection.updateMany.mock.calls.map(
      (call) => (call[0] as { data?: Record<string, unknown> })?.data ?? {},
    );
    expect(keyUpdates.some((d) => d.status === 'INVALID')).toBe(false);
    expect(
      keyUpdates.some(
        (d) => typeof d.lastError === 'string' && d.lastError.includes('forbidden'),
      ),
    ).toBe(false);
    expect(keyUpdates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          metadata: expect.objectContaining({
            wellnessSync: expect.objectContaining({
              permissionError: expect.stringContaining('forbidden wellness'),
            }),
          }),
        }),
      ]),
    );
  });

  it('respects syncSportSettings=false even when isNewUser=true (zero /athlete/0 fetch and zero metric writes)', async () => {
    const h = createService();
    h.userService.isNewUser.mockResolvedValue(true);

    // OAuth path with syncSportSettings=false
    const start = await h.service.startOAuth('user-1', {
      syncActivities: false,
      syncWellness: false,
      syncSportSettings: false,
      returnUrl: 'http://localhost:3002/zh/onboarding',
    });
    const state = new URL(start.authorizationUrl).searchParams.get('state')!;
    h.intervalsIcuClient.exchangeOAuthCode.mockResolvedValueOnce({
      access_token: 'oauth-token-new',
      athlete: { id: 'athlete-new', name: 'New Athlete' },
    });
    h.prisma.externalProviderConnection.findUnique.mockResolvedValueOnce(null);
    h.prisma.externalProviderConnection.upsert.mockResolvedValueOnce(
      connection({
        syncActivities: false,
        syncWellness: false,
        syncSportSettings: false,
      }),
    );

    await h.service.completeOAuthCallback({ code: 'code-new', state });
    expect(h.intervalsIcuClient.getAthlete).not.toHaveBeenCalled();
    expect(h.userService.upsertImportedFitnessMetric).not.toHaveBeenCalled();
    expect(h.userService.upsertZoneSetting).not.toHaveBeenCalled();

    // API Key path with syncSportSettings=false
    h.prisma.externalProviderConnection.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    h.intervalsIcuClient.getProfile.mockResolvedValueOnce({
      athlete: { id: 'athlete-new-key' },
    });
    h.prisma.externalProviderConnection.upsert.mockResolvedValueOnce(
      connection({
        externalAthleteId: 'athlete-new-key',
        syncActivities: false,
        syncWellness: false,
        syncSportSettings: false,
      }),
    );

    await h.service.connect('user-1', {
      apiKey: 'api-key-new-user',
      syncActivities: false,
      syncWellness: false,
      syncSportSettings: false,
    });
    expect(h.intervalsIcuClient.getAthlete).not.toHaveBeenCalled();
    expect(h.userService.upsertImportedFitnessMetric).not.toHaveBeenCalled();
    expect(h.userService.upsertZoneSetting).not.toHaveBeenCalled();
  });

  it('uses strict=true when checking empty sport metrics during onboarding prefill and preserves existing non-empty values', async () => {
    const h = createService();
    h.userService.isNewUser.mockResolvedValue(true);
    h.userService.getComposedUserProfile.mockResolvedValue({
      weight: 70, // already populated -> must NOT be overwritten
      timezone: 'UTC', // already populated -> must NOT be overwritten
      preferredSports: ['RUN'], // already populated -> must NOT be overwritten
    });
    // Simulate UNKNOWN FTP existing, CYCLING FTP missing, RUN TP existing
    h.userService.getUserFitnessMetric.mockImplementation(
      async (_uid, type, _at, sport, _source, strict) => {
        if (type === 'FTP' && sport === 'CYCLING') {
          return strict ? null : { value: 200, sport: 'UNKNOWN' };
        }
        if (type === 'TP' && sport === 'RUN') {
          return { value: 4.5, sport: 'RUN' };
        }
        return null;
      },
    );

    const wrote = await h.service.prefillOnboardingProfileIfEmpty(
      'user-1',
      { authType: 'oauth', token: 'tok' },
      {
        preloadedAthlete: {
          id: 'ath-1',
          icu_weight: 65,
          timezone: 'Asia/Shanghai',
          sportSettings: [
            { types: ['Ride'], ftp: 270 },
            { types: ['Run'], threshold_pace: 4.1 },
          ],
        },
      },
    );

    expect(wrote).toBe(true);
    // Weight, timezone, preferredSports preserved
    expect(h.userService.upsertImportedBodyMetrics).not.toHaveBeenCalled();
    expect(h.userService.updateUserProfile).not.toHaveBeenCalled();
    // strict=true passed when checking CYCLING FTP
    expect(h.userService.getUserFitnessMetric).toHaveBeenCalledWith(
      'user-1',
      'FTP',
      undefined,
      'CYCLING',
      'MANUAL',
      true,
    );
    // CYCLING FTP written because strict lookup returned null; RUN TP skipped because already set
    expect(h.userService.upsertImportedFitnessMetric).toHaveBeenCalledTimes(1);
    expect(h.userService.upsertImportedFitnessMetric).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'FTP',
        sportType: 'CYCLING',
        value: 270,
      }),
    );
  });
});

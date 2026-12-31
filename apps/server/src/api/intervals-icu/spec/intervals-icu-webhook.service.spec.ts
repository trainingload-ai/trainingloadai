import { describe, expect, it, jest } from '@jest/globals';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ImportBatchService } from '@/importing/import-batch.service';
import { HealthDataIngestService } from '@/health-data/health-data-ingest.service';
import { IntervalsIcuClient } from '@/integrations/intervals-icu/intervals-icu.client';
import { IntervalsIcuCredentialService } from '@/integrations/intervals-icu/intervals-icu-credential.service';
import { PrismaService } from '@/prisma/prisma.service';
import { UserService } from '@/api/user/user.service';
import { IntervalsIcuPlanSyncService } from '../intervals-icu-plan-sync.service';
import {
  IntervalsIcuWebhookService,
  type IntervalsIcuWebhookPayload,
} from '../intervals-icu-webhook.service';

async function processEvents(
  service: IntervalsIcuWebhookService,
  payload: IntervalsIcuWebhookPayload,
) {
  for (const event of payload.events ?? []) {
    const input = await (service as any).buildInboxEvent(event);
    await service.processEvent(input.payload);
  }
}

describe('IntervalsIcuWebhookService', () => {
  function createService(secret = 'test-secret') {
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'intervalsIcu.webhook.secret') return secret;
        return undefined;
      }),
    } as unknown as ConfigService;
    const prisma = {
      externalProviderConnection: {
        findFirst: jest.fn(),
      },
      thirdPartyActivity: {
        findFirst: jest.fn(),
      },
      $transaction: jest.fn(),
    } as unknown as jest.Mocked<PrismaService>;
    const importBatchService = {
      createIntervalsIcuImportBatch: jest.fn(),
    } as unknown as jest.Mocked<ImportBatchService>;
    const healthDataIngest = {
      ingestCandidates: jest.fn(),
      replaceProviderDailyCandidates: jest.fn(),
    } as unknown as jest.Mocked<HealthDataIngestService>;
    const intervalsIcuPlanSync = {
      handleCalendarWebhookEvent: jest.fn(),
      getPlanSyncFlags: jest.fn(),
    } as unknown as jest.Mocked<IntervalsIcuPlanSyncService>;
    const intervalsIcuClient = {
      getAthlete: jest.fn(),
    } as unknown as jest.Mocked<IntervalsIcuClient>;
    const intervalsIcuCredentials = {
      resolveConnectionCredential: jest.fn(),
    } as unknown as jest.Mocked<IntervalsIcuCredentialService>;
    const userService = {
      getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      upsertImportedFitnessMetric: jest.fn(),
      upsertZoneSetting: jest.fn(async () => ({ id: 'zone-1' })),
    } as unknown as jest.Mocked<UserService>;
    const inbox = {
      checksum: jest.fn(() => 'checksum'),
      enqueue: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    };
    const activitySourceLifecycle = {
      deactivateProviderData: jest.fn(async () => ({
        thirdPartyActivities: 1,
        mappings: 1,
        activities: 0,
        requeuedActivities: 1,
      })),
    };
    const service = new IntervalsIcuWebhookService(
      configService,
      prisma,
      importBatchService,
      healthDataIngest,
      intervalsIcuPlanSync,
      intervalsIcuClient,
      intervalsIcuCredentials,
      userService,
      inbox as never,
      { model: () => prisma.externalProviderConnection } as never,
      activitySourceLifecycle as never,
    );
    return {
      configService,
      healthDataIngest,
      importBatchService,
      inbox,
      intervalsIcuClient,
      intervalsIcuCredentials,
      intervalsIcuPlanSync,
      activitySourceLifecycle,
      prisma,
      service,
      userService,
    };
  }

  it('rejects invalid webhook secret', () => {
    const { service } = createService();
    expect(() =>
      service.verifyPayloadSecret({ secret: 'wrong', events: [] }),
    ).toThrow(UnauthorizedException);
  });

  it('accepts valid webhook secret', () => {
    const { service } = createService();
    expect(() =>
      service.verifyPayloadSecret({ secret: 'test-secret', events: [] }),
    ).not.toThrow();
  });

  it('reports newly queued and duplicate events separately', async () => {
    const { inbox, service } = createService();
    inbox.enqueue
      .mockResolvedValueOnce({
        accepted: true,
        enqueued: true,
        eventId: 'event-1',
      })
      .mockResolvedValueOnce({
        accepted: true,
        enqueued: false,
        eventId: 'event-1',
      });

    await expect(
      service.enqueue({
        secret: 'test-secret',
        events: [
          {
            type: 'ACTIVITY_UPLOADED',
            athlete_id: 'athlete-1',
            activity: { id: 'activity-1' },
          },
          {
            type: 'ACTIVITY_UPLOADED',
            athlete_id: 'athlete-1',
            activity: { id: 'activity-1' },
          },
        ],
      }),
    ).resolves.toEqual({
      accepted: true,
      receivedCount: 2,
      acceptedCount: 1,
      duplicateCount: 1,
    });
  });

  it('ingests WELLNESS_UPDATED records when syncWellness is enabled', async () => {
    const { healthDataIngest, prisma, service } = createService();
    prisma.externalProviderConnection.findFirst.mockResolvedValue({
      id: 'connection-1',
      status: 'ACTIVE',
      credentialFingerprint: 'generation-1',
      userId: 'user-1',
      externalAthleteId: 'i49291',
      syncWellness: true,
    } as never);
    healthDataIngest.replaceProviderDailyCandidates.mockResolvedValueOnce({
      sampleCount: 3,
      previousCount: 0,
      deletedCount: 0,
      rebuiltCount: 3,
    });

    await processEvents(service, {
      secret: 'test-secret',
      events: [
        {
          athlete_id: 'i49291',
          type: 'WELLNESS_UPDATED',
          records: [
            {
              id: '2026-07-05',
              weight: 70,
              hrv: 35,
              restingHR: 55,
              spO2: 98,
              respiration: 15,
              floorsClimbed: 12,
              bodyFat: 14.5,
            },
          ],
        },
      ],
    });

    expect(prisma.externalProviderConnection.findFirst).toHaveBeenCalledWith({
      where: {
        provider: 'intervals_icu',
        status: 'ACTIVE',
        externalAthleteId: { in: ['i49291', '49291'] },
      },
    });
    expect(
      healthDataIngest.replaceProviderDailyCandidates,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        provider: 'INTERVALS_ICU',
        connectionId: 'connection-1',
        localDate: new Date('2026-07-05T00:00:00.000Z'),
        managedMetricTypes: [
          'BODY_MASS_KG',
          'BODY_FAT_PERCENT',
          'RESTING_HEART_RATE_BPM',
          'HRV_RMSSD_MS',
          'SPO2_AVG_PERCENT',
          'RESPIRATION_RATE_AVG_BPM',
          'FLOORS_ASCENDED',
        ],
        candidates: expect.arrayContaining([
          expect.objectContaining({
            metricType: 'HRV_RMSSD_MS',
            value: 35,
            timezone: 'Asia/Shanghai',
            startTime: new Date('2026-07-04T16:00:00.000Z'),
            endTime: new Date('2026-07-05T16:00:00.000Z'),
          }),
          expect.objectContaining({
            metricType: 'BODY_FAT_PERCENT',
            value: 14.5,
            unit: 'percent',
          }),
          expect.objectContaining({
            metricType: 'SPO2_AVG_PERCENT',
            value: 98,
            unit: 'percent',
          }),
          expect.objectContaining({
            metricType: 'RESPIRATION_RATE_AVG_BPM',
            value: 15,
            unit: 'breaths/min',
          }),
          expect.objectContaining({
            metricType: 'FLOORS_ASCENDED',
            value: 12,
            unit: 'count',
          }),
        ]),
      }),
    );
  });

  it('uses the source account timezone for wellness before the local account fallback', async () => {
    const { healthDataIngest, prisma, service, userService } = createService();
    prisma.externalProviderConnection.findFirst.mockResolvedValue({
      id: 'connection-1',
      status: 'ACTIVE',
      credentialFingerprint: 'generation-1',
      userId: 'user-1',
      externalAthleteId: 'athlete-1',
      syncWellness: true,
      metadata: { profile: { athlete: { timezone: 'America/New_York' } } },
    } as never);
    await service.processEvent({
      authorization: {
        connectionId: 'connection-1',
        userId: 'user-1',
        athleteId: 'athlete-1',
        revision: 'generation-1',
      },
      type: 'WELLNESS_UPDATED',
      athlete_id: 'athlete-1',
      records: [{ id: '2026-03-08', weight: 70 }],
    });
    expect(userService.getPreferredTimezone).not.toHaveBeenCalled();
    expect(
      healthDataIngest.replaceProviderDailyCandidates,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        localDate: new Date('2026-03-08T00:00:00Z'),
        candidates: [
          expect.objectContaining({
            timezone: 'America/New_York',
            startTime: new Date('2026-03-08T05:00:00Z'),
            endTime: new Date('2026-03-09T04:00:00Z'),
          }),
        ],
      }),
    );
  });

  it.each(['ACTIVITY_UPLOADED', 'ACTIVITY_ANALYZED'])(
    'queues %s when automatic activity import is enabled',
    async (eventType) => {
      const { importBatchService, prisma, service } = createService();
      prisma.externalProviderConnection.findFirst.mockResolvedValue({
        id: 'connection-1',
        status: 'ACTIVE',
        credentialFingerprint: 'generation-1',
        userId: 'user-1',
        externalAthleteId: '49291',
        syncScheduledActivities: true,
      } as never);
      importBatchService.createIntervalsIcuImportBatch.mockResolvedValueOnce({
        batch: { id: 'batch-1' } as never,
        totalDiscovered: 1,
        queuedCount: 1,
        skippedCount: 0,
        directlyQueued: 1,
        routedToOrigin: 0,
        mirrorsCreated: 0,
        alreadyResolved: 0,
        duplicateOrRunning: 0,
      });

      await processEvents(service, {
        secret: 'test-secret',
        events: [
          {
            athlete_id: '49291',
            type: eventType,
            activity: { id: 'activity-1', name: 'Ride' },
          },
        ],
      });

      expect(
        importBatchService.createIntervalsIcuImportBatch,
      ).toHaveBeenCalledWith({
        userId: 'user-1',
        connectionId: 'connection-1',
        authorization: {
          connectionId: 'connection-1',
          userId: 'user-1',
          athleteId: '49291',
          revision: 'generation-1',
        },
        activities: [{ id: 'activity-1', name: 'Ride' }],
        reason: 'webhook',
        ...(eventType === 'ACTIVITY_ANALYZED'
          ? { revisionHint: expect.any(String) }
          : {}),
      });
    },
  );

  it('retains each activity revision while coalescing exact retries', async () => {
    const { service, inbox } = createService();
    const first = {
      type: 'ACTIVITY_ANALYZED',
      athlete_id: 'i42',
      timestamp: '2026-11-17T00:00:00Z',
      activity: { id: 'a1', name: 'First' },
    };
    const input = await (service as any).buildInboxEvent(first);
    const retry = await (service as any).buildInboxEvent({
      ...first,
      activity: { name: 'First', id: 'a1' },
    });
    const changed = await (service as any).buildInboxEvent({
      ...first,
      activity: { id: 'a1', name: 'Changed' },
    });
    expect(input.dedupeKey).toBe(retry.dedupeKey);
    expect(input.dedupeKey).not.toBe(changed.dedupeKey);
    expect(inbox.enqueue).not.toHaveBeenCalled();
  });

  it('soft deletes ACTIVITY_DELETED when automatic activity import is enabled', async () => {
    const { activitySourceLifecycle, prisma, service } = createService();
    prisma.externalProviderConnection.findFirst.mockResolvedValue({
      id: 'connection-1',
      status: 'ACTIVE',
      credentialFingerprint: 'generation-1',
      userId: 'user-1',
      externalAthleteId: '49291',
      syncScheduledActivities: true,
    } as never);
    prisma.thirdPartyActivity.findFirst.mockResolvedValue({
      id: 42,
    } as never);
    await processEvents(service, {
      secret: 'test-secret',
      events: [
        {
          athlete_id: '49291',
          type: 'ACTIVITY_DELETED',
          activity: { id: 'activity-1' },
        },
      ],
    });

    expect(activitySourceLifecycle.deactivateProviderData).toHaveBeenCalledWith(
      {
        userId: 'user-1',
        provider: 'intervals_icu',
        externalIds: ['activity-1'],
      },
    );
  });

  it('early-ignores FITNESS_UPDATED in enqueue without touching inbox or connection lookup', async () => {
    const { inbox, prisma, service } = createService();
    inbox.enqueue.mockResolvedValueOnce({
      accepted: true,
      enqueued: true,
      eventId: 'event-1',
    });

    await expect(
      service.enqueue({
        secret: 'test-secret',
        events: [
          {
            type: 'FITNESS_UPDATED',
            athlete_id: '49291',
            records: [{ id: '2026-07-05', vo2max: 51 }],
          },
          {
            type: 'ACTIVITY_UPLOADED',
            athlete_id: '49291',
            activity: { id: 'activity-1' },
          },
        ],
      }),
    ).resolves.toEqual({
      accepted: true,
      receivedCount: 2,
      acceptedCount: 1,
      duplicateCount: 0,
    });

    expect(inbox.enqueue).toHaveBeenCalledTimes(1);
    expect(inbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'ACTIVITY_UPLOADED' }),
    );
    expect(prisma.externalProviderConnection.findFirst).toHaveBeenCalledTimes(
      1,
    );
  });

  it('ignores legacy queued FITNESS_UPDATED events without writing fitness metrics', async () => {
    const { prisma, service, userService } = createService();
    prisma.externalProviderConnection.findFirst.mockResolvedValue({
      id: 'connection-1',
      status: 'ACTIVE',
      credentialFingerprint: 'generation-1',
      userId: 'user-1',
      externalAthleteId: '49291',
      syncSportSettings: true,
    } as never);

    const status = await service.processEvent({
      authorization: {
        connectionId: 'connection-1',
        userId: 'user-1',
        athleteId: '49291',
        revision: 'generation-1',
      },
      athlete_id: '49291',
      type: 'FITNESS_UPDATED',
      records: [{ id: '2026-07-05', vo2max: 51 }],
    });

    expect(status).toBe('IGNORED');
    expect(userService.upsertImportedFitnessMetric).not.toHaveBeenCalled();
  });

  it('syncs SPORT_SETTINGS_UPDATED from athlete API when enabled', async () => {
    const {
      intervalsIcuClient,
      intervalsIcuCredentials,
      prisma,
      service,
      userService,
    } = createService();
    prisma.externalProviderConnection.findFirst.mockResolvedValue({
      id: 'connection-1',
      status: 'ACTIVE',
      credentialFingerprint: 'generation-1',
      userId: 'user-1',
      externalAthleteId: '49291',
      syncSportSettings: true,
      credentialCiphertext: 'encrypted',
      metadata: { authType: 'oauth' },
    } as never);
    intervalsIcuCredentials.resolveConnectionCredential.mockReturnValueOnce({
      authType: 'oauth',
      token: 'access-token',
    });
    intervalsIcuClient.getAthlete.mockResolvedValueOnce({
      sportSettings: [{ types: ['Ride'], ftp: 255 }],
    });
    userService.upsertImportedFitnessMetric.mockResolvedValue({
      id: 'metric-1',
    } as never);

    await processEvents(service, {
      secret: 'test-secret',
      events: [
        {
          athlete_id: '49291',
          type: 'SPORT_SETTINGS_UPDATED',
        },
      ],
    });

    expect(
      intervalsIcuCredentials.resolveConnectionCredential,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialCiphertext: 'encrypted',
        metadata: { authType: 'oauth' },
      }),
    );
    expect(intervalsIcuClient.getAthlete).toHaveBeenCalledWith({
      authType: 'oauth',
      token: 'access-token',
    });
    expect(userService.upsertImportedFitnessMetric).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'FTP',
        value: 255,
      }),
    );
  });

  it('syncs zones with preserveUserManual=true on SPORT_SETTINGS_UPDATED and preserves USER_MANUAL zones', async () => {
    const {
      intervalsIcuClient,
      intervalsIcuCredentials,
      prisma,
      service,
      userService,
    } = createService();
    prisma.externalProviderConnection.findFirst.mockResolvedValue({
      id: 'connection-1',
      status: 'ACTIVE',
      credentialFingerprint: 'generation-1',
      userId: 'user-1',
      externalAthleteId: '49291',
      syncSportSettings: true,
      credentialCiphertext: 'encrypted',
      metadata: { authType: 'oauth' },
    } as never);
    intervalsIcuCredentials.resolveConnectionCredential.mockReturnValueOnce({
      authType: 'oauth',
      token: 'access-token',
    });
    intervalsIcuClient.getAthlete.mockResolvedValueOnce({
      sportSettings: [
        {
          types: ['Ride'],
          ftp: 265,
          power_zones: [55, 75, 90, 105, 120, 150, 999],
          hr_zones: [147, 163, 171, 182, 190],
        },
      ],
    });
    userService.upsertImportedFitnessMetric.mockResolvedValue({
      id: 'metric-1',
    } as never);
    // Simulate POWER being USER_MANUAL (skipped -> null) and HEART_RATE being written
    (userService.upsertZoneSetting as jest.Mock)
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({ id: 'zone-hr' } as never);

    await processEvents(service, {
      secret: 'test-secret',
      events: [
        {
          athlete_id: '49291',
          type: 'SPORT_SETTINGS_UPDATED',
        },
      ],
    });

    expect(userService.upsertZoneSetting).toHaveBeenCalledWith(
      'user-1',
      'CYCLING',
      'POWER',
      expect.any(Array),
      'FTP',
      expect.objectContaining({
        changeSource: 'SYSTEM_IMPORTED',
        preserveUserManual: true,
        originProvider: 'intervals_icu',
      }),
    );
    expect(userService.upsertZoneSetting).toHaveBeenCalledWith(
      'user-1',
      'CYCLING',
      'HEART_RATE',
      expect.any(Array),
      'CUSTOM',
      expect.objectContaining({
        changeSource: 'SYSTEM_IMPORTED',
        preserveUserManual: true,
      }),
    );
  });

  it('skips events when athlete connection is missing', async () => {
    const { healthDataIngest, importBatchService, prisma, service } =
      createService();
    prisma.externalProviderConnection.findFirst.mockResolvedValue(null);

    await processEvents(service, {
      secret: 'test-secret',
      events: [
        {
          athlete_id: 'missing-athlete',
          type: 'WELLNESS_UPDATED',
          records: [{ id: '2026-07-05', weight: 70 }],
        },
      ],
    });

    expect(healthDataIngest.ingestCandidates).not.toHaveBeenCalled();
    expect(
      importBatchService.createIntervalsIcuImportBatch,
    ).not.toHaveBeenCalled();
  });
});

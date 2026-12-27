import { Test } from '@nestjs/testing';
import { describe, expect, it, jest } from '@jest/globals';
import { PrismaService } from '@/prisma/prisma.service';
import { ExternalProviderConnectionService } from '../external-provider-connection.service';
import { ExternalProviderStatusQueryService } from '../external-provider-status-query.service';

describe('ExternalProviderStatusQueryService Core', () => {
  it('returns provider-neutral connection state and settings', async () => {
    const connections = {
      model: jest.fn(() => ({
        findMany: jest.fn(async () => [
          {
            provider: 'intervals_icu',
            status: 'ACTIVE',
            syncScheduledActivities: false,
            exportActivities: true,
            metadata: {
              integration: {
                settings: {
                  importActivitiesAutomatically: false,
                  exportActivitiesAutomatically: true,
                  importPlannedWorkouts: true,
                  exportPlannedWorkouts: true,
                },
              },
            },
          },
        ]),
      })),
    };
    const module = await Test.createTestingModule({
      providers: [
        ExternalProviderStatusQueryService,
        { provide: ExternalProviderConnectionService, useValue: connections },
      ],
    }).compile();

    const [status] = await module
      .get(ExternalProviderStatusQueryService)
      .listForUser('user-1', 'intervals_icu');

    expect(status).toMatchObject({
      provider: 'intervals_icu',
      enabled: true,
      connected: true,
      operations: {
        completedActivities: {
          import: { state: 'AUTOMATIC_DISABLED' },
          export: { state: 'UNSUPPORTED' },
        },
        plannedWorkouts: {
          import: { state: 'AUTOMATIC_ENABLED' },
          export: { state: 'AUTOMATIC_ENABLED' },
        },
      },
    });
  });

  it('surfaces 7-day planSyncSummary counts, blockedReason, and lastDailySyncedLocalDate', async () => {
    const connections = {
      model: jest.fn(() => ({
        findMany: jest.fn(async () => [
          {
            id: 'conn-1',
            provider: 'intervals_icu',
            region: '',
            status: 'ACTIVE',
            metadata: { planSync: { exportPlannedWorkouts: true } },
          },
        ]),
      })),
    };
    const prisma = {
      externalPlanSyncState: {
        findMany: jest.fn(async () => [
          {
            connectionId: 'conn-1',
            blockedReason: null,
            lastDailySyncedLocalDate: '2026-12-10',
            lastSyncedAt: new Date('2026-12-10T02:17:00.000Z'),
            lastErrorCode: null,
          },
        ]),
      },
      $queryRawUnsafe: jest.fn(async () => [
        {
          connection_id: 'conn-1',
          sync_state: 'SYNCED',
          delivery_quality: 'LOSSLESS',
          cnt: 4,
        },
        {
          connection_id: 'conn-1',
          sync_state: 'SYNCED',
          delivery_quality: 'DEGRADED',
          cnt: 2,
        },
        {
          connection_id: 'conn-1',
          sync_state: 'SKIPPED_UNSUPPORTED',
          delivery_quality: 'UNSUPPORTED',
          cnt: 1,
        },
        {
          connection_id: 'conn-1',
          sync_state: 'FAILED',
          delivery_quality: null,
          cnt: 1,
        },
      ]),
    };
    const module = await Test.createTestingModule({
      providers: [
        ExternalProviderStatusQueryService,
        { provide: ExternalProviderConnectionService, useValue: connections },
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    const [status] = await module
      .get(ExternalProviderStatusQueryService)
      .listForUser(
        'user-1',
        'intervals_icu',
        new Date('2026-12-10T10:00:00.000Z'),
      );

    expect(status.planSyncSummary).toEqual({
      rollingWindowDays: 7,
      windowStartDate: '2026-12-10',
      windowEndDate: '2026-12-16',
      syncedCount: 6,
      losslessCount: 4,
      degradedCount: 2,
      degradedReasonCodes: [],
      outOfWindowPlannedCount: 0,
      nextOutOfWindowDate: null,
      skippedUnsupportedCount: 1,
      failedCount: 1,
      blockedReason: null,
      lastDailySyncedLocalDate: '2026-12-10',
      lastSyncedAt: '2026-12-10T02:17:00.000Z',
      lastErrorCode: null,
    });
  });
});

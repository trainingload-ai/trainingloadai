import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@/sync/third-party-activity-export.service', () => ({
  thirdPartyExportExtensionOf: (fileName: string) =>
    fileName.split('.').pop() ?? '',
  uniquePositiveActivityIds: (values: number[]) =>
    Array.from(
      new Set(
        values
          .map((value) => Number(value))
          .filter((value) => Number.isFinite(value) && value > 0)
          .map((value) => Math.floor(value)),
      ),
    ),
}));

import { IntervalsIcuExportService } from '../intervals-icu-export.service';

describe('IntervalsIcuExportService (outbound activity relay disabled)', () => {
  function createService() {
    const externalProviderConnection = {
      findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      update: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    };
    const prisma = {
      externalProviderConnection,
    };
    const thirdPartyExport = {
      findExportCandidates: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      resolveExportFile: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      recordExportMapping: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    };
    const intervalsIcuClient = {
      uploadActivityFile: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    };
    const intervalsIcuCredentials = {
      resolveConnectionCredential: jest.fn(() => 'api-key'),
    };

    return {
      externalProviderConnection,
      intervalsIcuClient,
      prisma,
      service: new IntervalsIcuExportService(
        prisma as never,
        thirdPartyExport as never,
        intervalsIcuClient as never,
        intervalsIcuCredentials as never,
        { model: () => externalProviderConnection } as never,
      ),
      thirdPartyExport,
    };
  }

  it('strictly skips outbound completed-activity upload even when legacy connection rows had exportActivities=true', async () => {
    const {
      externalProviderConnection,
      intervalsIcuClient,
      service,
      thirdPartyExport,
    } = createService();

    await expect(
      service.exportBatchActivities({
        userId: 'user-1',
        activityIds: [101, 102],
      }),
    ).resolves.toEqual({
      exportedCount: 0,
      failedCount: 0,
      skippedCount: 2,
      results: [
        {
          activityId: 101,
          status: 'SKIPPED',
          reason: 'activity_export_unsupported',
        },
        {
          activityId: 102,
          status: 'SKIPPED',
          reason: 'activity_export_unsupported',
        },
      ],
    });

    expect(externalProviderConnection.findUnique).not.toHaveBeenCalled();
    expect(thirdPartyExport.findExportCandidates).not.toHaveBeenCalled();
    expect(intervalsIcuClient.uploadActivityFile).not.toHaveBeenCalled();
  });

  it('returns an empty result for empty activity batches', async () => {
    const { service } = createService();

    await expect(
      service.exportBatchActivities({
        userId: 'user-1',
        activityIds: [],
      }),
    ).resolves.toEqual({
      exportedCount: 0,
      failedCount: 0,
      skippedCount: 0,
      results: [],
    });
  });
});

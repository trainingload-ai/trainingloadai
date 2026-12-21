import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import { describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { $Enums } from '@prisma/client';
import { ImportItemWorkerService } from '../import-item.worker';
import { ImportingJobService } from '../importing-job.service';
import type { CanonicalActivityPayload } from '../canonical-activity.types';

function serializeLoggerCalls(spies: Array<{ mock: { calls: unknown[][] } }>) {
  return spies
    .flatMap((spy) => spy.mock.calls)
    .flat()
    .map((arg) => {
      if (arg instanceof Error) {
        return JSON.stringify({
          name: arg.name,
          message: arg.message,
          stack: arg.stack,
        });
      }
      if (arg && typeof arg === 'object') {
        try {
          return JSON.stringify(arg);
        } catch {
          return String(arg);
        }
      }
      return String(arg);
    })
    .join('\n');
}

describe('ImportItemWorkerService PII log redaction', () => {
  it('redacts phone-number-like sourceUid and externalId from materialization logs while preserving business values', async () => {
    const phone = '13800138000';
    const sourceUid = `garmin:user-1:${phone}`;
    const externalId = phone;
    const fileName = `${phone}_ACTIVITY.fit`;

    const prisma: Record<string, unknown> = {
      $queryRaw: jest.fn(async () => []),
      $transaction: jest.fn(async (work: (tx: unknown) => Promise<unknown>) =>
        work(prisma),
      ),
      importItemJob: {
        update: jest.fn(async () => ({ id: 'item-pii' })),
        updateMany: jest.fn(async () => ({ count: 1 })),
        groupBy: jest.fn(async () => []),
      },
      importBatchJob: {
        findUnique: jest.fn(async () => ({
          id: 'batch-pii',
          userId: 'user-1',
          status: 'RUNNING',
          totalCount: 1,
          summary: { stage: 'IMPORTING', registrationPublished: true },
          postProcessJobs: [],
        })),
        update: jest.fn(async () => ({ id: 'batch-pii', status: 'RUNNING' })),
      },
      activity: {
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    const thirdPartyProjector = {
      project: jest.fn(async () => ({ id: 42 })),
    };
    const materializer = {
      materialize: jest.fn(async () => ({
        activity: {
          id: 99,
          userId: 'user-1',
          sessionRpe: null,
          readyAt: null,
          updatedAt: new Date(),
          processingStatus: $Enums.ActivityProcessingStatus.READY,
        },
        created: true,
        shouldRebuild: false,
        reusedReason: null,
        primaryChanged: false,
        outcome: 'ASSOCIATED_NO_REBUILD',
      })),
    };
    const externalActivityMirrors = {
      resolveForImportedActivity: jest.fn(async () => undefined),
    };
    const importBatchService = {
      refreshBatchProgress: jest.fn(async () => undefined),
    };

    const thirdPartyActivityService = {
      markImportCompleted: jest.fn(async () => undefined),
    };
    const worker = new ImportItemWorkerService(
      prisma as never,
      { get: () => undefined } as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      {} as never,
      {} as never,
      thirdPartyActivityService as never,
      {} as never,
      materializer as never,
      thirdPartyProjector as never,
      importBatchService as never,
      {} as never,
      {} as never,
      undefined,
      new ImportingJobService(importingJobRepository(prisma as never)),
      externalActivityMirrors as never,
      {} as never,
    );

    const payload: CanonicalActivityPayload = {
      source: {
        kind: $Enums.ImportSourceKind.GARMIN,
        provider: $Enums.ThirdPartyProvider.garmin,
        sourceUid,
        externalId,
        fileName,
        fileKey: '2026/12/21/uuid-safe.fit',
      },
      identity: {
        sourceUid,
        dedupeKey: 'deadbeef0123456789abcdef0123456789abcdef',
        datasetChecksum: 'checksum-safe',
      },
      summary: {
        sportType: $Enums.SportType.RUN,
        startTime: '2026-12-20T06:00:00.000Z',
        endTime: '2026-12-20T06:30:00.000Z',
        elapsedTime: 1800,
        distance: 5000,
      },
      laps: [],
      records: [],
    };

    const logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const debugSpy = jest
      .spyOn(Logger.prototype, 'debug')
      .mockImplementation(() => undefined);

    try {
      await (
        worker as unknown as {
          processCanonicalPayload: (args: {
            jobId: string;
            batchJobId: string;
            userId: string;
            sourceObjectId: string;
            payload: CanonicalActivityPayload;
          }) => Promise<unknown>;
        }
      ).processCanonicalPayload({
        jobId: 'item-pii',
        batchJobId: 'batch-pii',
        userId: 'user-1',
        sourceObjectId: 'src-pii',
        payload,
      });

      // Also verify defensive redaction directly in logImportPipelineEvent.
      (
        worker as unknown as {
          logImportPipelineEvent: (args: {
            stage: $Enums.ImportPipelineStage;
            message: string;
            data?: Record<string, unknown>;
          }) => void;
        }
      ).logImportPipelineEvent({
        stage: $Enums.ImportPipelineStage.MATERIALIZING,
        message: 'Defensive redaction check',
        data: { sourceUid, externalId },
      });

      const allLogs = serializeLoggerCalls([
        logSpy,
        warnSpy,
        errorSpy,
        debugSpy,
      ]);
      expect(allLogs).not.toContain(phone);
      expect(allLogs).toContain('[redacted:');

      // Business persistence receives intact original sourceUid and externalId.
      expect(thirdPartyProjector.project).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({
            source: expect.objectContaining({ sourceUid, externalId }),
          }),
        }),
      );
      expect(materializer.materialize).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({
            source: expect.objectContaining({ sourceUid, externalId }),
          }),
        }),
      );
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
      debugSpy.mockRestore();
    }
  });
});

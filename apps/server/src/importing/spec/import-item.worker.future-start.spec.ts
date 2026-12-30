import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { ImportItemWorkerService } from '../import-item.worker';
import {
  IMPORT_ACTIVITY_START_IN_FUTURE,
  IMPORT_ACTIVITY_START_IN_FUTURE_MESSAGE,
  MAX_FUTURE_ACTIVITY_START_MS,
} from '../import-item-job.types';
import type { CanonicalActivityPayload } from '../canonical-activity.types';

function makePayload(
  startTimeIso: string,
  overrides: Partial<CanonicalActivityPayload> = {},
): CanonicalActivityPayload {
  return {
    source: {
      kind: 'GARMIN',
      sourceUid: 'garmin-activity-1',
      fileName: 'secret-athlete-file.fit',
    },
    identity: {
      sourceUid: 'garmin-activity-1',
      dedupeKey: 'dedupe-1',
      datasetChecksum: 'checksum-1',
    },
    summary: {
      sportType: 'WALKING',
      startTime: startTimeIso,
      startLat: 31.2304,
      startLng: 121.4737,
    },
    laps: [],
    records: [],
    lengths: [],
    ...overrides,
  };
}

function createHarness() {
  const items = {
    update: jest.fn(async () => ({})),
    updateMany: jest.fn(async () => ({ count: 1 })),
  };
  const activity = {
    create: jest.fn(async () => ({ id: 999 })),
    update: jest.fn(async () => ({})),
    updateMany: jest.fn(async () => ({ count: 0 })),
  };
  const tx = { importItemJob: items, activity };
  const prisma = {
    $transaction: jest.fn(async (work: (client: unknown) => unknown) =>
      work(tx),
    ),
    activity,
  };
  const materializer = {
    materialize: jest.fn(async () => ({
      activity: { id: 101, userId: 'user-1', processingStatus: 'MATERIALIZED' },
      outcome: 'CREATED',
      shouldRebuild: false,
      primaryChanged: false,
      primaryDatasetChanged: false,
    })),
  };
  const thirdPartyProjector = {
    project: jest.fn(async () => null),
  };
  const activityService = {
    stageParquetFilesByCanonicalPayload: jest.fn(async () => []),
  };
  const activityMapDerivation = {
    enqueueThumbJob: jest.fn(async () => undefined),
    deriveFromCanonicalPayload: jest.fn(async () => undefined),
  };
  const activityWeather = {
    schedule: jest.fn(async () => undefined),
  };
  const refreshBatchProgress = jest.fn(async () => undefined);
  const mirrors = {
    resolveForImportedActivity: jest.fn(async () => undefined),
  };
  const importJobs = {
    itemJobs: () => items,
    withCurrentImport: jest.fn(
      async (_args: unknown, work: (client: unknown) => unknown) => work(tx),
    ),
    finishRevisionedItem: jest.fn(async () => ({ requeued: false })),
  };

  const args: unknown[] = Array.from({ length: 20 }, () => ({}));
  args[0] = prisma;
  args[1] = { get: () => 3 };
  args[3] = activityService;
  args[4] = activityMapDerivation;
  args[5] = undefined;
  args[10] = materializer;
  args[11] = thirdPartyProjector;
  args[12] = { refreshBatchProgress };
  args[15] = activityWeather;
  args[16] = importJobs;
  args[17] = mirrors;
  args[19] = undefined;

  const service = new ImportItemWorkerService(
    ...(args as ConstructorParameters<typeof ImportItemWorkerService>),
  );
  const logger = {
    log: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
  Object.assign(service, { logger });

  const worker = service as unknown as {
    activeLeaseTokens: Map<string, string>;
    processCanonicalPayload: (input: {
      jobId: string;
      batchJobId: string;
      userId: string;
      sourceObjectId: string;
      payload: CanonicalActivityPayload;
      sourceMetadata?: Record<string, unknown>;
    }) => Promise<boolean>;
  };
  worker.activeLeaseTokens.set('item-1', 'lease-1');

  return {
    worker,
    logger,
    items,
    tx,
    prisma,
    materializer,
    thirdPartyProjector,
    activityService,
    activityMapDerivation,
    activityWeather,
    refreshBatchProgress,
  };
}

describe('ImportItemWorkerService pre-materialization future-start guard', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rejects >24h future activity before materialization, logs PII-free warn with Garmin divergence flag, and skips all side effects', async () => {
    const nowMs = Date.parse('2026-12-29T15:18:10.000Z');
    jest.spyOn(Date, 'now').mockReturnValue(nowMs);

    const h = createHarness();
    const futureStart = '2028-03-10T07:32:44.000Z';
    const garminStartTimeInSeconds = Math.floor(
      Date.parse('2026-12-29T15:18:06.000Z') / 1000,
    );

    const proceeded = await h.worker.processCanonicalPayload({
      jobId: 'item-1',
      batchJobId: 'batch-1',
      userId: 'user-1',
      sourceObjectId: 'source-1',
      payload: makePayload(futureStart, {
        metadata: {
          garminStartTimeInSeconds,
          userEmail: 'athlete@example.com',
        },
      }),
    });

    expect(proceeded).toBe(false);
    expect(h.items.updateMany).toHaveBeenCalledWith({
      where: { id: 'item-1', lockToken: 'lease-1' },
      data: expect.objectContaining({
        status: 'DEAD',
        outcome: 'REJECTED',
        analysisRequired: false,
        lastErrorCode: IMPORT_ACTIVITY_START_IN_FUTURE,
        lastError: IMPORT_ACTIVITY_START_IN_FUTURE_MESSAGE,
        completedAt: expect.any(Date),
        lockToken: null,
        leaseExpiresAt: null,
      }),
    });
    expect(h.refreshBatchProgress).toHaveBeenCalledWith(
      'batch-1',
      h.tx,
      'DEAD',
    );

    // Zero downstream side effects
    expect(h.thirdPartyProjector.project).not.toHaveBeenCalled();
    expect(h.materializer.materialize).not.toHaveBeenCalled();
    expect(h.prisma.activity.create).not.toHaveBeenCalled();
    expect(
      h.activityService.stageParquetFilesByCanonicalPayload,
    ).not.toHaveBeenCalled();
    expect(h.activityMapDerivation.enqueueThumbJob).not.toHaveBeenCalled();
    expect(
      h.activityMapDerivation.deriveFromCanonicalPayload,
    ).not.toHaveBeenCalled();
    expect(h.activityWeather.schedule).not.toHaveBeenCalled();

    // PII-free structured warn log via logImportPipelineEvent
    expect(h.logger.warn).toHaveBeenCalledTimes(1);
    const warnLine = String(h.logger.warn.mock.calls[0]?.[0] ?? '');
    expect(warnLine).toContain(IMPORT_ACTIVITY_START_IN_FUTURE);
    expect(warnLine).toContain('"sourceKind":"GARMIN"');
    expect(warnLine).toContain('"garminStartTimeDivergenceGt24h":true');
    expect(warnLine).toMatch(/"futureAheadHours":\d+/);
    expect(warnLine).not.toContain('secret-athlete-file.fit');
    expect(warnLine).not.toContain('athlete@example.com');
    expect(warnLine).not.toContain('31.2304');
    expect(warnLine).not.toContain('121.4737');
  });

  it('sets garminStartTimeDivergenceGt24h=false when garminStartTimeInSeconds is absent or within 24h', async () => {
    const nowMs = Date.parse('2026-12-29T15:18:10.000Z');
    jest.spyOn(Date, 'now').mockReturnValue(nowMs);

    const h = createHarness();
    const futureStart = new Date(
      nowMs + MAX_FUTURE_ACTIVITY_START_MS + 3_600_000,
    ).toISOString();

    const proceeded = await h.worker.processCanonicalPayload({
      jobId: 'item-1',
      batchJobId: 'batch-1',
      userId: 'user-1',
      sourceObjectId: 'source-1',
      payload: makePayload(futureStart),
    });

    expect(proceeded).toBe(false);
    expect(h.materializer.materialize).not.toHaveBeenCalled();
    expect(h.logger.warn).toHaveBeenCalledTimes(1);
    const warnLine = String(h.logger.warn.mock.calls[0]?.[0] ?? '');
    expect(warnLine).toContain('"garminStartTimeDivergenceGt24h":false');
    expect(warnLine).toContain('"futureAheadHours":25');
  });

  it('allows normal activities at or within now + 24h to proceed to materialization', async () => {
    const nowMs = Date.parse('2026-12-29T15:18:10.000Z');
    jest.spyOn(Date, 'now').mockReturnValue(nowMs);

    const h = createHarness();
    const boundaryStart = new Date(
      nowMs + MAX_FUTURE_ACTIVITY_START_MS,
    ).toISOString();

    const proceeded = await h.worker.processCanonicalPayload({
      jobId: 'item-1',
      batchJobId: 'batch-1',
      userId: 'user-1',
      sourceObjectId: 'source-1',
      payload: makePayload(boundaryStart),
    });

    expect(proceeded).toBe(true);
    expect(h.thirdPartyProjector.project).toHaveBeenCalledTimes(1);
    expect(h.materializer.materialize).toHaveBeenCalledTimes(1);
    expect(h.logger.warn).not.toHaveBeenCalled();
  });
});

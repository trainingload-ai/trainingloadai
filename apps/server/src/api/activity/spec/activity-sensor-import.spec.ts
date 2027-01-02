import { describe, expect, it, jest } from '@jest/globals';
import { HttpException, Logger } from '@nestjs/common';
import type { Activity } from '@prisma/client';
import type { CanonicalActivityPayload } from '@/importing/canonical-activity.types';
import type { SensorRecord } from '@/sensor/sensor-data.service';
import { ActivityService } from '../activity.service';

describe('Activity sensor import', () => {
  it('redacts filenames and query errors during duplicate checks', async () => {
    const originalname = '13800138000_ACTIVITY.fit';
    const error = jest.fn();
    const findMany = jest.fn(async () => {
      throw new HttpException('Lookup failed for alice@example.com', 503);
    });
    const service = Object.create(ActivityService.prototype) as ActivityService;
    Object.assign(service, {
      logger: { error },
      prisma: { activity: { findMany } },
      parseActivityFileWithFile: async () => ({
        activities: [{ startTime: new Date() }],
      }),
    });

    await expect(
      service.checkDuplicateActivities([
        { originalname } as Express.Multer.File,
      ]),
    ).resolves.toEqual([{ fileName: originalname, isRepeat: false }]);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(error.mock.calls)).not.toMatch(
      /13800138000|alice@example\.com/,
    );
    expect(error).toHaveBeenCalledWith(
      expect.stringMatching(
        /fileId=uid:[a-f0-9]{12} errorId=uid:[a-f0-9]{12}$/,
      ),
    );
  });

  it('ignores FAILED non-ready orphan activities in checkDuplicateActivities while matching READY activities', async () => {
    const startTime = new Date('2026-12-29T15:18:06.000Z');
    const rows = [
      {
        hashId: 'failed-orphan',
        activityName: 'Corrupt Walk',
        startTime,
        distance: 2000,
        elapsedTime: 1800,
        sportType: 'WALKING',
        state: 1,
        processingStatus: 'FAILED',
        readyAt: null,
      },
      {
        hashId: 'ready-match',
        activityName: 'Morning Walk',
        startTime,
        distance: 2000,
        elapsedTime: 1800,
        sportType: 'WALKING',
        state: 1,
        processingStatus: 'READY',
        readyAt: new Date('2026-12-29T15:20:00.000Z'),
      },
    ];
    const findMany = jest.fn(
      async (query: { where?: Record<string, unknown> }) => {
        // Simulate Prisma evaluating readyActivityWhere's AND/OR predicates
        const andClauses =
          (query.where?.AND as Array<Record<string, unknown>>) ?? [];
        const requiresReady = andClauses.some((clause) =>
          Array.isArray(clause.OR),
        );
        return rows.filter((row) =>
          requiresReady
            ? row.state === 1 &&
              (row.processingStatus === 'READY' || row.readyAt !== null)
            : row.state === 1,
        );
      },
    );
    const service = Object.create(ActivityService.prototype) as ActivityService;
    Object.assign(service, {
      logger: { error: jest.fn() },
      prisma: { activity: { findMany } },
      parseActivityFileWithFile: async () => ({
        activities: [
          { startTime, totalDistance: 2000, totalElapsedTime: 1800 },
        ],
      }),
    });

    const result = await service.checkDuplicateActivities(
      [{ originalname: 'walk.fit' } as Express.Multer.File],
      'user-1',
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            expect.objectContaining({ userId: 'user-1' }),
            { state: 1, mergedIntoActivityId: null },
            {
              OR: [{ processingStatus: 'READY' }, { readyAt: { not: null } }],
            },
          ],
        },
      }),
    );
    expect(result).toEqual([
      {
        fileName: 'walk.fit',
        isRepeat: true,
        duplicateActivities: [
          expect.objectContaining({
            hashId: 'ready-match',
            activityName: 'Morning Walk',
          }),
        ],
      },
    ]);
  });

  it('keeps coasting zero power and cadence distinct from missing readings before Parquet storage', async () => {
    const stageSensorData = jest.fn(
      async (_activity: Activity, _records: SensorRecord[]) => ({
        type: 'record',
        parquetPath: 'staged/test.parquet',
      }),
    );
    const service = Object.create(ActivityService.prototype) as ActivityService;
    Object.assign(service, {
      logger: new Logger('ActivitySensorImportTest'),
      userService: { getComposedUserProfile: jest.fn(async () => ({})) },
      sensorDataService: { stageSensorData },
    });
    const start = new Date('2026-11-03T00:00:00Z');
    const payload = {
      source: { kind: 'FILE', sourceUid: 'test.fit' },
      identity: {
        sourceUid: 'test.fit',
        dedupeKey: 'test',
        datasetChecksum: 'test',
      },
      summary: {
        sportType: 'CYCLING',
        startTime: start.toISOString(),
        elapsedTime: 3,
      },
      laps: [],
      lengths: [],
      records: [
        { power: 180, cadence: 90 },
        { power: 0, cadence: 0 },
        {},
        { power: 200, cadence: 85 },
      ].map((reading, index) => ({
        timestamp: new Date(+start + index * 1000).toISOString(),
        distance: 0,
        speed: 0,
        temperature: 0,
        ...reading,
      })),
    } as CanonicalActivityPayload;

    await service.stageParquetFilesByCanonicalPayload(
      {
        id: 42,
        userId: 'user-1',
        sportType: 'CYCLING',
        sportDefinitionCode: 'INDOOR_CYCLING',
        startTime: start,
      } as Activity,
      payload,
    );

    const records = stageSensorData.mock.calls[0][1];
    expect(records.map((record) => record.power)).toEqual([
      180,
      0,
      undefined,
      200,
    ]);
    expect(records.map((record) => record.cadence)).toEqual([
      90,
      0,
      undefined,
      85,
    ]);
    expect(records.map((record) => record.temperature)).toEqual([0, 0, 0, 0]);
  });
});

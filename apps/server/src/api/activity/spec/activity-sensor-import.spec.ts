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

  it('keeps coasting zero power and cadence distinct from missing readings before Parquet storage', async () => {
    const stageSensorData = jest.fn(
      async (_activity: Activity, _records: SensorRecord[]) => ({
        type: 'record',
        parquetPath: 'staged/test.parquet',
      }),
    );
    const service = Object.create(ActivityService.prototype) as ActivityService;
    Object.assign(
      service,
      {
        logger: new Logger('ActivitySensorImportTest'),
        userService: { getComposedUserProfile: jest.fn(async () => ({})) },
        sensorDataService: { stageSensorData },
      },
    );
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

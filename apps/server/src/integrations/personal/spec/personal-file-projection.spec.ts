import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { PersonalFileSourceAdapter } from '@/importing/source-adapters/personal-file-source.adapter';
import * as trackFile from '@/importing/trackswap-file';

afterEach(() => jest.restoreAllMocks());
describe('personal file and metadata projection', () => {
  it('changes the canonical version for a metadata edit with identical FIT bytes', async () => {
    jest.spyOn(trackFile, 'decodeTrackFile').mockResolvedValue({
      detectedFormat: 'fit',
      activity: {
        activities: [
          {
            sport: 'running',
            startTime: new Date('2026-10-31T16:00:00Z'),
            totalDistance: 1000,
            totalElapsedTime: 600,
            laps: [],
          },
        ],
      },
    } as never);
    const adapter = new PersonalFileSourceAdapter('GARMIN_PERSONAL_API');
    const input = {
      kind: 'GARMIN_PERSONAL_API',
      sourceUid: 'garmin:123:42',
      accountRef: '123',
      externalId: '42',
      sourceChecksum: 'same-original-file-sha256',
      activityFile: {
        buffer: Buffer.from('fixture'),
        originalname: 'fixture.fit',
      },
    };
    const original = {
      activityId: 42,
      activityName: 'Original',
      summaryDTO: { distance: 1000 },
    };
    const edited = {
      activityId: 42,
      activityName: 'Edited',
      summaryDTO: { distance: 1200 },
    };
    const normalize = (detail: object) =>
      adapter.normalize({
        ...input,
        rawPayload: detail,
        metadata: { remoteDetail: detail },
      } as never);
    const a = (await normalize(original)).payloads[0],
      b = (await normalize(edited)).payloads[0];
    expect(a.source.sourceUid).toBe(b.source.sourceUid);
    expect(a.source.sourceChecksum).not.toBe(b.source.sourceChecksum);
    expect(b.summary).toMatchObject({ name: 'Edited', distance: 1200 });
    expect(b.metadata?.rawFileChecksum).toBe('same-original-file-sha256');
    expect((await normalize(edited)).payloads[0].source.sourceChecksum).toBe(
      b.source.sourceChecksum,
    );
  });

  it('preserves repaired FIT totalDistance when Garmin Personal summaryDTO still holds the unedited inflated distance, while still honoring explicit edits', async () => {
    jest.spyOn(trackFile, 'decodeTrackFile').mockResolvedValue({
      detectedFormat: 'fit',
      document: {
        diagnostics: {
          distanceAnomalies: {
            enabled: true,
            detected: true,
            repaired: true,
            sportCategory: 'running',
            maxPlausibleSpeedMps: 12.5,
            speedCalibrationFactor: 1,
            originalTotalDistanceMeters: 2604,
            estimatedCleanTotalDistanceMeters: 884,
            estimatedInflationMeters: 1720,
            repairedTotalDistanceMeters: 884,
            jumpCount: 9,
            tunnelCatchupCount: 0,
            backwardStepCount: 3,
            anomalies: [],
            lapImpacts: [],
          },
        },
      },
      activity: {
        activities: [
          {
            sport: 'running',
            startTime: new Date('2026-12-27T06:30:00Z'),
            totalDistance: 884,
            totalElapsedTime: 251,
            totalTimerTime: 251,
            laps: [],
          },
        ],
      },
    } as never);

    const adapter = new PersonalFileSourceAdapter('GARMIN_PERSONAL_API');
    const baseInput = {
      kind: 'GARMIN_PERSONAL_API',
      sourceUid: 'garmin:123:99',
      accountRef: '123',
      externalId: '99',
      sourceChecksum: 'repaired-fit-sha256',
      activityFile: {
        buffer: Buffer.from('fixture'),
        originalname: 'track.fit',
      },
    };

    const unedited = (
      await adapter.normalize({
        ...baseInput,
        rawPayload: {
          activityId: 99,
          activityName: 'Track Intervals',
          summaryDTO: { distance: 2604 },
        },
      } as never)
    ).payloads[0]!;
    expect(unedited.summary.distance).toBe(884);

    const userEdited = (
      await adapter.normalize({
        ...baseInput,
        rawPayload: {
          activityId: 99,
          activityName: 'Track Intervals',
          summaryDTO: { distance: 900 },
        },
      } as never)
    ).payloads[0]!;
    expect(userEdited.summary.distance).toBe(900);
  });
});

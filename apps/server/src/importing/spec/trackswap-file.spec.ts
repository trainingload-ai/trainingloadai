import { describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackDocument } from 'trackswap';
import { FileSourceAdapter } from '../source-adapters/file-source.adapter';
import { trackFileRecords } from '../track-file-conversion';
import { mapTrackFileRequestError } from '../track-file-request-error';
import {
  assertFITActivityRecordParity,
  decodeTrackFile,
  encodeTrackActivity,
  encodeTrackCourse,
  inspectTrackFile,
  transcodeTrackFile,
} from '../trackswap-file';

const gpx = Buffer.from(
  [
    '<gpx version="1.1" creator="server-test">',
    '<trk><name>门头沟区 跑步</name><type>running</type><trkseg>',
    '<trkpt lat="31.2" lon="121.4">',
    '<time>2026-07-20T00:00:00.000Z</time>',
    '</trkpt>',
    '</trkseg></trk></gpx>',
  ].join(''),
);

// Small synthetic FIT files encoded with Garmin's official SDK. No user data.
// The course has a valid 12-byte header so the test detects a raw file copy.
// Two local record definitions contain the same fields in different orders.
const fitFixture = (kind: string) =>
  readFileSync(join(__dirname, 'fixtures', `conversion-${kind}.fit`));

const sampleTimes = [0, 10, 20].map((second) =>
  new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(),
);
const multiPointGpx = Buffer.from(
  '<gpx version="1.1" creator="synthetic-test"><trk><type>running</type><trkseg>' +
    sampleTimes
      .map(
        (time, index) =>
          `<trkpt lat="${31.2 + index * 0.0001}" lon="121.4"><time>${time}</time></trkpt>`,
      )
      .join('') +
    '</trkseg></trk></gpx>',
);
const metricTcx = (gps: boolean) =>
  Buffer.from(
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Running">' +
      `<Id>${sampleTimes[0]}</Id><Lap StartTime="${sampleTimes[0]}"><TotalTimeSeconds>20</TotalTimeSeconds><DistanceMeters>200</DistanceMeters><Track>` +
      sampleTimes
        .map(
          (time, index) =>
            `<Trackpoint><Time>${time}</Time>` +
            (gps
              ? `<Position><LatitudeDegrees>${31.2 + index * 0.0001}</LatitudeDegrees><LongitudeDegrees>121.4</LongitudeDegrees></Position>`
              : '') +
            `<DistanceMeters>${index * 100}</DistanceMeters></Trackpoint>`,
        )
        .join('') +
      '</Track></Lap></Activity></Activities></TrainingCenterDatabase>',
  );

const serverDirectory = join(__dirname, '../../..');

function readFitCourse(content: Buffer) {
  const json = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { readFileSync } from 'node:fs';
       import { Decoder, Profile, Stream } from '@garmin/fitsdk';
       const decoder = new Decoder(Stream.fromBuffer(readFileSync(0)));
       const integrity = decoder.checkIntegrity();
       const navigationOrder = [];
       const { messages, errors } = decoder.read({
         mesgListener: (id) => {
           if (id === Profile.MesgNum.RECORD) navigationOrder.push('record');
           if (id === Profile.MesgNum.COURSE_POINT) navigationOrder.push('cue');
         },
       });
       console.log(JSON.stringify({
         integrity, errors: errors.length, type: messages.fileIdMesgs[0].type,
         records: messages.recordMesgs, cues: messages.coursePointMesgs ?? [],
         courses: messages.courseMesgs, laps: messages.lapMesgs, events: messages.eventMesgs,
         navigationOrder,
       }));`,
    ],
    { input: content, encoding: 'utf8', cwd: serverDirectory },
  );
  return JSON.parse(json) as {
    integrity: boolean;
    errors: number;
    type: string;
    navigationOrder: string[];
    cues: Array<{ name: string; type: string; messageIndex: number }>;
    courses?: Array<{ name: string; sport: string }>;
    laps?: Array<{ totalDistance: number }>;
    events?: Array<{ event: string; eventType: string }>;
    records: Array<{
      timestamp: string;
      positionLat: number;
      positionLong: number;
      distance?: number;
      speed?: number;
    }>;
  };
}

describe('TrackSwap server file boundary', () => {
  it('re-encodes an existing FIT Course without changing route records or cues', async () => {
    const input = fitFixture('course-with-cues');
    const source = readFitCourse(input);
    expect(source).toMatchObject({
      integrity: true,
      errors: 0,
      type: 'course',
      navigationOrder: ['record', 'record', 'cue', 'record', 'cue', 'record'],
      courses: [{ name: 'Synthetic switchbacks', sport: 'cycling' }],
      laps: [{ totalDistance: 38.75 }],
      events: [
        { event: 'timer', eventType: 'start' },
        { event: 'timer', eventType: 'stopAll' },
      ],
      cues: [
        { messageIndex: 0, type: 'left', name: 'Left turn' },
        { messageIndex: 1, type: 'food', name: 'Aid station' },
      ],
    });
    expect(source.records).toHaveLength(4);
    const reencoded = await encodeTrackCourse(input);
    expect(reencoded).not.toEqual(input);
    expect(readFitCourse(reencoded)).toEqual(source);
  });

  it('rejects a FIT Course with a damaged file checksum', async () => {
    const input = fitFixture('course-with-cues');
    input[input.length - 1] ^= 1;
    await expect(encodeTrackCourse(input)).rejects.toMatchObject({
      code: 'DECODE_FAILED',
    });
  });
  it('rejects a FIT document when canonicalization drops decoded records', () => {
    expect(() =>
      assertFITActivityRecordParity({
        detectedFormat: 'fit',
        document: {
          schemaVersion: '2',
          format: 'fit',
          kinds: ['activity'],
          source: { byteLength: 100 },
          metadata: {},
          facets: {},
          diagnostics: {
            durationMs: 1,
            warnings: [],
            fit: {
              parserVersion: 'test',
              messageCounts: { recordMesgs: 2 },
              recognizedMessageCounts: {},
              unknownMessageCounts: {},
              invalidValueCounts: {},
              warningCounts: {},
              warnings: [],
            },
          },
        },
        activity: {
          metadata: { originType: 'FIT', fileType: 'fit' },
          activities: [
            {
              index: 0,
              laps: [
                {
                  index: 0,
                  messageIndex: 0,
                  records: [{ index: 0, lapIndex: 0 }],
                  lengths: [],
                },
              ],
            },
          ],
        },
        filename: 'activity.fit',
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'ACTIVITY_RECORD_COUNT_MISMATCH',
        details: expect.objectContaining({
          decodedRecordCount: 2,
          canonicalRecordCount: 1,
        }),
      }),
    );
  });

  it('uses content detection and reports a misleading extension', async () => {
    const decoded = await decodeTrackFile(gpx, { filename: 'activity.fit' });

    expect(decoded.detectedFormat).toBe('gpx');
    expect(decoded.extensionFormat).toBe('fit');
    expect(decoded.extensionMismatch).toBe(true);
    expect(decoded.activity.activities?.[0]).toMatchObject({
      activityName: '门头沟区 跑步',
      sport: 'running',
    });
    expect(decoded.activity.activities?.[0]?.laps?.[0]?.records).toHaveLength(
      1,
    );
  });

  it('rejects a direction-specific source mismatch', async () => {
    await expect(
      transcodeTrackFile(gpx, 'tcx', {
        expectedFormat: 'fit',
        filename: 'activity.fit',
      }),
    ).rejects.toMatchObject({
      code: 'FORMAT_MISMATCH',
      details: { detectedFormat: 'gpx', expectedFormat: 'fit' },
    });
  });

  it('returns a safe inspection summary without native message payloads', async () => {
    const inspection = await inspectTrackFile(gpx, 'activity.gpx');

    expect(inspection).toMatchObject({
      format: 'gpx',
      kinds: ['activity'],
      extensionMismatch: false,
      activity: {
        activityCount: 1,
        lapCount: 1,
        recordCount: 1,
        coordinateCount: 1,
      },
    });
    expect(inspection).not.toHaveProperty('native');
  });

  it('rejects an indoor FIT instead of returning an empty GPX', async () => {
    const input = fitFixture('indoor');
    const inspection = await inspectTrackFile(input);
    expect(inspection.activity).toMatchObject({
      recordCount: 2,
      coordinateCount: 0,
    });
    await expect(transcodeTrackFile(input, 'gpx')).rejects.toMatchObject({
      code: 'GPX_COORDINATES_REQUIRED',
    });
  });

  it('verifies real GPS FIT coordinates and preserves both points', async () => {
    const { content, report } = await transcodeTrackFile(
      fitFixture('gps'),
      'gpx',
    );
    expect(content.toString()).toContain('lat="31.2" lon="121.4"');
    expect(report).toMatchObject({
      sourceFormat: 'fit',
      inputRecords: 2,
      outputRecords: 2,
    });
    expect(report.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'POINTS_OMITTED' }),
    );
  });

  it('reports the exact point loss for a FIT with partial GPS coverage', async () => {
    const { report } = await transcodeTrackFile(
      fitFixture('partial-gps'),
      'gpx',
    );
    expect(report.warnings).toContainEqual({
      code: 'POINTS_OMITTED',
      count: 1,
      total: 2,
    });
    expect(report.outputRecords).toBe(1);
  });

  it('preserves indoor TCX heart rate and reports unsupported cadence', async () => {
    const input = fitFixture('indoor');
    const source = await decodeTrackFile(input);
    const { content, report } = await transcodeTrackFile(input, 'tcx');
    const decoded = await decodeTrackFile(content, { filename: 'indoor.tcx' });
    const heartRates = (activity: typeof source.activity) =>
      (activity.activities ?? []).flatMap((session) =>
        (session.laps ?? []).flatMap((lap) =>
          (lap.records ?? []).map((record) => record.heartRate),
        ),
      );
    const expectedHeartRates = heartRates(source.activity);
    expect(expectedHeartRates).toHaveLength(2);
    expect(expectedHeartRates.every((value) => Number(value) > 0)).toBe(true);
    expect(heartRates(decoded.activity)).toEqual(expectedHeartRates);
    expect(report.outputRecords).toBe(2);
    expect(report.warnings).toContainEqual(
      expect.objectContaining({
        code: 'METRICS_NOT_PRESERVED',
        metrics: ['cadence'],
      }),
    );
  });

  it('preserves coordinates when encoding an activity as FIT', async () => {
    const { content, report } = await transcodeTrackFile(gpx, 'fit');

    expect(report).toMatchObject({
      sourceFormat: 'gpx',
      inputRecords: 1,
      outputRecords: 1,
      warnings: [],
    });
    await expect(inspectTrackFile(content)).resolves.toMatchObject({
      format: 'fit',
      activity: {
        recordCount: 1,
        coordinateCount: 1,
      },
    });
  });

  it.each([
    ['conversion', true],
    ['edited activity', true],
    ['conversion', false],
    ['edited activity', false],
  ] as const)(
    'exports decoded FIT enhanced measurements through %s (altitude: %s)',
    async (mode, withAltitude) => {
      const gpxInput = withAltitude
        ? Buffer.from(
            multiPointGpx
              .toString()
              .replaceAll('<time>', '<ele>123.4</ele><time>'),
          )
        : multiPointGpx;
      const input = (await transcodeTrackFile(gpxInput, 'fit')).content;
      const source = await decodeTrackFile(input);
      const before = trackFileRecords(source.activity);
      expect(before).toHaveLength(3);
      expect(before.every((record) => record.enhancedAltitude! > 0)).toBe(
        withAltitude,
      );
      expect(before.some((record) => record.enhancedSpeed! > 0)).toBe(true);

      let content: Buffer;
      if (mode === 'conversion') {
        const converted = await transcodeTrackFile(input, 'fit');
        expect(converted.report).toMatchObject({
          sourceFormat: 'fit',
          inputRecords: 3,
          outputRecords: 3,
          warnings: [],
        });
        content = converted.content;
      } else {
        content = await encodeTrackActivity(source.activity, 'fit');
      }
      const output = await decodeTrackFile(content);
      const after = trackFileRecords(output.activity);
      expect(after).toHaveLength(before.length);
      before.forEach((record, index) => {
        expect(after[index].timestamp).toEqual(record.timestamp);
        expect(after[index].positionLat).toBeCloseTo(record.positionLat!, 6);
        expect(after[index].positionLong).toBeCloseTo(record.positionLong!, 6);
        if (withAltitude) {
          expect(after[index].enhancedAltitude).toBeCloseTo(
            record.enhancedAltitude!,
            1,
          );
        } else {
          expect(after[index].enhancedAltitude).toBeUndefined();
        }
        if (record.enhancedSpeed === undefined) {
          expect(after[index].enhancedSpeed).toBeUndefined();
        } else {
          expect(after[index].enhancedSpeed).toBeCloseTo(
            record.enhancedSpeed,
            3,
          );
        }
      });
    },
  );

  it.each([
    '1980-01-01T00:00:00.000Z',
    '1998-07-03T21:24:15.999Z',
    '2126-02-06T06:28:15.000Z',
  ])(
    'rejects an activity timestamp outside the FIT range as file input: %s',
    async (timestamp) => {
      const input = Buffer.from(
        gpx.toString().replace('2026-07-20T00:00:00.000Z', timestamp),
      );
      const error = await transcodeTrackFile(input, 'fit').catch(
        (reason: unknown) => reason,
      );
      const mapped = mapTrackFileRequestError(error, { targetFormat: 'fit' });
      expect(mapped?.getStatus()).toBe(400);
      expect(mapped?.getResponse()).toMatchObject({
        code: 'TRACK_FILE_FIT_TIMESTAMPS_OUT_OF_RANGE',
        data: { origin: 'UPLOADED_FILE' },
      });
    },
  );

  it('rejects an out-of-range lap timestamp even when the activity points are valid', async () => {
    const input = Buffer.from(
      metricTcx(true)
        .toString()
        .replace(
          `<Lap StartTime="${sampleTimes[0]}">`,
          '<Lap StartTime="1989-01-01T00:00:00.000Z">',
        ),
    );
    await expect(transcodeTrackFile(input, 'fit')).rejects.toMatchObject({
      code: 'FIT_TIMESTAMPS_OUT_OF_RANGE',
    });
  });

  it.each([false, true])(
    'encodes every route point with incomplete source times (mixed: %s)',
    async (mixed) => {
      const input = Buffer.from(
        '<gpx version="1.1" creator="server-test"><rte>' +
          '<rtept lat="31.2" lon="121.4" />' +
          '<rtept lat="31.201" lon="121.4">' +
          (mixed ? '<time>2026-01-01T00:00:00Z</time>' : '') +
          '</rtept><rtept lat="31.202" lon="121.4" />' +
          '</rte></gpx>',
      );
      const decoded = readFitCourse(await encodeTrackCourse(input));
      expect(decoded).toMatchObject({
        integrity: true,
        errors: 0,
        type: 'course',
      });
      expect(decoded.records).toHaveLength(3);
      const firstTimestamp = Date.parse(decoded.records[0].timestamp);
      decoded.records.forEach((record, index) => {
        expect(record.positionLat * (180 / 2 ** 31)).toBeCloseTo(
          31.2 + index * 0.001,
          6,
        );
        expect(record.positionLong * (180 / 2 ** 31)).toBeCloseTo(121.4, 6);
        expect(Date.parse(record.timestamp) - firstTimestamp).toBe(
          index * 1000,
        );
        expect(record.speed).toBeUndefined();
      });
      expect(decoded.records[0].distance).toBe(0);
      expect(decoded.records[1].distance).toBeGreaterThan(100);
      expect(decoded.records[2].distance).toBeGreaterThan(
        decoded.records[1].distance!,
      );
    },
  );

  it.each([2026, 1980])(
    'preserves the intervals of a complete FIT Course timeline from %s',
    async (year) => {
      const input = Buffer.from(
        multiPointGpx.toString().replaceAll('2026-', `${year}-`),
      );
      const decoded = readFitCourse(await encodeTrackCourse(input));
      const start = Date.parse(decoded.records[0].timestamp);
      expect(
        decoded.records.map(({ timestamp }) => Date.parse(timestamp) - start),
      ).toEqual([0, 10_000, 20_000]);
      if (year === 2026) {
        expect(decoded.records.map(({ timestamp }) => timestamp)).toEqual(
          sampleTimes,
        );
      }
      expect(decoded.records[0].distance).toBe(0);
      expect(decoded.records[2].distance).toBeGreaterThan(
        decoded.records[1].distance!,
      );
    },
  );

  it('encodes course points at the antimeridian without inventing distance between duplicates', async () => {
    const input = Buffer.from(
      '<gpx version="1.1" creator="server-test"><rte>' +
        '<rtept lat="40" lon="179.99999995" />'.repeat(2) +
        '</rte></gpx>',
    );
    const decoded = readFitCourse(await encodeTrackCourse(input));
    expect(decoded.records).toHaveLength(2);
    for (const record of decoded.records) {
      expect(Math.abs(record.positionLong * (180 / 2 ** 31))).toBeCloseTo(
        180,
        6,
      );
      expect(record.distance).toBe(0);
    }
  });

  it('rejects a route whose cumulative distance would wrap in FIT', async () => {
    const input = Buffer.from(
      '<gpx version="1.1" creator="server-test"><rte>' +
        '<rtept lat="0" lon="0" /><rtept lat="0" lon="-180" />'.repeat(2) +
        '</rte></gpx>',
    );
    const error = await encodeTrackCourse(input).catch(
      (reason: unknown) => reason,
    );
    const mapped = mapTrackFileRequestError(error, { targetFormat: 'fit' });
    expect(mapped?.getStatus()).toBe(400);
    expect(mapped?.getResponse()).toMatchObject({
      code: 'TRACK_FILE_COURSE_DISTANCE_OUT_OF_RANGE',
    });
  });

  it('reports a missing course geometry as file input', async () => {
    const error = await encodeTrackCourse(fitFixture('indoor')).catch(
      (reason: unknown) => reason,
    );
    const mapped = mapTrackFileRequestError(error, { targetFormat: 'fit' });
    expect(mapped?.getStatus()).toBe(400);
    expect(mapped?.getResponse()).toMatchObject({
      code: 'TRACK_FILE_COURSE_COORDINATES_REQUIRED',
      data: { origin: 'UPLOADED_FILE' },
    });
  });

  it.each([
    { name: 'GPX', input: multiPointGpx, hasSpeed: true },
    { name: 'outdoor TCX', input: metricTcx(true), hasSpeed: true },
    { name: 'indoor TCX', input: metricTcx(false), hasSpeed: false },
  ])(
    'preserves distance and speed when converting $name to FIT',
    async ({ input, hasSpeed }) => {
      const source = await decodeTrackFile(input);
      const before = trackFileRecords(source.activity);
      expect(before).toHaveLength(3);
      expect(before.some((record) => (record.distance ?? 0) > 0)).toBe(true);
      if (hasSpeed)
        expect(before.some((record) => (record.speed ?? 0) > 0)).toBe(true);

      const { content, report } = await transcodeTrackFile(input, 'fit');
      expect(report).toMatchObject({
        inputRecords: 3,
        outputRecords: 3,
        warnings: [],
      });
      const output = await decodeTrackFile(content);
      const after = trackFileRecords(output.activity);
      expect(after).toHaveLength(before.length);
      before.forEach((record, index) => {
        for (const [key, tolerance] of [
          ['distance', 0.0051],
          ['speed', 0.00051],
        ] as const) {
          if (record[key] === undefined) continue;
          expect(typeof after[index][key]).toBe('number');
          expect(
            Math.abs(after[index][key]! - record[key]!),
          ).toBeLessThanOrEqual(tolerance);
        }
      });
      expect(output.activity.activities![0].totalDistance).toBeCloseTo(
        source.activity.activities![0].totalDistance!,
        2,
      );
      expect(output.activity.activities![0].laps[0].totalDistance).toBeCloseTo(
        source.activity.activities![0].laps[0].totalDistance!,
        2,
      );
    },
  );

  it('converts a timeless GPX with elevation to a valid FIT with grade-adjusted monotonic timestamps', async () => {
    const timelessHillGpx = Buffer.from(
      [
        '<gpx version="1.1" creator="route-planner">',
        '<trk><name>Alpine Loop</name><type>trail_running</type><trkseg>',
        '<trkpt lat="45.79292" lon="6.97154"><ele>1200</ele></trkpt>',
        '<trkpt lat="45.79382" lon="6.97154"><ele>1200</ele></trkpt>',
        '<trkpt lat="45.79472" lon="6.97154"><ele>1220</ele></trkpt>',
        '<trkpt lat="45.79562" lon="6.97154"><ele>1212</ele></trkpt>',
        '</trkseg></trk></gpx>',
      ].join(''),
    );
    const startTime = new Date('2026-08-28T08:00:00.000Z');
    const { content, report } = await transcodeTrackFile(
      timelessHillGpx,
      'fit',
      {
        flatPaceSecPerKm: 360,
        syntheticStartTime: startTime,
      },
    );

    expect(report).toMatchObject({
      sourceFormat: 'gpx',
      inputRecords: 4,
      outputRecords: 4,
      warnings: [],
    });

    const decoded = await decodeTrackFile(content);
    const records = trackFileRecords(decoded.activity);
    expect(records).toHaveLength(4);
    for (let i = 1; i < records.length; i += 1) {
      expect(records[i].timestamp!.getTime()).toBeGreaterThan(
        records[i - 1].timestamp!.getTime(),
      );
    }
    const flatDt =
      (records[1].timestamp!.getTime() - records[0].timestamp!.getTime()) /
      1000;
    const uphillDt =
      (records[2].timestamp!.getTime() - records[1].timestamp!.getTime()) /
      1000;
    const gentleDownhillDt =
      (records[3].timestamp!.getTime() - records[2].timestamp!.getTime()) /
      1000;
    expect(uphillDt).toBeGreaterThan(flatDt);
    expect(gentleDownhillDt).toBeLessThanOrEqual(flatDt);
    expect(records[0].enhancedAltitude).toBeCloseTo(1200, 1);
    expect(records[2].enhancedAltitude).toBeCloseTo(1220, 1);
    expect(records[0].heartRate).toBeUndefined();
    expect(records[0].power).toBeUndefined();
    expect(decoded.activity.activities![0].totalDistance).toBeGreaterThan(290);
    expect(decoded.activity.activities![0].totalAscent).toBe(20);
    expect(decoded.activity.activities![0].totalDescent).toBe(8);
  });

  it('converts a timeless flat GPX without elevation tags without fabricating altitude', async () => {
    const flatTimelessGpx = Buffer.from(
      [
        '<gpx version="1.1" creator="route-planner">',
        '<trk><name>Flat Loop</name><trkseg>',
        '<trkpt lat="48.85660" lon="2.35220" />',
        '<trkpt lat="48.85750" lon="2.35220" />',
        '<trkpt lat="48.85840" lon="2.35220" />',
        '</trkseg></trk></gpx>',
      ].join(''),
    );
    const { content, report } = await transcodeTrackFile(
      flatTimelessGpx,
      'fit',
      {
        flatPaceSecPerKm: 300,
        syntheticStartTime: new Date('2026-08-28T08:00:00.000Z'),
      },
    );
    expect(report).toMatchObject({
      sourceFormat: 'gpx',
      inputRecords: 3,
      outputRecords: 3,
      warnings: [],
    });
    const decoded = await decodeTrackFile(content);
    const records = trackFileRecords(decoded.activity);
    expect(records).toHaveLength(3);
    expect(records.every((r) => r.enhancedAltitude === undefined)).toBe(true);
    expect(records[2].timestamp!.getTime()).toBeGreaterThan(
      records[0].timestamp!.getTime(),
    );
  });

  it('falls back to synthetic timestamps for partial or duplicate GPX timestamps', async () => {
    const partialGpx = Buffer.from(
      [
        '<gpx version="1.1" creator="route-planner"><trk><trkseg>',
        '<trkpt lat="45.79292" lon="6.97154"><time>2026-08-28T08:00:00Z</time></trkpt>',
        '<trkpt lat="45.79382" lon="6.97154" />',
        '<trkpt lat="45.79472" lon="6.97154"><time>not-a-timestamp</time></trkpt>',
        '</trkseg></trk></gpx>',
      ].join(''),
    );
    const { content, report } = await transcodeTrackFile(partialGpx, 'fit', {
      syntheticStartTime: new Date('2026-08-28T08:00:00.000Z'),
    });
    expect(report.outputRecords).toBe(3);
    expect(report.warnings).toEqual([]);
    const decoded = await decodeTrackFile(content);
    const records = trackFileRecords(decoded.activity);
    expect(records[1].timestamp!.getTime()).toBeGreaterThan(
      records[0].timestamp!.getTime(),
    );
    expect(records[2].timestamp!.getTime()).toBeGreaterThan(
      records[1].timestamp!.getTime(),
    );
  });

  it('preserves exact original timestamps for normal timestamped GPX files', async () => {
    const { content, report } = await transcodeTrackFile(multiPointGpx, 'fit');
    expect(report.warnings).toEqual([]);
    const decoded = await decodeTrackFile(content);
    const records = trackFileRecords(decoded.activity);
    expect(records.map((r) => r.timestamp!.toISOString())).toEqual(sampleTimes);
  });

  it('converts a timeless <rte><rtept> route GPX to an integrity-verified FIT activity', async () => {
    const routeGpx = Buffer.from(
      [
        '<gpx version="1.1" creator="route-planner"><rte><name>Ridge</name>',
        '<rtept lat="45.8000" lon="6.9800"><ele>1500</ele></rtept>',
        '<rtept lat="45.8010" lon="6.9800"><ele>1515</ele></rtept>',
        '<rtept lat="45.8020" lon="6.9800"><ele>1505</ele></rtept>',
        '</rte></gpx>',
      ].join(''),
    );
    const { content, report } = await transcodeTrackFile(routeGpx, 'fit', {
      flatPaceSecPerKm: 360,
      syntheticStartTime: new Date('2026-08-28T08:00:00.000Z'),
    });
    expect(report).toMatchObject({
      sourceFormat: 'gpx',
      inputRecords: 3,
      outputRecords: 3,
      warnings: [],
    });
    const verified = JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `import { readFileSync } from 'node:fs';
           import { Decoder, Stream } from '@garmin/fitsdk';
           const decoder = new Decoder(Stream.fromBuffer(readFileSync(0)));
           const integrity = decoder.checkIntegrity();
           const { messages, errors } = decoder.read();
           console.log(JSON.stringify({
             integrity,
             errors: errors.length,
             fileType: messages.fileIdMesgs[0].type,
             records: messages.recordMesgs.length,
             laps: messages.lapMesgs.length,
             sessions: messages.sessionMesgs.length,
             activities: messages.activityMesgs.length,
             ascent: messages.sessionMesgs[0].totalAscent,
           }));`,
        ],
        { input: content, encoding: 'utf8', cwd: serverDirectory },
      ),
    ) as {
      integrity: boolean;
      errors: number;
      fileType: string;
      records: number;
      laps: number;
      sessions: number;
      activities: number;
      ascent: number;
    };
    expect(verified).toEqual({
      integrity: true,
      errors: 0,
      fileType: 'activity',
      records: 3,
      laps: 1,
      sessions: 1,
      activities: 1,
      ascent: 15,
    });
  });
});

interface SyntheticFitRecordSpec {
  timestamp: string;
  distance: number;
  speed: number;
  heartRate?: number;
  power?: number;
  positionLatDeg?: number;
  positionLongDeg?: number;
}

interface SyntheticFitActivitySpec {
  serialNumber?: number;
  timeCreated: string;
  sport?: string;
  subSport?: string;
  records: SyntheticFitRecordSpec[];
  lap: {
    startTime: string;
    timestamp: string;
    totalElapsedTime: number;
    totalTimerTime: number;
    totalDistance: number;
  };
  session: {
    startTime: string;
    timestamp: string;
    totalElapsedTime: number;
    totalTimerTime: number;
    totalDistance: number;
  };
}

function encodeSyntheticActivityFit(spec: SyntheticFitActivitySpec): Buffer {
  const script = `
    import { Encoder, Profile } from '@garmin/fitsdk';
    const spec = JSON.parse(process.argv[1]);
    const degToSemicircles = (deg) => Math.round((deg * 2147483648) / 180);
    const encoder = new Encoder();
    encoder.onMesg(Profile.MesgNum.FILE_ID, {
      type: 'activity',
      manufacturer: 'development',
      product: 1,
      serialNumber: spec.serialNumber ?? 12345678,
      timeCreated: new Date(spec.timeCreated),
    });
    for (const rec of spec.records) {
      encoder.onMesg(Profile.MesgNum.RECORD, {
        timestamp: new Date(rec.timestamp),
        distance: rec.distance,
        speed: rec.speed,
        enhancedSpeed: rec.speed,
        ...(rec.heartRate !== undefined ? { heartRate: rec.heartRate } : {}),
        ...(rec.power !== undefined ? { power: rec.power } : {}),
        ...(rec.positionLatDeg !== undefined
          ? { positionLat: degToSemicircles(rec.positionLatDeg) }
          : {}),
        ...(rec.positionLongDeg !== undefined
          ? { positionLong: degToSemicircles(rec.positionLongDeg) }
          : {}),
      });
    }
    encoder.onMesg(Profile.MesgNum.LAP, {
      messageIndex: 0,
      startTime: new Date(spec.lap.startTime),
      timestamp: new Date(spec.lap.timestamp),
      totalElapsedTime: spec.lap.totalElapsedTime,
      totalTimerTime: spec.lap.totalTimerTime,
      totalDistance: spec.lap.totalDistance,
      sport: spec.sport ?? 'cycling',
      subSport: spec.subSport ?? 'road',
      event: 'lap',
      eventType: 'stop',
    });
    encoder.onMesg(Profile.MesgNum.SESSION, {
      messageIndex: 0,
      startTime: new Date(spec.session.startTime),
      timestamp: new Date(spec.session.timestamp),
      totalElapsedTime: spec.session.totalElapsedTime,
      totalTimerTime: spec.session.totalTimerTime,
      totalDistance: spec.session.totalDistance,
      sport: spec.sport ?? 'cycling',
      subSport: spec.subSport ?? 'road',
      firstLapIndex: 0,
      numLaps: 1,
      event: 'session',
      eventType: 'stop',
    });
    encoder.onMesg(Profile.MesgNum.ACTIVITY, {
      timestamp: new Date(spec.session.timestamp),
      totalTimerTime: spec.session.totalTimerTime,
      numSessions: 1,
      type: 'manual',
      event: 'activity',
      eventType: 'stop',
    });
    process.stdout.write(Buffer.from(encoder.close()));
  `;
  return execFileSync(
    process.execPath,
    ['--input-type=module', '-e', script, JSON.stringify(spec)],
    { cwd: serverDirectory },
  );
}

function buildMockParityDocument(args: {
  decodedRecordCount: number;
  removedRecordCount?: number;
}): TrackDocument {
  return {
    schemaVersion: '2',
    format: 'fit',
    kinds: ['activity'],
    source: { byteLength: 100 },
    metadata: {},
    facets: {},
    diagnostics: {
      durationMs: 1,
      warnings: [],
      fit: {
        parserVersion: 'test',
        messageCounts: { recordMesgs: args.decodedRecordCount },
        recognizedMessageCounts: {},
        unknownMessageCounts: {},
        invalidValueCounts: {},
        warningCounts: {},
        warnings: [],
      },
      ...(args.removedRecordCount !== undefined
        ? {
            timestampSanitization: {
              enabled: true,
              modified: args.removedRecordCount > 0,
              inputRecordCount: args.decodedRecordCount,
              outputRecordCount: Math.max(
                0,
                args.decodedRecordCount - args.removedRecordCount,
              ),
              removedRecordCount: args.removedRecordCount,
              invalidTimestampRemovedCount: 0,
              outlierSegmentRemovedCount: args.removedRecordCount,
              duplicateBackwardRemovedCount: 0,
              clampedTimestampCount: 0,
              repairedSessionCount: args.removedRecordCount > 0 ? 1 : 0,
              repairedLapCount: args.removedRecordCount > 0 ? 1 : 0,
              referenceNow: new Date('2026-12-28T00:00:00.000Z'),
              repairs: [],
            },
          }
        : {}),
    },
  };
}

function buildMockParityActivity(recordCount: number) {
  return {
    metadata: { originType: 'FIT' as const, fileType: 'fit' },
    activities: [
      {
        index: 0,
        laps: [
          {
            index: 0,
            messageIndex: 0,
            records: Array.from({ length: recordCount }, (_, index) => ({
              index,
              lapIndex: 0,
            })),
            lengths: [],
          },
        ],
      },
    ],
  };
}

describe('FIT timestamp sanitization end-to-end (trackswap@0.4.0)', () => {
  it('sanitizes an iGPSPORT 8352-style cold-start RTC jump FIT end-to-end with parity, canonical mapping, and PII-free logging', async () => {
    // 4 stationary cold-start glitch points in 2016 followed by a ~2h ride on 2026-12-27.
    const glitchStartMs = Date.parse('2016-09-12T22:06:32.000Z');
    const rideStartMs = Date.parse('2026-12-27T08:15:06.000Z');
    const rideDurationSec = 7_231; // 08:15:06Z -> 10:15:37Z (~2h)
    const rideEndMs = rideStartMs + rideDurationSec * 1000;
    const totalDistanceMeters = 60_000;

    const glitchRecords: SyntheticFitRecordSpec[] = [0, 1, 2, 3].map((sec) => ({
      timestamp: new Date(glitchStartMs + sec * 1000).toISOString(),
      distance: 0,
      speed: 0,
      positionLatDeg: 0,
      positionLongDeg: 0,
    }));

    const rideOffsetsSec: number[] = [];
    for (let sec = 0; sec < rideDurationSec; sec += 60) {
      rideOffsetsSec.push(sec);
    }
    rideOffsetsSec.push(rideDurationSec);

    const rideRecords: SyntheticFitRecordSpec[] = rideOffsetsSec.map(
      (sec, idx) => ({
        timestamp: new Date(rideStartMs + sec * 1000).toISOString(),
        distance: Math.round((totalDistanceMeters * sec) / rideDurationSec),
        speed: idx === 0 ? 0 : 8.3,
        heartRate: 145,
        power: 210,
        positionLatDeg: 0,
        positionLongDeg: 0,
      }),
    );

    const syntheticSerial = 987654321;
    const syntheticPiiFilename = 'rider.pii@example.com-secret-ride.fit';
    const fitBuffer = encodeSyntheticActivityFit({
      serialNumber: syntheticSerial,
      timeCreated: new Date(glitchStartMs).toISOString(),
      sport: 'cycling',
      subSport: 'road',
      records: [...glitchRecords, ...rideRecords],
      lap: {
        startTime: new Date(glitchStartMs).toISOString(),
        timestamp: new Date(rideEndMs).toISOString(),
        totalElapsedTime: 2_529_042.8,
        totalTimerTime: rideDurationSec,
        totalDistance: totalDistanceMeters,
      },
      session: {
        startTime: new Date(glitchStartMs).toISOString(),
        timestamp: new Date(rideEndMs).toISOString(),
        totalElapsedTime: 2_529_042.8,
        totalTimerTime: rideDurationSec,
        totalDistance: totalDistanceMeters,
      },
    });

    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    try {
      const decoded = await decodeTrackFile(fitBuffer, {
        filename: syntheticPiiFilename,
      });

      const sanitization = decoded.document.diagnostics.timestampSanitization;
      expect(sanitization).toBeDefined();
      expect(sanitization?.modified).toBe(true);
      expect(sanitization?.removedRecordCount).toBe(4);
      expect(sanitization?.outlierSegmentRemovedCount).toBe(4);
      expect(sanitization?.repairedSessionCount).toBe(1);
      expect(sanitization?.repairedLapCount).toBe(1);

      // Parity equation holds strictly: decodedRecordCount === canonicalRecordCount + removedRecordCount.
      const decodedRecordCount =
        decoded.document.diagnostics.fit?.messageCounts.recordMesgs;
      const canonicalRecordCount = trackFileRecords(decoded.activity).length;
      expect(decodedRecordCount).toBe(
        glitchRecords.length + rideRecords.length,
      );
      expect(canonicalRecordCount).toBe(rideRecords.length);
      expect(decodedRecordCount).toBe(
        canonicalRecordCount + sanitization!.removedRecordCount,
      );

      // Distance anomalies stay strictly read-only (repairDistanceAnomalies must remain disabled).
      expect(decoded.document.diagnostics.distanceAnomalies?.repaired).toBe(
        false,
      );

      // Structured PII-free diagnostic log emitted exactly once.
      const sanitizationLogs = warnSpy.mock.calls
        .map((call) => String(call[0]))
        .filter((msg) => msg.includes('Sanitized corrupt track timestamps'));
      expect(sanitizationLogs).toHaveLength(1);
      const logLine = sanitizationLogs[0]!;
      expect(logLine).not.toContain('rider.pii@example.com');
      expect(logLine).not.toContain(syntheticPiiFilename);
      expect(logLine).not.toContain(String(syntheticSerial));
      expect(logLine).not.toContain('positionLat');
      expect(logLine).not.toContain('positionLong');
      expect(logLine).not.toContain('2016-09-12');
      expect(logLine).not.toContain('2026-12-27');

      const parsedSummary = JSON.parse(
        logLine.slice(logLine.indexOf('{')),
      ) as Record<string, unknown>;
      expect(parsedSummary).toEqual({
        format: 'fit',
        inputRecordCount: glitchRecords.length + rideRecords.length,
        outputRecordCount: rideRecords.length,
        removedRecordCount: 4,
        invalidTimestampRemovedCount: 0,
        outlierSegmentRemovedCount: 4,
        duplicateBackwardRemovedCount: 0,
        clampedTimestampCount: 0,
        repairedSessionCount: 1,
        repairedLapCount: 1,
        repairedStartTime: true,
        repairedElapsedTime: true,
        repairedLaps: true,
        repairedMetadataCreatedAt: true,
      });

      // Full import mapping pipeline (FileSourceAdapter -> CanonicalActivityPayload).
      const adapter = new FileSourceAdapter();
      const multerFile = {
        originalname: syntheticPiiFilename,
        buffer: fitBuffer,
      } as Express.Multer.File;
      const normalized = await adapter.normalize({
        kind: 'FILE',
        sourceUid: 'upload-8352-regression',
        file: multerFile,
      });
      expect(normalized.payloads).toHaveLength(1);
      const payload = normalized.payloads[0]!;

      expect(payload.summary.startTime).toBe('2026-12-27T08:15:06.000Z');
      expect(payload.summary.timestamp).toBe('2026-12-27T10:15:37.000Z');
      expect(payload.records.at(-1)?.timestamp).toBe(
        '2026-12-27T10:15:37.000Z',
      );
      expect(payload.summary.elapsedTime).toBeCloseTo(rideDurationSec, 0);
      expect(payload.summary.elapsedTime!).toBeLessThan(8_000);
      expect(payload.summary.timerTime).toBeCloseTo(rideDurationSec, 0);
      expect(payload.summary.distance).toBeCloseTo(totalDistanceMeters, 0);

      expect(payload.laps).toHaveLength(1);
      expect(payload.laps[0]?.startTime).toBe('2026-12-27T08:15:06.000Z');
      expect(payload.laps[0]?.elapsedTime).toBeCloseTo(rideDurationSec, 0);

      expect(payload.records).toHaveLength(rideRecords.length);
      expect(
        payload.records.every(
          (record) =>
            record.timestamp !== undefined &&
            Date.parse(record.timestamp) >= rideStartMs,
        ),
      ).toBe(true);

      // Re-importing the same file produces an identical dedupeKey and datasetChecksum.
      const normalizedAgain = await adapter.normalize({
        kind: 'FILE',
        sourceUid: 'upload-8352-regression',
        file: multerFile,
      });
      expect(normalizedAgain.payloads[0]?.identity.dedupeKey).toBe(
        payload.identity.dedupeKey,
      );
      expect(normalizedAgain.payloads[0]?.identity.datasetChecksum).toBe(
        payload.identity.datasetChecksum,
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('keeps strict parity enforcement: accepts exact removedRecordCount accounting and rejects non-sanitization drops or invalid counts', () => {
    // Exact conservation with sanitization passes.
    expect(() =>
      assertFITActivityRecordParity({
        detectedFormat: 'fit',
        document: buildMockParityDocument({
          decodedRecordCount: 10,
          removedRecordCount: 4,
        }),
        activity: buildMockParityActivity(6),
        filename: 'sanitized.fit',
      }),
    ).not.toThrow();

    // Even when removedRecordCount > 0, an unexplained extra drop still throws.
    expect(() =>
      assertFITActivityRecordParity({
        detectedFormat: 'fit',
        document: buildMockParityDocument({
          decodedRecordCount: 10,
          removedRecordCount: 4,
        }),
        activity: buildMockParityActivity(5),
        filename: 'silent-drop.fit',
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'ACTIVITY_RECORD_COUNT_MISMATCH',
        details: expect.objectContaining({
          decodedRecordCount: 10,
          canonicalRecordCount: 5,
          removedRecordCount: 4,
        }),
      }),
    );

    // Invalid (negative / fractional / NaN) removedRecordCount is strictly rejected.
    for (const invalidCount of [-1, 1.5, Number.NaN]) {
      expect(() =>
        assertFITActivityRecordParity({
          detectedFormat: 'fit',
          document: buildMockParityDocument({
            decodedRecordCount: 10,
            removedRecordCount: invalidCount,
          }),
          activity: buildMockParityActivity(10),
          filename: 'invalid-count.fit',
        }),
      ).toThrow(
        expect.objectContaining({
          code: 'ACTIVITY_RECORD_COUNT_MISMATCH',
        }),
      );
    }
  });

  it('does not alter a normal activity with a 30-minute mid-ride pause', async () => {
    const startMs = Date.parse('2026-12-27T08:00:00.000Z');
    const firstLegSec = 20 * 60; // 08:00 -> 08:20
    const pauseSec = 30 * 60; // 30-minute cafe stop
    const secondLegStartSec = firstLegSec + pauseSec; // 08:50
    const totalElapsedSec = secondLegStartSec + 20 * 60; // 09:10 (4200s)
    const totalTimerSec = 40 * 60; // 2400s
    const totalDistance = 20_000;

    const records: SyntheticFitRecordSpec[] = [];
    for (let sec = 0; sec <= firstLegSec; sec += 60) {
      records.push({
        timestamp: new Date(startMs + sec * 1000).toISOString(),
        distance: Math.round((10_000 * sec) / firstLegSec),
        speed: sec === 0 ? 0 : 8.33,
        heartRate: 140,
      });
    }
    for (let sec = 0; sec <= 20 * 60; sec += 60) {
      records.push({
        timestamp: new Date(
          startMs + (secondLegStartSec + sec) * 1000,
        ).toISOString(),
        distance: 10_000 + Math.round((10_000 * sec) / (20 * 60)),
        speed: sec === 0 ? 0 : 8.33,
        heartRate: 142,
      });
    }

    const fitBuffer = encodeSyntheticActivityFit({
      timeCreated: new Date(startMs).toISOString(),
      sport: 'cycling',
      subSport: 'road',
      records,
      lap: {
        startTime: new Date(startMs).toISOString(),
        timestamp: new Date(startMs + totalElapsedSec * 1000).toISOString(),
        totalElapsedTime: totalElapsedSec,
        totalTimerTime: totalTimerSec,
        totalDistance,
      },
      session: {
        startTime: new Date(startMs).toISOString(),
        timestamp: new Date(startMs + totalElapsedSec * 1000).toISOString(),
        totalElapsedTime: totalElapsedSec,
        totalTimerTime: totalTimerSec,
        totalDistance,
      },
    });

    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    try {
      const decoded = await decodeTrackFile(fitBuffer, {
        filename: 'long-pause.fit',
      });
      expect(decoded.document.diagnostics.timestampSanitization?.modified).toBe(
        false,
      );
      expect(
        decoded.document.diagnostics.timestampSanitization?.removedRecordCount,
      ).toBe(0);
      expect(trackFileRecords(decoded.activity)).toHaveLength(records.length);
      expect(decoded.activity.activities?.[0]?.startTime?.toISOString()).toBe(
        '2026-12-27T08:00:00.000Z',
      );
      expect(decoded.activity.activities?.[0]?.totalElapsedTime).toBeCloseTo(
        totalElapsedSec,
        1,
      );
      expect(decoded.activity.activities?.[0]?.totalTimerTime).toBeCloseTo(
        totalTimerSec,
        1,
      );
      expect(
        warnSpy.mock.calls.filter((call) =>
          String(call[0]).includes('Sanitized corrupt track timestamps'),
        ),
      ).toHaveLength(0);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('does not alter a continuous ultra-endurance FIT exceeding 24 hours', async () => {
    const startMs = Date.parse('2026-12-25T06:00:00.000Z');
    const totalHours = 28;
    const totalElapsedSec = totalHours * 3600; // 100,800s (>24h)
    const stepSec = 600; // every 10 minutes (<24h adjacent gap)
    const totalDistance = 168_000;

    const records: SyntheticFitRecordSpec[] = [];
    for (let sec = 0; sec <= totalElapsedSec; sec += stepSec) {
      records.push({
        timestamp: new Date(startMs + sec * 1000).toISOString(),
        distance: Math.round((totalDistance * sec) / totalElapsedSec),
        speed: sec === 0 ? 0 : 1.67,
        heartRate: 132,
      });
    }

    const fitBuffer = encodeSyntheticActivityFit({
      timeCreated: new Date(startMs).toISOString(),
      sport: 'running',
      subSport: 'trail',
      records,
      lap: {
        startTime: new Date(startMs).toISOString(),
        timestamp: new Date(startMs + totalElapsedSec * 1000).toISOString(),
        totalElapsedTime: totalElapsedSec,
        totalTimerTime: totalElapsedSec,
        totalDistance,
      },
      session: {
        startTime: new Date(startMs).toISOString(),
        timestamp: new Date(startMs + totalElapsedSec * 1000).toISOString(),
        totalElapsedTime: totalElapsedSec,
        totalTimerTime: totalElapsedSec,
        totalDistance,
      },
    });

    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    try {
      const decoded = await decodeTrackFile(fitBuffer, {
        filename: 'ultra-28h.fit',
      });
      expect(decoded.document.diagnostics.timestampSanitization?.modified).toBe(
        false,
      );
      expect(
        decoded.document.diagnostics.timestampSanitization?.removedRecordCount,
      ).toBe(0);
      expect(trackFileRecords(decoded.activity)).toHaveLength(records.length);
      expect(decoded.activity.activities?.[0]?.startTime?.toISOString()).toBe(
        '2026-12-25T06:00:00.000Z',
      );
      expect(decoded.activity.activities?.[0]?.timestamp?.toISOString()).toBe(
        '2026-12-26T10:00:00.000Z',
      );
      expect(
        trackFileRecords(decoded.activity).at(-1)?.timestamp?.toISOString(),
      ).toBe('2026-12-26T10:00:00.000Z');
      expect(decoded.activity.activities?.[0]?.totalElapsedTime).toBeCloseTo(
        totalElapsedSec,
        1,
      );
      expect(
        warnSpy.mock.calls.filter((call) =>
          String(call[0]).includes('Sanitized corrupt track timestamps'),
        ),
      ).toHaveLength(0);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('preserves a clean FIT file identically without triggering sanitization logs', async () => {
    const startMs = Date.parse('2026-12-27T07:00:00.000Z');
    const totalElapsedSec = 1800; // 30 minutes
    const totalDistance = 15_000;

    const records: SyntheticFitRecordSpec[] = [];
    for (let sec = 0; sec <= totalElapsedSec; sec += 60) {
      records.push({
        timestamp: new Date(startMs + sec * 1000).toISOString(),
        distance: Math.round((totalDistance * sec) / totalElapsedSec),
        speed: sec === 0 ? 0 : 8.33,
        heartRate: 148,
      });
    }

    const fitBuffer = encodeSyntheticActivityFit({
      timeCreated: new Date(startMs).toISOString(),
      sport: 'cycling',
      subSport: 'road',
      records,
      lap: {
        startTime: new Date(startMs).toISOString(),
        timestamp: new Date(startMs + totalElapsedSec * 1000).toISOString(),
        totalElapsedTime: totalElapsedSec,
        totalTimerTime: totalElapsedSec,
        totalDistance,
      },
      session: {
        startTime: new Date(startMs).toISOString(),
        timestamp: new Date(startMs + totalElapsedSec * 1000).toISOString(),
        totalElapsedTime: totalElapsedSec,
        totalTimerTime: totalElapsedSec,
        totalDistance,
      },
    });

    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    try {
      const decoded = await decodeTrackFile(fitBuffer, {
        filename: 'clean-ride.fit',
      });
      expect(decoded.document.diagnostics.timestampSanitization?.modified).toBe(
        false,
      );
      expect(
        decoded.document.diagnostics.timestampSanitization?.removedRecordCount,
      ).toBe(0);
      expect(decoded.document.diagnostics.fit?.messageCounts.recordMesgs).toBe(
        records.length,
      );
      expect(trackFileRecords(decoded.activity)).toHaveLength(records.length);
      expect(decoded.document.diagnostics.distanceAnomalies?.repaired).toBe(
        false,
      );
      expect(
        warnSpy.mock.calls.filter((call) =>
          String(call[0]).includes('Sanitized corrupt track timestamps'),
        ),
      ).toHaveLength(0);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('reads transcoded output verbatim for partial-timestamp GPX and pre-2000 GPX-to-TCX round-trips without OUTPUT_INVALID', async () => {
    const partialTimestampGpx = Buffer.from(
      [
        '<gpx version="1.1" creator="synthetic-test"><trk><trkseg>',
        '<trkpt lat="31.2000" lon="121.4000"><time>2026-08-28T08:00:00.000Z</time></trkpt>',
        '<trkpt lat="31.2010" lon="121.4000" />',
        '<trkpt lat="31.2020" lon="121.4000"><time>2026-08-28T08:00:20.000Z</time></trkpt>',
        '</trkseg></trk></gpx>',
      ].join(''),
    );

    const gpxResult = await transcodeTrackFile(partialTimestampGpx, 'gpx');
    expect(gpxResult.report).toMatchObject({
      sourceFormat: 'gpx',
      inputRecords: 3,
      outputRecords: 3,
      warnings: [],
    });

    // A GPX with a single pre-2000 leading point + 10 modern points converts to
    // TCX; verbatim readback must not re-sanitize and drop the pre-2000 point.
    const mixedEpochPoints = [
      '<trkpt lat="31.2000" lon="121.4000"><time>1995-08-28T08:00:00.000Z</time></trkpt>',
      ...Array.from(
        { length: 10 },
        (_, index) =>
          `<trkpt lat="${(31.201 + index * 0.0001).toFixed(4)}" lon="121.4000"><time>${new Date(Date.UTC(2026, 7, 28, 8, 0, index * 10)).toISOString()}</time></trkpt>`,
      ),
    ];
    const mixedEpochGpx = Buffer.from(
      `<gpx version="1.1" creator="synthetic-test"><trk><type>running</type><trkseg>${mixedEpochPoints.join('')}</trkseg></trk></gpx>`,
    );

    const tcxResult = await transcodeTrackFile(mixedEpochGpx, 'tcx');
    expect(tcxResult.report).toMatchObject({
      sourceFormat: 'gpx',
      inputRecords: 11,
      outputRecords: 11,
    });
  });

  it('reads transcoded output verbatim for GPX inputs with an occasional backward timestamp step', async () => {
    const backwardGpx = Buffer.from(
      [
        '<gpx version="1.1" creator="synthetic-test"><trk><type>running</type><trkseg>',
        '<trkpt lat="31.2000" lon="121.4000"><time>2026-08-28T08:00:00.000Z</time></trkpt>',
        '<trkpt lat="31.2001" lon="121.4000"><time>2026-08-28T08:00:10.000Z</time></trkpt>',
        '<trkpt lat="31.2002" lon="121.4000"><time>2026-08-28T08:00:05.000Z</time></trkpt>',
        '<trkpt lat="31.2003" lon="121.4000"><time>2026-08-28T08:00:20.000Z</time></trkpt>',
        '</trkseg></trk></gpx>',
      ].join(''),
    );

    // GPX -> GPX preserves the backward step verbatim instead of clamping it on readback.
    const gpxResult = await transcodeTrackFile(backwardGpx, 'gpx');
    expect(gpxResult.report).toMatchObject({
      sourceFormat: 'gpx',
      inputRecords: 4,
      outputRecords: 4,
    });

    // GPX -> FIT synthesizes a monotonic timeline and passes verbatim readback verification.
    const gpxToFitResult = await transcodeTrackFile(backwardGpx, 'fit', {
      syntheticStartTime: new Date('2026-08-28T08:00:00.000Z'),
    });
    expect(gpxToFitResult.report).toMatchObject({
      sourceFormat: 'gpx',
      inputRecords: 4,
      outputRecords: 4,
    });
    expect(gpxToFitResult.report.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'OUTPUT_WARNINGS' }),
    );
  });
});

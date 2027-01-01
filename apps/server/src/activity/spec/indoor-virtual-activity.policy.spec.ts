import { describe, expect, it } from '@jest/globals';
import {
  classifyActivityEnvironment,
  normalizeIndoorOrVirtualSportDefinitionCode,
  VIRTUAL_PLATFORM_KEYWORDS,
} from '../indoor-virtual-activity.policy';
import {
  classifyActivityEnvironmentFromRow,
  formatActivityTemporalFactsFromRow,
  resolveActivityEffectiveTimezoneFromRow,
} from '@/timezone/activity-temporal.util';
import { mapTrackSwapActivityToCanonicalPayload } from '@/importing/source-adapters/trackswap-canonical.mapper';

describe('indoor-virtual-activity.policy (I-32A: UT-07 & UT-08)', () => {
  describe('UT-07: Incyclist production sample & expanded virtual platform allowlist', () => {
    const incyclistCandidate = {
      sportType: 'CYCLING',
      sportDefinitionCode: 'ROAD_CYCLING',
      subSportName: 'generic',
      activityName: 'Incyclist Ride: MG - Hoensbroek',
      startLat: 50.927,
      startLng: 5.943,
      metadata: {
        deviceName: 'Incyclist',
        device_name: 'Incyclist',
        providerSportType: 'Ride',
        trackswapSubSportRaw: 'generic',
      },
    };

    it('classifies the Incyclist production sample as VIRTUAL and normalizes sportDefinitionCode to INDOOR_CYCLING', () => {
      const classification = classifyActivityEnvironment(incyclistCandidate);
      expect(classification.environment).toBe('VIRTUAL');
      expect(classification.isIndoorOrVirtual).toBe(true);
      expect(classification.environmentSignals).toEqual(
        expect.arrayContaining(['device:incyclist', 'title_prefix:incyclist']),
      );

      const normalizedCode = normalizeIndoorOrVirtualSportDefinitionCode({
        sportType: 'CYCLING',
        sportDefinitionCode: 'ROAD_CYCLING',
        classification,
        candidate: incyclistCandidate,
      });
      expect(normalizedCode).toBe('INDOOR_CYCLING');
    });

    it('normalizes write-side canonical payload to INDOOR_CYCLING with timezone=undefined (persisted as null)', () => {
      const payload = mapTrackSwapActivityToCanonicalPayload({
        kind: 'INTERVALS_ICU' as never,
        sourceUid: 'intervals:incyclist-hoensbroek',
        metadata: {
          deviceName: 'Incyclist',
          device_name: 'Incyclist',
          providerSportType: 'Ride',
        },
        activity: {
          sport: 'cycling',
          subSport: 'generic',
          subSportType: 'ROAD_CYCLING',
          activityName: 'Incyclist Ride: MG - Hoensbroek',
          timezone: 'Europe/Berlin',
          startTime: '2026-12-30T22:22:00.000Z',
          totalElapsedTime: 3600,
          totalTimerTime: 3600,
          totalDistance: 32_400,
          laps: [
            {
              startTime: '2026-12-30T22:22:00.000Z',
              totalElapsedTime: 3600,
              totalTimerTime: 3600,
              totalDistance: 32_400,
              records: [
                {
                  timestamp: '2026-12-30T22:22:00.000Z',
                  positionLat: 50.927,
                  positionLong: 5.943,
                  distance: 0,
                },
                {
                  timestamp: '2026-12-30T23:22:00.000Z',
                  positionLat: 50.94,
                  positionLong: 5.96,
                  distance: 32_400,
                },
              ],
            },
          ],
        } as never,
      });

      expect(payload.summary.subSportType).toBe('INDOOR_CYCLING');
      expect(payload.summary.timezone).toBeUndefined();
      expect(payload.metadata).toMatchObject({
        environment: 'VIRTUAL',
      });
    });

    it('falls back to athlete timezone on read-side for historical Incyclist rows with dirty Europe/Berlin timezone', () => {
      const legacyRow = {
        sportType: 'CYCLING',
        sportDefinitionCode: 'ROAD_CYCLING',
        activityName: 'Incyclist Ride: MG - Hoensbroek',
        startTime: new Date('2026-12-30T22:22:00.000Z'),
        timezone: 'Europe/Berlin',
        startLat: 50.927,
        startLng: 5.943,
        activitySources: [
          {
            metadata: {
              deviceName: 'Incyclist',
              device_name: 'Incyclist',
              providerSportType: 'Ride',
              trackswapSubSportRaw: 'generic',
            },
          },
        ],
      };

      const env = classifyActivityEnvironmentFromRow(legacyRow);
      expect(env.environment).toBe('VIRTUAL');
      expect(env.isIndoorOrVirtual).toBe(true);

      expect(
        resolveActivityEffectiveTimezoneFromRow(legacyRow, 'America/Toronto'),
      ).toBe('America/Toronto');

      const facts = formatActivityTemporalFactsFromRow(legacyRow, {
        athleteTimezone: 'America/Toronto',
        anchorLocalDate: '2026-12-30',
      });
      expect(facts).toEqual({
        localDate: '2026-12-30',
        dayOfWeek: 'Wednesday',
        localTime: '17:22',
        localDateTime: '2026-12-30 17:22',
        localTimeOfDay: 'afternoon',
        timezone: 'America/Toronto',
        relativeDay: 'today',
      });
    });

    it.each([
      'incyclist',
      'wahoo rgt',
      'rgt cycling',
      'bigringvr',
      'my e-training',
      'myetraining',
      '顽鹿竞技',
    ])(
      'recognizes newly added pure virtual platform keyword "%s" via device metadata',
      (keyword) => {
        expect(VIRTUAL_PLATFORM_KEYWORDS).toContain(keyword);
        const result = classifyActivityEnvironment({
          sportType: 'CYCLING',
          sportDefinitionCode: 'ROAD_CYCLING',
          startLat: 50.927,
          startLng: 5.943,
          metadata: { deviceName: `Recorded with ${keyword}` },
        });
        expect(result.environment).toBe('VIRTUAL');
        expect(result.isIndoorOrVirtual).toBe(true);
      },
    );

    it.each([
      ['Incyclist Ride: MG - Hoensbroek', 'title_prefix:incyclist'],
      ['Incyclist Run: 5k Progression', 'title_prefix:incyclist'],
      ['Incyclist Cycling - Tempo', 'title_prefix:incyclist'],
      ['Incyclist Virtual: Climb', 'title_prefix:incyclist'],
      ['Incyclist - Easy Spin', 'title_prefix:incyclist'],
      ['Wahoo RGT: Stelvio', 'title_prefix:wahoo_rgt'],
      ['BigRingVR Ride: Alpe dHuez', 'title_prefix:bigringvr'],
    ])(
      'matches title prefix "%s" even when legacy device metadata is absent',
      (activityName, expectedSignal) => {
        const result = classifyActivityEnvironment({
          sportType: 'CYCLING',
          sportDefinitionCode: 'ROAD_CYCLING',
          activityName,
          startLat: 50.927,
          startLng: 5.943,
        });
        expect(result.environment).toBe('VIRTUAL');
        expect(result.isIndoorOrVirtual).toBe(true);
        expect(result.environmentSignals).toContain(expectedSignal);
      },
    );
  });

  describe('UT-08: Outdoor cycling computer & scenic ride anti-false-positive regression', () => {
    it('never includes bare hardware brand or outdoor-capable software tokens in VIRTUAL_PLATFORM_KEYWORDS', () => {
      const forbiddenTokens = [
        'wahoo',
        'garmin',
        'tacx',
        'magene',
        'elite',
        '迈金',
        '顽鹿',
        'runn',
        'xert',
        'goldencheetah',
      ];
      for (const token of forbiddenTokens) {
        expect(VIRTUAL_PLATFORM_KEYWORDS).not.toContain(token);
      }
    });

    it.each([
      {
        label: 'Garmin Edge 840 outdoor ride',
        deviceName: 'Garmin Edge 840',
        activityName: 'Morning Road Ride',
      },
      {
        label: 'Wahoo ELEMNT ROAM outdoor ride',
        deviceName: 'Wahoo ELEMNT ROAM',
        activityName: 'Wahoo ELEMNT ROAM Ride: Coastal Loop',
      },
      {
        label: 'Magene C606 outdoor lake ride',
        deviceName: 'Magene C606',
        activityName: '环湖骑行',
      },
      {
        label: 'Chinese brand outdoor computer with lake title',
        deviceName: '迈金 C606 / 顽鹿码表',
        activityName: '青海湖环湖骑行 120km',
      },
      {
        label: 'Elite / Tacx bare brand words on outdoor session',
        deviceName: 'Tacx Sensor + Elite Mount',
        activityName: 'Sunday Club Ride',
      },
      {
        label: 'Xert / GoldenCheetah outdoor file',
        deviceName: 'GoldenCheetah / Xert',
        activityName: 'Runn Club Tempo Ride',
      },
    ])(
      'keeps $label classified as OUTDOOR ROAD_CYCLING with original timezone preserved',
      ({ deviceName, activityName }) => {
        const candidate = {
          sportType: 'CYCLING',
          sportDefinitionCode: 'ROAD_CYCLING',
          activityName,
          startLat: 30.2489,
          startLng: 120.1486,
          metadata: {
            deviceName,
            device_name: deviceName,
            providerSportType: 'Ride',
          },
        };

        const classification = classifyActivityEnvironment(candidate);
        expect(classification).toEqual({
          environment: 'OUTDOOR',
          isIndoorOrVirtual: false,
          environmentSignals: [],
        });

        expect(
          normalizeIndoorOrVirtualSportDefinitionCode({
            sportType: 'CYCLING',
            sportDefinitionCode: 'ROAD_CYCLING',
            classification,
            candidate,
          }),
        ).toBe('ROAD_CYCLING');

        expect(
          resolveActivityEffectiveTimezoneFromRow(
            {
              ...candidate,
              timezone: 'Asia/Shanghai',
              activitySources: [{ metadata: candidate.metadata }],
            },
            'America/Toronto',
          ),
        ).toBe('Asia/Shanghai');
      },
    );
  });
});

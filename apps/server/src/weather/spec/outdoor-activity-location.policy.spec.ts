import { describe, expect, it } from '@jest/globals';
import { fitSubSportName } from '@/importing/source-adapters/trackswap-canonical.mapper';
import {
  evaluateOutdoorActivityLocation,
  INDOOR_OR_VIRTUAL_FIT_SUB_SPORTS,
  OUTDOOR_GPS_SPORT_DEFINITION_CODES,
  VIRTUAL_PLATFORM_KEYWORDS,
  type OutdoorActivityLocationCandidate,
} from '../outdoor-activity-location.policy';

const NOW = new Date('2026-12-24T12:00:00.000Z');

function outdoorCandidate(
  overrides: Partial<OutdoorActivityLocationCandidate> = {},
): OutdoorActivityLocationCandidate {
  return {
    id: 101,
    state: 1,
    mergedIntoActivityId: null,
    processingStatus: 'READY',
    sportDefinitionCode: 'ROAD_RUNNING',
    subSport: 7,
    startLat: 31.2304,
    startLng: 121.4737,
    distance: 5_000,
    startTime: new Date('2026-12-24T08:00:00.000Z'),
    activitySources: [
      {
        fileName: 'morning-run.fit',
        metadata: {
          fitContext: { deviceName: 'Garmin Forerunner 965' },
        },
      },
    ],
    ...overrides,
  };
}

describe('trackswap fitSubSportName additions', () => {
  it.each([
    [5, 'spin'],
    [14, 'indoor_rowing'],
    [15, 'elliptical'],
    [16, 'stair_climbing'],
    [27, 'indoor_walking'],
    [44, 'indoor_snow'],
    [45, 'indoor_running'],
    [58, 'virtual_activity'],
  ])('maps FIT sub_sport %i to %s', (code, expected) => {
    expect(fitSubSportName(code)).toBe(expected);
  });
});

describe('OutdoorActivityLocationPolicy (4-layer funnel)', () => {
  it('accepts all whitelisted outdoor endurance sports with valid GPS', () => {
    for (const sportCode of OUTDOOR_GPS_SPORT_DEFINITION_CODES) {
      const decision = evaluateOutdoorActivityLocation(
        outdoorCandidate({ sportDefinitionCode: sportCode }),
        NOW,
      );
      expect(decision).toEqual({
        eligible: true,
        activityId: 101,
        latitude: 31.2304,
        longitude: 121.4737,
        observedAt: new Date('2026-12-24T08:00:00.000Z'),
      });
    }
  });

  it.each([
    'INDOOR_CYCLING',
    'TREADMILL_RUNNING',
    'POOL_SWIMMING',
    'STRENGTH_TRAINING',
    'ROWING',
    'YOGA',
    'OTHER',
    null,
  ])('Layer 1: rejects non-whitelisted sport %s', (sportDefinitionCode) => {
    expect(
      evaluateOutdoorActivityLocation(
        outdoorCandidate({ sportDefinitionCode }),
        NOW,
      ),
    ).toEqual({
      eligible: false,
      reason: 'SPORT_NOT_OUTDOOR_WHITELISTED',
    });
  });

  it.each(Array.from(INDOOR_OR_VIRTUAL_FIT_SUB_SPORTS))(
    'Layer 2: rejects blocked FIT sub_sport=%i even when sportDefinitionCode is ROAD_CYCLING',
    (subSport) => {
      expect(
        evaluateOutdoorActivityLocation(
          outdoorCandidate({
            sportDefinitionCode: 'ROAD_CYCLING',
            subSport,
          }),
          NOW,
        ),
      ).toEqual({
        eligible: false,
        reason: 'FIT_SUB_SPORT_BLOCKED',
      });
    },
  );

  it('Layer 2: rejects blocked sub_sport stored only in ActivitySource metadata', () => {
    expect(
      evaluateOutdoorActivityLocation(
        outdoorCandidate({
          subSport: null,
          activitySources: [{ metadata: { trackswapSubSportRaw: 58 } }],
        }),
        NOW,
      ),
    ).toEqual({
      eligible: false,
      reason: 'FIT_SUB_SPORT_BLOCKED',
    });
  });

  it.each([
    { metadata: { trainer: true } },
    { metadata: { isIndoor: true } },
    { metadata: { rawPayload: { trainer: true } } },
    { metadata: { rawPayload: { sport_type: 'VirtualRide' } } },
    { metadata: { rawPayload: { sport_type: 'VirtualRun' } } },
    { metadata: { fitContext: { deviceName: 'Zwift Hub' } } },
    { metadata: { deviceName: 'MyWhoosh Indoor' } },
    { metadata: { device_name: 'Rouvy AR' } },
  ])('Layer 3: rejects indoor/virtual source metadata %j', (source) => {
    expect(
      evaluateOutdoorActivityLocation(
        outdoorCandidate({ activitySources: [source] }),
        NOW,
      ),
    ).toEqual({
      eligible: false,
      reason: 'VIRTUAL_OR_INDOOR_METADATA',
    });
  });

  it.each(VIRTUAL_PLATFORM_KEYWORDS)(
    'Layer 3: rejects virtual platform keyword "%s" case-insensitively',
    (keyword) => {
      expect(
        evaluateOutdoorActivityLocation(
          outdoorCandidate({
            activitySources: [
              {
                metadata: {
                  fitContext: {
                    deviceName: `Recorded via ${keyword.toUpperCase()} App`,
                  },
                },
              },
            ],
          }),
          NOW,
        ),
      ).toEqual({
        eligible: false,
        reason: 'VIRTUAL_OR_INDOOR_METADATA',
      });
    },
  );

  it('Layer 4: rejects Zwift Watopia geofence coordinates', () => {
    expect(
      evaluateOutdoorActivityLocation(
        outdoorCandidate({ startLat: -11.65, startLng: 166.95 }),
        NOW,
      ),
    ).toEqual({
      eligible: false,
      reason: 'VIRTUAL_GEOFENCE_WATOPIA',
    });
  });

  it('Layer 4: rejects Null Island (0, 0), invalid GPS, short distance, inactive/merged, and out-of-window startTime', () => {
    expect(
      evaluateOutdoorActivityLocation(
        outdoorCandidate({ startLat: 0, startLng: 0 }),
        NOW,
      ),
    ).toEqual({ eligible: false, reason: 'INVALID_GPS_COORDINATE' });

    expect(
      evaluateOutdoorActivityLocation(
        outdoorCandidate({ distance: 199.9 }),
        NOW,
      ),
    ).toEqual({ eligible: false, reason: 'DISTANCE_TOO_SHORT' });

    expect(
      evaluateOutdoorActivityLocation(outdoorCandidate({ state: 0 }), NOW),
    ).toEqual({ eligible: false, reason: 'INACTIVE_OR_MERGED' });

    expect(
      evaluateOutdoorActivityLocation(
        outdoorCandidate({ mergedIntoActivityId: 999 }),
        NOW,
      ),
    ).toEqual({ eligible: false, reason: 'INACTIVE_OR_MERGED' });

    // Older than 7-day TTL
    expect(
      evaluateOutdoorActivityLocation(
        outdoorCandidate({
          startTime: new Date(NOW.getTime() - 7 * 86_400_000 - 1_000),
        }),
        NOW,
      ),
    ).toEqual({
      eligible: false,
      reason: 'INVALID_OR_OUT_OF_WINDOW_START_TIME',
    });

    // More than 10 minutes in the future
    expect(
      evaluateOutdoorActivityLocation(
        outdoorCandidate({
          startTime: new Date(NOW.getTime() + 11 * 60_000),
        }),
        NOW,
      ),
    ).toEqual({
      eligible: false,
      reason: 'INVALID_OR_OUT_OF_WINDOW_START_TIME',
    });
  });
});

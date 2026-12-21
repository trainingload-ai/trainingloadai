import { describe, expect, it } from '@jest/globals';
import {
  ACTIVITY_TITLE_MAX_LENGTH,
  APPLE_HEALTH_DEFAULT_ACTIVITY_TITLES,
  ACTIVITY_TITLE_SOURCES,
  classifyProviderActivityTitle,
  disambiguateDuplicateActivityTitles,
  extractActivityLocalHour,
  formatActivityLocalTimeHHmm,
  inferEffectiveActivityTitleSource,
  isAppleHealthDefaultActivityTitle,
  isBackendAutoFallbackActivityTitle,
  isActivityTitleSource,
  periodFromHour,
  resolveActivityLocalPeriod,
  resolveActivityTitleDescriptor,
  resolveLinkedActivityTitleDisplay,
  resolveMergedActivityTitle,
} from '../../../../packages/shared/activity-title';

describe('@shared/activity-title SSOT', () => {
  it.each(['USER_CUSTOM', 'PROVIDER_CUSTOM'])(
    'keeps explicit Unknown for %s',
    (titleSource) => {
      expect(
        resolveActivityTitleDescriptor({
          activityName: 'Unknown',
          titleSource,
        }),
      ).toEqual({ kind: 'literal', text: 'Unknown' });
      expect(
        resolveActivityTitleDescriptor({ activityName: 'Unknown' }),
      ).toEqual({ kind: 'untitled' });
    },
  );

  it('treats offset-free ISO strings as local clock times in every zone', () => {
    for (const zone of ['UTC', 'Asia/Shanghai', 'America/New_York']) {
      expect(formatActivityLocalTimeHHmm('2026-12-20T12:15:00', zone)).toBe(
        '12:15',
      );
      expect(extractActivityLocalHour('2026-12-20T12:15:00', zone)).toBe(12);
    }
    expect(
      formatActivityLocalTimeHHmm('2026-12-20T12:15:00Z', 'Asia/Shanghai'),
    ).toBe('20:15');
  });

  describe('titleSource type guard', () => {
    it('accepts only the 4 canonical ActivityTitleSource values', () => {
      for (const source of ACTIVITY_TITLE_SOURCES) {
        expect(isActivityTitleSource(source)).toBe(true);
      }
      expect(isActivityTitleSource('UNKNOWN')).toBe(false);
      expect(isActivityTitleSource('')).toBe(false);
      expect(isActivityTitleSource(null)).toBe(false);
      expect(isActivityTitleSource(undefined)).toBe(false);
      expect(isActivityTitleSource('constructor')).toBe(false);
    });
  });

  describe('classifyProviderActivityTitle', () => {
    it('returns null for null, undefined, empty, and whitespace-only strings', () => {
      expect(classifyProviderActivityTitle(null)).toBeNull();
      expect(classifyProviderActivityTitle(undefined)).toBeNull();
      expect(classifyProviderActivityTitle('')).toBeNull();
      expect(classifyProviderActivityTitle('   \t\n  ')).toBeNull();
    });

    it('classifies exact Strava, Garmin, Polar, Apple Health, and fallback templates as PROVIDER_DEFAULT', () => {
      const defaults = [
        // Strava templates
        'Morning Run',
        'Lunch Run',
        'Afternoon Ride',
        'Evening Swim',
        'Night Trail Run',
        'Morning Treadmill Run',
        'Lunch Virtual Ride',
        'Afternoon Gravel Ride',
        'Evening Mountain Bike Ride',
        'Morning Walk',
        'Afternoon Hike',
        'Evening Weight Training',
        'Morning Workout',
        'Evening Yoga',
        // Extra whitespace / casing
        '  lunch   trail   run  ',
        'EVENING  STRENGTH  TRAINING',
        // Apple Health 13 defaultName values
        ...APPLE_HEALTH_DEFAULT_ACTIVITY_TITLES,
        // Garmin / Polar defaults
        'Running',
        'Treadmill Running',
        'Trail Running',
        'Virtual Cycling',
        'Lap Swimming',
        'Strength',
        'Stretching',
        'Other',
        // Backend fallback
        'Noon Run',
        'Evening Strength',
      ];
      for (const title of defaults) {
        expect(classifyProviderActivityTitle(title)).toBe('PROVIDER_DEFAULT');
      }
    });

    it('classifies custom and location-bearing titles as PROVIDER_CUSTOM', () => {
      const customTitles = [
        'Morning Run with Alex',
        'Shanghai Running',
        '上海 跑步',
        'Morning tempo with club',
        'Run 10km',
        'Lunch Run - Park',
        'Cycling to work',
        'Treadmill Run 5k',
        'Morning Strength & Core',
        '奥森 10km 节奏跑',
        '上午跑步',
      ];
      for (const title of customTitles) {
        expect(classifyProviderActivityTitle(title)).toBe('PROVIDER_CUSTOM');
      }
    });

    it('is immune to Object.prototype property names', () => {
      const protoKeys = [
        'constructor',
        'toString',
        'valueOf',
        'hasOwnProperty',
        '__proto__',
        'Morning constructor',
        'Evening toString',
        'Lunch __proto__',
      ];
      for (const key of protoKeys) {
        expect(classifyProviderActivityTitle(key)).toBe('PROVIDER_CUSTOM');
        expect(isBackendAutoFallbackActivityTitle(key)).toBe(false);
        expect(isAppleHealthDefaultActivityTitle(key)).toBe(false);
      }
    });
  });

  describe('isBackendAutoFallbackActivityTitle and isAppleHealthDefaultActivityTitle', () => {
    it('identifies backend fallback patterns strictly', () => {
      expect(isBackendAutoFallbackActivityTitle('Evening Run')).toBe(true);
      expect(isBackendAutoFallbackActivityTitle('Noon Strength')).toBe(true);
      expect(isBackendAutoFallbackActivityTitle('Morning Walk')).toBe(true);
      expect(isBackendAutoFallbackActivityTitle('Afternoon Hike')).toBe(true);
      expect(isBackendAutoFallbackActivityTitle('Night Workout')).toBe(true);
      expect(isBackendAutoFallbackActivityTitle('Run')).toBe(true);
      expect(isBackendAutoFallbackActivityTitle('Strength Training')).toBe(
        true,
      );
      // Strava Lunch / sub-sports / custom are NOT backend fallback
      expect(isBackendAutoFallbackActivityTitle('Lunch Run')).toBe(false);
      expect(isBackendAutoFallbackActivityTitle('Treadmill Run')).toBe(false);
      expect(isBackendAutoFallbackActivityTitle('Morning Run with Alex')).toBe(
        false,
      );
      expect(isBackendAutoFallbackActivityTitle('')).toBe(false);
      expect(isBackendAutoFallbackActivityTitle(null)).toBe(false);
    });

    it('identifies all 13 Apple Health defaultName strings strictly', () => {
      expect(APPLE_HEALTH_DEFAULT_ACTIVITY_TITLES).toHaveLength(13);
      for (const title of APPLE_HEALTH_DEFAULT_ACTIVITY_TITLES) {
        expect(isAppleHealthDefaultActivityTitle(title)).toBe(true);
        expect(
          isAppleHealthDefaultActivityTitle(`  ${title.toUpperCase()}  `),
        ).toBe(true);
      }
      expect(isAppleHealthDefaultActivityTitle('Evening Run')).toBe(false);
      expect(isAppleHealthDefaultActivityTitle('Run 5km')).toBe(false);
    });
  });

  describe('local hour and period calculation (SSR-safe)', () => {
    it('handles hour === 24 and midnight 00:00 safely as night', () => {
      expect(periodFromHour(24)).toBe('night');
      expect(periodFromHour(0)).toBe('night');
      expect(periodFromHour(4)).toBe('night');
      expect(periodFromHour(5)).toBe('morning');
      expect(periodFromHour(10)).toBe('morning');
      expect(periodFromHour(11)).toBe('noon');
      expect(periodFromHour(13)).toBe('noon');
      expect(periodFromHour(14)).toBe('afternoon');
      expect(periodFromHour(17)).toBe('afternoon');
      expect(periodFromHour(18)).toBe('evening');
      expect(periodFromHour(21)).toBe('evening');
      expect(periodFromHour(22)).toBe('night');
      expect(periodFromHour(23)).toBe('night');
    });

    it('handles midnight 00:00 in Asia/Shanghai via Intl without hour=24 bug', () => {
      expect(
        extractActivityLocalHour('2026-12-20T16:00:00.000Z', 'Asia/Shanghai'),
      ).toBe(0);
      expect(
        resolveActivityLocalPeriod('2026-12-20T16:00:00.000Z', 'Asia/Shanghai'),
      ).toBe('night');
    });

    it('supports HH:mm:ss wall-clock strings, ISO with explicit offset, Date, and epoch ms', () => {
      expect(extractActivityLocalHour('00:00:00', null)).toBe(0);
      expect(extractActivityLocalHour('24:00:00', null)).toBe(0);
      expect(extractActivityLocalHour('19:30:00', null)).toBe(19);
      expect(extractActivityLocalHour('2026-12-20T19:30:00+08:00', null)).toBe(
        19,
      );
      expect(
        extractActivityLocalHour(
          new Date('2026-12-20T12:00:00.000Z'),
          'Asia/Shanghai',
        ),
      ).toBe(20);
      expect(
        extractActivityLocalHour(
          Date.parse('2026-12-20T12:00:00.000Z'),
          'Asia/Shanghai',
        ),
      ).toBe(20);
    });

    it('returns null deterministically when timezone is missing or invalid for UTC/Date/epoch inputs (no host clock dependence)', () => {
      expect(
        extractActivityLocalHour('2026-12-20T12:00:00.000Z', null),
      ).toBeNull();
      expect(
        extractActivityLocalHour('2026-12-20T12:00:00.000Z', 'Invalid/Zone'),
      ).toBeNull();
      expect(
        extractActivityLocalHour(
          new Date('2026-12-20T12:00:00.000Z'),
          undefined,
        ),
      ).toBeNull();
      expect(
        extractActivityLocalHour(Date.parse('2026-12-20T12:00:00.000Z'), ''),
      ).toBeNull();
      expect(extractActivityLocalHour('not-a-date', 'UTC')).toBeNull();
    });
  });

  describe('resolveActivityTitleDescriptor', () => {
    it('always preserves USER_CUSTOM and PROVIDER_CUSTOM verbatim even if they match a default template', () => {
      expect(
        resolveActivityTitleDescriptor({
          activityName: '  Evening Run  ',
          titleSource: 'USER_CUSTOM',
          sportDefinitionCode: 'TREADMILL_RUNNING',
          startTime: '2026-12-20T12:00:00.000Z',
          timezone: 'Asia/Shanghai',
        }),
      ).toEqual({ kind: 'literal', text: 'Evening Run' });

      expect(
        resolveActivityTitleDescriptor({
          activityName: 'Run',
          titleSource: 'PROVIDER_CUSTOM',
          sportDefinitionCode: 'ROAD_RUNNING',
          startTime: '2026-12-20T12:00:00.000Z',
          timezone: 'Asia/Shanghai',
        }),
      ).toEqual({ kind: 'literal', text: 'Run' });

      expect(
        resolveActivityTitleDescriptor({
          activityName: '__proto__',
          titleSource: null,
        }),
      ).toEqual({ kind: 'literal', text: '__proto__' });
    });

    it('uses fine-grained sportDefinitionCode and local period for AUTO and PROVIDER_DEFAULT', () => {
      const cases: Array<[string, string]> = [
        ['TREADMILL_RUNNING', 'treadmillRun'],
        ['TRAIL_RUNNING', 'trailRun'],
        ['INDOOR_CYCLING', 'indoorCycling'],
        ['VIRTUAL_CYCLING', 'virtualRide'],
        ['GRAVEL_CYCLING', 'gravelRide'],
        ['MOUNTAIN_BIKING', 'mountainBikeRide'],
        ['POOL_SWIMMING', 'poolSwim'],
        ['LAP_SWIMMING', 'poolSwim'],
        ['OPEN_WATER_SWIMMING', 'openWaterSwim'],
        ['STRENGTH_TRAINING', 'strength'],
        ['WALKING', 'walk'],
        ['HIKING', 'hike'],
        ['YOGA', 'yoga'],
        ['STRETCHING', 'stretchingMobility'],
        ['TAI_CHI', 'taiChi'],
      ];
      for (const [sportDefinitionCode, expectedSport] of cases) {
        expect(
          resolveActivityTitleDescriptor({
            activityName: 'Evening Run',
            titleSource: 'AUTO',
            sportDefinitionCode,
            startTime: '2026-12-20T12:00:00.000Z',
            timezone: 'Asia/Shanghai',
          }),
        ).toEqual({
          kind: 'localized',
          period: 'evening',
          sport: expectedSport,
        });
      }
    });

    it('falls back to pure sport descriptor when startTime or timezone is missing for standalone default', () => {
      expect(
        resolveActivityTitleDescriptor({
          activityName: 'Run',
          titleSource: 'PROVIDER_DEFAULT',
          sportDefinitionCode: 'TREADMILL_RUNNING',
          startTime: null,
          timezone: null,
        }),
      ).toEqual({
        kind: 'localized',
        period: null,
        sport: 'treadmillRun',
      });

      expect(
        resolveActivityTitleDescriptor({
          activityName: 'Run',
          titleSource: 'PROVIDER_DEFAULT',
          sportDefinitionCode: 'ROAD_RUNNING',
          startTime: '2026-12-20T12:00:00.000Z',
          timezone: null,
        }),
      ).toEqual({
        kind: 'localized',
        period: null,
        sport: 'run',
      });
    });

    it('returns untitled when both title and sport metadata are missing', () => {
      expect(
        resolveActivityTitleDescriptor({
          activityName: '   ',
          titleSource: 'AUTO',
          sportDefinitionCode: null,
          sportType: null,
        }),
      ).toEqual({ kind: 'untitled' });

      expect(
        resolveActivityTitleDescriptor({
          activityName: 'UNKNOWN',
          titleSource: null,
          sportType: 'RUN',
        }),
      ).toEqual({ kind: 'untitled' });
    });
  });

  describe('resolveMergedActivityTitle (full priority matrix)', () => {
    it('never overwrites USER_CUSTOM regardless of incoming source or sameSource', () => {
      for (const incomingSource of ACTIVITY_TITLE_SOURCES) {
        for (const sameSource of [true, false]) {
          const result = resolveMergedActivityTitle({
            existing: {
              activityName: 'My Race Effort',
              titleSource: 'USER_CUSTOM',
              originalTitle: 'Evening Run',
            },
            incoming: {
              activityName: 'Upstream Custom',
              titleSource: incomingSource,
              originalTitle: 'Upstream Custom',
            },
            sameSource,
          });
          expect(result).toEqual({
            activityName: 'My Race Effort',
            titleSource: 'USER_CUSTOM',
            originalTitle: 'Evening Run',
            changed: false,
          });
        }
      }
    });

    it('upgrades AUTO to PROVIDER_DEFAULT or PROVIDER_CUSTOM across sources', () => {
      expect(
        resolveMergedActivityTitle({
          existing: {
            activityName: 'Evening Run',
            titleSource: 'AUTO',
            originalTitle: null,
          },
          incoming: {
            activityName: 'Lunch Run',
            titleSource: 'PROVIDER_DEFAULT',
            originalTitle: 'Lunch Run',
          },
          sameSource: false,
        }),
      ).toEqual({
        activityName: 'Lunch Run',
        titleSource: 'PROVIDER_DEFAULT',
        originalTitle: 'Lunch Run',
        changed: true,
      });

      expect(
        resolveMergedActivityTitle({
          existing: {
            activityName: 'Evening Run',
            titleSource: 'AUTO',
            originalTitle: null,
          },
          incoming: {
            activityName: '奥森 10km 节奏跑',
            titleSource: 'PROVIDER_CUSTOM',
            originalTitle: '奥森 10km 节奏跑',
          },
          sameSource: false,
        }),
      ).toEqual({
        activityName: '奥森 10km 节奏跑',
        titleSource: 'PROVIDER_CUSTOM',
        originalTitle: '奥森 10km 节奏跑',
        changed: true,
      });
    });

    it('upgrades PROVIDER_DEFAULT to cross-source or same-source PROVIDER_CUSTOM, never downgrading to AUTO', () => {
      expect(
        resolveMergedActivityTitle({
          existing: {
            activityName: 'Run',
            titleSource: 'PROVIDER_DEFAULT',
            originalTitle: 'Run',
          },
          incoming: {
            activityName: 'Morning tempo with club',
            titleSource: 'PROVIDER_CUSTOM',
            originalTitle: 'Morning tempo with club',
          },
          sameSource: false,
        }),
      ).toEqual({
        activityName: 'Morning tempo with club',
        titleSource: 'PROVIDER_CUSTOM',
        originalTitle: 'Morning tempo with club',
        changed: true,
      });

      expect(
        resolveMergedActivityTitle({
          existing: {
            activityName: 'Run',
            titleSource: 'PROVIDER_DEFAULT',
            originalTitle: 'Run',
          },
          incoming: {
            activityName: 'Evening Run',
            titleSource: 'AUTO',
            originalTitle: null,
          },
          sameSource: false,
        }),
      ).toEqual({
        activityName: 'Run',
        titleSource: 'PROVIDER_DEFAULT',
        originalTitle: 'Run',
        changed: false,
      });
    });

    it('allows same-source upstream edits on PROVIDER_CUSTOM while blocking cross-source overrides and AUTO downgrades', () => {
      expect(
        resolveMergedActivityTitle({
          existing: {
            activityName: 'Old Strava Title',
            titleSource: 'PROVIDER_CUSTOM',
            originalTitle: 'Old Strava Title',
          },
          incoming: {
            activityName: 'Updated Strava Title',
            titleSource: 'PROVIDER_CUSTOM',
            originalTitle: 'Updated Strava Title',
          },
          sameSource: true,
        }),
      ).toEqual({
        activityName: 'Updated Strava Title',
        titleSource: 'PROVIDER_CUSTOM',
        originalTitle: 'Updated Strava Title',
        changed: true,
      });

      expect(
        resolveMergedActivityTitle({
          existing: {
            activityName: 'Strava Custom Title',
            titleSource: 'PROVIDER_CUSTOM',
            originalTitle: 'Strava Custom Title',
          },
          incoming: {
            activityName: 'Intervals Custom Title',
            titleSource: 'PROVIDER_CUSTOM',
            originalTitle: 'Intervals Custom Title',
          },
          sameSource: false,
        }),
      ).toEqual({
        activityName: 'Strava Custom Title',
        titleSource: 'PROVIDER_CUSTOM',
        originalTitle: 'Strava Custom Title',
        changed: false,
      });

      expect(
        resolveMergedActivityTitle({
          existing: {
            activityName: 'Strava Custom Title',
            titleSource: 'PROVIDER_CUSTOM',
            originalTitle: 'Strava Custom Title',
          },
          incoming: {
            activityName: 'Run',
            titleSource: 'PROVIDER_DEFAULT',
            originalTitle: 'Run',
          },
          sameSource: false,
        }),
      ).toEqual({
        activityName: 'Strava Custom Title',
        titleSource: 'PROVIDER_CUSTOM',
        originalTitle: 'Strava Custom Title',
        changed: false,
      });

      expect(
        resolveMergedActivityTitle({
          existing: {
            activityName: 'Strava Custom Title',
            titleSource: 'PROVIDER_CUSTOM',
            originalTitle: 'Strava Custom Title',
          },
          incoming: {
            activityName: 'Evening Run',
            titleSource: 'AUTO',
            originalTitle: null,
          },
          sameSource: true,
        }),
      ).toEqual({
        activityName: 'Strava Custom Title',
        titleSource: 'PROVIDER_CUSTOM',
        originalTitle: 'Strava Custom Title',
        changed: false,
      });
    });

    it('infers effective source for legacy rows with null titleSource to protect historical custom names', () => {
      expect(
        inferEffectiveActivityTitleSource({
          activityName: 'Evening Run',
          titleSource: null,
        }),
      ).toBe('AUTO');
      expect(
        inferEffectiveActivityTitleSource({
          activityName: 'Lunch Run',
          titleSource: null,
        }),
      ).toBe('PROVIDER_DEFAULT');
      expect(
        inferEffectiveActivityTitleSource({
          activityName: '上海 跑步',
          titleSource: null,
        }),
      ).toBe('PROVIDER_CUSTOM');

      // Legacy custom title is protected from cross-source default/custom overwrite
      expect(
        resolveMergedActivityTitle({
          existing: {
            activityName: '上海 跑步',
            titleSource: null,
            originalTitle: null,
          },
          incoming: {
            activityName: 'Run',
            titleSource: 'PROVIDER_DEFAULT',
            originalTitle: 'Run',
          },
          sameSource: false,
        }),
      ).toEqual({
        activityName: '上海 跑步',
        titleSource: 'PROVIDER_CUSTOM',
        originalTitle: null,
        changed: false,
      });

      // Legacy backend fallback title upgrades cleanly to PROVIDER_CUSTOM
      expect(
        resolveMergedActivityTitle({
          existing: {
            activityName: 'Evening Run',
            titleSource: null,
            originalTitle: null,
          },
          incoming: {
            activityName: '上海 跑步',
            titleSource: 'PROVIDER_CUSTOM',
            originalTitle: '上海 跑步',
          },
          sameSource: false,
        }),
      ).toEqual({
        activityName: '上海 跑步',
        titleSource: 'PROVIDER_CUSTOM',
        originalTitle: '上海 跑步',
        changed: true,
      });
    });
  });

  describe('resolveLinkedActivityTitleDisplay', () => {
    it('promotes linked workout name for AUTO and PROVIDER_DEFAULT titles', () => {
      expect(ACTIVITY_TITLE_MAX_LENGTH).toBe(200);

      expect(
        resolveLinkedActivityTitleDisplay({
          localizedActivityTitle: '晚间跑步',
          activityName: 'Evening Run',
          titleSource: 'AUTO',
          linkedWorkoutName: '  轻松跑 · 20 分钟  ',
        }),
      ).toEqual({
        primaryTitle: '轻松跑 · 20 分钟',
        secondaryTitle: '晚间跑步',
        usesLinkedWorkoutTitle: true,
        effectiveTitleSource: 'AUTO',
      });

      expect(
        resolveLinkedActivityTitleDisplay({
          localizedActivityTitle: '中午跑步',
          activityName: 'Lunch Run',
          titleSource: 'PROVIDER_DEFAULT',
          linkedWorkoutName: 'Tempo Run · 30 min',
        }),
      ).toEqual({
        primaryTitle: 'Tempo Run · 30 min',
        secondaryTitle: '中午跑步',
        usesLinkedWorkoutTitle: true,
        effectiveTitleSource: 'PROVIDER_DEFAULT',
      });

      // Legacy null titleSource with default fallback infers AUTO/PROVIDER_DEFAULT
      expect(
        resolveLinkedActivityTitleDisplay({
          localizedActivityTitle: '晚间跑步',
          activityName: 'Evening Run',
          titleSource: null,
          linkedWorkoutName: '轻松跑 · 20 分钟',
        }),
      ).toEqual({
        primaryTitle: '轻松跑 · 20 分钟',
        secondaryTitle: '晚间跑步',
        usesLinkedWorkoutTitle: true,
        effectiveTitleSource: 'AUTO',
      });

      // Suppresses redundant secondaryTitle when equal to linkedWorkoutName
      expect(
        resolveLinkedActivityTitleDisplay({
          localizedActivityTitle: '晚间跑步',
          activityName: 'Evening Run',
          titleSource: 'AUTO',
          linkedWorkoutName: '晚间跑步',
        }),
      ).toEqual({
        primaryTitle: '晚间跑步',
        secondaryTitle: null,
        usesLinkedWorkoutTitle: true,
        effectiveTitleSource: 'AUTO',
      });
    });

    it('keeps activity title primary for USER_CUSTOM, PROVIDER_CUSTOM, or unlinked activities', () => {
      expect(
        resolveLinkedActivityTitleDisplay({
          localizedActivityTitle: 'Evening Run',
          activityName: 'Evening Run',
          titleSource: 'USER_CUSTOM',
          linkedWorkoutName: '轻松跑 · 20 分钟',
        }),
      ).toEqual({
        primaryTitle: 'Evening Run',
        secondaryTitle: null,
        usesLinkedWorkoutTitle: false,
        effectiveTitleSource: 'USER_CUSTOM',
      });

      expect(
        resolveLinkedActivityTitleDisplay({
          localizedActivityTitle: '奥森 10km 节奏跑',
          activityName: '奥森 10km 节奏跑',
          titleSource: 'PROVIDER_CUSTOM',
          linkedWorkoutName: '节奏跑 · 40 分钟',
        }),
      ).toEqual({
        primaryTitle: '奥森 10km 节奏跑',
        secondaryTitle: null,
        usesLinkedWorkoutTitle: false,
        effectiveTitleSource: 'PROVIDER_CUSTOM',
      });

      // Legacy null titleSource with custom name stays primary
      expect(
        resolveLinkedActivityTitleDisplay({
          localizedActivityTitle: '奥森 10km 节奏跑',
          activityName: '奥森 10km 节奏跑',
          titleSource: null,
          linkedWorkoutName: '节奏跑 · 40 分钟',
        }),
      ).toEqual({
        primaryTitle: '奥森 10km 节奏跑',
        secondaryTitle: null,
        usesLinkedWorkoutTitle: false,
        effectiveTitleSource: 'PROVIDER_CUSTOM',
      });

      // Smooth fallback when unlinked
      expect(
        resolveLinkedActivityTitleDisplay({
          localizedActivityTitle: '晚间跑步',
          activityName: 'Evening Run',
          titleSource: 'AUTO',
          linkedWorkoutName: null,
        }),
      ).toEqual({
        primaryTitle: '晚间跑步',
        secondaryTitle: null,
        usesLinkedWorkoutTitle: false,
        effectiveTitleSource: 'AUTO',
      });
    });
  });

  describe('formatActivityLocalTimeHHmm and disambiguateDuplicateActivityTitles', () => {
    it('formats deterministic 24h HH:mm across IANA timezones, midnight 00:05, offsets, and naive times', () => {
      expect(
        formatActivityLocalTimeHHmm(
          '2026-12-20T11:08:00.000Z',
          'Asia/Shanghai',
        ),
      ).toBe('19:08');
      expect(
        formatActivityLocalTimeHHmm(
          '2026-12-20T16:05:00.000Z',
          'Asia/Shanghai',
        ),
      ).toBe('00:05');
      expect(
        formatActivityLocalTimeHHmm(
          '2026-12-20T05:05:00.000Z',
          'America/New_York',
        ),
      ).toBe('00:05');
      expect(
        formatActivityLocalTimeHHmm('2026-12-20T19:08:00+08:00', null),
      ).toBe('19:08');
      expect(formatActivityLocalTimeHHmm('2026-12-20T00:05:00', null)).toBe(
        '00:05',
      );
      expect(formatActivityLocalTimeHHmm('24:00', null)).toBe('00:00');
      expect(formatActivityLocalTimeHHmm('9:05', null)).toBe('09:05');

      // SSR-safe: missing timezone with UTC Z or Date never reads host clock
      expect(
        formatActivityLocalTimeHHmm('2026-12-20T11:08:00.000Z', null),
      ).toBeNull();
      expect(
        formatActivityLocalTimeHHmm(new Date('2026-12-20T11:08:00.000Z'), ''),
      ).toBeNull();
    });

    it('marks HH:mm only when 2+ items in the group share the same trimmed displayTitle', () => {
      const mixed = disambiguateDuplicateActivityTitles([
        {
          id: 'a1',
          displayTitle: '晚间跑步',
          startTime: '2026-12-20T11:08:00.000Z',
          timezone: 'Asia/Shanghai',
        },
        {
          id: 'a2',
          displayTitle: '  晚间跑步  ',
          startTime: '2026-12-20T12:15:00.000Z',
          timezone: 'Asia/Shanghai',
        },
        {
          id: 'a3',
          displayTitle: '上午骑行',
          startTime: '2026-12-20T01:30:00.000Z',
          timezone: 'Asia/Shanghai',
        },
      ]);

      expect(mixed.map((item) => [item.id, item.disambiguationTime])).toEqual([
        ['a1', '19:08'],
        ['a2', '20:15'],
        ['a3', null],
      ]);

      const single = disambiguateDuplicateActivityTitles([
        {
          id: 'only',
          displayTitle: '晚间跑步',
          startTime: '2026-12-20T11:08:00.000Z',
          timezone: 'Asia/Shanghai',
        },
      ]);
      expect(single[0].disambiguationTime).toBeNull();
    });
  });
});

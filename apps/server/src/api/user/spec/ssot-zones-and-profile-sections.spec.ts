import { describe, expect, it, jest } from '@jest/globals';
import {
  HeartRateZoneModel,
  MetricSource,
  PaceZoneModel,
  PowerZoneModel,
  SportType,
  UserFitnessMetricType,
  ZoneBase,
  ZoneType,
} from '@prisma/client';
import { AnalyzeContextBuilderService } from '@/analyze/context-builder.service';
import { CoachToolsService } from '@/api/ai/core/coach-tools.service';
import { PaceService } from '@/api/pace/pace.service';
import { generatePaceZonesFromProfile } from '@/api/pace/pace.utils';
import { PlanWriteSupport } from '@/api/plan/application/plan-write.support';
import { WorkoutPrescriptionService } from '@/api/workout/workout-prescription.service';
import { powerService } from '@/power/power.service';
import {
  DEFAULT_ZONE_MODELS,
  composeUserProfile,
} from '../composed-user-profile';
import { readProfileSections } from '../profile-sections.query';
import { resolveEffectiveZonesForSport } from '../resolved-zones.query';
import { UserService } from '../user.service';

const AS_OF = new Date('2026-12-20T12:00:00.000Z');

function createAnonymousFixtureMetrics() {
  return [
    {
      sport: SportType.UNKNOWN,
      type: UserFitnessMetricType.VO2_MAX,
      source: MetricSource.AUTO,
      value: 24.0883,
      value2: null,
      recordedAt: new Date('2026-12-20T11:39:00.000Z'),
      changeSource: 'ACTIVITY_AUTO',
      originProvider: null,
    },
    {
      sport: SportType.UNKNOWN,
      type: UserFitnessMetricType.MAX_HR,
      source: MetricSource.MANUAL,
      value: 200,
      value2: null,
      recordedAt: new Date('2026-12-15T08:00:00.000Z'),
      changeSource: 'USER_MANUAL',
      originProvider: null,
    },
    {
      sport: SportType.UNKNOWN,
      type: UserFitnessMetricType.RESTING_HR,
      source: MetricSource.MANUAL,
      value: 60,
      value2: null,
      recordedAt: new Date('2026-12-15T08:00:00.000Z'),
      changeSource: 'USER_MANUAL',
      originProvider: null,
    },
    {
      sport: SportType.RUN,
      type: UserFitnessMetricType.CP,
      source: MetricSource.AUTO,
      value: 127,
      value2: 7124,
      recordedAt: new Date('2026-11-16T08:00:00.000Z'),
      changeSource: 'ACTIVITY_AUTO',
      originProvider: null,
    },
    {
      sport: SportType.RUN,
      type: UserFitnessMetricType.FTP,
      source: MetricSource.AUTO,
      value: 120,
      value2: null,
      recordedAt: new Date('2026-11-16T08:00:00.000Z'),
      changeSource: 'ACTIVITY_AUTO',
      originProvider: null,
    },
  ];
}

function createMockTx(options: {
  profile?: Record<string, unknown> | null;
  settings?: Array<{ category: string; value: string; updatedAt: Date }>;
  fitnessMetrics?: Array<Omit<ReturnType<typeof createAnonymousFixtureMetrics>[number], 'sport' | 'type'> & {
    sport: SportType;
    type: UserFitnessMetricType;
  }>;
  zoneSettings?: Array<{
    sportType: SportType;
    zoneType: ZoneType;
    benchmark: ZoneBase | null;
    updatedAt: Date;
    changeSource: string | null;
    originProvider: string | null;
    zones: Array<{
      order: number;
      name: string | null;
      min: number | null;
      max: number | null;
    }>;
  }>;
}) {
  return {
    userProfile: {
      findUnique: jest.fn(async () => options.profile ?? null),
    },
    userSetting: {
      findMany: jest.fn(async () => options.settings ?? []),
    },
    userFitnessMetric: {
      findMany: jest.fn(async () => options.fitnessMetrics ?? []),
    },
    userZoneSetting: {
      findMany: jest.fn(async () => options.zoneSettings ?? []),
    },
  };
}

function createUserServiceMock(options: {
  profile?: ReturnType<typeof composeUserProfile>;
  zoneSettings?: Array<{
    sportType: SportType;
    zoneType: ZoneType;
    benchmark: ZoneBase | null;
    zones: Array<{ order: number; name: string; min?: number; max?: number }>;
  }>;
}) {
  const rows = options.zoneSettings ?? [];
  const findUnique = jest.fn(
    async ({
      where,
    }: {
      where: {
        userId_sportType_zoneType: {
          sportType: SportType;
          zoneType: ZoneType;
        };
      };
    }) => {
      const { sportType, zoneType } = where.userId_sportType_zoneType;
      return (
        rows.find(
          (row) => row.sportType === sportType && row.zoneType === zoneType,
        ) ?? null
      );
    },
  );
  const findMany = jest.fn(
    async ({
      where,
    }: {
      where: { sportType?: SportType; zoneType?: ZoneType };
    }) =>
      rows.filter(
        (row) =>
          (!where.sportType || row.sportType === where.sportType) &&
          (!where.zoneType || row.zoneType === where.zoneType),
      ),
  );
  const service = new UserService(
    { userZoneSetting: { findUnique, findMany } } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {
      zoneSettings: () => ({ findUnique, findMany }),
      settings: () => ({
        findUnique: jest.fn(async () => null),
        findMany: jest.fn(async () => []),
      }),
    } as never,
    {} as never,
    {
      observe: async (
        _userId: unknown,
        _tx: unknown,
        write: () => Promise<unknown>,
      ) => write(),
    } as never,
  );
  if (options.profile) {
    jest
      .spyOn(service, 'getComposedUserProfile')
      .mockResolvedValue(options.profile);
  }
  return service;
}

describe('SSOT training zones and profile sections regression suite', () => {
  it('resolves full RUN thresholds, preferences, and derived zones with bit-for-bit parity across UserService and AI Coach', async () => {
    const metrics = createAnonymousFixtureMetrics();
    const tx = createMockTx({
      profile: null,
      settings: [],
      fitnessMetrics: metrics,
      zoneSettings: [],
    });

    const resultWithoutSport = await readProfileSections(
      tx as never,
      'athlete-anon',
      AS_OF,
      ['preferences', 'pool', 'thresholds', 'zones'],
    );
    const resultWithRun = await readProfileSections(
      tx as never,
      'athlete-anon',
      AS_OF,
      ['preferences', 'pool', 'thresholds', 'zones'],
      'RUN',
    );

    // Preferences include defaults even when t_user_profile = 0
    expect(resultWithRun.preferences).toMatchObject({
      preferredSports: [],
      unitSystem: 'METRIC',
      zoneModels: {
        heartRate: HeartRateZoneModel.MHR,
        pace: PaceZoneModel.DANIELS,
        power: PowerZoneModel.FRIEL,
      },
      loadSources: ['HEART_RATE', 'POWER', 'PACE', 'SESSIONRPE'],
      updatedAt: null,
    });

    // Thresholds include VO2_MAX and RESTING_HR and mark RUN ready with default zone basis
    const runThresholds = resultWithRun.fitness?.find((f) => f.sport === 'RUN');
    expect(runThresholds?.status).toBe('READY');
    expect(runThresholds?.missing).toEqual([]);
    expect(runThresholds?.values).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'VO2_MAX',
          value: 24.0883,
          unit: 'ml/kg/min',
          source: 'AUTO',
          sourceSport: 'UNKNOWN',
        }),
        expect.objectContaining({
          type: 'RESTING_HR',
          value: 60,
          unit: 'bpm',
          source: 'MANUAL',
          sourceSport: 'UNKNOWN',
        }),
        expect.objectContaining({
          type: 'MAX_HR',
          value: 200,
          unit: 'bpm',
          source: 'MANUAL',
          sourceSport: 'UNKNOWN',
        }),
        expect.objectContaining({
          type: 'CP',
          value: 127,
          unit: 'W',
          source: 'AUTO',
          sourceSport: 'RUN',
        }),
        expect.objectContaining({
          type: 'FTP',
          value: 120,
          unit: 'W',
          source: 'AUTO',
          sourceSport: 'RUN',
        }),
      ]),
    );
    expect(runThresholds?.defaultZoneReadiness).toMatchObject({
      heartRate: true,
      pace: true,
      power: true,
    });

    // Both sport-omitted and sport='RUN' return identical RUN PACE, HEART_RATE, POWER groups
    expect(resultWithoutSport.zones).toEqual(resultWithRun.zones);
    expect(resultWithRun.zones).toHaveLength(3);

    const paceGroup = resultWithRun.zones?.find(
      (g) => g.sportType === SportType.RUN && g.zoneType === ZoneType.PACE,
    );
    const hrGroup = resultWithRun.zones?.find(
      (g) =>
        g.sportType === SportType.RUN && g.zoneType === ZoneType.HEART_RATE,
    );
    const powerGroup = resultWithRun.zones?.find(
      (g) => g.sportType === SportType.RUN && g.zoneType === ZoneType.POWER,
    );

    expect(paceGroup).toMatchObject({
      source: 'auto_estimated',
      model: PaceZoneModel.DANIELS,
      benchmark: ZoneBase.VO2MAX,
      benchmarkValue: 24.0883,
      benchmarkUnit: 'ml/kg/min',
      benchmarkSource: 'AUTO',
      unit: 'sec_per_meter',
      paceSemantics: 'LOWER_VALUE_IS_FASTER',
      updatedAt: null,
    });
    expect(paceGroup?.zones[0]).toMatchObject({
      order: 1,
      name: 'Z1 Easy (E)',
      displayRange: '9:17–11:38/km',
      paceRangePerKm: '9:17–11:38/km',
    });
    expect(paceGroup?.zones[1]).toMatchObject({
      order: 2,
      name: 'Z2 Marathon (M)',
      displayRange: '8:11–9:09/km',
      paceRangePerKm: '8:11–9:09/km',
    });

    expect(hrGroup).toMatchObject({
      source: 'default',
      model: HeartRateZoneModel.MHR,
      benchmark: ZoneBase.MHR,
      benchmarkValue: 200,
      benchmarkUnit: 'bpm',
      benchmarkSource: 'MANUAL',
      unit: 'bpm',
      updatedAt: null,
    });
    expect(hrGroup?.zones.map((z) => [z.min, z.max])).toEqual([
      [100, 120],
      [121, 140],
      [141, 160],
      [161, 180],
      [181, 250],
    ]);

    expect(powerGroup).toMatchObject({
      source: 'auto_estimated',
      model: PowerZoneModel.FRIEL,
      benchmark: ZoneBase.FTP,
      benchmarkValue: 120,
      benchmarkUnit: 'W',
      benchmarkSource: 'AUTO',
      unit: 'W',
      updatedAt: null,
    });
    expect(powerGroup?.zones).toHaveLength(7);

    // Bit-for-bit parity with UserService and AI Coach profile.zone_ranges
    const composedProfile = composeUserProfile({
      sport: SportType.RUN,
      base: null,
      bodyMetrics: [],
      fitnessMetrics: metrics,
      asOf: AS_OF,
    });
    const userService = createUserServiceMock({ profile: composedProfile });
    const [usPace, usHr, usPower] = await Promise.all([
      userService.getPaceZoneSettingResolved('athlete-anon', SportType.RUN),
      userService.getHeartRateZoneSetting('athlete-anon', SportType.RUN),
      userService.getPowerZoneSettingResolved('athlete-anon', SportType.RUN),
    ]);

    expect(usPace.model).toBe(PaceZoneModel.DANIELS);
    expect(usPower.model).toBe(PowerZoneModel.FRIEL);
    expect(paceGroup?.zones.map((z) => [z.min, z.max])).toEqual(
      usPace.zones.map((z) => [z.min ?? null, z.max ?? null]),
    );
    expect(hrGroup?.zones.map((z) => [z.min, z.max])).toEqual(
      usHr.zones.map((z) => [z.min ?? null, z.max ?? null]),
    );
    expect(powerGroup?.zones.map((z) => [z.min, z.max])).toEqual(
      usPower.zones.map((z) => [z.min ?? null, z.max ?? null]),
    );

    const coachTools: CoachToolsService = Object.create(CoachToolsService.prototype);
    jest.spyOn(coachTools, 'metricCurrent').mockResolvedValue({
      items: [],
    } as never);
    const coachRanges = await coachTools.zoneRangesProfile(
      {
        session: { user: { id: 'athlete-anon' } },
        userService,
        i18n: { t: (k: string) => k },
      } as never,
      { sportType: 'RUN' },
    );
    expect(paceGroup?.zones.map((z) => [z.min, z.max])).toEqual(
      coachRanges.pace.zones.map((z) => [z.min ?? null, z.max ?? null]),
    );
    expect(paceGroup?.zones[0].displayRange).toBe(
      coachRanges.pace.zones[0].displayRange,
    );
  });

  it('derives SWIM pace zones from CS when paceZoneModel is default DANIELS and populates SWIM CS/TP in AnalyzeContextBuilderService', async () => {
    const generated = generatePaceZonesFromProfile({ cs: 1.4 }, SportType.SWIM);
    expect(generated).not.toBeNull();
    expect(generated?.benchmark).toBe(ZoneBase.CS);
    expect(generated?.model).toBe('CS');
    expect(generated?.zones).toHaveLength(5);

    const tx = createMockTx({
      profile: null,
      fitnessMetrics: [
        {
          sport: SportType.SWIM,
          type: UserFitnessMetricType.CS,
          source: MetricSource.MANUAL,
          value: 1.4,
          value2: null,
          recordedAt: AS_OF,
          changeSource: 'USER_MANUAL',
          originProvider: null,
        },
      ],
    });
    const swimZones = await resolveEffectiveZonesForSport(
      tx as never,
      'swimmer-1',
      SportType.SWIM,
      AS_OF,
    );
    expect(swimZones).toHaveLength(1);
    expect(swimZones[0]).toMatchObject({
      sportType: SportType.SWIM,
      zoneType: ZoneType.PACE,
      source: 'default',
      model: 'CS',
      benchmark: ZoneBase.CS,
      benchmarkValue: 1.4,
      benchmarkUnit: 'm/s',
      benchmarkSource: 'MANUAL',
      unit: 'sec_per_meter',
      paceSemantics: 'LOWER_VALUE_IS_FASTER',
    });
    expect(swimZones[0].zones[0].displayRange).toContain('/100m');

    const contextBuilder = new AnalyzeContextBuilderService();
    const swimContext = contextBuilder.build({
      userId: 'swimmer-1',
      sportType: SportType.SWIM,
      userProfile: { cs: 1.4, tp: 1.35 },
      activityDate: AS_OF,
    });
    expect(swimContext.CS).toBe(1.4);
    expect(swimContext.TP).toBe(1.35);
  });

  it('falls back to explicit UNKNOWN heart-rate zones and converts percentages to absolute bpm for RUN', async () => {
    const savedAt = new Date('2026-12-10T00:00:00.000Z');
    const tx = createMockTx({
      profile: null,
      fitnessMetrics: [
        {
          sport: SportType.UNKNOWN,
          type: UserFitnessMetricType.MAX_HR,
          source: MetricSource.MANUAL,
          value: 200,
          value2: null,
          recordedAt: savedAt,
          changeSource: 'USER_MANUAL',
          originProvider: null,
        },
      ],
      zoneSettings: [
        {
          sportType: SportType.UNKNOWN,
          zoneType: ZoneType.HEART_RATE,
          benchmark: ZoneBase.MHR,
          updatedAt: savedAt,
          changeSource: 'USER_MANUAL',
          originProvider: null,
          zones: [
            { order: 1, name: 'Easy', min: 55, max: 65 },
            { order: 2, name: 'Endurance', min: 66, max: 75 },
          ],
        },
      ],
    });

    const result = await readProfileSections(
      tx as never,
      'athlete-hr-unknown',
      AS_OF,
      ['zones'],
      'RUN',
    );
    expect(result.zones).toHaveLength(1);
    expect(result.zones?.[0]).toMatchObject({
      sportType: SportType.RUN,
      zoneType: ZoneType.HEART_RATE,
      source: 'explicit',
      model: null,
      benchmark: ZoneBase.MHR,
      benchmarkValue: 200,
      benchmarkUnit: 'bpm',
      benchmarkSource: 'MANUAL',
      unit: 'bpm',
      updatedAt: savedAt,
    });
    expect(result.zones?.[0].zones).toEqual([
      { order: 1, name: 'Easy', min: 110, max: 130 },
      { order: 2, name: 'Endurance', min: 132, max: 150 },
    ]);
  });

  it('returns empty zones for a completely empty athlete so upper layers report NO_ZONES', async () => {
    const tx = createMockTx({
      profile: null,
      settings: [],
      fitnessMetrics: [],
      zoneSettings: [],
    });

    const withoutSport = await readProfileSections(
      tx as never,
      'empty-user',
      AS_OF,
      ['zones'],
    );
    const withRun = await readProfileSections(
      tx as never,
      'empty-user',
      AS_OF,
      ['zones'],
      'RUN',
    );

    expect(withoutSport.zones).toEqual([]);
    expect(withRun.zones).toEqual([]);
  });

  it('returns default zero-duration skeletons and benchmark for pace and power distributions when 0 activities exist', async () => {
    const profile = composeUserProfile({
      sport: SportType.RUN,
      base: null,
      bodyMetrics: [],
      fitnessMetrics: createAnonymousFixtureMetrics(),
      asOf: AS_OF,
    });
    const userService = createUserServiceMock({ profile });

    const paceService = new PaceService(
      {
        userZoneSetting: { findFirst: jest.fn(async () => null) },
      } as never,
      {} as never,
      {
        zones: () => ({ findMany: jest.fn(async () => []) }),
      } as never,
      userService,
    );
    const [paceDist] = await paceService.getPaceZonesDistribution(
      [{ start: '2026-12-01', end: '2026-12-07' }],
      'athlete-anon',
      SportType.RUN,
    );
    expect(paceDist.benchmark).toBe(ZoneBase.VO2MAX);
    expect(paceDist.zones).toHaveLength(5);
    expect(paceDist.zones[0]).toMatchObject({
      order: 1,
      name: 'Z1 Easy (E)',
      boundUnit: 'SEC_PER_KM',
      boundSource: 'SETTING_RESOLVED',
      duration: 0,
      percent: 0,
    });
    expect(paceDist.zones[0].min).toBeCloseTo(556.8, 1);
    expect(paceDist.zones[0].max).toBeCloseTo(698.4, 1);

    const pwrService = new powerService({} as never, {} as never, userService, {
      zones: () => ({ findMany: jest.fn(async () => []) }),
    } as never);
    const [powerDist] = await pwrService.getPowerZonesDistribution(
      [{ start: '2026-12-01', end: '2026-12-07' }],
      'athlete-anon',
      SportType.RUN,
    );
    expect(powerDist.benchmark).toBe(ZoneBase.FTP);
    expect(powerDist.zones).toHaveLength(7);
    expect(powerDist.zones[0]).toMatchObject({
      order: 1,
      name: 'Active Recovery',
      min: 0,
      max: 67,
      duration: 0,
      percent: 0,
    });
  });

  it('converts CYCLING dynamic speed zones from sec/m to km/h (KMH) in PlanWriteSupport and WorkoutPrescriptionService', () => {
    const prescriptionService = new WorkoutPrescriptionService();
    const resolved = prescriptionService.resolve({
      sportType: 'CYCLING',
      dimension: 'PACE',
      intent: {
        family: 'ENDURANCE',
        purpose: 'Tempo ride',
        source: 'AI_COACH',
      },
      zoneIndex: 1,
      zoneSetting: {
        benchmark: 'CUSTOM',
        zones: [{ order: 1, name: 'Z1', min: 0.1, max: 0.12 }],
      },
    });
    // 0.12 sec/m -> 3.6 / 0.12 = 30 km/h (slower), 0.10 sec/m -> 3.6 / 0.10 = 36 km/h (faster)
    expect(resolved.target).toMatchObject({
      kind: 'SPEED',
      value: 30,
      valueHigh: 36,
      unit: 'km/h',
    });

    const support = Object.create(PlanWriteSupport.prototype) as {
      getZoneTargetRange: (args: {
        zoneType: 'PACE' | 'HEART_RATE' | 'POWER';
        sportType: SportType;
        zone: { min?: number; max?: number; name?: string } | undefined;
      }) => {
        low?: number;
        high?: number;
        targetUnit: string;
        dbUnit: string;
      } | null;
    };
    const range = support.getZoneTargetRange({
      zoneType: 'PACE',
      sportType: SportType.CYCLING,
      zone: { min: 0.1, max: 0.12, name: 'Z1' },
    });
    expect(range).toEqual({
      low: 30,
      high: 36,
      targetUnit: 'km/h',
      dbUnit: 'KMH',
    });
  });

  it('fixes AI Coach profile.current models, profile.zones thresholds, and SWIM CS model preview', async () => {
    const composedProfile = composeUserProfile({
      sport: SportType.RUN,
      base: null,
      bodyMetrics: [],
      fitnessMetrics: createAnonymousFixtureMetrics(),
      asOf: AS_OF,
    });
    const userService = createUserServiceMock({ profile: composedProfile });
    const coachTools: CoachToolsService = Object.create(CoachToolsService.prototype);
    const ctx = {
      session: { user: { id: 'athlete-anon' } },
      userService,
      i18n: { t: (k: string) => k },
    } as never;

    const current = await coachTools.profileCurrent(ctx, { sportType: 'RUN' });
    expect(current.zones).toEqual({
      heartRateModel: DEFAULT_ZONE_MODELS.heartRate,
      paceModel: DEFAULT_ZONE_MODELS.pace,
      powerModel: DEFAULT_ZONE_MODELS.power,
    });

    const zonesProfile = await coachTools.zonesProfile(ctx, {
      sportType: 'RUN',
    });
    expect(zonesProfile).toMatchObject({
      heartRateZoneModel: HeartRateZoneModel.MHR,
      paceZoneModel: PaceZoneModel.DANIELS,
      powerZoneModel: PowerZoneModel.FRIEL,
      vo2max: 24.0883,
      tp: null,
      cs: null,
      maxHeartRate: 200,
      restingHeartRate: 60,
      ftp: 120,
      cp: 127,
    });

    // getZoneModelPreviews annotates CS benchmark for SWIM and generates CS zones
    const swimWithCs = createUserServiceMock({
      profile: composeUserProfile({
        sport: SportType.SWIM,
        base: null,
        bodyMetrics: [],
        fitnessMetrics: [
          {
            sport: SportType.SWIM,
            type: UserFitnessMetricType.CS,
            source: MetricSource.MANUAL,
            recordedAt: AS_OF,
            value: 1.4,
          },
        ],
        asOf: AS_OF,
      }),
    });
    const swimPreviewWithCs = await swimWithCs.getZoneModelPreviews(
      'swimmer-1',
      SportType.SWIM,
      ZoneType.PACE,
    );
    expect(swimPreviewWithCs.models.DANIELS.benchmark).toBe(ZoneBase.CS);
    expect(swimPreviewWithCs.models.DANIELS.zones).toHaveLength(5);

    const swimEmpty = createUserServiceMock({
      profile: composeUserProfile({
        sport: SportType.SWIM,
        base: null,
        bodyMetrics: [],
        fitnessMetrics: [],
        asOf: AS_OF,
      }),
    });
    const swimPreviewEmpty = await swimEmpty.getZoneModelPreviews(
      'swimmer-2',
      SportType.SWIM,
      ZoneType.PACE,
    );
    expect(swimPreviewEmpty.models.DANIELS).toMatchObject({
      benchmark: ZoneBase.CS,
      zones: [],
    });
  });
});

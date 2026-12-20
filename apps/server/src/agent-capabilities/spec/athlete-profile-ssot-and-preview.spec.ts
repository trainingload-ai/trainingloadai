import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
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
import type { PlanDeliverySnapshot } from '@/api/plan/application/plan-delivery-read.service';
import { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import { WorkoutModule } from '@/api/workout/workout.module';
import { profileOutput } from '../context/contract';
import { TrainingContextService } from '../context/training-context.service';
import type {
  DeliveryFactsProviderContext,
  WorkoutConversionExtraCompilersPort,
  WorkoutConversionResult,
} from '../ports/agent-capabilities-extensions.port';
import { PreviewConversion } from '../preview/conversion';
import { previewOutput } from '../preview/contract';
import { WorkoutPreviewService } from '../preview/workout-preview.service';

const AS_OF = new Date('2026-12-20T12:00:00.000Z');

function createContext(...scopes: string[]) {
  return {
    userId: 'athlete-anon',
    clientId: 'mcp-test-client',
    scopes,
    authChallenge: () => '',
    signal: new AbortController().signal,
  };
}

type FixtureMetricRow = {
  sport: SportType;
  type: UserFitnessMetricType;
  source: MetricSource;
  value: number;
  value2: number | null;
  recordedAt: Date;
  changeSource: string | null;
  originProvider: string | null;
};

function createAnonymousFixtureMetrics(): FixtureMetricRow[] {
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

function createProfileDbMock(options: {
  profile?: Record<string, unknown> | null;
  settings?: Array<{ category: string; value: string; updatedAt: Date }>;
  fitnessMetrics?: FixtureMetricRow[];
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
  const tx = {
    userBodyMetric: {
      findFirst: jest.fn(async () => ({ value: 'Asia/Shanghai' })),
    },
    userSetting: {
      findUnique: jest.fn(async () => null),
      findMany: jest.fn(async () => options.settings ?? []),
    },
    userProfile: {
      findUnique: jest.fn(async () => options.profile ?? null),
    },
    userFitnessMetric: {
      findMany: jest.fn(async () => options.fitnessMetrics ?? []),
    },
    userZoneSetting: {
      findMany: jest.fn(async () => options.zoneSettings ?? []),
    },
  };
  return {
    $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) =>
      fn(tx),
    ),
  };
}

/**
 * Minimal absolute-target compiler for testing extra-provider delivery preview
 * through the public WorkoutConversionExtraCompilersPort boundary.
 */
function createStrictAbsoluteTargetExtraCompilers(): WorkoutConversionExtraCompilersPort {
  const providerContext: DeliveryFactsProviderContext = {
    extraBindingParts: [null],
    resolveRegion: (_provider, connection) => connection.region,
    isAutomaticExportEnabled: () => true,
    resolveAuthEpoch: () => null,
    resolveBindingEpoch: () => undefined,
    isInFlight: () => false,
    isTrackedWorkout: () => false,
    assessUnavailable: () => [],
  };

  return {
    loadDeliveryFactsContext: async () => providerContext,
    compile: (
      provider,
      snapshot: PlanDeliverySnapshot,
    ): WorkoutConversionResult | null => {
      if (provider !== 'garmin') return null;
      if (snapshot.structure.kind !== 'ENDURANCE') {
        return { status: 'LOSSLESS', issues: [] };
      }
      const issues: WorkoutConversionResult['issues'] = [];
      snapshot.structure.blocks.forEach((block, blockIndex) => {
        const leaves = block.type === 'repeat' ? block.children : [block];
        leaves.forEach((leaf, leafIndex) => {
          leaf.steps.forEach((step, stepIndex) => {
            const target = step.primaryTargetMeta;
            if (!target || target.kind === 'NONE') return;
            const path =
              block.type === 'repeat'
                ? `structure.blocks[${blockIndex}].children[${leafIndex}].steps[${stepIndex}].primaryTargetMeta`
                : `structure.blocks[${blockIndex}].steps[${stepIndex}].primaryTargetMeta`;
            const hasRange = target.value != null || target.valueHigh != null;
            const unit = target.unit?.trim().toLowerCase() ?? '';
            const validUnit =
              (target.kind === 'HEART_RATE_ZONE' && unit === 'bpm') ||
              (target.kind === 'POWER_ZONE' && ['w', 'watts'].includes(unit)) ||
              (target.kind === 'SPEED' &&
                ['sec/km', 'sec/100m', 'km/h'].includes(unit));
            if (!hasRange || !validUnit) {
              issues.push({
                code: 'TARGET_RANGE_INVALID',
                path,
                severity: 'ERROR',
              });
            }
          });
        });
      });
      return {
        status: issues.length > 0 ? 'UNSUPPORTED' : 'LOSSLESS',
        issues,
      };
    },
  };
}

describe('Core get_athlete_profile SSOT contract and output validation', () => {
  it('returns limitations: [] with full thresholds, preferences, and derived RUN zones passing strict profileOutput schema', async () => {
    const db = createProfileDbMock({
      profile: null,
      settings: [],
      fitnessMetrics: createAnonymousFixtureMetrics(),
      zoneSettings: [],
    });
    const service = new TrainingContextService(
      db as never,
      {} as never,
      {} as never,
    );

    const raw = await service.profile(createContext('profile:read'), {
      sport: 'RUN',
    });
    const parsed = profileOutput.parse(raw);

    expect(parsed.limitations).toEqual([]);

    const prefs = parsed.items.find((item) => item.section === 'preferences');
    expect(prefs).toMatchObject({
      section: 'preferences',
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

    const thresholds = parsed.items.find(
      (item) => item.section === 'thresholds',
    );
    expect(thresholds).toMatchObject({
      section: 'thresholds',
      sport: 'RUN',
      status: 'READY',
      missing: [],
      defaultZoneReadiness: {
        heartRate: true,
        pace: true,
        power: true,
      },
    });
    if (thresholds?.section === 'thresholds') {
      expect(thresholds.values).toEqual(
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
    }

    const paceZones = parsed.items.filter(
      (item) => item.section === 'zones' && item.zoneType === 'PACE',
    );
    expect(paceZones).toHaveLength(5);
    expect(paceZones[0]).toMatchObject({
      sportType: 'RUN',
      zoneType: 'PACE',
      source: 'auto_estimated',
      model: 'DANIELS',
      benchmark: 'VO2MAX',
      benchmarkValue: 24.0883,
      benchmarkUnit: 'ml/kg/min',
      benchmarkSource: 'AUTO',
      unit: 'sec_per_meter',
      paceSemantics: 'LOWER_VALUE_IS_FASTER',
      updatedAt: null,
      order: 1,
      name: 'Z1 Easy (E)',
      displayRange: '9:17–11:38/km',
      paceRangePerKm: '9:17–11:38/km',
    });
    expect(paceZones[1]).toMatchObject({
      order: 2,
      name: 'Z2 Marathon (M)',
      displayRange: '8:11–9:09/km',
      paceRangePerKm: '8:11–9:09/km',
    });
    expect(paceZones[0]).not.toHaveProperty('fasterBoundFormatted');
    expect(paceZones[0]).not.toHaveProperty('slowerBoundFormatted');
    expect(paceZones[0]).not.toHaveProperty('fasterSecPerKm');
    expect(paceZones[0]).not.toHaveProperty('slowerSecPerKm');

    const hrZones = parsed.items.filter(
      (item) => item.section === 'zones' && item.zoneType === 'HEART_RATE',
    );
    expect(hrZones).toHaveLength(5);
    expect(hrZones[0]).toMatchObject({
      sportType: 'RUN',
      zoneType: 'HEART_RATE',
      source: 'default',
      model: 'MHR',
      benchmark: 'MHR',
      benchmarkValue: 200,
      benchmarkUnit: 'bpm',
      benchmarkSource: 'MANUAL',
      unit: 'bpm',
      updatedAt: null,
      min: 100,
      max: 120,
    });
    expect(hrZones[4]).toMatchObject({ min: 181, max: 250 });

    const powerZones = parsed.items.filter(
      (item) => item.section === 'zones' && item.zoneType === 'POWER',
    );
    expect(powerZones).toHaveLength(7);
    expect(powerZones[0]).toMatchObject({
      sportType: 'RUN',
      zoneType: 'POWER',
      source: 'auto_estimated',
      model: 'FRIEL',
      benchmark: 'FTP',
      benchmarkValue: 120,
      benchmarkUnit: 'W',
      benchmarkSource: 'AUTO',
      unit: 'W',
      updatedAt: null,
    });
  });

  it('derives SWIM pace zones from CS without reporting NO_ZONES', async () => {
    const db = createProfileDbMock({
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
    const service = new TrainingContextService(
      db as never,
      {} as never,
      {} as never,
    );

    const parsed = profileOutput.parse(
      await service.profile(createContext('profile:read'), { sport: 'SWIM' }),
    );
    expect(parsed.limitations).toEqual([]);
    const swimPace = parsed.items.filter(
      (item) =>
        item.section === 'zones' &&
        item.sportType === 'SWIM' &&
        item.zoneType === 'PACE',
    );
    expect(swimPace).toHaveLength(5);
    expect(swimPace[0]).toMatchObject({
      source: 'default',
      model: 'CS',
      benchmark: 'CS',
      benchmarkValue: 1.4,
      benchmarkUnit: 'm/s',
      paceSemantics: 'LOWER_VALUE_IS_FASTER',
    });
  });

  it('resolves explicit UNKNOWN heart-rate percentage zones to absolute bpm for RUN', async () => {
    const savedAt = new Date('2026-12-10T00:00:00.000Z');
    const db = createProfileDbMock({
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
            { order: 2, name: 'Aerobic', min: 66, max: 75 },
          ],
        },
      ],
    });
    const service = new TrainingContextService(
      db as never,
      {} as never,
      {} as never,
    );

    const parsed = profileOutput.parse(
      await service.profile(createContext('profile:read'), {
        sport: 'RUN',
        sections: ['zones'],
      }),
    );
    expect(parsed.limitations).toEqual([]);
    expect(parsed.items).toEqual([
      expect.objectContaining({
        section: 'zones',
        sportType: 'RUN',
        zoneType: 'HEART_RATE',
        source: 'explicit',
        model: null,
        benchmark: 'MHR',
        benchmarkValue: 200,
        unit: 'bpm',
        updatedAt: savedAt.toISOString(),
        order: 1,
        name: 'Easy',
        min: 110,
        max: 130,
      }),
      expect.objectContaining({
        section: 'zones',
        sportType: 'RUN',
        zoneType: 'HEART_RATE',
        source: 'explicit',
        order: 2,
        name: 'Aerobic',
        min: 132,
        max: 150,
      }),
    ]);
  });

  it('still reports NO_ZONES when athlete has neither saved zones nor threshold metrics', async () => {
    const db = createProfileDbMock({
      profile: null,
      settings: [],
      fitnessMetrics: [],
      zoneSettings: [],
    });
    const service = new TrainingContextService(
      db as never,
      {} as never,
      {} as never,
    );

    const parsed = profileOutput.parse(
      await service.profile(createContext('profile:read'), {
        sections: ['zones'],
      }),
    );
    expect(parsed.items).toEqual([]);
    expect(parsed.limitations).toEqual(['NO_ZONES']);
  });
});

describe('WorkoutPreviewService dynamic zone expansion for platform conversion', () => {
  let definitions: WorkoutDefinitionService;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      imports: [WorkoutModule],
    })
      .useMocker(() => ({}))
      .compile();
    definitions = mod.get(WorkoutDefinitionService);
  });

  function createPreviewHarness(options: {
    fitnessMetrics: FixtureMetricRow[];
    provider?: 'garmin' | 'intervals_icu';
    extraCompilers?: WorkoutConversionExtraCompilersPort;
  }) {
    const provider = options.provider ?? 'garmin';
    const connectionId = provider === 'garmin' ? 'garmin-1' : 'intervals-1';
    const conversion = new PreviewConversion(options.extraCompilers);
    const config = new ConfigService({});
    const tx = {
      $executeRaw: jest.fn(async () => 0),
      $queryRaw: jest.fn(async () => []),
      externalProviderConnection: {
        findMany: jest.fn(async () => [
          {
            id: connectionId,
            provider,
            status: 'ACTIVE',
            region: 'international',
            externalAthleteId: 'ath-1',
            metadata: {
              planSync: { exportPlannedWorkouts: true },
            },
            updatedAt: new Date('2026-12-19T00:00:00.000Z'),
            planSyncState: null,
          },
        ]),
      },
      planWorkoutExternalMapping: {
        findMany: jest.fn(async () => []),
      },
      userSetting: {
        findUnique: jest.fn(async () => ({ value: 'METRIC' })),
        findMany: jest.fn(async () => []),
      },
      userProfile: {
        findUnique: jest.fn(async () => null),
      },
      userFitnessMetric: {
        findMany: jest.fn(async () => options.fitnessMetrics),
      },
      userZoneSetting: {
        findMany: jest.fn(async () => []),
      },
    };
    const db = {
      $transaction: jest.fn(
        async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
      ),
    };
    const plans = {
      previewCalendar: jest.fn(
        async (
          _userId: string,
          args: {
            edits: Array<{
              toDate?: string;
              workout?: {
                name: string;
                sportType: string;
                durationSeconds: number | null;
              } | null;
            }>;
          },
        ) => ({
          timezone: 'Asia/Shanghai',
          today: '2026-12-20',
          planId: 'plan-1',
          weeklyLoad: [],
          markerResults: [],
          edits: args.edits.map((edit, index) => ({
            index,
            before: null,
            after: {
              date: edit.toDate ?? '2026-12-21',
              name: edit.workout?.name ?? 'Session',
              sportType: edit.workout?.sportType ?? 'RUN',
              durationSeconds: edit.workout?.durationSeconds ?? null,
            },
            candidates: [],
            neighbors: [],
            unpairedActivityIds: [],
            blockers: [],
          })),
        }),
      ),
    };
    const service = new WorkoutPreviewService(
      db as never,
      plans as never,
      definitions,
      {} as never,
      conversion,
      config,
      options.extraCompilers,
    );
    return { service, conversion, connectionId };
  }

  it.each([
    ['pace z1', 'RUN'],
    ['hr z2', 'RUN'],
    ['power z2', 'RUN'],
  ])(
    'expands dynamic %s target for external delivery preview without TARGET_RANGE_INVALID or UNRESOLVED_RELATIVE_TARGET',
    async (targetText, sportType) => {
      const { service, conversion, connectionId } = createPreviewHarness({
        fitnessMetrics: createAnonymousFixtureMetrics(),
        provider: 'garmin',
        extraCompilers: createStrictAbsoluteTargetExtraCompilers(),
      });
      const assessSpy = jest.spyOn(conversion, 'assess');
      try {
        const result = previewOutput.parse(
          await service.read(createContext('plan:read', 'profile:read'), {
            edits: [
              {
                type: 'add',
                clientWorkoutKey: `key-${targetText.replace(/\s+/g, '-')}`,
                toDate: '2026-12-21',
                workout: {
                  name: `Dynamic ${targetText}`,
                  sportType: sportType as 'RUN',
                  workoutText: `work 30m ${targetText}`,
                },
              },
            ],
            delivery: { mode: 'only', targets: [connectionId] },
          }),
        );

        expect(result.canSubmit).toBe(true);
        expect(result.blockers).toEqual([]);
        const platform = result.items.find(
          (item) => item.section === 'platform',
        );
        expect(platform).toMatchObject({
          section: 'platform',
          provider: 'garmin',
          selected: true,
          compatibility: 'LOSSLESS',
          blockers: [],
        });
        expect(
          result.items.filter((item) => item.section === 'difference'),
        ).toEqual([]);

        const lastSnapshot = assessSpy.mock.calls.at(-1)?.[1];
        expect(lastSnapshot?.structure.kind).toBe('ENDURANCE');
        if (lastSnapshot?.structure.kind === 'ENDURANCE') {
          const block = lastSnapshot.structure.blocks[0];
          const step =
            block.type === 'repeat'
              ? block.children[0].steps[0]
              : block.steps[0];
          if (targetText === 'pace z1') {
            expect(step.primaryTargetMeta).toMatchObject({
              kind: 'SPEED',
              unit: 'sec/km',
              resolutionMode: 'DYNAMIC_ZONE',
            });
            // VO2_MAX = 24.0883 -> Z1 Easy (E): 556.80s/km (9:17) to 698.36s/km (11:38)
            expect(step.primaryTargetMeta?.value).toBeCloseTo(556.803, 2);
            expect(step.primaryTargetMeta?.valueHigh).toBeCloseTo(698.363, 2);
          } else if (targetText === 'hr z2') {
            expect(step.primaryTargetMeta).toMatchObject({
              kind: 'HEART_RATE_ZONE',
              unit: 'bpm',
              value: 121,
              valueHigh: 140,
              resolutionMode: 'DYNAMIC_ZONE',
            });
          } else {
            expect(step.primaryTargetMeta).toMatchObject({
              kind: 'POWER_ZONE',
              unit: 'W',
              value: 67,
              valueHigh: 91,
              resolutionMode: 'DYNAMIC_ZONE',
            });
          }
        }
      } finally {
        assessSpy.mockRestore();
      }
    },
  );

  it('does not fabricate numbers when athlete has no zones for a dynamic pace z1 target', async () => {
    const { service, connectionId } = createPreviewHarness({
      fitnessMetrics: [],
      provider: 'garmin',
      extraCompilers: createStrictAbsoluteTargetExtraCompilers(),
    });
    const result = previewOutput.parse(
      await service.read(createContext('plan:read', 'profile:read'), {
        edits: [
          {
            type: 'add',
            clientWorkoutKey: 'key-no-zones',
            toDate: '2026-12-21',
            workout: {
              name: 'No Zones Easy Run',
              sportType: 'RUN',
              workoutText: 'work 30m pace z1',
            },
          },
        ],
        delivery: { mode: 'only', targets: [connectionId] },
      }),
    );

    expect(result.canSubmit).toBe(false);
    expect(result.blockers).toContain('UNSUPPORTED_WORKOUT');
    expect(result.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          section: 'difference',
          code: 'TARGET_RANGE_INVALID',
          severity: 'ERROR',
        }),
      ]),
    );
  });

  it('compiles expanded dynamic pace and power targets losslessly with native intervals_icu compiler and flags missing zones', async () => {
    const withZones = createPreviewHarness({
      fitnessMetrics: createAnonymousFixtureMetrics(),
      provider: 'intervals_icu',
    });
    const resolvedPreview = previewOutput.parse(
      await withZones.service.read(createContext('plan:read', 'profile:read'), {
        edits: [
          {
            type: 'add',
            clientWorkoutKey: 'key-intervals-pace-z1',
            toDate: '2026-12-21',
            workout: {
              name: 'Intervals Easy Run',
              sportType: 'RUN',
              workoutText: 'work 30m pace z1',
            },
          },
        ],
        delivery: { mode: 'only', targets: [withZones.connectionId] },
      }),
    );
    const resolvedPlatform = resolvedPreview.items.find(
      (item) => item.section === 'platform',
    );
    expect(resolvedPlatform).toMatchObject({
      section: 'platform',
      provider: 'intervals_icu',
      selected: true,
      compatibility: 'LOSSLESS',
    });
    expect(
      resolvedPreview.items.filter((item) => item.section === 'difference'),
    ).toEqual([]);

    const withoutZones = createPreviewHarness({
      fitnessMetrics: [],
      provider: 'intervals_icu',
    });
    const unresolvedPreview = previewOutput.parse(
      await withoutZones.service.read(
        createContext('plan:read', 'profile:read'),
        {
          edits: [
            {
              type: 'add',
              clientWorkoutKey: 'key-intervals-no-zones',
              toDate: '2026-12-21',
              workout: {
                name: 'Intervals Unresolved Run',
                sportType: 'RUN',
                workoutText: 'work 30m pace z1',
              },
            },
          ],
          delivery: { mode: 'only', targets: [withoutZones.connectionId] },
        },
      ),
    );
    expect(unresolvedPreview.blockers).toContain('UNSUPPORTED_WORKOUT');
    expect(unresolvedPreview.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          section: 'difference',
          code: 'TARGET_RANGE_INVALID',
          severity: 'ERROR',
        }),
      ]),
    );
  });

  it('expands SWIM dynamic pace z1 target to sec/100m using CS zones', async () => {
    const { service, conversion, connectionId } = createPreviewHarness({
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
      provider: 'garmin',
      extraCompilers: createStrictAbsoluteTargetExtraCompilers(),
    });
    const assessSpy = jest.spyOn(conversion, 'assess');
    try {
      const result = previewOutput.parse(
        await service.read(createContext('plan:read', 'profile:read'), {
          edits: [
            {
              type: 'add',
              clientWorkoutKey: 'key-swim-pace-z1',
              toDate: '2026-12-21',
              workout: {
                name: 'Swim Aerobic',
                sportType: 'SWIM',
                workoutText: 'work 1000meters pace z1',
              },
            },
          ],
          delivery: { mode: 'only', targets: [connectionId] },
        }),
      );
      expect(result.canSubmit).toBe(true);
      const lastSnapshot = assessSpy.mock.calls.at(-1)?.[1];
      expect(lastSnapshot?.structure.kind).toBe('ENDURANCE');
      if (lastSnapshot?.structure.kind === 'ENDURANCE') {
        const block = lastSnapshot.structure.blocks[0];
        const step =
          block.type === 'repeat' ? block.children[0].steps[0] : block.steps[0];
        expect(step.primaryTargetMeta).toMatchObject({
          kind: 'SPEED',
          unit: 'sec/100m',
          resolutionMode: 'DYNAMIC_ZONE',
        });
        expect(step.primaryTargetMeta?.value).toBeGreaterThan(0);
      }
    } finally {
      assessSpy.mockRestore();
    }
  });
});

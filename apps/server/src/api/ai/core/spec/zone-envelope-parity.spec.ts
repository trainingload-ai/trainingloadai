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
import type { FitnessAssessmentResult } from '@shared/fitness-assessment';
import {
  previewZonesWithProposedMetric,
  resolveZonesWithAnchorEnvelope,
  validateZoneOverrideInput,
  type SavedZoneSettingRow,
} from '@/api/user/resolved-zones.query';
import { CoachToolsService } from '../coach-tools.service';
import { validateAiToolInput, type AiToolContext } from '../tool.types';
import { zoneRangesProfileTool } from '../tools/zoneRangesProfile.tool';
import { fitnessCalculateTool } from '../tools/fitnessAssessment.tools';
import { metricProposeMutationTool } from '../tools/mutationUserFitnessMetric.tool';

type MockDbConfig = {
  profile: {
    heartRateZoneModel?: HeartRateZoneModel | null;
    paceZoneModel?: PaceZoneModel | null;
    powerZoneModel?: PowerZoneModel | null;
    preferredSports?: SportType[];
    loadSources?: string[];
  };
  fitnessMetrics: Array<{
    sport: SportType;
    type: UserFitnessMetricType;
    source: MetricSource;
    value: number;
    value2?: number | null;
    recordedAt: Date;
    createdAt?: Date;
  }>;
  savedSettings?: SavedZoneSettingRow[];
  unitSystem: 'METRIC' | 'IMPERIAL';
  swimPoolLength?: number;
  swimPoolLengthUnit?: 'METER' | 'YARD';
  timezone?: string;
};

function createReadOnlyPrismaMock(cfg: MockDbConfig) {
  const writeSpy = jest.fn(() => {
    throw new Error('Unexpected database write during read-only zone preview');
  });

  const settingRows: Array<{ category: string; value: string }> = [
    { category: 'UNIT_SYSTEM', value: cfg.unitSystem },
  ];
  if (cfg.swimPoolLength !== undefined) {
    settingRows.push({
      category: 'SWIM_POOL_LENGTH',
      value: String(cfg.swimPoolLength),
    });
  }
  if (cfg.swimPoolLengthUnit !== undefined) {
    settingRows.push({
      category: 'SWIM_POOL_LENGTH_UNIT',
      value: cfg.swimPoolLengthUnit,
    });
  }

  const prisma = {
    $transaction: writeSpy,
    userProfile: {
      findUnique: jest.fn(async () => ({
        preferredSports: (cfg.profile.preferredSports ?? [SportType.RUN]).join(
          ',',
        ),
        loadSources: (cfg.profile.loadSources ?? ['PACE']).join(','),
        heartRateZoneModel:
          cfg.profile.heartRateZoneModel ?? HeartRateZoneModel.MHR,
        paceZoneModel: cfg.profile.paceZoneModel ?? PaceZoneModel.FRIEL,
        powerZoneModel: cfg.profile.powerZoneModel ?? PowerZoneModel.FRIEL,
      })),
      update: writeSpy,
      upsert: writeSpy,
    },
    userFitnessMetric: {
      findMany: jest.fn(async () =>
        cfg.fitnessMetrics.map((m) => ({
          ...m,
          value2: m.value2 ?? null,
          createdAt: m.createdAt ?? m.recordedAt,
        })),
      ),
      create: writeSpy,
      update: writeSpy,
      upsert: writeSpy,
      delete: writeSpy,
    },
    userZoneSetting: {
      findMany: jest.fn(async (args?: { where?: { sportType?: unknown } }) => {
        const all = cfg.savedSettings ?? [];
        const filter = args?.where?.sportType;
        if (!filter) return all;
        if (typeof filter === 'string') {
          return all.filter((row) => row.sportType === filter);
        }
        if (
          typeof filter === 'object' &&
          filter !== null &&
          'in' in filter &&
          Array.isArray((filter as { in: unknown[] }).in)
        ) {
          const allowed = new Set((filter as { in: string[] }).in);
          return all.filter((row) => allowed.has(row.sportType));
        }
        return all;
      }),
      create: writeSpy,
      update: writeSpy,
      upsert: writeSpy,
      delete: writeSpy,
    },
    userSetting: {
      findMany: jest.fn(async () => settingRows),
    },
    userBodyMetric: {
      findFirst: jest.fn(async () => ({ value: cfg.timezone ?? 'UTC' })),
    },
  };

  return { prisma, writeSpy };
}

function createSharedContext(
  cfg: MockDbConfig,
  options: { prompt: string; now?: Date },
) {
  const { prisma, writeSpy } = createReadOnlyPrismaMock(cfg);
  const now = options.now ?? new Date('2027-01-02T12:00:00.000Z');
  const service = new CoachToolsService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const pendingProposals = {
    createProposal: jest.fn(async (args: Record<string, unknown>) => ({
      id: 'prop-1',
      category: args.category,
      decisionType: 'ENTITY_FITNESS_METRIC_MUTATION',
      state: 'PROPOSED',
      summary: args.summary,
      rationale: args.rationale ?? null,
      payload: args.payload,
      createdAt: now.toISOString(),
    })),
  };
  const ctx = {
    session: { user: { id: 'athlete-parity-1' } },
    sid: 'session-parity-1',
    branchId: null,
    lang: 'en',
    currentTurnStartedAt: now,
    currentTurnCalendar: {
      date: '2027-01-02',
      timezone: cfg.timezone ?? 'UTC',
    },
    currentUserPrompt: options.prompt,
    i18n: { t: (key: string) => key },
    prisma,
    coachTools: service,
    pendingProposals,
    userService: {
      getPreferredTimezone: jest.fn(async () => cfg.timezone ?? 'UTC'),
      getUnitSystem: jest.fn(async () => cfg.unitSystem),
      getDefaultSwimPool: jest.fn(async () => ({
        poolLength: cfg.swimPoolLength ?? 25,
        poolLengthUnit:
          cfg.swimPoolLengthUnit ??
          (cfg.unitSystem === 'IMPERIAL' ? 'YARD' : 'METER'),
        isCustomConfigured: Boolean(cfg.swimPoolLengthUnit),
      })),
      listRecordedFitnessMetricSports: jest.fn(async () => []),
      getComposedUserProfile: jest.fn(async () => ({
        timezone: cfg.timezone ?? 'UTC',
        heartRateZoneModel:
          cfg.profile.heartRateZoneModel ?? HeartRateZoneModel.MHR,
        paceZoneModel: cfg.profile.paceZoneModel ?? PaceZoneModel.FRIEL,
        powerZoneModel: cfg.profile.powerZoneModel ?? PowerZoneModel.FRIEL,
      })),
      getFitnessMetricPairs: jest.fn(async () => ({
        effective: {},
        effectiveDetails: {},
        manual: {},
        estimated: {},
        automatic: {},
      })),
      listAutoUpdateConfigs: jest.fn(async () => []),
      isAutoUpdateMetricSupported: jest.fn(() => true),
      getFitnessMetricValidationContext: jest.fn(async () => ({})),
    },
    users: {
      fitnessMetrics: () => ({
        findFirst: jest.fn(async () => null),
      }),
    },
  } as unknown as AiToolContext;

  return { ctx, prisma, writeSpy, pendingProposals };
}

describe('Zone envelope cross-tool parity (D-P0-3, D-P1-14, D-P1-15, D-P1-17)', () => {
  const matrixCases: Array<{
    label: string;
    sport: SportType;
    unitSystem: 'METRIC' | 'IMPERIAL';
    swimPoolLengthUnit?: 'METER' | 'YARD';
    zoneKey: 'pace' | 'power';
    metricType: UserFitnessMetricType;
    proposedValue: number;
    metricUnit: 'W' | 'm/s';
    override: Record<string, unknown>;
    mutationInput: Record<string, unknown>;
    prompt: string;
    expectedDisplaySubstring: string;
  }> = [
    {
      label: 'RUN × METRIC (TP 4:40/km)',
      sport: SportType.RUN,
      unitSystem: 'METRIC',
      zoneKey: 'pace',
      metricType: UserFitnessMetricType.TP,
      proposedValue: Number((1000 / 280).toFixed(6)),
      metricUnit: 'm/s',
      override: { thresholdPaceSecPerKm: 280 },
      mutationInput: {
        metricType: 'TP',
        sportType: 'RUN',
        paceText: '4:40/km',
      },
      prompt: 'Update my running threshold pace to 4:40/km',
      expectedDisplaySubstring: '/km',
    },
    {
      label: 'RUN × IMPERIAL (TP 4:40/km -> /mi)',
      sport: SportType.RUN,
      unitSystem: 'IMPERIAL',
      zoneKey: 'pace',
      metricType: UserFitnessMetricType.TP,
      proposedValue: Number((1000 / 280).toFixed(6)),
      metricUnit: 'm/s',
      override: { thresholdPaceSecPerKm: 280 },
      mutationInput: {
        metricType: 'TP',
        sportType: 'RUN',
        paceText: '4:40/km',
      },
      prompt: 'Update my running threshold pace to 4:40/km',
      expectedDisplaySubstring: '/mi',
    },
    {
      label: 'CYCLING × METRIC (FTP 260 W)',
      sport: SportType.CYCLING,
      unitSystem: 'METRIC',
      zoneKey: 'power',
      metricType: UserFitnessMetricType.FTP,
      proposedValue: 260,
      metricUnit: 'W',
      override: { ftpWatts: 260 },
      mutationInput: { metricType: 'FTP', sportType: 'CYCLING', value: 260 },
      prompt: 'Update my cycling FTP to 260 W',
      expectedDisplaySubstring: ' W',
    },
    {
      label: 'CYCLING × IMPERIAL (FTP 260 W)',
      sport: SportType.CYCLING,
      unitSystem: 'IMPERIAL',
      zoneKey: 'power',
      metricType: UserFitnessMetricType.FTP,
      proposedValue: 260,
      metricUnit: 'W',
      override: { ftpWatts: 260 },
      mutationInput: { metricType: 'FTP', sportType: 'CYCLING', value: 260 },
      prompt: 'Update my cycling FTP to 260 W',
      expectedDisplaySubstring: ' W',
    },
    {
      label: 'SWIM × METRIC × 25 YARD pool (CS -> /100yd)',
      sport: SportType.SWIM,
      unitSystem: 'METRIC',
      swimPoolLengthUnit: 'YARD',
      zoneKey: 'pace',
      metricType: UserFitnessMetricType.CS,
      proposedValue: Number((91.44 / 95).toFixed(6)),
      metricUnit: 'm/s',
      override: { thresholdPaceSecPer100yd: 95 },
      mutationInput: {
        metricType: 'CS',
        sportType: 'SWIM',
        paceText: '1:35/100yd',
      },
      prompt: 'Update my swimming critical swim speed to 1:35/100yd',
      expectedDisplaySubstring: '/100yd',
    },
    {
      label: 'SWIM × IMPERIAL × 25 METER pool (CS -> /100m)',
      sport: SportType.SWIM,
      unitSystem: 'IMPERIAL',
      swimPoolLengthUnit: 'METER',
      zoneKey: 'pace',
      metricType: UserFitnessMetricType.CS,
      proposedValue: 1.0,
      metricUnit: 'm/s',
      override: { thresholdPaceSecPer100m: 100 },
      mutationInput: {
        metricType: 'CS',
        sportType: 'SWIM',
        paceText: '1:40/100m',
      },
      prompt: 'Update my swimming critical swim speed to 1:40/100m',
      expectedDisplaySubstring: '/100m',
    },
  ];

  it.each(matrixCases)(
    'produces 100% byte-identical zone boundaries & anchors across profile.zone_ranges(override), fitness.calculate, and metric.propose_mutation for $label',
    async (tc) => {
      const cfg: MockDbConfig = {
        profile: {
          paceZoneModel:
            tc.sport === SportType.SWIM
              ? PaceZoneModel.DANIELS
              : PaceZoneModel.FRIEL,
          powerZoneModel: PowerZoneModel.FRIEL,
          heartRateZoneModel: HeartRateZoneModel.MHR,
        },
        fitnessMetrics: [
          {
            sport: tc.sport,
            type: tc.metricType,
            source: MetricSource.MANUAL,
            value:
              tc.metricType === UserFitnessMetricType.FTP
                ? 220
                : tc.sport === SportType.SWIM
                  ? 0.9
                  : 3.1,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
          },
        ],
        unitSystem: tc.unitSystem,
        swimPoolLength: 25,
        swimPoolLengthUnit: tc.swimPoolLengthUnit,
      };
      const { ctx, writeSpy } = createSharedContext(cfg, { prompt: tc.prompt });

      // 1) profile.zone_ranges(override) — strictly read-only, zero DB writes, no card
      const validOverride = await validateAiToolInput(
        zoneRangesProfileTool,
        ctx,
        {
          sportType: tc.sport,
          presentCard: true,
          override: tc.override,
        },
      );
      expect(validOverride).toEqual({ ok: true });

      const zoneRangesOut = await zoneRangesProfileTool.execute(ctx, {
        sportType: tc.sport,
        presentCard: true,
        override: tc.override,
      });
      const zoneRangesSummary = await zoneRangesProfileTool.summarizeForModel!({
        ctx,
        input: {
          sportType: tc.sport,
          presentCard: true,
          override: tc.override,
        },
        output: zoneRangesOut,
      });
      expect(writeSpy).not.toHaveBeenCalled();
      expect(zoneRangesOut.isOverridePreview).toBe(true);
      expect(zoneRangesOut.metricCard).toBeUndefined();
      expect(
        (zoneRangesSummary as { cardPresented?: boolean }).cardPresented,
      ).toBe(false);

      // 2) metric.propose_mutation
      const mutationValid = await validateAiToolInput(
        metricProposeMutationTool,
        ctx,
        tc.mutationInput as never,
      );
      expect(mutationValid).toEqual({ ok: true });
      const mutationOut = await metricProposeMutationTool.execute(
        ctx,
        tc.mutationInput as never,
      );

      // 3) fitness.calculate
      const assessmentFixture = {
        kind: 'fitness_assessment_result',
        schemaVersion: 1,
        taskId: 'task-1',
        taskRevision: 1,
        calculationId: 'calc-parity-1',
        sport: tc.sport,
        requestedScope: { kind: 'RECENT', days: 42 },
        method: { id: 'test-method', version: '1', policyVersion: '2026-11' },
        status: 'ESTIMATED',
        candidates: [
          {
            metric: tc.metricType,
            value: tc.proposedValue,
            unit: tc.metricUnit,
            currentValue: null,
            delta: null,
          },
        ],
        observations: [],
        evidence: {
          activityCount: 3,
          readyCount: 3,
          includedCount: 3,
          truncated: false,
          from: '2026-12-01',
          to: '2027-01-02',
          latestEvidenceAt: '2027-01-02T00:00:00.000Z',
          activityHashIds: ['act-1'],
          checks: [],
        },
        assessedAt: '2027-01-02T12:00:00.000Z',
        limitations: [],
        nextActions: ['APPLY'],
        applyOptions: [
          {
            id: 'opt-parity-1',
            sport: tc.sport,
            effectiveDate: '2027-01-02',
            changes: [
              {
                metric: tc.metricType,
                value: tc.proposedValue,
                unit: tc.metricUnit,
                currentValue: null,
                delta: null,
              },
            ],
            proposalDigest: 'digest-parity-1',
            expiresAt: '2027-01-09T00:00:00.000Z',
          },
        ],
        noMetricWrite: true,
      } as unknown as FitnessAssessmentResult;
      ctx.fitnessCalculations = {
        calculate: jest.fn(async () => assessmentFixture),
        calculation: jest.fn(async () => ({ presentedAt: null })),
      } as never;

      const fitnessOut = (await fitnessCalculateTool.execute(ctx, {
        calculationId: 'calc-parity-1',
      })) as unknown as {
        projectedZones?: {
          model: string | null;
          benchmark: string | null;
          benchmarkDisplay?: string | null;
          projectedZones: Array<{
            level: number;
            name: string;
            displayRange: string;
            percentRange?: string;
            formulaNote?: string;
          }>;
        };
      };

      const zrAnchor = zoneRangesOut.anchors?.[tc.zoneKey];
      expect(zrAnchor).toBeDefined();
      expect(mutationOut.projectedZones).toBeDefined();
      expect(fitnessOut.projectedZones).toBeDefined();

      // Byte-identical levels (level, name, displayRange, percentRange, formulaNote)
      const pickLevel = (lvl: {
        level: number;
        name: string;
        displayRange: string;
        percentRange?: string;
        formulaNote?: string;
      }) => ({
        level: lvl.level,
        name: lvl.name,
        displayRange: lvl.displayRange,
        percentRange: lvl.percentRange,
        formulaNote: lvl.formulaNote,
      });

      const fromZoneRanges = zrAnchor!.levels.map(pickLevel);
      const fromMutation =
        mutationOut.projectedZones!.projectedZones.map(pickLevel);
      const fromFitness =
        fitnessOut.projectedZones!.projectedZones.map(pickLevel);

      expect(fromZoneRanges.length).toBeGreaterThanOrEqual(5);
      expect(fromZoneRanges).toEqual(fromMutation);
      expect(fromZoneRanges).toEqual(fromFitness);
      expect(fromZoneRanges[0].displayRange).toContain(
        tc.expectedDisplaySubstring,
      );

      // Anchor model / benchmark / formatted benchmarkDisplay parity
      expect(zrAnchor!.model).toBe(mutationOut.projectedZones!.model);
      expect(zrAnchor!.model).toBe(fitnessOut.projectedZones!.model);
      expect(zrAnchor!.benchmark).toBe(mutationOut.projectedZones!.benchmark);
      expect(zrAnchor!.benchmark).toBe(fitnessOut.projectedZones!.benchmark);
      expect(zrAnchor!.benchmarkDisplay).toBe(
        mutationOut.projectedZones!.benchmarkDisplay,
      );
      expect(zrAnchor!.benchmarkDisplay).toBe(
        fitnessOut.projectedZones!.benchmarkDisplay,
      );

      // Zero "VDOT" leakage across all three outputs
      expect(JSON.stringify(zoneRangesSummary)).not.toMatch(/vdot/i);
      expect(JSON.stringify(mutationOut)).not.toMatch(/vdot/i);
      expect(JSON.stringify(fitnessOut.projectedZones)).not.toMatch(/vdot/i);
    },
  );

  it('rejects ambiguous unitless thresholdPace, mutually exclusive fields, sport mismatches, and non-finite override inputs', () => {
    expect(
      validateZoneOverrideInput(SportType.RUN, { thresholdPace: 280 }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(validateZoneOverrideInput(SportType.RUN, {})).toMatchObject({
      ok: false,
      code: 'INVALID_INPUT',
    });
    expect(
      validateZoneOverrideInput(SportType.RUN, {
        thresholdPaceSecPerKm: 280,
        thresholdSpeedMps: 3.57,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.SWIM, { ftpWatts: 250 }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.SWIM, { thresholdPaceSecPerKm: 280 }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.CYCLING, {
        thresholdPaceSecPerKm: 280,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.RUN, {
        thresholdPaceSecPer100m: 100,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.RUN, { paceText: '1:40/100m' }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.SWIM, { paceText: '4:40/km' }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.RUN, { paceText: '5:75/km' }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.CYCLING, { ftpWatts: Number.NaN }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.CYCLING, {
        ftpWatts: Number.POSITIVE_INFINITY,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.CYCLING, { ftpWatts: -200 }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.RUN, {
        maxHrBpm: 180,
        restingHrBpm: 185,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('returns hypotheticalPreview alongside EXPLICIT_FIXED_ZONES when override targets CUSTOM power zones', async () => {
    const cfg: MockDbConfig = {
      profile: { powerZoneModel: PowerZoneModel.FRIEL },
      fitnessMetrics: [
        {
          sport: SportType.CYCLING,
          type: UserFitnessMetricType.FTP,
          source: MetricSource.MANUAL,
          value: 200,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ],
      savedSettings: [
        {
          sportType: SportType.CYCLING,
          zoneType: ZoneType.POWER,
          benchmark: ZoneBase.CUSTOM,
          updatedAt: new Date('2026-12-10T00:00:00.000Z'),
          changeSource: 'USER_MANUAL',
          originProvider: null,
          zones: [
            { order: 1, name: 'Custom Z1', min: 0, max: 120 },
            { order: 2, name: 'Custom Z2', min: 120, max: 180 },
          ],
        },
      ],
      unitSystem: 'METRIC',
    };
    const { prisma, writeSpy } = createReadOnlyPrismaMock(cfg);
    const validated = validateZoneOverrideInput(SportType.CYCLING, {
      ftpWatts: 250,
    });
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const envelope = await resolveZonesWithAnchorEnvelope(
      prisma as never,
      'athlete-custom-1',
      SportType.CYCLING,
      { override: validated.override },
    );
    expect(writeSpy).not.toHaveBeenCalled();
    expect(envelope.power?.benchmark).toBe(ZoneBase.CUSTOM);
    expect(envelope.power?.levels).toHaveLength(2);
    expect(envelope.hypotheticalPreviews).toHaveLength(1);
    expect(envelope.hypotheticalPreviews?.[0]).toMatchObject({
      zoneType: ZoneType.POWER,
      reason: 'EXPLICIT_FIXED_ZONES',
      benchmark: ZoneBase.FTP,
      benchmarkValue: 250,
      benchmarkDisplay: '250 W',
    });
    expect(envelope.hypotheticalPreviews?.[0].levels).toHaveLength(7);
  });

  it('D-P1-14: detects saved CUSTOM RUN HR zones when proposing account-wide UNKNOWN MAX_HR', async () => {
    const cfg: MockDbConfig = {
      profile: { heartRateZoneModel: HeartRateZoneModel.MHR },
      fitnessMetrics: [
        {
          sport: SportType.UNKNOWN,
          type: UserFitnessMetricType.MAX_HR,
          source: MetricSource.MANUAL,
          value: 190,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ],
      savedSettings: [
        {
          sportType: SportType.RUN,
          zoneType: ZoneType.HEART_RATE,
          benchmark: ZoneBase.CUSTOM,
          updatedAt: new Date('2026-12-15T00:00:00.000Z'),
          changeSource: 'USER_MANUAL',
          originProvider: null,
          zones: [
            { order: 1, name: 'Run Z1', min: 100, max: 135 },
            { order: 2, name: 'Run Z2', min: 136, max: 155 },
          ],
        },
      ],
      unitSystem: 'METRIC',
    };
    const { prisma } = createReadOnlyPrismaMock(cfg);

    const preview = await previewZonesWithProposedMetric(
      prisma as never,
      'athlete-d-p1-14',
      {
        metricType: UserFitnessMetricType.MAX_HR,
        sportType: SportType.UNKNOWN,
        action: 'UPSERT',
        value: 200,
        effectiveDate: '2027-01-02',
        athleteToday: '2027-01-02',
        timezone: 'UTC',
        now: new Date('2027-01-02T12:00:00.000Z'),
      },
    );

    expect(preview).not.toBeNull();
    expect(preview!.hasProtectedCustomSportZones).toBe(true);
    expect(preview!.affectedSports).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sportType: SportType.RUN,
          source: 'explicit',
          benchmark: ZoneBase.CUSTOM,
          willRecalculate: false,
          reason: 'EXPLICIT_FIXED_ZONES',
        }),
      ]),
    );
  });

  it('D-P1-15 (R1 P1-1): blocks decimal-minute / slashless / Chinese pace wording without false-blocking clock times, race durations, or explicit m/s', async () => {
    const cfg: MockDbConfig = {
      profile: {},
      fitnessMetrics: [],
      unitSystem: 'METRIC',
    };
    const { ctx } = createSharedContext(cfg, {
      prompt: 'Set my running threshold pace to 4.5 min/km',
    });

    const blockedCases: Array<{
      label: string;
      prompt: string;
      input: Record<string, unknown>;
    }> = [
      {
        label: 'slash min/km',
        prompt: 'Set my running threshold pace to 4.5 min/km',
        input: { metricType: 'TP', sportType: 'RUN', value: 4.5 },
      },
      {
        label: 'slashless minutes per km',
        prompt: 'Set my running threshold pace to 4.5 minutes per km',
        input: { metricType: 'TP', sportType: 'RUN', value: 4.5 },
      },
      {
        label: 'Chinese threshold pace wording with bare decimal',
        prompt: '把我的跑步阈值配速设为 4.5',
        input: { metricType: 'TP', sportType: 'RUN', value: 4.5 },
      },
      {
        label: 'slashless minutes per 100m on SWIM CS',
        prompt: 'Set my swim critical swim speed to 1.5 minutes per 100m',
        input: { metricType: 'CS', sportType: 'SWIM', value: 1.5 },
      },
      {
        label: 'contextual MM:SS pace without unit suffix',
        prompt: 'Set my running threshold pace to 4:30',
        input: { metricType: 'TP', sportType: 'RUN', value: 4.5 },
      },
      {
        label: 'invalid seconds in paceText 5:75/km',
        prompt: 'Set my running threshold pace to 5:75/km',
        input: { metricType: 'TP', sportType: 'RUN', paceText: '5:75/km' },
      },
    ];

    for (const tc of blockedCases) {
      ctx.currentUserPrompt = tc.prompt;
      await expect(
        validateAiToolInput(metricProposeMutationTool, ctx, tc.input as never),
      ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    }

    const allowedCases: Array<{
      label: string;
      prompt: string;
      input: Record<string, unknown>;
    }> = [
      {
        label: 'clock time 08:30 with valid RUN TP in m/s',
        prompt: 'At 08:30 today, update my running TP to 4.5',
        input: { metricType: 'TP', sportType: 'RUN', value: 4.5 },
      },
      {
        label: 'race duration 40:00 with valid RUN TP in m/s',
        prompt: 'I ran 10K in 40:00, update my running TP to 4.17',
        input: { metricType: 'TP', sportType: 'RUN', value: 4.17 },
      },
      {
        label: 'swim duration 25:00 with valid SWIM CS in m/s',
        prompt: 'After my 25:00 swim, set my SWIM CS to 1.8',
        input: { metricType: 'CS', sportType: 'SWIM', value: 1.8 },
      },
      {
        label: 'explicit m/s alongside pace wording',
        prompt: 'Set my running threshold pace to 4.5 m/s',
        input: { metricType: 'TP', sportType: 'RUN', value: 4.5 },
      },
      {
        label: 'explicit m/s on TP',
        prompt: 'Set my running TP to 3.7 m/s',
        input: { metricType: 'TP', sportType: 'RUN', value: 3.7 },
      },
      {
        label: 'canonical paceText',
        prompt: 'Set my running threshold pace to 4:30/km',
        input: { metricType: 'TP', sportType: 'RUN', paceText: '4:30/km' },
      },
    ];

    for (const tc of allowedCases) {
      ctx.currentUserPrompt = tc.prompt;
      await expect(
        validateAiToolInput(metricProposeMutationTool, ctx, tc.input as never),
      ).resolves.toEqual({ ok: true });
    }
  });

  it('R1 P1-2: overrides take effect even when non-CUSTOM saved userZoneSetting rows exist for PACE (VO2MAX), POWER (FTP), and HEART_RATE (MHR)', async () => {
    const savedAt = new Date('2026-12-10T00:00:00.000Z');
    const cfg: MockDbConfig = {
      profile: {
        paceZoneModel: PaceZoneModel.DANIELS,
        powerZoneModel: PowerZoneModel.FRIEL,
        heartRateZoneModel: HeartRateZoneModel.MHR,
      },
      fitnessMetrics: [
        {
          sport: SportType.UNKNOWN,
          type: UserFitnessMetricType.VO2_MAX,
          source: MetricSource.MANUAL,
          value: 50,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          sport: SportType.RUN,
          type: UserFitnessMetricType.FTP,
          source: MetricSource.MANUAL,
          value: 200,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          sport: SportType.UNKNOWN,
          type: UserFitnessMetricType.MAX_HR,
          source: MetricSource.MANUAL,
          value: 190,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ],
      savedSettings: [
        {
          sportType: SportType.RUN,
          zoneType: ZoneType.PACE,
          benchmark: ZoneBase.VO2MAX,
          updatedAt: savedAt,
          changeSource: 'USER_MANUAL',
          originProvider: null,
          zones: [
            { order: 1, name: 'Saved VO2 Z1', min: 59, max: 74 },
            { order: 2, name: 'Saved VO2 Z2', min: 75, max: 84 },
          ],
        },
        {
          sportType: SportType.RUN,
          zoneType: ZoneType.POWER,
          benchmark: ZoneBase.FTP,
          updatedAt: savedAt,
          changeSource: 'USER_MANUAL',
          originProvider: null,
          zones: [
            { order: 1, name: 'Saved FTP Z1', min: 0, max: 55 },
            { order: 2, name: 'Saved FTP Z2', min: 55, max: 75 },
          ],
        },
        {
          sportType: SportType.RUN,
          zoneType: ZoneType.HEART_RATE,
          benchmark: ZoneBase.MHR,
          updatedAt: savedAt,
          changeSource: 'USER_MANUAL',
          originProvider: null,
          zones: [
            { order: 1, name: 'Saved MHR Z1', min: 50, max: 60 },
            { order: 2, name: 'Saved MHR Z2', min: 60, max: 70 },
          ],
        },
      ],
      unitSystem: 'METRIC',
    };

    const { prisma, writeSpy } = createReadOnlyPrismaMock(cfg);

    // 1) PACE override over saved VO2MAX row
    const paceOverride = validateZoneOverrideInput(SportType.RUN, {
      thresholdPaceSecPerKm: 280,
    });
    expect(paceOverride.ok).toBe(true);
    if (!paceOverride.ok) return;
    const paceEnv = await resolveZonesWithAnchorEnvelope(
      prisma as never,
      'athlete-saved-1',
      SportType.RUN,
      { override: paceOverride.override },
    );
    expect(paceEnv.pace).toMatchObject({
      benchmark: ZoneBase.TP,
      model: PaceZoneModel.FRIEL,
      benchmarkDisplay: '4:40/km',
      benchmarkSource: 'WHAT_IF_OVERRIDE',
    });
    expect(paceEnv.pace?.levels).toHaveLength(5);
    expect(paceEnv.pace?.levels[0].displayRange).toBe('7:17–7:39/km');
    // Untouched POWER and HEART_RATE retain their saved non-CUSTOM settings
    expect(paceEnv.power?.source).toBe('explicit');
    expect(paceEnv.heartRate?.source).toBe('explicit');

    // 2) POWER override over saved FTP row (new CP + VANCE model)
    const powerOverride = validateZoneOverrideInput(SportType.RUN, {
      cpWatts: 280,
      model: 'VANCE',
    });
    expect(powerOverride.ok).toBe(true);
    if (!powerOverride.ok) return;
    const powerEnv = await resolveZonesWithAnchorEnvelope(
      prisma as never,
      'athlete-saved-1',
      SportType.RUN,
      { override: powerOverride.override },
    );
    expect(powerEnv.power).toMatchObject({
      benchmark: ZoneBase.CP,
      model: PowerZoneModel.VANCE,
      benchmarkValue: 280,
      benchmarkDisplay: '280 W',
      benchmarkSource: 'WHAT_IF_OVERRIDE',
    });
    expect(powerEnv.power?.levels).toHaveLength(7);

    // 3) HEART_RATE override over saved MHR row (new LTHR)
    const hrOverride = validateZoneOverrideInput(SportType.RUN, {
      lthrBpm: 172,
    });
    expect(hrOverride.ok).toBe(true);
    if (!hrOverride.ok) return;
    const hrEnv = await resolveZonesWithAnchorEnvelope(
      prisma as never,
      'athlete-saved-1',
      SportType.RUN,
      { override: hrOverride.override },
    );
    expect(hrEnv.heartRate).toMatchObject({
      benchmark: ZoneBase.LTHR,
      model: HeartRateZoneModel.FRIEL,
      benchmarkValue: 172,
      benchmarkDisplay: '172 bpm',
      benchmarkSource: 'WHAT_IF_OVERRIDE',
    });
    expect(hrEnv.heartRate?.levels).toHaveLength(7);
    expect(writeSpy).not.toHaveBeenCalled();
  });

  it('R1 P2-1: marks only overridden zone group as WHAT_IF_OVERRIDE and keeps basis.benchmarkSource consistent with anchors', async () => {
    const cfg: MockDbConfig = {
      profile: {
        paceZoneModel: PaceZoneModel.FRIEL,
        powerZoneModel: PowerZoneModel.FRIEL,
        heartRateZoneModel: HeartRateZoneModel.MHR,
      },
      fitnessMetrics: [
        {
          sport: SportType.RUN,
          type: UserFitnessMetricType.TP,
          source: MetricSource.MANUAL,
          value: Number((1000 / 290).toFixed(6)),
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          sport: SportType.RUN,
          type: UserFitnessMetricType.FTP,
          source: MetricSource.MANUAL,
          value: 210,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          sport: SportType.UNKNOWN,
          type: UserFitnessMetricType.MAX_HR,
          source: MetricSource.AUTO,
          value: 192,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ],
      unitSystem: 'METRIC',
    };

    const { ctx } = createSharedContext(cfg, {
      prompt: 'Preview my running power zones at FTP 260 W',
    });
    const out = await zoneRangesProfileTool.execute(ctx, {
      sportType: 'RUN',
      override: { ftpWatts: 260 },
    });

    // Only POWER was overridden -> WHAT_IF_OVERRIDE on both basis and anchor
    expect(out.power.basis?.benchmarkSource).toBe('WHAT_IF_OVERRIDE');
    expect(out.anchors?.power?.benchmarkSource).toBe('WHAT_IF_OVERRIDE');

    // PACE and HEART_RATE were NOT overridden -> preserve original sources identically across basis & anchors
    expect(out.pace.basis?.benchmarkSource).toBe('MANUAL');
    expect(out.anchors?.pace?.benchmarkSource).toBe('MANUAL');
    expect(out.heartRate.basis?.benchmarkSource).toBe('AUTO');
    expect(out.anchors?.heartRate?.benchmarkSource).toBe('AUTO');
  });

  it('PR R1 P1-2: switches FRIEL->MHR when overriding maxHrBpm alone (keeping KARVONEN), and only labels genuinely consumed overrides as WHAT_IF_OVERRIDE', async () => {
    const cfg: MockDbConfig = {
      profile: {
        paceZoneModel: PaceZoneModel.FRIEL,
        powerZoneModel: PowerZoneModel.FRIEL,
        heartRateZoneModel: HeartRateZoneModel.FRIEL,
      },
      fitnessMetrics: [
        {
          sport: SportType.RUN,
          type: UserFitnessMetricType.TP,
          source: MetricSource.MANUAL,
          value: Number((1000 / 290).toFixed(6)),
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          sport: SportType.UNKNOWN,
          type: UserFitnessMetricType.LTHR,
          source: MetricSource.MANUAL,
          value: 168,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          sport: SportType.UNKNOWN,
          type: UserFitnessMetricType.MAX_HR,
          source: MetricSource.AUTO,
          value: 188,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          sport: SportType.UNKNOWN,
          type: UserFitnessMetricType.RESTING_HR,
          source: MetricSource.MANUAL,
          value: 52,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ],
      unitSystem: 'METRIC',
    };

    // 1) maxHrBpm override under FRIEL switches HR model to MHR so maxHrBpm actually takes effect
    const { ctx } = createSharedContext(cfg, {});
    const mhrOut = await zoneRangesProfileTool.execute(ctx, {
      sportType: 'RUN',
      override: { maxHrBpm: 196 },
    });
    expect(mhrOut.anchors?.heartRate).toMatchObject({
      model: HeartRateZoneModel.MHR,
      benchmark: ZoneBase.MHR,
      benchmarkValue: 196,
      benchmarkSource: 'WHAT_IF_OVERRIDE',
    });
    expect(mhrOut.heartRate.basis?.benchmarkSource).toBe('WHAT_IF_OVERRIDE');

    // 2) Under KARVONEN, maxHrBpm keeps KARVONEN (HRR uses MAX_HR + RHR)
    const { ctx: karvCtx } = createSharedContext(
      {
        ...cfg,
        profile: {
          ...cfg.profile,
          heartRateZoneModel: HeartRateZoneModel.KARVONEN,
        },
      },
      {},
    );
    const karvOut = await zoneRangesProfileTool.execute(karvCtx, {
      sportType: 'RUN',
      override: { maxHrBpm: 196 },
    });
    expect(karvOut.anchors?.heartRate).toMatchObject({
      model: HeartRateZoneModel.KARVONEN,
      benchmark: ZoneBase.HRR,
      benchmarkSource: 'WHAT_IF_OVERRIDE',
    });

    // 3) Pure model switch { model: 'MHR' } keeps DB source AUTO (not WHAT_IF_OVERRIDE)
    const modelOnlyOut = await zoneRangesProfileTool.execute(ctx, {
      sportType: 'RUN',
      override: { model: 'MHR' },
    });
    expect(modelOnlyOut.anchors?.heartRate?.benchmarkSource).toBe('AUTO');
    expect(modelOnlyOut.heartRate.basis?.benchmarkSource).toBe('AUTO');

    // 4) Mismatched metric/model { lthrBpm: 172, model: 'MHR' } does NOT mark DB MHR as WHAT_IF_OVERRIDE
    const mismatchHrOut = await zoneRangesProfileTool.execute(ctx, {
      sportType: 'RUN',
      override: { lthrBpm: 172, model: 'MHR' },
    });
    expect(mismatchHrOut.anchors?.heartRate).toMatchObject({
      benchmark: ZoneBase.MHR,
      benchmarkValue: 188,
      benchmarkSource: 'AUTO',
    });
    expect(mismatchHrOut.heartRate.basis?.benchmarkSource).toBe('AUTO');

    // 5) Mismatched metric/model { vo2maxMlKgMin: 55, model: 'FRIEL' } does NOT mark DB TP as WHAT_IF_OVERRIDE
    const mismatchPaceOut = await zoneRangesProfileTool.execute(ctx, {
      sportType: 'RUN',
      override: { vo2maxMlKgMin: 55, model: 'FRIEL' },
    });
    expect(mismatchPaceOut.anchors?.pace).toMatchObject({
      benchmark: ZoneBase.TP,
      benchmarkSource: 'MANUAL',
    });
    expect(mismatchPaceOut.pace.basis?.benchmarkSource).toBe('MANUAL');
  });

  it('PR R1 P1-3: prioritizes explicit override.model over saved pace benchmark and preserves CS model for RUN saved CS rows', async () => {
    const savedAt = new Date('2026-12-10T00:00:00.000Z');
    // Case A: Saved TP row exists, caller explicitly requests model: 'CS' with thresholdPaceSecPerKm: 280
    const { prisma: prismaTp } = createReadOnlyPrismaMock({
      profile: { paceZoneModel: PaceZoneModel.FRIEL },
      fitnessMetrics: [],
      savedSettings: [
        {
          sportType: SportType.RUN,
          zoneType: ZoneType.PACE,
          benchmark: ZoneBase.TP,
          updatedAt: savedAt,
          changeSource: 'USER_MANUAL',
          originProvider: null,
          zones: [{ order: 1, name: 'Saved TP Z1', min: 61, max: 64 }],
        },
      ],
      unitSystem: 'METRIC',
    });
    const ovCs = validateZoneOverrideInput(SportType.RUN, {
      thresholdPaceSecPerKm: 280,
      model: 'CS',
    });
    expect(ovCs.ok).toBe(true);
    if (!ovCs.ok) return;
    const envCs = await resolveZonesWithAnchorEnvelope(
      prismaTp as never,
      'athlete-p1-3-a',
      SportType.RUN,
      { override: ovCs.override },
    );
    expect(envCs.pace).toMatchObject({
      benchmark: ZoneBase.CS,
      model: 'CS',
      benchmarkDisplay: '4:40/km',
      benchmarkSource: 'WHAT_IF_OVERRIDE',
    });

    // Case B: Saved RUN CS row exists (profile base model is DANIELS), caller omits model
    const { prisma: prismaCs } = createReadOnlyPrismaMock({
      profile: { paceZoneModel: PaceZoneModel.DANIELS },
      fitnessMetrics: [
        {
          sport: SportType.UNKNOWN,
          type: UserFitnessMetricType.VO2_MAX,
          source: MetricSource.MANUAL,
          value: 48,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ],
      savedSettings: [
        {
          sportType: SportType.RUN,
          zoneType: ZoneType.PACE,
          benchmark: ZoneBase.CS,
          updatedAt: savedAt,
          changeSource: 'USER_MANUAL',
          originProvider: null,
          zones: [{ order: 1, name: 'Saved CS Z1', min: 60, max: 80 }],
        },
      ],
      unitSystem: 'METRIC',
    });
    const ovNoModel = validateZoneOverrideInput(SportType.RUN, {
      thresholdPaceSecPerKm: 280,
    });
    expect(ovNoModel.ok).toBe(true);
    if (!ovNoModel.ok) return;
    const envFromSavedCs = await resolveZonesWithAnchorEnvelope(
      prismaCs as never,
      'athlete-p1-3-b',
      SportType.RUN,
      { override: ovNoModel.override },
    );
    expect(envFromSavedCs.pace).toMatchObject({
      benchmark: ZoneBase.CS,
      model: 'CS',
      benchmarkDisplay: '4:40/km',
      benchmarkSource: 'WHAT_IF_OVERRIDE',
    });
  });

  it('PR R1 P1-4: excludes shadowed UNKNOWN CUSTOM HR row when sport-specific active HR row is non-CUSTOM (RUN MHR)', async () => {
    const savedAt = new Date('2026-12-10T00:00:00.000Z');
    const { prisma } = createReadOnlyPrismaMock({
      profile: { heartRateZoneModel: HeartRateZoneModel.MHR },
      fitnessMetrics: [
        {
          sport: SportType.UNKNOWN,
          type: UserFitnessMetricType.MAX_HR,
          source: MetricSource.MANUAL,
          value: 185,
          recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ],
      savedSettings: [
        {
          sportType: SportType.UNKNOWN,
          zoneType: ZoneType.HEART_RATE,
          benchmark: ZoneBase.CUSTOM,
          updatedAt: savedAt,
          changeSource: 'USER_MANUAL',
          originProvider: null,
          zones: [
            { order: 1, name: 'Custom Global Z1', min: 100, max: 130 },
            { order: 2, name: 'Custom Global Z2', min: 130, max: 160 },
          ],
        },
        {
          sportType: SportType.RUN,
          zoneType: ZoneType.HEART_RATE,
          benchmark: ZoneBase.MHR,
          updatedAt: savedAt,
          changeSource: 'USER_MANUAL',
          originProvider: null,
          zones: [
            { order: 1, name: 'Run MHR Z1', min: 50, max: 60 },
            { order: 2, name: 'Run MHR Z2', min: 60, max: 70 },
          ],
        },
      ],
      unitSystem: 'METRIC',
    });

    const ov = validateZoneOverrideInput(SportType.RUN, { maxHrBpm: 198 });
    expect(ov.ok).toBe(true);
    if (!ov.ok) return;

    const env = await resolveZonesWithAnchorEnvelope(
      prisma as never,
      'athlete-p1-4',
      SportType.RUN,
      { override: ov.override },
    );
    expect(env.heartRate).toMatchObject({
      benchmark: ZoneBase.MHR,
      benchmarkValue: 198,
      benchmarkSource: 'WHAT_IF_OVERRIDE',
    });
    expect(env.hypotheticalPreviews).toBeUndefined();
  });

  it('PR R1 P1-5: unconditionally adds non-polymorphic model domains, rejects cross-sport models, and enforces vo2max/pace and ftp/cp mutual exclusion', () => {
    const ftpDaniels = validateZoneOverrideInput(SportType.RUN, {
      ftpWatts: 250,
      model: 'DANIELS',
    });
    expect(ftpDaniels.ok).toBe(true);
    if (ftpDaniels.ok) {
      expect(ftpDaniels.override.affectedZoneTypes).toEqual(
        expect.arrayContaining([ZoneType.POWER, ZoneType.PACE]),
      );
    }

    const hrVance = validateZoneOverrideInput(SportType.RUN, {
      maxHrBpm: 190,
      model: 'VANCE',
    });
    expect(hrVance.ok).toBe(true);
    if (hrVance.ok) {
      expect(hrVance.override.affectedZoneTypes).toEqual(
        expect.arrayContaining([ZoneType.HEART_RATE, ZoneType.POWER]),
      );
    }

    // Cross-sport model rejections
    expect(
      validateZoneOverrideInput(SportType.SWIM, { model: 'VANCE' }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.SWIM, { model: 'STRYD' }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.CYCLING, { model: 'DANIELS' }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.CYCLING, { model: 'CS' }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });

    // Mutual exclusions: vo2max + pace/speed, ftpWatts + cpWatts
    expect(
      validateZoneOverrideInput(SportType.RUN, {
        vo2maxMlKgMin: 55,
        thresholdPaceSecPerKm: 280,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.RUN, {
        vo2maxMlKgMin: 55,
        paceText: '4:40/km',
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(
      validateZoneOverrideInput(SportType.CYCLING, {
        ftpWatts: 280,
        cpWatts: 290,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('PR R1 P1-6: loads sport-specific fitnessMetrics for UNKNOWN HR affectedSports preview so RUN LTHR does not fall back to ESTIMATED_MAX_HR', async () => {
    const allMetrics = [
      {
        sport: SportType.UNKNOWN,
        type: UserFitnessMetricType.MAX_HR,
        source: MetricSource.MANUAL,
        value: 190,
        value2: null,
        recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
      },
      {
        sport: SportType.RUN,
        type: UserFitnessMetricType.LTHR,
        source: MetricSource.MANUAL,
        value: 172,
        value2: null,
        recordedAt: new Date('2026-12-01T00:00:00.000Z'),
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
      },
    ];
    const filteringFindMany = jest.fn(
      async (args?: { where?: Record<string, unknown> }) => {
        const where = args?.where ?? {};
        const sportIn = (where.sport as { in?: SportType[] } | undefined)?.in;
        const orClauses = where.OR as Array<{ sport?: SportType }> | undefined;
        const allowedSports = sportIn
          ? new Set(sportIn)
          : orClauses
            ? new Set(orClauses.map((c) => c.sport).filter(Boolean))
            : null;
        return allowedSports
          ? allMetrics.filter((m) => allowedSports.has(m.sport))
          : allMetrics;
      },
    );

    const prisma = {
      userProfile: {
        findUnique: jest.fn(async () => ({
          preferredSports: 'RUN',
          loadSources: 'HEART_RATE',
          heartRateZoneModel: HeartRateZoneModel.FRIEL,
          paceZoneModel: PaceZoneModel.FRIEL,
          powerZoneModel: PowerZoneModel.FRIEL,
        })),
      },
      userFitnessMetric: { findMany: filteringFindMany },
      userZoneSetting: {
        findMany: jest.fn(async () => [
          {
            sportType: SportType.RUN,
            zoneType: ZoneType.HEART_RATE,
            benchmark: ZoneBase.LTHR,
            updatedAt: new Date('2026-12-05T00:00:00.000Z'),
            changeSource: 'USER_MANUAL',
            originProvider: null,
            zones: [
              { order: 1, name: 'Z1', min: 0, max: 85 },
              { order: 2, name: 'Z2', min: 85, max: 89 },
            ],
          },
        ]),
      },
      userSetting: { findMany: jest.fn(async () => []) },
      user: { findUnique: jest.fn(async () => ({ timezone: 'UTC' })) },
    };

    const preview = await previewZonesWithProposedMetric(
      prisma as never,
      'athlete-p1-6',
      {
        metricType: UserFitnessMetricType.MAX_HR,
        sportType: SportType.UNKNOWN,
        action: 'UPSERT',
        value: 200,
        effectiveDate: '2026-12-20',
        athleteToday: '2026-12-20',
        timezone: 'UTC',
        now: new Date('2026-12-20T12:00:00.000Z'),
      },
    );

    expect(preview).not.toBeNull();
    const runAffected = preview?.affectedSports?.find(
      (s) => s.sportType === SportType.RUN,
    );
    expect(runAffected).toBeDefined();
    expect(runAffected?.benchmark).toBe(ZoneBase.LTHR);
    expect(runAffected?.willRecalculate).toBe(false);
    expect(runAffected?.reason).toBe('SAME_EFFECTIVE_ANCHOR');
    expect(runAffected?.currentZones).toEqual(runAffected?.projectedZones);
    // Verify real RUN LTHR (172 bpm -> Z1 max = 85% = 146) was used instead of ESTIMATED_MAX_HR (190*0.85*0.85 = 137)
    expect(runAffected?.currentZones[0]?.max).toBe(146);
  });

  it('PR R1 P2-2: strips raw sec_per_meter min/max from PACE in zoneRangesProfile & fitnessCalculate summarizeForModel and keeps full RUN payload < 8000 chars', async () => {
    const savedAt = new Date('2026-12-10T00:00:00.000Z');
    const { ctx } = createSharedContext(
      {
        profile: {
          paceZoneModel: PaceZoneModel.FRIEL,
          powerZoneModel: PowerZoneModel.FRIEL,
          heartRateZoneModel: HeartRateZoneModel.FRIEL,
        },
        fitnessMetrics: [
          {
            sport: SportType.RUN,
            type: UserFitnessMetricType.TP,
            source: MetricSource.MANUAL,
            value: Number((1000 / 280).toFixed(6)),
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
          },
          {
            sport: SportType.RUN,
            type: UserFitnessMetricType.FTP,
            source: MetricSource.MANUAL,
            value: 260,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
          },
          {
            sport: SportType.UNKNOWN,
            type: UserFitnessMetricType.LTHR,
            source: MetricSource.MANUAL,
            value: 170,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
          },
        ],
        savedSettings: [
          {
            sportType: SportType.RUN,
            zoneType: ZoneType.PACE,
            benchmark: ZoneBase.CUSTOM,
            updatedAt: savedAt,
            changeSource: 'USER_MANUAL',
            originProvider: null,
            zones: [
              { order: 1, name: 'Custom Z1', min: 0.34, max: 0.42 },
              { order: 2, name: 'Custom Z2', min: 0.3, max: 0.34 },
              { order: 3, name: 'Custom Z3', min: 0.27, max: 0.3 },
              { order: 4, name: 'Custom Z4', min: 0.25, max: 0.27 },
              { order: 5, name: 'Custom Z5', min: 0.21, max: 0.25 },
            ],
          },
        ],
        unitSystem: 'METRIC',
      },
      {},
    );

    const rawOut = await zoneRangesProfileTool.execute(ctx, {
      sportType: 'RUN',
      override: { thresholdPaceSecPerKm: 270 },
    });
    const summarized = (await zoneRangesProfileTool.summarizeForModel!({
      ctx,
      input: { sportType: 'RUN', override: { thresholdPaceSecPerKm: 270 } },
      output: rawOut,
    })) as Record<string, unknown>;

    // 1) Full RUN summarized payload stays well under 8000 chars
    const serialized = JSON.stringify(summarized);
    expect(serialized.length).toBeLessThan(8_000);

    // 2) anchors omit duplicated levels while preserving metadata
    const anchors = summarized.anchors as Record<
      string,
      Record<string, unknown>
    >;
    expect(anchors.pace.levels).toBeUndefined();
    expect(anchors.heartRate.levels).toBeUndefined();
    expect(anchors.power.levels).toBeUndefined();
    expect(anchors.pace.benchmark).toBe(ZoneBase.CUSTOM);

    // 3) pace.zones & PACE hypotheticalPreviews strip raw sec_per_meter min/max
    const paceZones = (
      summarized.pace as { zones: Array<Record<string, unknown>> }
    ).zones;
    for (const z of paceZones) {
      expect(z.min).toBeUndefined();
      expect(z.max).toBeUndefined();
      expect(z.displayRange).toBeTruthy();
    }
    const previews = summarized.hypotheticalPreviews as Array<{
      zoneType: ZoneType;
      levels: Array<Record<string, unknown>>;
    }>;
    expect(previews.length).toBe(1);
    for (const lvl of previews[0].levels) {
      expect(lvl.min).toBeUndefined();
      expect(lvl.max).toBeUndefined();
      expect(lvl.displayRange).toBeTruthy();
    }

    // 4) fitness.calculate summarizeForModel strips PACE min/max on both direct & reference outputs
    const fakePacePreview = {
      zoneType: ZoneType.PACE,
      sportType: SportType.RUN,
      currentZones: [
        {
          level: 1,
          name: 'Z1',
          displayRange: '7:17–7:39/km',
          min: 0.437,
          max: 0.459,
        },
      ],
      projectedZones: [
        {
          level: 1,
          name: 'Z1',
          displayRange: '7:02–7:22/km',
          min: 0.422,
          max: 0.442,
        },
      ],
    };
    const directFitSummary = (await fitnessCalculateTool.summarizeForModel!({
      ctx,
      input: { calculationId: 'calc-1' },
      output: { status: 'ESTIMATED', projectedZones: fakePacePreview } as never,
    })) as {
      projectedZones: {
        currentZones: Array<Record<string, unknown>>;
        projectedZones: Array<Record<string, unknown>>;
      };
    };
    expect(directFitSummary.projectedZones.currentZones[0].min).toBeUndefined();
    expect(directFitSummary.projectedZones.currentZones[0].max).toBeUndefined();
    expect(
      directFitSummary.projectedZones.projectedZones[0].min,
    ).toBeUndefined();
    expect(
      directFitSummary.projectedZones.projectedZones[0].max,
    ).toBeUndefined();

    const refFitSummary = (await fitnessCalculateTool.summarizeForModel!({
      ctx,
      input: { calculationId: 'calc-1' },
      output: {
        kind: 'fitness_assessment_reference',
        assessment: { status: 'ESTIMATED', projectedZones: fakePacePreview },
      } as never,
    })) as {
      assessment: {
        projectedZones: { projectedZones: Array<Record<string, unknown>> };
      };
    };
    expect(
      refFitSummary.assessment.projectedZones.projectedZones[0].min,
    ).toBeUndefined();
    expect(
      refFitSummary.assessment.projectedZones.projectedZones[0].max,
    ).toBeUndefined();
  });

  it('PR R1 P2-3: allows "pace zones"/"配速区间" alongside valid m/s TP and blocks bare decimal swim CSS / 临界游速', async () => {
    const { ctx } = createSharedContext(
      {
        profile: { paceZoneModel: PaceZoneModel.FRIEL },
        fitnessMetrics: [],
        unitSystem: 'METRIC',
      },
      {},
    );

    // Allowed: "pace zones" / "配速区间" with valid m/s TP
    ctx.currentUserPrompt =
      'Update my running TP to 3.57 and show my pace zones';
    await expect(
      validateAiToolInput(metricProposeMutationTool, ctx, {
        metricType: 'TP',
        sportType: 'RUN',
        value: 3.57,
      } as never),
    ).resolves.toEqual({ ok: true });

    ctx.currentUserPrompt = '把我的跑步 TP 更新为 3.57，展示配速区间';
    await expect(
      validateAiToolInput(metricProposeMutationTool, ctx, {
        metricType: 'TP',
        sportType: 'RUN',
        value: 3.57,
      } as never),
    ).resolves.toEqual({ ok: true });

    // Blocked: bare decimal swim CSS / 临界游速 without explicit m/s
    ctx.currentUserPrompt = '把我的游泳临界游速设为 1.5';
    await expect(
      validateAiToolInput(metricProposeMutationTool, ctx, {
        metricType: 'CS',
        sportType: 'SWIM',
        value: 1.5,
      } as never),
    ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' });

    ctx.currentUserPrompt = 'Set my swim CSS to 1.5';
    await expect(
      validateAiToolInput(metricProposeMutationTool, ctx, {
        metricType: 'CS',
        sportType: 'SWIM',
        value: 1.5,
      } as never),
    ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' });

    // Allowed: explicit m/s with 临界游速
    ctx.currentUserPrompt = '把我的游泳临界游速设为 1.5 m/s';
    await expect(
      validateAiToolInput(metricProposeMutationTool, ctx, {
        metricType: 'CS',
        sportType: 'SWIM',
        value: 1.5,
      } as never),
    ).resolves.toEqual({ ok: true });
  });
});

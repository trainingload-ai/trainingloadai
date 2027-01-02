import { describe, expect, it, jest } from '@jest/globals';
import {
  HeartRateZoneModel,
  MetricSource,
  PowerZoneModel,
  SportType,
  UserFitnessMetricType,
} from '@prisma/client';
import { previewZonesWithProposedMetric } from '@/api/user/resolved-zones.query';
import { validateAiToolInput, type AiToolContext } from '../tool.types';
import { metricProposeMutationTool } from '../tools/mutationUserFitnessMetric.tool';

function context() {
  const userService = {
    getPreferredTimezone: jest.fn(async () => 'America/Los_Angeles'),
    listRecordedFitnessMetricSports: jest.fn(async () => []),
    replaceManualFitnessMetricsForDialog: jest.fn(async () => ({
      afterCommit: async () => undefined,
    })),
  };
  const activities = {
    countReadyActivitiesBySportSince: jest.fn(async () => []),
  };
  const pendingProposals = {
    createProposal: jest.fn(async (args: any) => ({
      id: 'proposal-ftp',
      category: args.category,
      decisionType: 'ENTITY_FITNESS_METRIC_MUTATION',
      state: 'PROPOSED',
      summary: args.summary,
      rationale: args.rationale ?? null,
      payload: args.payload,
      createdAt: '2026-10-13T04:00:00.000Z',
    })),
  };
  const users = {
    fitnessMetrics: jest.fn(() => ({
      findFirst: jest.fn(async () => ({ value: 240, value2: null })),
    })),
  };
  const ctx = {
    session: { user: { id: 'athlete-1' } },
    userService,
    users,
    activities,
    pendingProposals,
    currentTurnStartedAt: new Date('2026-10-13T04:00:00.000Z'),
    currentUserPrompt: '请更新我的骑行 FTP。',
    currentToolCallId: 'tool-call-ftp',
    sid: 'session-1',
    lang: 'zh',
    i18n: { t: jest.fn((key: string) => key) },
    signal: new AbortController().signal,
  } as unknown as AiToolContext;
  return { ctx, userService, activities, pendingProposals };
}

describe('metric.propose_mutation (Tier-1 pre-commit proposal)', () => {
  it('is globally accessible across all skills (not locked to METRIC_REVIEW_SKILLS)', () => {
    expect(metricProposeMutationTool.applicableSkills).toBeUndefined();
    expect(metricProposeMutationTool.name).toBe('metric.propose_mutation');
    expect(metricProposeMutationTool.aliases).toContain(
      'mutation_user_fitness_metric',
    );
  });

  it('requires an explicit sport for FTP instead of guessing from context', async () => {
    await expect(
      validateAiToolInput(metricProposeMutationTool, context().ctx, {
        metricType: 'FTP',
        value: 280,
      }),
    ).resolves.toMatchObject({
      ok: false,
      code: 'MISSING_SPORT_TYPE',
    });
  });

  it('rejects a model-inferred sport when server evidence is ambiguous', async () => {
    const fixture = context();
    fixture.ctx.currentUserPrompt = '请把我的 FTP 更新为 295 W。';
    fixture.activities.countReadyActivitiesBySportSince.mockResolvedValue([
      { sportType: 'CYCLING', count: 6 },
      { sportType: 'RUN', count: 5 },
    ]);
    await expect(
      validateAiToolInput(metricProposeMutationTool, fixture.ctx, {
        metricType: 'FTP',
        value: 295,
        sportType: 'CYCLING',
      }),
    ).resolves.toMatchObject({
      ok: false,
      code: 'MISSING_SPORT_EVIDENCE',
    });
  });

  it('uses the only recorded metric sport when the user omits sport', async () => {
    const fixture = context();
    fixture.ctx.currentUserPrompt = '请把我的 FTP 更新为 295 W。';
    fixture.userService.listRecordedFitnessMetricSports.mockResolvedValue([
      'CYCLING',
    ]);

    await expect(
      validateAiToolInput(metricProposeMutationTool, fixture.ctx, {
        metricType: 'FTP',
        value: 295,
        sportType: 'CYCLING',
      }),
    ).resolves.toEqual({ ok: true });
    expect(
      fixture.activities.countReadyActivitiesBySportSince,
    ).not.toHaveBeenCalled();
  });

  it('uses a strongly dominant recent sport when no unique metric track exists', async () => {
    const fixture = context();
    fixture.ctx.currentUserPrompt = '请把我的 FTP 更新为 295 W。';
    fixture.activities.countReadyActivitiesBySportSince.mockResolvedValue([
      { sportType: 'CYCLING', count: 12 },
      { sportType: 'RUN', count: 2 },
      { sportType: 'SWIM', count: 1 },
    ]);

    await expect(
      validateAiToolInput(metricProposeMutationTool, fixture.ctx, {
        metricType: 'FTP',
        value: 295,
        sportType: 'CYCLING',
      }),
    ).resolves.toEqual({ ok: true });
    expect(
      fixture.activities.countReadyActivitiesBySportSince,
    ).toHaveBeenCalledWith('athlete-1', new Date('2026-07-15T04:00:00.000Z'), [
      'RUN',
      'CYCLING',
      'SWIM',
    ]);
  });

  it.each([
    {
      name: '样本少于 5 次',
      counts: [{ sportType: 'CYCLING', count: 4 }],
    },
    {
      name: '主项占比不足 80%',
      counts: [
        { sportType: 'CYCLING', count: 8 },
        { sportType: 'RUN', count: 3 },
      ],
    },
  ])('asks instead of inferring when $name', async ({ counts }) => {
    const fixture = context();
    fixture.ctx.currentUserPrompt = '请把我的 FTP 更新为 295 W。';
    fixture.activities.countReadyActivitiesBySportSince.mockResolvedValue(
      counts,
    );

    await expect(
      validateAiToolInput(metricProposeMutationTool, fixture.ctx, {
        metricType: 'FTP',
        value: 295,
        sportType: 'CYCLING',
      }),
    ).resolves.toMatchObject({
      ok: false,
      code: 'MISSING_SPORT_EVIDENCE',
    });
  });

  it.each(['2026-02-30', '2026-10-13'])(
    'rejects invalid or future athlete-local effective date %s',
    async (effectiveDate) => {
      await expect(
        validateAiToolInput(metricProposeMutationTool, context().ctx, {
          metricType: 'FTP',
          value: 280,
          sportType: 'CYCLING',
          effectiveDate,
        }),
      ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    },
  );

  it('stages a pre-commit proposal with before/after value and zone impact without writing DB directly', async () => {
    const fixture = context();
    await expect(
      metricProposeMutationTool.execute(fixture.ctx, {
        metricType: 'FTP',
        value: 280,
        sportType: 'CYCLING',
      }),
    ).resolves.toMatchObject({
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'metrics',
      proposal: {
        id: 'proposal-ftp',
        payload: {
          kind: 'fitness_metric_mutation',
          action: 'UPSERT',
          metricType: 'FTP',
          sportType: 'CYCLING',
          value: 280,
          previousValue: 240,
          unit: 'W',
          zoneImpact: 'power_zones',
          effectiveDate: '2026-10-12',
        },
      },
    });
    expect(fixture.pendingProposals.createProposal).toHaveBeenCalledTimes(1);
    expect(
      fixture.userService.replaceManualFitnessMetricsForDialog,
    ).not.toHaveBeenCalled();
  });

  it('omits UNKNOWN sport prefix in VO2_MAX proposal summaries for upsert and delete', async () => {
    const fixture = context();
    fixture.ctx.users.fitnessMetrics = jest.fn(() => ({
      findFirst: jest.fn(async () => ({ value: 21.85, value2: null })),
    })) as never;

    const upsertRes = await metricProposeMutationTool.execute(fixture.ctx, {
      metricType: 'VO2_MAX',
      value: 36,
      sportType: 'RUN',
    });
    expect(upsertRes.proposal.summary).not.toContain('UNKNOWN');
    expect(upsertRes.proposal.summary).toBe(
      'Account-wide VO2_MAX (Daniels RUN pace zones): 21.9 ml/kg/min → 36.0 ml/kg/min (2026-10-12)',
    );
    expect(upsertRes.proposal.payload).toMatchObject({
      metricType: 'VO2_MAX',
      sportType: 'UNKNOWN',
      value: 36,
    });

    const deleteRes = await metricProposeMutationTool.execute(fixture.ctx, {
      action: 'DELETE',
      metricType: 'VO2_MAX',
      effectiveDate: '2026-10-12',
    });
    expect(deleteRes.proposal.summary).not.toContain('UNKNOWN');
    expect(deleteRes.proposal.summary).toBe(
      'Delete account-wide VO2_MAX (Daniels RUN pace zones) on 2026-10-12',
    );
  });

  describe('I-36 negative-timezone FTP preview, previousValue, and willRecalculate', () => {
    it.each(['America/Toronto', 'America/Los_Angeles'])(
      'computes 130 W Friel projectedZones and previousValue=110 W on athlete-local today in %s when UTC has crossed midnight',
      async (timezone) => {
        const turnNow = new Date('2027-01-02T01:39:26.000Z');
        const sameDayAutoRecordedAt = new Date('2027-01-01T18:00:00.000Z');
        const fixture = context();
        fixture.userService.getPreferredTimezone.mockResolvedValue(timezone);
        fixture.ctx.currentTurnStartedAt = turnNow;
        fixture.ctx.currentUserPrompt = 'Update my cycling FTP to 130 W';
        fixture.ctx.lang = 'en';

        // Simulate real recordedAt <= upperBound filtering in lookupTargetDateMetricSnapshot
        fixture.ctx.users = {
          fitnessMetrics: jest.fn(() => ({
            findFirst: jest.fn(
              async (args: {
                where: {
                  source?: MetricSource;
                  recordedAt?: Date | { lte?: Date };
                };
              }) => {
                if (args.where.source === MetricSource.MANUAL) return null;
                const lte =
                  args.where.recordedAt &&
                  !(args.where.recordedAt instanceof Date)
                    ? args.where.recordedAt.lte
                    : undefined;
                if (lte && sameDayAutoRecordedAt <= lte) {
                  return { value: 110, value2: null };
                }
                return null;
              },
            ),
          })),
        } as never;

        fixture.ctx.prisma = {
          userProfile: {
            findUnique: async () => ({
              preferredSports: 'CYCLING',
              loadSources: 'POWER,HEART_RATE',
              heartRateZoneModel: 'MHR',
              paceZoneModel: 'DANIELS',
              powerZoneModel: PowerZoneModel.FRIEL,
            }),
          },
          userFitnessMetric: {
            findMany: async () => [
              {
                sport: SportType.CYCLING,
                type: UserFitnessMetricType.FTP,
                source: MetricSource.AUTO,
                value: 110,
                value2: null,
                recordedAt: sameDayAutoRecordedAt,
                createdAt: sameDayAutoRecordedAt,
              },
            ],
          },
          userZoneSetting: { findMany: async () => [] },
          userSetting: {
            findMany: async () => [
              { category: 'UNIT_SYSTEM', value: 'METRIC' },
            ],
          },
        } as never;

        const out = await metricProposeMutationTool.execute(fixture.ctx, {
          metricType: 'FTP',
          sportType: 'CYCLING',
          value: 130,
          effectiveDate: '2027-01-01',
        });

        expect(out.proposal.payload).toMatchObject({
          effectiveDate: '2027-01-01',
          previousValue: 110,
          previousValueSource: 'EFFECTIVE_ON_DATE',
          value: 130,
        });
        expect(out.formattedBefore).toBe('110 W');
        expect(out.formattedAfter).toBe('130 W');
        expect(out.projectedZones).not.toBeNull();
        expect(out.projectedZones!.willRecalculate).toBe(true);
        expect(out.projectedZones!.shadowedByNewerMetric).toBeUndefined();

        // Friel 130 W boundaries: 56/76/91/106/121/151% -> 73 / 99 / 118 / 138 / 157 / 196 W
        const projectedMins = out.projectedZones!.projectedZones.map(
          (z) => z.min,
        );
        const projectedMaxs = out.projectedZones!.projectedZones.map(
          (z) => z.max,
        );
        expect(projectedMins).toEqual([0, 73, 99, 118, 138, 157, 196]);
        expect(projectedMaxs.slice(0, 6)).toEqual([73, 99, 118, 138, 157, 196]);
      },
    );

    it('replaces a cross-UTC-midnight same-local-day MANUAL row in negative timezone preview', async () => {
      const turnNow = new Date('2027-01-02T01:39:26.000Z');
      const priorSameLocalDayManual = new Date('2027-01-02T01:10:00.000Z');
      const preview = await previewZonesWithProposedMetric(
        {} as never,
        'athlete-tz-1',
        {
          metricType: UserFitnessMetricType.FTP,
          sportType: SportType.CYCLING,
          action: 'UPSERT',
          value: 130,
          effectiveDate: '2027-01-01',
          athleteToday: '2027-01-01',
          timezone: 'America/Los_Angeles',
          now: turnNow,
        },
        {
          base: { powerZoneModel: PowerZoneModel.FRIEL },
          fitnessMetrics: [
            {
              sport: SportType.CYCLING,
              type: UserFitnessMetricType.FTP,
              source: MetricSource.MANUAL,
              value: 110,
              value2: null,
              recordedAt: priorSameLocalDayManual,
              createdAt: priorSameLocalDayManual,
            },
          ],
          savedSettings: [],
          unitSystem: 'METRIC',
        },
      );

      expect(preview).not.toBeNull();
      expect(preview!.willRecalculate).toBe(true);
      expect(preview!.projectedZones.map((z) => z.min)).toEqual([
        0, 73, 99, 118, 138, 157, 196,
      ]);
    });

    it('exposes shadowedByNewerMetric=true and willRecalculate=false when a historical date is shadowed by a newer AUTO/MANUAL metric', async () => {
      const turnNow = new Date('2027-01-02T12:00:00.000Z');
      const newerAutoDate = new Date('2027-01-01T18:00:00.000Z');
      const preview = await previewZonesWithProposedMetric(
        {} as never,
        'athlete-shadow-1',
        {
          metricType: UserFitnessMetricType.FTP,
          sportType: SportType.CYCLING,
          action: 'UPSERT',
          value: 130,
          effectiveDate: '2026-12-20',
          athleteToday: '2027-01-02',
          timezone: 'UTC',
          now: turnNow,
        },
        {
          base: { powerZoneModel: PowerZoneModel.FRIEL },
          fitnessMetrics: [
            {
              sport: SportType.CYCLING,
              type: UserFitnessMetricType.FTP,
              source: MetricSource.AUTO,
              value: 110,
              value2: null,
              recordedAt: newerAutoDate,
              createdAt: newerAutoDate,
            },
          ],
          savedSettings: [],
          unitSystem: 'METRIC',
        },
      );

      expect(preview).not.toBeNull();
      expect(preview!.willRecalculate).toBe(false);
      expect(preview!.shadowedByNewerMetric).toBe(true);
      expect(preview!.unchangedReason).toBe('SHADOWED_BY_NEWER_METRIC');
      expect(preview!.shadowingMetric).toMatchObject({
        value: 110,
        source: MetricSource.AUTO,
        recordedAt: newerAutoDate.toISOString(),
        sport: SportType.CYCLING,
      });
    });

    it('returns willRecalculate=false with SAME_EFFECTIVE_ANCHOR when setting the identical FTP value', async () => {
      const turnNow = new Date('2027-01-02T12:00:00.000Z');
      const existingAt = new Date('2027-01-02T08:00:00.000Z');
      const preview = await previewZonesWithProposedMetric(
        {} as never,
        'athlete-same-1',
        {
          metricType: UserFitnessMetricType.FTP,
          sportType: SportType.CYCLING,
          action: 'UPSERT',
          value: 110,
          effectiveDate: '2027-01-02',
          athleteToday: '2027-01-02',
          timezone: 'UTC',
          now: turnNow,
        },
        {
          base: { powerZoneModel: PowerZoneModel.FRIEL },
          fitnessMetrics: [
            {
              sport: SportType.CYCLING,
              type: UserFitnessMetricType.FTP,
              source: MetricSource.AUTO,
              value: 110,
              value2: null,
              recordedAt: existingAt,
              createdAt: existingAt,
            },
          ],
          savedSettings: [],
          unitSystem: 'METRIC',
        },
      );

      expect(preview).not.toBeNull();
      expect(preview!.willRecalculate).toBe(false);
      expect(preview!.unchangedReason).toBe('SAME_EFFECTIVE_ANCHOR');
      expect(preview!.shadowedByNewerMetric).toBeUndefined();
    });
  });

  describe('I-36 shift-left cross-metric validation in metric.propose_mutation', () => {
    it('allows proposing MANUAL FTP=130 W when CP=116 W is AUTO', async () => {
      const fixture = context();
      (
        fixture.userService as Record<string, unknown>
      ).getFitnessMetricValidationContext = jest.fn(async () => ({
        [UserFitnessMetricType.CP]: 116,
        sources: { [UserFitnessMetricType.CP]: MetricSource.AUTO },
      }));

      await expect(
        validateAiToolInput(metricProposeMutationTool, fixture.ctx, {
          metricType: 'FTP',
          value: 130,
          sportType: 'CYCLING',
        }),
      ).resolves.toEqual({ ok: true });
    });

    it('blocks proposing MANUAL FTP=130 W at proposal time with structured error when CP=116 W is MANUAL', async () => {
      const fixture = context();
      (
        fixture.userService as Record<string, unknown>
      ).getFitnessMetricValidationContext = jest.fn(async () => ({
        [UserFitnessMetricType.CP]: 116,
        sources: { [UserFitnessMetricType.CP]: MetricSource.MANUAL },
      }));

      const res = await validateAiToolInput(
        metricProposeMutationTool,
        fixture.ctx,
        {
          metricType: 'FTP',
          value: 130,
          sportType: 'CYCLING',
        },
      );
      expect(res).toMatchObject({
        ok: false,
        code: 'METRIC_VALIDATION_CONFLICT',
      });
      if ('message' in res) {
        expect(res.message).toContain('ftp_not_consistent_with_cp');
        expect(res.message).toContain('MANUAL CP=116 W');
        expect(res.message).not.toContain('体能指标校验');
      }
    });
  });

  describe('I-36 MAX_HR UNKNOWN / all_sports sport evidence', () => {
    it.each([
      ['all_sports string', { answers: { maxhr_scope: 'all_sports' } }],
      ['all_sports array', { answers: { maxhr_scope: ['all_sports'] } }],
      ['all sports', { answers: { maxhr_scope: ['all sports'] } }],
      ['overall', { answers: { maxhr_scope: ['overall'] } }],
      ['account-wide', { answers: { maxhr_scope: ['account-wide'] } }],
      ['Chinese 所有运动', { answers: { maxhr_scope: ['所有运动'] } }],
      ['Chinese 全局', { answers: { maxhr_scope: ['全局'] } }],
      [
        'optionLabel fallback',
        { optionLabels: ['All sports (default profile)'] },
      ],
      ['notes fallback', { notes: { maxhr_scope: 'Apply across all sports' } }],
    ])(
      'accepts MAX_HR=203 with sportType=UNKNOWN when questionResponse has %s',
      async (_label, responseFields) => {
        const fixture = context();
        fixture.ctx.currentUserPrompt = '';
        fixture.ctx.questionResponse = {
          declinedAll: false,
          skippedQuestionIds: [],
          ...responseFields,
        };

        await expect(
          validateAiToolInput(metricProposeMutationTool, fixture.ctx, {
            metricType: 'MAX_HR',
            value: 203,
            sportType: 'UNKNOWN',
          }),
        ).resolves.toEqual({ ok: true });
      },
    );

    it('accepts MAX_HR=203 with sportType=UNKNOWN when DB already has a sole UNKNOWN MAX_HR record', async () => {
      const fixture = context();
      fixture.ctx.currentUserPrompt = 'Update my max HR to 203';
      fixture.userService.listRecordedFitnessMetricSports.mockResolvedValue([
        SportType.UNKNOWN,
      ]);

      await expect(
        validateAiToolInput(metricProposeMutationTool, fixture.ctx, {
          metricType: 'MAX_HR',
          value: 203,
          sportType: 'UNKNOWN',
        }),
      ).resolves.toEqual({ ok: true });
      expect(
        fixture.userService.listRecordedFitnessMetricSports,
      ).toHaveBeenCalledWith('athlete-1', UserFitnessMetricType.MAX_HR, {
        includeUnknown: true,
      });
    });

    it('still asks when MAX_HR has both UNKNOWN and RUN tracks and user did not specify scope', async () => {
      const fixture = context();
      fixture.ctx.currentUserPrompt = 'Update my max HR to 203';
      fixture.userService.listRecordedFitnessMetricSports.mockResolvedValue([
        SportType.UNKNOWN,
        SportType.RUN,
      ]);

      await expect(
        validateAiToolInput(metricProposeMutationTool, fixture.ctx, {
          metricType: 'MAX_HR',
          value: 203,
          sportType: 'UNKNOWN',
        }),
      ).resolves.toMatchObject({
        ok: false,
        code: 'MISSING_SPORT_EVIDENCE',
      });
    });

    it('documents UNKNOWN for account-wide/default profile in sportType schema description', () => {
      const sportProp = metricProposeMutationTool.parameters.properties
        ?.sportType as { description?: string } | undefined;
      expect(sportProp?.description).toContain(
        'Use UNKNOWN for account-wide/default profile',
      );
    });

    it.each([
      ['FTP', 260, 'Update my FTP to 260 W in my profile'],
      ['FTP', 260, '更新通用FTP到260'],
      ['TP', 3.8, 'Set my overall TP to 4:20/km'],
    ])(
      'R1 P1-3: rejects sportType=UNKNOWN for non-account-wide metric %s even when prompt says "%s"',
      async (metricType, value, prompt) => {
        const fixture = context();
        fixture.ctx.currentUserPrompt = prompt;
        await expect(
          validateAiToolInput(metricProposeMutationTool, fixture.ctx, {
            metricType,
            value,
            sportType: 'UNKNOWN',
          }),
        ).resolves.toMatchObject({
          ok: false,
          code: 'MISSING_SPORT_EVIDENCE',
        });
      },
    );

    it('R1 P1-3: rejects bare "profile" wording when MAX_HR has both UNKNOWN and RUN tracks', async () => {
      const fixture = context();
      fixture.ctx.currentUserPrompt = 'Update my max HR to 203 in my profile';
      fixture.userService.listRecordedFitnessMetricSports.mockResolvedValue([
        SportType.UNKNOWN,
        SportType.RUN,
      ]);

      await expect(
        validateAiToolInput(metricProposeMutationTool, fixture.ctx, {
          metricType: 'MAX_HR',
          value: 203,
          sportType: 'UNKNOWN',
        }),
      ).resolves.toMatchObject({
        ok: false,
        code: 'MISSING_SPORT_EVIDENCE',
      });
    });

    it('R1 P1-3: blocks UNKNOWN when currentUserPrompt names RUN even if questionResponse contains an account-wide phrase', async () => {
      const fixture = context();
      fixture.ctx.currentUserPrompt = 'Update my running max HR to 203';
      fixture.ctx.questionResponse = {
        declinedAll: false,
        skippedQuestionIds: [],
        answers: { maxhr_scope: ['all_sports'] },
      };

      await expect(
        validateAiToolInput(metricProposeMutationTool, fixture.ctx, {
          metricType: 'MAX_HR',
          value: 203,
          sportType: 'UNKNOWN',
        }),
      ).resolves.toMatchObject({
        ok: false,
        code: 'MISSING_SPORT_EVIDENCE',
      });
    });
  });

  describe('I-36 R1 P2-3 & P2-4 zone preview filtering and timezone loading', () => {
    it('P2-3: ignores rejected abnormal AUTO MAX_HR > 210 so historical MANUAL MAX_HR recalculates without false shadowing', async () => {
      const turnNow = new Date('2027-01-02T12:00:00.000Z');
      const preview = await previewZonesWithProposedMetric(
        {} as never,
        'athlete-hr-filter-1',
        {
          metricType: UserFitnessMetricType.MAX_HR,
          sportType: SportType.UNKNOWN,
          action: 'UPSERT',
          value: 195,
          effectiveDate: '2026-12-20',
          athleteToday: '2027-01-02',
          timezone: 'UTC',
          now: turnNow,
        },
        {
          base: { heartRateZoneModel: HeartRateZoneModel.MHR },
          fitnessMetrics: [
            {
              sport: SportType.UNKNOWN,
              type: UserFitnessMetricType.MAX_HR,
              source: MetricSource.MANUAL,
              value: 185,
              value2: null,
              recordedAt: new Date('2026-12-01T00:00:00.000Z'),
              createdAt: new Date('2026-12-01T00:00:00.000Z'),
            },
            {
              sport: SportType.UNKNOWN,
              type: UserFitnessMetricType.MAX_HR,
              source: MetricSource.AUTO,
              value: 225,
              value2: null,
              recordedAt: new Date('2027-01-01T18:00:00.000Z'),
              createdAt: new Date('2027-01-01T18:00:00.000Z'),
            },
          ],
          savedSettings: [],
          unitSystem: 'METRIC',
        },
      );

      expect(preview).not.toBeNull();
      expect(preview!.willRecalculate).toBe(true);
      expect(preview!.shadowedByNewerMetric).toBeUndefined();
      expect(preview!.shadowingMetric).toBeUndefined();
      expect(preview!.unchangedReason).toBeUndefined();
    });

    it('P2-3: does not report SHADOWED_BY_NEWER_METRIC for historical LTHR when HR zones are MHR-based (BENCHMARK_UNRELATED)', async () => {
      const turnNow = new Date('2027-01-02T12:00:00.000Z');
      const preview = await previewZonesWithProposedMetric(
        {} as never,
        'athlete-mhr-lthr-1',
        {
          metricType: UserFitnessMetricType.LTHR,
          sportType: SportType.RUN,
          action: 'UPSERT',
          value: 172,
          effectiveDate: '2026-12-20',
          athleteToday: '2027-01-02',
          timezone: 'UTC',
          now: turnNow,
        },
        {
          base: { heartRateZoneModel: HeartRateZoneModel.MHR },
          fitnessMetrics: [
            {
              sport: SportType.UNKNOWN,
              type: UserFitnessMetricType.MAX_HR,
              source: MetricSource.MANUAL,
              value: 195,
              value2: null,
              recordedAt: new Date('2026-12-01T00:00:00.000Z'),
              createdAt: new Date('2026-12-01T00:00:00.000Z'),
            },
            {
              sport: SportType.RUN,
              type: UserFitnessMetricType.LTHR,
              source: MetricSource.AUTO,
              value: 175,
              value2: null,
              recordedAt: new Date('2027-01-01T18:00:00.000Z'),
              createdAt: new Date('2027-01-01T18:00:00.000Z'),
            },
          ],
          savedSettings: [],
          unitSystem: 'METRIC',
        },
      );

      expect(preview).not.toBeNull();
      expect(preview!.willRecalculate).toBe(false);
      expect(preview!.reason).toBe('BENCHMARK_UNRELATED');
      expect(preview!.unchangedReason).toBeUndefined();
      expect(preview!.shadowedByNewerMetric).toBeUndefined();
      expect(preview!.shadowingMetric).toBeUndefined();
    });

    it('P2-4: loads athlete timezone from DB even when athleteToday is passed without timezone, replacing cross-UTC-midnight local same-day MANUAL row', async () => {
      const turnNow = new Date('2027-01-02T01:39:26.000Z');
      const priorSameLocalDayManual = new Date('2027-01-02T01:10:00.000Z');
      const findFirstTimezone = jest.fn(async () => ({
        value: 'America/Los_Angeles',
      }));
      const txMock = {
        userBodyMetric: {
          findFirst: findFirstTimezone,
        },
      };

      const preview = await previewZonesWithProposedMetric(
        txMock as never,
        'athlete-tz-load-1',
        {
          metricType: UserFitnessMetricType.FTP,
          sportType: SportType.CYCLING,
          action: 'UPSERT',
          value: 130,
          effectiveDate: '2027-01-01',
          athleteToday: '2027-01-01',
          now: turnNow,
        },
        {
          base: { powerZoneModel: PowerZoneModel.FRIEL },
          fitnessMetrics: [
            {
              sport: SportType.CYCLING,
              type: UserFitnessMetricType.FTP,
              source: MetricSource.MANUAL,
              value: 110,
              value2: null,
              recordedAt: priorSameLocalDayManual,
              createdAt: priorSameLocalDayManual,
            },
          ],
          savedSettings: [],
          unitSystem: 'METRIC',
        },
      );

      expect(findFirstTimezone).toHaveBeenCalledTimes(1);
      expect(preview).not.toBeNull();
      expect(preview!.willRecalculate).toBe(true);
      expect(preview!.projectedZones.map((z) => z.min)).toEqual([
        0, 73, 99, 118, 138, 157, 196,
      ]);
    });
  });
});

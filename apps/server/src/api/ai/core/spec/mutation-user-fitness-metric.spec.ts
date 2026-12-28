import { describe, expect, it, jest } from '@jest/globals';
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
});

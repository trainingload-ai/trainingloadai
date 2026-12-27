import { describe, expect, it, jest } from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import {
  CoachDecisionState,
  PlanWorkoutActivityLinkSource,
  SportType,
  UserFitnessMetricType,
} from '@prisma/client';
import {
  COACH_ENTITY_PROPOSAL_DECISION_TYPES,
  overlayBatchCalendarConflicts,
} from '@shared/coach-pending-proposal';
import { CoachBranchingController } from '@/api/ai/coach-branching.controller';
import { COACH_TOOL_DEFINITIONS } from '@/api/ai/core/tool.registry';
import { userBodyWeightMutationTool } from '../mutationUserBodyWeight.tool';
import { metricProposeMutationTool } from '../mutationUserFitnessMetric.tool';
import { activityProposeDeleteTool } from '../mutationDeleteActivity.tool';
import { competitionProposeMutationTool } from '../mutationCompetitionEvent.tool';
import { planCalendarEditTool } from '../planCalendarEdit.tool';
import { validateFitnessMetricCandidate } from '@/api/user/fitness-metric-validator';
import { PlanWriteSupport } from '@/api/plan/application/plan-write.support';
import { PlanCalendarDraftService } from '@/api/plan/application/plan-calendar-draft.service';
import type { AiToolContext } from '../../tool.types';

function makeBaseCtx(overrides: Partial<AiToolContext> = {}): AiToolContext {
  const createdProposals: any[] = [];
  return {
    session: { user: { id: 'u-1' } },
    lang: 'en',
    i18n: { t: (k: string) => k },
    currentTurnStartedAt: new Date('2026-12-13T10:00:00.000Z'),
    currentTurnCalendar: { timezone: 'Asia/Shanghai', today: '2026-12-13' },
    userService: {
      getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      listRecordedFitnessMetricSports: jest.fn(async () => []),
    },
    pendingProposals: {
      createProposal: jest.fn(async (input: any) => {
        const dto = {
          id: `prop-${createdProposals.length + 1}`,
          category: input.category,
          decisionType: 'ENTITY_TEST',
          state: 'PROPOSED',
          summary: input.summary,
          rationale: input.rationale ?? null,
          payload: input.payload,
          createdAt: '2026-12-13T10:00:00.000Z',
        };
        createdProposals.push(dto);
        return dto;
      }),
    },
    ...overrides,
  } as unknown as AiToolContext;
}

describe('Batch 1C server confirmations, tools, units, events, and concurrency guards', () => {
  it('CF02: CoachBranchingController strictly rejects empty/blank/missing/oversized proposalIds on confirm and discard', async () => {
    const confirmProposals = jest.fn(async () => ({
      appliedIds: ['p-1'],
      results: [{ id: 'p-1', status: 'APPLIED' as const }],
      failed: [],
    }));
    const discardAll = jest.fn(async () => ({
      discarded: 1,
      discardedIds: ['p-1'],
    }));
    const controller = new CoachBranchingController(
      {} as never,
      {} as never,
      {} as never,
      { confirmProposals, discardAll } as never,
    );

    await expect(
      controller.confirmPendingProposals('u-1', { proposalIds: [] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.confirmPendingProposals('u-1', { proposalIds: ['  '] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.confirmPendingProposals('u-1', undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.discardPendingProposals('u-1', { proposalIds: [] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.discardPendingProposals('u-1', {
        proposalIds: Array.from({ length: 101 }, (_, i) => `id-${i}`),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(confirmProposals).not.toHaveBeenCalled();
    expect(discardAll).not.toHaveBeenCalled();

    const discardRes = await controller.discardPendingProposals('u-1', {
      proposalIds: ['p-1', 'p-1'],
    });
    expect(discardRes).toEqual({ discarded: 1, discardedIds: ['p-1'] });
    expect(discardAll).toHaveBeenCalledWith('u-1', ['p-1']);
  });

  it('CF05: legacy mutation_apply_fitness_calculation is completely removed from model tool registry', () => {
    const names = COACH_TOOL_DEFINITIONS.flatMap((t) => [
      t.name,
      ...(t.aliases ?? []),
    ]);
    expect(names).not.toContain('mutation_apply_fitness_calculation');
  });

  it('Spec:S14: mutationUserBodyWeight accepts compact unit suffixes like 68kg and 150lbs while rejecting bare numbers and unrelated words', async () => {
    const baseCtx = makeBaseCtx();

    for (const [prompt, value, unit] of [
      ['我今天体重68kg', 68, 'kg'],
      ['Weight 68.5kg today', 68.5, 'kg'],
      ['150lbs this morning', 150, 'lb'],
      ['150LB', 150, 'lb'],
      ['68公斤', 68, 'kg'],
    ] as const) {
      const res = await userBodyWeightMutationTool.validateInput!(
        { ...baseCtx, currentUserPrompt: prompt },
        { value, unit },
      );
      expect(res).toEqual({ ok: true });
    }

    for (const [prompt, value, unit] of [
      ['今天体重 68', 68, 'kg'],
      ['replace the light bulb 68', 68, 'lb'],
      ['background check 68', 68, 'kg'],
    ] as const) {
      const res = await userBodyWeightMutationTool.validateInput!(
        { ...baseCtx, currentUserPrompt: prompt },
        { value, unit },
      );
      expect(res).toMatchObject({ ok: false, code: 'MISSING_UNIT_EVIDENCE' });
    }
  });

  it('UL03: AET_PACE uses sec/km and rejects m/s values like 3.333; CP/CS secondary units use J and m', async () => {
    expect(
      validateFitnessMetricCandidate({
        type: UserFitnessMetricType.AET_PACE,
        value: 300,
        sport: SportType.RUN,
      }),
    ).toEqual({ valid: true });

    expect(
      validateFitnessMetricCandidate({
        type: UserFitnessMetricType.AET_PACE,
        value: 3.333,
        sport: SportType.RUN,
      }),
    ).toMatchObject({ valid: false });

    expect(
      validateFitnessMetricCandidate({
        type: UserFitnessMetricType.CP,
        value: 250,
        value2: 20000,
        sport: SportType.CYCLING,
      }),
    ).toEqual({ valid: true });

    expect(
      validateFitnessMetricCandidate({
        type: UserFitnessMetricType.CS,
        value: 4,
        value2: 200,
        sport: SportType.RUN,
      }),
    ).toEqual({ valid: true });

    const ctx = makeBaseCtx({
      currentUserPrompt: 'My running aerobic threshold pace is 5:00/km',
    });
    const invalidTool = await metricProposeMutationTool.validateInput!(ctx, {
      metricType: 'AET_PACE',
      sportType: 'RUN',
      value: 3.333,
    });
    expect(invalidTool).toMatchObject({ ok: false, code: 'INVALID_INPUT' });

    const validTool = await metricProposeMutationTool.validateInput!(ctx, {
      metricType: 'AET_PACE',
      sportType: 'RUN',
      value: 300,
    });
    expect(validTool).toEqual({ ok: true });

    const staged = await metricProposeMutationTool.execute(ctx, {
      metricType: 'AET_PACE',
      sportType: 'RUN',
      value: 300,
    });
    expect(staged.proposal.payload).toMatchObject({
      kind: 'fitness_metric_mutation',
      metricType: 'AET_PACE',
      value: 300,
      unit: 'sec/km',
    });
    expect(staged.proposal.summary).toContain('5:00/km');

    const cpStaged = await metricProposeMutationTool.execute(
      makeBaseCtx({ currentUserPrompt: 'cycling CP 250W W prime 20000J' }),
      {
        metricType: 'CP',
        sportType: 'CYCLING',
        value: 250,
        value2: 20000,
      },
    );
    expect(cpStaged.proposal.payload).toMatchObject({
      unit: 'W',
      unit2: 'J',
      value: 250,
      value2: 20000,
    });
  });

  it('Spec:S03: historical fitness metric proposal queries target-date manual/effective snapshot instead of later date latest value', async () => {
    const findFirst = jest
      .fn<() => Promise<{ id?: string; value: number; value2: number | null }>>()
      // First query: exact target date manual row (2026-12-10 = 220W)
      .mockResolvedValueOnce({ id: 'row-dec10', value: 220, value2: null })
      // Second query: effective on target date
      .mockResolvedValueOnce({ value: 220, value2: null });

    const ctx = makeBaseCtx({
      currentUserPrompt: 'Update my cycling FTP on 2026-12-10 to 255W',
      users: {
        fitnessMetrics: () => ({ findFirst }),
      } as never,
    });

    const out = await metricProposeMutationTool.execute(ctx, {
      metricType: 'FTP',
      sportType: 'CYCLING',
      value: 255,
      effectiveDate: '2026-12-10',
    });

    expect(out.proposal.payload).toMatchObject({
      previousValue: 220,
      previousValueSource: 'TARGET_DATE_MANUAL',
      targetDateManualRecordId: 'row-dec10',
      targetDateManualValue: 220,
      effectiveDate: '2026-12-10',
    });
    expect(findFirst).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({
          recordedAt: new Date('2026-12-10T00:00:00.000Z'),
          source: 'MANUAL',
        }),
      }),
    );
  });

  it('HL01: cycling sport evidence recognizes all 10 supported languages without relaxing missing-sport guard', async () => {
    const prompts = [
      'Set my cycling FTP to 260W',
      '把我的骑行 FTP 设为 260W',
      '把我的騎行 FTP 設為 260W',
      'Setze meinen Radfahren FTP auf 260W',
      'Actualiza mi FTP de ciclismo a 260W',
      'Mets mon FTP en cyclisme à 260W',
      'Imposta la mia FTP di ciclismo a 260W',
      'サイクリングのFTPを260Wに設定して',
      '사이클링 FTP를 260W로 설정해줘',
      'Defina meu FTP de ciclismo para 260W',
    ];
    for (const prompt of prompts) {
      const res = await metricProposeMutationTool.validateInput!(
        makeBaseCtx({ currentUserPrompt: prompt }),
        { metricType: 'FTP', sportType: 'CYCLING', value: 260 },
      );
      expect(res).toEqual({ ok: true });
    }

    const ambiguous = await metricProposeMutationTool.validateInput!(
      makeBaseCtx({ currentUserPrompt: 'Set my FTP to 260W' }),
      { metricType: 'FTP', sportType: 'CYCLING', value: 260 },
    );
    expect(ambiguous).toMatchObject({
      ok: false,
      code: 'MISSING_SPORT_EVIDENCE',
    });
  });

  it('UL01: mutationDeleteActivity uses activity local date + local time + distance instead of UTC date', async () => {
    // 2026-12-12T22:00:00Z is 2026-12-13 06:00 in Asia/Shanghai (UTC+8)!
    const shanghaiCtx = makeBaseCtx({
      prisma: {
        activity: {
          findFirst: jest.fn(async () => ({
            activityName: '慢跑',
            sportType: 'RUN',
            startTime: new Date('2026-12-12T22:00:00.000Z'),
            timezone: 'Asia/Shanghai',
            distance: 10000,
            timerTime: 3000,
            elapsedTime: 3050,
          })),
        },
      } as never,
    });
    const shanghai = await activityProposeDeleteTool.execute(shanghaiCtx, {
      hashId: 'hash-shanghai-13',
    });
    expect(shanghai.proposal.payload).toMatchObject({
      kind: 'activity_delete',
      activityDate: '2026-12-13',
      activityTime: '06:00',
      timezone: 'Asia/Shanghai',
      distanceMeters: 10000,
      durationSeconds: 3000,
    });
    expect(shanghai.proposal.summary).toContain('2026-12-13 06:00');
    expect(shanghai.proposal.summary).toContain('10.0 km');

    // 2026-12-13T02:30:00Z is 2026-12-12 18:30 in America/Los_Angeles (UTC-8)!
    const laCtx = makeBaseCtx({
      prisma: {
        activity: {
          findFirst: jest.fn(async () => ({
            activityName: 'Evening Jog',
            sportType: 'RUN',
            startTime: new Date('2026-12-13T02:30:00.000Z'),
            timezone: 'America/Los_Angeles',
            distance: 5000,
            timerTime: 1600,
            elapsedTime: 1600,
          })),
        },
      } as never,
    });
    const la = await activityProposeDeleteTool.execute(laCtx, {
      hashId: 'hash-la-12',
    });
    expect(la.proposal.payload).toMatchObject({
      activityDate: '2026-12-12',
      activityTime: '18:30',
    });
  });

  it('EV01: competition update proposals produce explicit field-level diffs distinguishing goal-only vs distance/time/timezone/clear', async () => {
    const existingRace = {
      title: '冬季赛',
      startDate: '2026-12-20',
      endDate: null,
      sportType: 'RUN',
      sportDefinitionCode: null,
      distanceMeters: 10000,
      startTimeMinute: 600,
      timezone: 'Asia/Shanghai',
      importance: 'HIGH',
      goalType: 'TARGET_TIME',
      targetTimeSeconds: 3600,
      location: 'Shanghai',
      notes: 'Flat course',
    };
    const ctx = makeBaseCtx({
      coachTools: {
        competitionEventPreview: jest.fn(async () => existingRace),
      } as never,
    });

    const p1 = await competitionProposeMutationTool.execute(ctx, {
      action: 'UPDATE',
      eventId: 'race-1',
      expectedVersion: 1,
      targetTimeSeconds: 3300,
    });
    const p2 = await competitionProposeMutationTool.execute(ctx, {
      action: 'UPDATE',
      eventId: 'race-1',
      expectedVersion: 1,
      distanceMeters: 21097.5,
      targetTimeSeconds: 7200,
      startTimeMinute: 480,
      timezone: 'Asia/Tokyo',
      location: null,
      notes: null,
    });

    expect(p1.proposal.summary).not.toEqual(p2.proposal.summary);
    expect((p1.proposal.payload as any).fieldChanges).toEqual([
      {
        field: 'targetTimeSeconds',
        status: 'UPDATED',
        before: 3600,
        after: 3300,
      },
    ]);
    expect((p2.proposal.payload as any).fieldChanges).toEqual(
      expect.arrayContaining([
        { field: 'distanceMeters', status: 'UPDATED', before: 10000, after: 21097.5 },
        { field: 'targetTimeSeconds', status: 'UPDATED', before: 3600, after: 7200 },
        { field: 'startTimeMinute', status: 'UPDATED', before: 600, after: 480 },
        { field: 'timezone', status: 'UPDATED', before: 'Asia/Shanghai', after: 'Asia/Tokyo' },
        { field: 'location', status: 'CLEARED', before: 'Shanghai', after: null },
        { field: 'notes', status: 'CLEARED', before: 'Flat course', after: null },
      ]),
    );
  });

  it('CF04: PlanWriteSupport.removeActivityPlanLinkByHash rejects stale link snapshots (A->B or relinked new linkId) inside lock', async () => {
    const currentLinks = [
      {
        id: 'link-B',
        planId: 'plan-1',
        planWorkoutId: 'wk-B',
        autoMarkedWorkoutDone: true,
        source: PlanWorkoutActivityLinkSource.MANUAL,
      },
    ];
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const revertAutoDone = jest.fn(async () => undefined);
    const support = Object.create(PlanWriteSupport.prototype);
    support.activityRead = {
      activity: () => ({
        findFirst: jest.fn(async () => ({ id: 42 })),
      }),
    };
    support.links = {
      lockLinkTargets: jest.fn(async () => true),
      findMany: jest.fn(async () => currentLinks),
      updateMany,
      suppressMatching: jest.fn(async () => undefined),
    };
    support.coachContext = { appendEvent: jest.fn(async () => undefined) };
    support.revertAutoDoneIfOrphan = revertAutoDone;

    const tx: any = {
      $executeRaw: jest.fn(async () => 1),
      $executeRawUnsafe: jest.fn(async () => 1),
    };

    // Stale preview expected link-A / wk-A, but current link is link-B / wk-B.
    await expect(
      support.removeActivityPlanLinkByHash('u-1', 'hash-1', {
        tx,
        expectedLinks: [{ linkId: 'link-A', workoutId: 'wk-A' }],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(updateMany).not.toHaveBeenCalled();
    expect(revertAutoDone).not.toHaveBeenCalled();

    // Even if same workoutId wk-B was unlinked and re-linked under a new linkId, mismatch is rejected.
    await expect(
      support.removeActivityPlanLinkByHash('u-1', 'hash-1', {
        tx,
        expectedLinks: [{ linkId: 'link-old-B', workoutId: 'wk-B' }],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(updateMany).not.toHaveBeenCalled();

    // Exact match succeeds and scopes updateMany to link-B.
    await expect(
      support.removeActivityPlanLinkByHash('u-1', 'hash-1', {
        tx,
        expectedLinks: [{ linkId: 'link-B', workoutId: 'wk-B' }],
      }),
    ).resolves.toEqual({
      success: true,
      affectedDays: [],
      affectedPlanId: 'plan-1',
      affectedWorkoutIds: ['wk-B'],
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['link-B'] } }),
      }),
      tx,
    );
  });

  it('CF07: PlanWriteSupport.updatePlan enforces expectedRevision on manual workout delete and rejects stale revisions inside lock', async () => {
    const deleteMany = jest.fn(async () => ({ count: 1 }));
    const markExternalMappings = jest.fn(async () => undefined);
    const support = Object.create(PlanWriteSupport.prototype);
    support.assertPlanOwnership = jest.fn(async () => ({
      id: 'plan-1',
      userId: 'u-1',
      title: 'Primary',
      status: 'ACTIVE',
      planningMode: 'ROLLING',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      periodWeeks: null,
      generationMetadata: null,
    }));
    support.assertMutablePlanStatus = jest.fn();
    support.plans = {
      update: jest.fn(async () => ({ id: 'plan-1', title: 'Primary' })),
      findUnique: jest.fn(async () => ({ id: 'plan-1', workouts: [] })),
    };
    support.workouts = {
      lockForUpdate: jest.fn(async () => undefined),
      findMany: jest.fn(async () => [
        {
          id: 'wk-1',
          revision: 2,
          dayOffset: 10,
          status: 'PLANNED',
          scheduledDate: new Date('2026-12-19T00:00:00.000Z'),
          links: [],
        },
      ]),
      deleteMany,
    };
    support.userService = { getPreferredTimezone: jest.fn(async () => 'UTC') };
    support.resolveWorkoutMutability = jest.fn(() => ({ mutable: true }));
    support.workoutMutability = { assertMutable: jest.fn() };
    support.markExternalMappings = markExternalMappings;
    support.buildPlanInclude = jest.fn(() => ({}));
    support.attachActualLoadToWorkouts = jest.fn(async () => undefined);
    support.coachContext = { appendEvent: jest.fn(async () => undefined) };
    support.normalizePlanRow = jest.fn((row: any) => row);

    const tx: any = {
      $executeRaw: jest.fn(async () => 1),
      $executeRawUnsafe: jest.fn(async () => 1),
    };

    // Missing expectedRevision when requireDeleteExpectedRevision is true -> rejected
    await expect(
      support.updatePlan(
        'u-1',
        'plan-1',
        { deletedWorkoutIds: ['wk-1'] },
        undefined,
        { tx, requireDeleteExpectedRevision: true },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(deleteMany).not.toHaveBeenCalled();

    // Stale expectedRevision (1 vs actual 2) -> WORKOUT_VERSION_CONFLICT, 0 deletions
    await expect(
      support.updatePlan(
        'u-1',
        'plan-1',
        {
          deletedWorkoutIds: ['wk-1'],
          deletedWorkouts: [{ id: 'wk-1', expectedRevision: 1 }],
        },
        undefined,
        { tx, requireDeleteExpectedRevision: true },
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'WORKOUT_VERSION_CONFLICT',
        conflicts: [
          { workoutId: 'wk-1', expectedRevision: 1, actualRevision: 2 },
        ],
      }),
    });
    expect(deleteMany).not.toHaveBeenCalled();
    expect(markExternalMappings).not.toHaveBeenCalled();

    // Matching expectedRevision (2) -> succeeds
    await support.updatePlan(
      'u-1',
      'plan-1',
      {
        deletedWorkoutIds: ['wk-1'],
        deletedWorkouts: [{ id: 'wk-1', expectedRevision: 2 }],
      },
      undefined,
      { tx, requireDeleteExpectedRevision: true },
    );
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });

  it('CF06: overlays same-batch pending INJURED marker onto draft conflict check and clears resolved markers', async () => {
    const addedConflict = overlayBatchCalendarConflicts({
      targetDates: ['2026-12-18'],
      baseMarkers: [],
      baseCompetitions: [],
      proposals: [
        {
          id: 'prop-injured-18',
          payload: {
            kind: 'day_marker_update',
            dates: ['2026-12-18'],
            type: 'INJURED',
            note: 'Left knee',
          },
        },
      ],
    });
    expect(addedConflict).toEqual([
      { date: '2026-12-18', kind: 'INJURED', title: 'Left knee' },
    ]);

    const clearedConflict = overlayBatchCalendarConflicts({
      targetDates: ['2026-12-18'],
      baseMarkers: [
        {
          date: '2026-12-18',
          type: 'REST',
          note: null,
          updatedAt: '2026-12-10T00:00:00.000Z',
        },
      ],
      baseCompetitions: [],
      proposals: [
        {
          id: 'prop-clear-18',
          payload: {
            kind: 'day_marker_update',
            dates: ['2026-12-18'],
            type: null,
            note: null,
            existingMarkers: [
              {
                date: '2026-12-18',
                type: 'REST',
                note: null,
                updatedAt: '2026-12-10T00:00:00.000Z',
              },
            ],
          },
        },
      ],
    });
    expect(clearedConflict).toEqual([]);

    // Stale REST clear proposal MUST NOT erase a current INJURED conflict.
    const staleClearPreservesInjured = overlayBatchCalendarConflicts({
      targetDates: ['2026-12-18'],
      baseMarkers: [
        {
          date: '2026-12-18',
          type: 'INJURED',
          note: 'Left hamstring',
          updatedAt: '2026-12-12T00:00:00.000Z',
        },
      ],
      baseCompetitions: [],
      proposals: [
        {
          id: 'prop-clear-stale-18',
          payload: {
            kind: 'day_marker_update',
            dates: ['2026-12-18'],
            type: null,
            note: null,
            existingMarkers: [
              {
                date: '2026-12-18',
                type: 'REST',
                note: null,
                updatedAt: '2026-12-10T00:00:00.000Z',
              },
            ],
          },
        },
      ],
    });
    expect(staleClearPreservesInjured).toEqual([
      { date: '2026-12-18', kind: 'INJURED', title: 'Left hamstring' },
    ]);

    // Stale multi-day clear proposal where one date drifted MUST NOT clear the other date either.
    const multiDayPartialDriftPreservesAll = overlayBatchCalendarConflicts({
      targetDates: ['2026-12-18', '2026-12-19'],
      baseMarkers: [
        {
          date: '2026-12-18',
          type: 'REST',
          note: null,
          updatedAt: '2026-12-10T00:00:00.000Z',
        },
        {
          date: '2026-12-19',
          type: 'INJURED',
          note: 'Calf strain',
          updatedAt: '2026-12-12T00:00:00.000Z',
        },
      ],
      baseCompetitions: [],
      proposals: [
        {
          id: 'prop-clear-multi-stale',
          payload: {
            kind: 'day_marker_update',
            dates: ['2026-12-18', '2026-12-19'],
            type: null,
            note: null,
            existingMarkers: [
              {
                date: '2026-12-18',
                type: 'REST',
                note: null,
                updatedAt: '2026-12-10T00:00:00.000Z',
              },
              {
                date: '2026-12-19',
                type: 'REST',
                note: null,
                updatedAt: '2026-12-10T00:00:00.000Z',
              },
            ],
          },
        },
      ],
    });
    expect(multiDayPartialDriftPreservesAll).toEqual([
      { date: '2026-12-18', kind: 'REST' },
      { date: '2026-12-19', kind: 'INJURED', title: 'Calf strain' },
    ]);

    // Clear proposal missing existingMarkers snapshot MUST NOT erase conflicts.
    const unsnapshottedClearPreservesConflict = overlayBatchCalendarConflicts({
      targetDates: ['2026-12-18'],
      baseMarkers: [{ date: '2026-12-18', type: 'REST', note: null }],
      baseCompetitions: [],
      proposals: [
        {
          id: 'prop-clear-no-snapshot',
          payload: {
            kind: 'day_marker_update',
            dates: ['2026-12-18'],
            type: null,
            note: null,
          },
        },
      ],
    });
    expect(unsnapshottedClearPreservesConflict).toEqual([
      { date: '2026-12-18', kind: 'REST' },
    ]);

    // Same-batch RESTORE competition proposal counts as a COMPETITION conflict.
    const restoredCompetitionConflict = overlayBatchCalendarConflicts({
      targetDates: ['2026-12-20', '2026-12-21'],
      baseMarkers: [],
      baseCompetitions: [],
      proposals: [
        {
          id: 'prop-restore-race',
          payload: {
            kind: 'competition_event_mutation',
            action: 'RESTORE',
            eventId: 'race-1',
            expectedVersion: 2,
            previousTitle: 'City Marathon',
            previousStartDate: '2026-12-20',
            endDate: '2026-12-21',
          },
        },
      ],
    });
    expect(restoredCompetitionConflict).toEqual([
      { date: '2026-12-20', kind: 'COMPETITION', title: 'City Marathon' },
      { date: '2026-12-21', kind: 'COMPETITION', title: 'City Marathon' },
    ]);

    // Stale CANCEL competition proposal MUST NOT erase current competition conflict.
    const staleCancelPreservesRace = overlayBatchCalendarConflicts({
      targetDates: ['2026-12-20'],
      baseMarkers: [],
      baseCompetitions: [
        {
          id: 'race-1',
          title: 'City Marathon',
          startDate: '2026-12-20',
          endDate: '2026-12-20',
          version: 3,
        },
      ],
      proposals: [
        {
          id: 'prop-stale-cancel',
          payload: {
            kind: 'competition_event_mutation',
            action: 'CANCEL',
            eventId: 'race-1',
            expectedVersion: 2,
          },
        },
      ],
    });
    expect(staleCancelPreservesRace).toEqual([
      { date: '2026-12-20', kind: 'COMPETITION', title: 'City Marathon' },
    ]);

    // Server PlanCalendarDraftService.contextForDraft overlays pending INJURED marker and binds confirmationToken.
    const service = Object.create(PlanCalendarDraftService.prototype);
    service.storage = {
      calendarDateContext: jest.fn(async () => ({
        markers: [],
        competitions: [],
      })),
    };
    const fakeTx: any = {
      coachDecision: {
        findMany: jest.fn(async () => [
          {
            id: 'prop-injured-18',
            payload: {
              summary: 'Mark 2026-12-18 INJURED',
              payload: {
                kind: 'day_marker_update',
                dates: ['2026-12-18'],
                type: 'INJURED',
                note: 'Left knee',
              },
            },
          },
        ]),
      },
    };
    const ctx = await service.contextForDraft(
      'u-1',
      {
        id: 'draft-1',
        revision: 3,
        edits: [
          {
            kind: 'ADD',
            candidateKey: 'cand-1',
            targetDate: '2026-12-18',
            workout: {} as never,
          },
        ],
      },
      fakeTx,
      ['prop-injured-18'],
    );
    expect(ctx.conflicts).toEqual([
      { date: '2026-12-18', kind: 'INJURED', title: 'Left knee' },
    ]);
    expect(ctx.confirmationToken).toMatch(/^[a-f0-9]{64}$/);
  });

  it('Spec:S11: single plan_calendar_edit(EDIT) with CANCEL_DRAFT_ITEM + UPDATE executes undo and patch in one atomic patch call', async () => {
    const undo = jest.fn();
    const patch = jest.fn(async () => ({
      id: 'draft-1',
      planId: 'plan-1',
      revision: 3,
      stage: 'EDITING',
      edits: [],
      workouts: {},
    }));
    const review = jest.fn(async () => ({
      id: 'draft-1',
      planId: 'plan-1',
      revision: 4,
      stage: 'READY',
      edits: [],
      workouts: {},
    }));
    const ctx = makeBaseCtx({
      planService: {
        getActivePlan: jest.fn(async () => ({ id: 'plan-1' })),
        getPrimaryPlanId: jest.fn(async () => 'plan-1'),
      } as never,
      calendarDrafts: {
        current: jest.fn(async () => ({
          id: 'draft-1',
          planId: 'plan-1',
          revision: 2,
          stage: 'READY',
          edits: [],
          workouts: {},
        })),
        undo,
        patch,
        review,
      } as never,
    });

    await planCalendarEditTool.execute(ctx, {
      action: 'EDIT',
      edits: [
        { kind: 'CANCEL_DRAFT_ITEM', draftItemId: 'cand-A' },
        {
          kind: 'MOVE',
          workoutId: 'wk-B',
          expectedRevision: 5,
          targetDate: '2026-12-20',
        },
      ],
    });

    expect(undo).not.toHaveBeenCalled();
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith(
      'u-1',
      'plan-1',
      'draft-1',
      2,
      expect.any(Array),
      expect.objectContaining({
        cancelWorkoutIds: ['cand-A'],
        skipLoadPreview: true,
      }),
    );
  });
});

import { describe, expect, it, jest } from '@jest/globals';
import { CoachDecisionState } from '@prisma/client';
import { CoachPendingProposalService } from './coach-pending-proposal.service';

function makeServiceFixture() {
  const stored: Array<{
    id: string;
    branchId: string;
    contextId: string;
    state: CoachDecisionState;
    riskTier: string;
    decisionType: string;
    payload: unknown;
    rationale: string | null;
    createdAt: Date;
    userId: string;
  }> = [];

  const calendarDayMarker = {
    findMany: jest.fn(async () => []),
    deleteMany: jest.fn(async () => ({ count: 1 })),
    upsert: jest.fn(async () => ({})),
  };

  const userFitnessMetric = {
    findFirst: jest.fn(async () => null),
  };

  const tx: any = {
    $executeRaw: jest.fn(async () => 1),
    coachBranch: {
      findFirst: jest.fn(async () => ({ id: 'branch-entity-1' })),
      create: jest.fn(async () => ({ id: 'branch-entity-1' })),
    },
    coachThread: {
      findFirst: jest.fn(async () => ({ id: 'thread-1' })),
      create: jest.fn(async () => ({ id: 'thread-1' })),
    },
    coachDecision: {
      create: jest.fn(async ({ data }: any) => {
        const row = {
          id: `prop-${stored.length + 1}`,
          branchId: data.branchId,
          contextId: data.contextId,
          state: data.state,
          riskTier: data.riskTier,
          decisionType: data.decisionType,
          payload: data.payload,
          rationale: data.rationale ?? null,
          createdAt: new Date('2026-12-09T09:00:00.000Z'),
          userId: data.createdBy,
        };
        stored.push(row);
        return row;
      }),
      findMany: jest.fn(async ({ where }: any) =>
        stored.filter((row) => {
          if (where?.state && row.state !== where.state) return false;
          if (where?.context?.userId && row.userId !== where.context.userId)
            return false;
          if (
            where?.decisionType?.in &&
            !where.decisionType.in.includes(row.decisionType)
          )
            return false;
          if (
            where?.decisionType &&
            typeof where.decisionType === 'string' &&
            row.decisionType !== where.decisionType
          )
            return false;
          if (where?.id?.not && row.id === where.id.not) return false;
          if (where?.id?.in && !where.id.in.includes(row.id)) return false;
          return true;
        }),
      ),
      findFirst: jest.fn(async ({ where }: any) =>
        stored.find(
          (row) =>
            row.id === where.id &&
            (!where.state || row.state === where.state) &&
            (!where.context?.userId || row.userId === where.context.userId),
        ) ?? null,
      ),
      findUnique: jest.fn(async ({ where }: any) => {
        const row = stored.find((r) => r.id === where.id);
        return row ? { ...row, context: { userId: row.userId } } : null;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const row of stored) {
          if (where?.id && typeof where.id === 'string' && row.id !== where.id)
            continue;
          if (where?.id?.in && !where.id.in.includes(row.id)) continue;
          if (where?.state && row.state !== where.state) continue;
          if (where?.context?.userId && row.userId !== where.context.userId)
            continue;
          if (
            where?.decisionType?.in &&
            !where.decisionType.in.includes(row.decisionType)
          )
            continue;
          row.state = data.state;
          count += 1;
        }
        return { count };
      }),
    },
    calendarDayMarker,
    userFitnessMetric,
  };

  const prisma: any = {
    ...tx,
    $transaction: jest.fn(async (cb: any) => cb(tx)),
  };

  const planService: any = {
    getOrCreatePrimaryPlan: jest.fn(async () => ({ plan: { id: 'plan-1' } })),
    replaceActivityPlanLinkByHash: jest.fn(async () => ({
      linkedPlanWorkout: {
        planId: 'plan-1',
        workoutId: 'wk-1',
        name: 'Threshold Run',
        sportType: 'RUN',
        status: 'DONE',
        source: 'MANUAL',
      },
    })),
    removeActivityPlanLinkByHash: jest.fn(async () => ({ success: true })),
    notifyActivityLinkChanged: jest.fn(async () => undefined),
  };
  const coachContext: any = {
    ensureContext: jest.fn(async () => ({ id: 'ctx-1', headEventSeq: 1 })),
  };
  const userService: any = {
    replaceManualFitnessMetricsForDialog: jest.fn(async () => ({
      afterCommit: jest.fn(async () => undefined),
    })),
    deleteManualFitnessMetricByDate: jest.fn(async () => ({
      deleted: 1,
      afterCommit: jest.fn(async () => undefined),
    })),
  };
  const activityService: any = {
    deleteActivityInTransaction: jest.fn(async () => ({
      afterCommit: jest.fn(async () => undefined),
    })),
  };
  const competitionEventService: any = {
    create: jest.fn(async () => ({ id: 'comp-1' })),
    update: jest.fn(async () => ({ id: 'comp-1' })),
    softDelete: jest.fn(async () => ({ id: 'comp-1' })),
    cancelOrRestore: jest.fn(async () => ({ id: 'comp-1' })),
  };
  const memoryDocuments: any = {
    save: jest.fn(async () => ({ version: 2 })),
  };
  const fitnessApply: any = {
    applyFromPendingProposal: jest.fn(async () => ({
      kind: 'mutation_applied',
      ok: true,
    })),
  };

  const userQuery: any = {
    fitnessMetrics: (client?: { userFitnessMetric?: typeof userFitnessMetric }) =>
      client?.userFitnessMetric ?? userFitnessMetric,
  };

  const service = new CoachPendingProposalService(
    prisma,
    planService,
    coachContext,
    userService,
    activityService,
    competitionEventService,
    memoryDocuments,
    fitnessApply,
    userQuery,
  );

  return {
    service,
    stored,
    calendarDayMarker,
    userFitnessMetric,
    planService,
    userService,
    activityService,
    competitionEventService,
    memoryDocuments,
    fitnessApply,
  };
}

describe('CoachPendingProposalService (G7/G8 transactional confirmation)', () => {
  it('stages, deduplicates, lists, withdraws, and commits day markers, metrics, competitions, activities, and memory', async () => {
    const f = makeServiceFixture();

    // Stage Day Markers
    const dm = await f.service.createProposal({
      userId: 'u-1',
      category: 'dayMarkers',
      summary: 'Mark 2026-12-10 – 2026-12-12 as INJURED',
      dedupeKey: 'day-markers:2026-12-10,2026-12-11,2026-12-12',
      payload: {
        kind: 'day_marker_update',
        dates: ['2026-12-10', '2026-12-11', '2026-12-12'],
        type: 'INJURED',
        note: 'Left knee strain',
      },
    });

    // Stage Metric (twice with same dedupeKey -> supersedes first)
    const m1 = await f.service.createProposal({
      userId: 'u-1',
      category: 'metrics',
      summary: 'CYCLING FTP: 240W → 255W',
      dedupeKey: 'metric:FTP:CYCLING:2026-12-09',
      payload: {
        kind: 'fitness_metric_mutation',
        action: 'UPSERT',
        metricType: 'FTP',
        sportType: 'CYCLING',
        effectiveDate: '2026-12-09',
        value: 255,
        previousValue: 240,
      },
    });
    const m2 = await f.service.createProposal({
      userId: 'u-1',
      category: 'metrics',
      summary: 'CYCLING FTP: 240W → 260W',
      dedupeKey: 'metric:FTP:CYCLING:2026-12-09',
      payload: {
        kind: 'fitness_metric_mutation',
        action: 'UPSERT',
        metricType: 'FTP',
        sportType: 'CYCLING',
        effectiveDate: '2026-12-09',
        value: 260,
        previousValue: 240,
      },
    });

    // Stage Activity Delete & Withdraw it individually
    const act = await f.service.createProposal({
      userId: 'u-1',
      category: 'activities',
      summary: 'Delete 2026-12-08 Morning Run',
      dedupeKey: 'activity-delete:hash-1',
      payload: {
        kind: 'activity_delete',
        hashId: 'hash-1',
        activityName: 'Morning Run',
      },
    });

    // Stage Memory Update
    const mem = await f.service.createProposal({
      userId: 'u-1',
      category: 'memory',
      summary: 'Remember Tue/Thu/Sat 50m availability',
      dedupeKey: 'athlete-memory-document',
      payload: {
        kind: 'athlete_memory_update',
        operation: 'UPDATE',
        summary: 'Remember Tue/Thu/Sat 50m availability',
        expectedDocumentVersion: 1,
        beforeMarkdown: '# Athlete memory',
        afterMarkdown:
          '# Athlete memory\n\n## Preferences and regular constraints\n- Available Tue/Thu/Sat for 50 min',
        addedLines: ['- Available Tue/Thu/Sat for 50 min'],
        removedLines: [],
      },
    });

    // Nothing touched before UI confirmation
    expect(f.calendarDayMarker.upsert).not.toHaveBeenCalled();
    expect(f.userService.replaceManualFitnessMetricsForDialog).not.toHaveBeenCalled();
    expect(f.memoryDocuments.save).not.toHaveBeenCalled();

    // Pending list excludes superseded m1
    const pendingBeforeWithdraw = await f.service.listPending('u-1');
    expect(pendingBeforeWithdraw.map((p) => p.id)).toEqual([
      dm.id,
      m2.id,
      act.id,
      mem.id,
    ]);
    expect(pendingBeforeWithdraw.map((p) => p.id)).not.toContain(m1.id);

    // Withdraw activity deletion individually
    await expect(f.service.withdrawProposal('u-1', act.id)).resolves.toEqual({
      id: act.id,
      withdrawn: true,
    });

    // Confirm remaining proposals via UI confirmation endpoint
    const result = await f.service.confirmProposals('u-1', [
      dm.id,
      m2.id,
      mem.id,
    ]);
    expect(result.failed).toEqual([]);
    expect(result.appliedIds).toEqual([dm.id, m2.id, mem.id]);
    expect(f.calendarDayMarker.upsert).toHaveBeenCalledTimes(3);
    expect(f.userService.replaceManualFitnessMetricsForDialog).toHaveBeenCalledTimes(1);
    expect(f.memoryDocuments.save).toHaveBeenCalledWith(
      {
        userId: 'u-1',
        markdown:
          '# Athlete memory\n\n## Preferences and regular constraints\n- Available Tue/Thu/Sat for 50 min',
        expectedVersion: 1,
      },
      { tx: expect.anything(), preserveProvenance: true },
    );
    expect(f.activityService.deleteActivityInTransaction).not.toHaveBeenCalled();

    // Queue is now empty
    expect(await f.service.listPending('u-1')).toEqual([]);
  });

  it('reports VERSION_CONFLICT without overwriting when athlete.md version changed concurrently', async () => {
    const f = makeServiceFixture();
    f.memoryDocuments.save.mockRejectedValueOnce(
      new Error('Memory document version conflict'),
    );

    const mem = await f.service.createProposal({
      userId: 'u-1',
      category: 'memory',
      summary: 'Update goal',
      payload: {
        kind: 'athlete_memory_update',
        operation: 'UPDATE',
        summary: 'Update goal',
        expectedDocumentVersion: 1,
        beforeMarkdown: '# Athlete memory',
        afterMarkdown: '# Athlete memory\n\n## Current goals\n- Sub-90 half',
        addedLines: ['- Sub-90 half'],
        removedLines: [],
      },
    });

    const res = await f.service.confirmProposals('u-1', [mem.id]);
    expect(res.appliedIds).toEqual([]);
    expect(res.failed).toEqual([
      expect.objectContaining({
        id: mem.id,
        category: 'memory',
        code: 'VERSION_CONFLICT',
      }),
    ]);
    // Stays pending so user/coach can resolve
    expect((await f.service.listPending('u-1')).map((p) => p.id)).toEqual([
      mem.id,
    ]);
  });

  it('applies assessment-backed fitness proposals via FitnessAssessmentApplyService with proposalDigest verification', async () => {
    const f = makeServiceFixture();
    const proposal = await f.service.createProposal({
      userId: 'u-1',
      category: 'metrics',
      summary: 'RUN LTHR: 168 bpm → 172 bpm (2026-12-11)',
      dedupeKey: 'fitness-assessment:RUN:LTHR',
      payload: {
        kind: 'fitness_metric_mutation',
        action: 'UPSERT',
        metricType: 'LTHR',
        sportType: 'RUN',
        effectiveDate: '2026-12-11',
        value: 172,
        previousValue: 168,
        unit: 'bpm',
        assessment: {
          calculationId: 'calc-1',
          applyOptionId: 'opt-1',
          proposalDigest: 'digest-123',
          sessionId: 'sid-1',
          branchId: null,
        },
      },
    });

    const res = await f.service.confirmProposals('u-1', [proposal.id]);
    expect(res.failed).toEqual([]);
    expect(res.appliedIds).toEqual([proposal.id]);
    expect(f.fitnessApply.applyFromPendingProposal).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u-1',
        sessionId: 'sid-1',
        branchId: null,
      }),
      {
        calculationId: 'calc-1',
        applyOptionId: 'opt-1',
        proposalDigest: 'digest-123',
      },
      { tx: expect.anything() },
    );
    expect(
      f.userService.replaceManualFitnessMetricsForDialog,
    ).not.toHaveBeenCalled();
    expect(await f.service.listPending('u-1')).toEqual([]);
  });

  it('stages, deduplicates across link/unlink, and commits activity_plan_link and activity_plan_unlink proposals with cache notifications', async () => {
    const f = makeServiceFixture();

    const link = await f.service.createProposal({
      userId: 'u-1',
      category: 'activities',
      summary: 'Link Threshold Run → 2026-12-08 workout',
      dedupeKey: 'activity-plan-link:act-1',
      payload: {
        kind: 'activity_plan_link',
        hashId: 'act-1',
        workoutId: 'wk-1',
        planId: 'plan-1',
        activityName: 'Threshold Run',
        workoutName: 'Threshold Cruise',
        workoutDate: '2026-12-08',
      },
    });
    expect(link.decisionType).toBe('ENTITY_ACTIVITY_PLAN_LINK');
    expect(link.category).toBe('activities');

    // Separate activity unlink proposal
    const unlink = await f.service.createProposal({
      userId: 'u-1',
      category: 'activities',
      summary: 'Unlink Easy Run',
      dedupeKey: 'activity-plan-link:act-2',
      payload: {
        kind: 'activity_plan_unlink',
        hashId: 'act-2',
        activityName: 'Easy Run',
        linkedWorkouts: [
          { planId: 'plan-1', workoutId: 'wk-2', workoutName: 'Easy 45m' },
        ],
      },
    });
    expect(unlink.decisionType).toBe('ENTITY_ACTIVITY_PLAN_UNLINK');
    expect(unlink.category).toBe('activities');

    // Superseding act-1 link with unlink under same dedupeKey works across decisionTypes
    const supersedingUnlink = await f.service.createProposal({
      userId: 'u-1',
      category: 'activities',
      summary: 'Unlink Threshold Run',
      dedupeKey: 'activity-plan-link:act-1',
      payload: {
        kind: 'activity_plan_unlink',
        hashId: 'act-1',
        activityName: 'Threshold Run',
      },
    });

    const pending = await f.service.listPending('u-1');
    expect(pending.map((p) => p.id)).toEqual([unlink.id, supersedingUnlink.id]);

    // Now stage a fresh link for act-3 and confirm both link & unlink
    const link3 = await f.service.createProposal({
      userId: 'u-1',
      category: 'activities',
      summary: 'Link Tempo → wk-1',
      dedupeKey: 'activity-plan-link:act-3',
      payload: {
        kind: 'activity_plan_link',
        hashId: 'act-3',
        workoutId: 'wk-1',
        planId: 'plan-1',
      },
    });

    const confirmed = await f.service.confirmProposals('u-1', [
      unlink.id,
      link3.id,
    ]);
    expect(confirmed.failed).toEqual([]);
    expect(confirmed.appliedIds).toEqual([unlink.id, link3.id]);
    expect(f.planService.removeActivityPlanLinkByHash).toHaveBeenCalledWith(
      'u-1',
      'act-2',
      {
        tx: expect.anything(),
        expectedLinks: [{ workoutId: 'wk-2' }],
      },
    );
    expect(f.planService.replaceActivityPlanLinkByHash).toHaveBeenCalledWith(
      'u-1',
      'act-3',
      { workoutId: 'wk-1' },
      expect.objectContaining({ source: 'ai', action: 'activity_plan_link' }),
      undefined,
      { tx: expect.anything() },
    );
    expect(f.planService.notifyActivityLinkChanged).toHaveBeenCalledWith(
      'u-1',
      'activity_unlink',
      ['wk-2'],
      'plan-1',
      undefined,
    );
    expect(f.planService.notifyActivityLinkChanged).toHaveBeenCalledWith(
      'u-1',
      'activity_link',
      ['wk-1'],
      'plan-1',
      undefined,
    );
  });

  it('CF01: returns exact per-ID terminal states and never reports withdrawn/superseded/missing proposals as applied', async () => {
    const f = makeServiceFixture();
    const p1 = await f.service.createProposal({
      userId: 'u-1',
      category: 'dayMarkers',
      summary: 'Mark REST',
      dedupeKey: 'dm:1',
      payload: {
        kind: 'day_marker_update',
        dates: ['2026-12-15'],
        type: 'REST',
        note: null,
        existingMarkers: [],
      },
    });
    const p2 = await f.service.createProposal({
      userId: 'u-1',
      category: 'dayMarkers',
      summary: 'Mark SICK',
      dedupeKey: 'dm:2',
      payload: {
        kind: 'day_marker_update',
        dates: ['2026-12-16'],
        type: 'SICK',
        note: null,
        existingMarkers: [],
      },
    });
    await f.service.withdrawProposal('u-1', p1.id);

    const res = await f.service.confirmProposals('u-1', [
      p1.id,
      p2.id,
      'missing-id',
    ]);
    expect(res.appliedIds).toEqual([p2.id]);
    expect(res.results).toEqual([
      expect.objectContaining({ id: p1.id, status: 'ALREADY_REJECTED' }),
      expect.objectContaining({ id: p2.id, status: 'APPLIED' }),
      expect.objectContaining({ id: 'missing-id', status: 'NOT_FOUND' }),
    ]);
    expect(res.failed.map((x) => [x.id, x.code])).toEqual([
      [p1.id, 'ALREADY_REJECTED'],
      ['missing-id', 'NOT_FOUND'],
    ]);
    // Re-confirming p2 reports ALREADY_APPLIED and never re-applies.
    const replay = await f.service.confirmProposals('u-1', [p2.id]);
    expect(replay.appliedIds).toEqual([]);
    expect(replay.results).toEqual([
      expect.objectContaining({ id: p2.id, status: 'ALREADY_APPLIED' }),
    ]);
  });

  it('CF02: rejects empty, whitespace, missing, or oversized proposalIds on confirm and discard without writing', async () => {
    const f = makeServiceFixture();
    await f.service.createProposal({
      userId: 'u-1',
      category: 'dayMarkers',
      summary: 'Mark REST',
      payload: {
        kind: 'day_marker_update',
        dates: ['2026-12-15'],
        type: 'REST',
        note: null,
        existingMarkers: [],
      },
    });

    await expect(f.service.confirmProposals('u-1', [])).rejects.toThrow(
      /non-empty/i,
    );
    await expect(f.service.confirmProposals('u-1', ['   '])).rejects.toThrow(
      /non-empty/i,
    );
    await expect(f.service.discardAll('u-1', [])).rejects.toThrow(/non-empty/i);
    await expect(
      f.service.discardAll(
        'u-1',
        Array.from({ length: 101 }, (_, i) => `p-${i}`),
      ),
    ).rejects.toThrow(/100/i);
    expect(f.calendarDayMarker.upsert).not.toHaveBeenCalled();
    expect((await f.service.listPending('u-1')).length).toBe(1);
  });

  it('CF03: detects concurrent calendar day marker changes against existingMarkers snapshot and returns VERSION_CONFLICT', async () => {
    const f = makeServiceFixture();
    const clearProposal = await f.service.createProposal({
      userId: 'u-1',
      category: 'dayMarkers',
      summary: 'Clear REST on 2026-12-18',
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
    });
    // Another client changed 2026-12-18 from REST to INJURED before confirm.
    f.calendarDayMarker.findMany.mockResolvedValueOnce([
      {
        date: new Date('2026-12-18T00:00:00.000Z'),
        type: 'INJURED',
        note: 'Left hamstring',
        updatedAt: new Date('2026-12-12T00:00:00.000Z'),
      },
    ] as never);

    const res = await f.service.confirmProposals('u-1', [clearProposal.id]);
    expect(res.appliedIds).toEqual([]);
    expect(res.failed).toEqual([
      expect.objectContaining({
        id: clearProposal.id,
        category: 'dayMarkers',
        code: 'VERSION_CONFLICT',
      }),
    ]);
    expect(f.calendarDayMarker.deleteMany).not.toHaveBeenCalled();
  });

  it('Spec:S03: detects concurrent same-day manual fitness metric change and refuses stale overwrite', async () => {
    const f = makeServiceFixture();
    const ftpProposal = await f.service.createProposal({
      userId: 'u-1',
      category: 'metrics',
      summary: 'CYCLING FTP: 220 W → 255 W (2026-12-10)',
      payload: {
        kind: 'fitness_metric_mutation',
        action: 'UPSERT',
        metricType: 'FTP',
        sportType: 'CYCLING',
        effectiveDate: '2026-12-10',
        value: 255,
        previousValue: 220,
        previousValueSource: 'TARGET_DATE_MANUAL',
        targetDateManualRecordId: 'metric-row-1',
        targetDateManualValue: 220,
        targetDateManualValue2: null,
      },
    });
    // Another client updated 2026-12-10 FTP to 235W before confirm.
    f.userFitnessMetric.findFirst.mockResolvedValueOnce({
      id: 'metric-row-1',
      value: 235,
      value2: null,
    } as never);

    const res = await f.service.confirmProposals('u-1', [ftpProposal.id]);
    expect(res.appliedIds).toEqual([]);
    expect(res.failed).toEqual([
      expect.objectContaining({
        id: ftpProposal.id,
        category: 'metrics',
        code: 'VERSION_CONFLICT',
      }),
    ]);
    expect(
      f.userService.replaceManualFitnessMetricsForDialog,
    ).not.toHaveBeenCalled();
  });

  it('CF05: blocks assessment metric write if proposal was withdrawn before entering locked transaction', async () => {
    const f = makeServiceFixture();
    const proposal = await f.service.createProposal({
      userId: 'u-1',
      category: 'metrics',
      summary: 'RUN LTHR: 177 bpm → 176 bpm (2026-12-11)',
      payload: {
        kind: 'fitness_metric_mutation',
        action: 'UPSERT',
        metricType: 'LTHR',
        sportType: 'RUN',
        effectiveDate: '2026-12-11',
        value: 176,
        previousValue: 177,
        unit: 'bpm',
        assessment: {
          calculationId: 'calc-race',
          applyOptionId: 'opt-race',
          proposalDigest: 'digest-race',
          sessionId: 'sid-1',
          branchId: null,
        },
      },
    });
    await f.service.withdrawProposal('u-1', proposal.id);

    const res = await f.service.confirmProposals('u-1', [proposal.id]);
    expect(res.appliedIds).toEqual([]);
    expect(res.results).toEqual([
      expect.objectContaining({ id: proposal.id, status: 'ALREADY_REJECTED' }),
    ]);
    expect(f.fitnessApply.applyFromPendingProposal).not.toHaveBeenCalled();
  });
});

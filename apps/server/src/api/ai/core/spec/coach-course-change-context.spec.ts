import {
  readCurrentCourseChanges,
  currentCourseChangesPrompt,
  resolveDraftSourceSessionKey,
  extractRecentlyAppliedFromDraft,
} from '../coach-course-change-context';
import type { AiToolContext } from '../tool.types';
import { PlanCalendarDraftService } from '@/api/plan/application/plan-calendar-draft.service';

function fixture() {
  const read = jest.fn(async () => ({
    id: 'draft',
    revision: 4,
    stage: 'READY',
    edits: [{ kind: 'DELETE', workoutId: 'course', expectedRevision: 1 }],
  }));
  const additions = jest.fn(async () => []);
  const decisions = jest.fn(async () => ({ decisions: [] }));
  const ctx = {
    session: { user: { id: 'athlete' } },
    planService: {
      getPrimaryPlanId: async () => 'plan',
      listIndependentWorkoutDrafts: additions,
    },
    calendarDrafts: { current: read },
    coachBranching: { listPendingDecisions: decisions },
  } as unknown as AiToolContext;
  return { ctx, read, additions, decisions };
}

describe('current course-change evidence', () => {
  it('waits for retained additions to join the shared draft before reading the old source', async () => {
    const { ctx, read, additions } = fixture();
    let transferred = false;
    read.mockImplementationOnce(async () => {
      await Promise.resolve();
      transferred = true;
      return { id: 'draft', revision: 5, stage: 'EDITING', edits: [{
        kind: 'ADD', candidateKey: 'same-course', targetDate: '2026-12-12', workout: { name: 'Mobility 15 minutes' },
      }] } as never;
    });
    additions.mockImplementationOnce(async () => {
      expect(transferred).toBe(true);
      return [];
    });
    const snapshot = await readCurrentCourseChanges(ctx);
    expect(snapshot?.sharedDraft).toMatchObject({ changeCount: 1, edits: [{ kind: 'ADD', candidateKey: 'same-course' }] });
    expect(snapshot).not.toHaveProperty('pendingAdditions');
    expect(snapshot).not.toHaveProperty('pendingDecisions');
  });

  it('carries automatic date-rollover removal facts into an ordinary follow-up', async () => {
    const { ctx, read } = fixture();
    read.mockResolvedValueOnce({ id: 'draft', revision: 5, stage: 'EDITING', edits: [],
      timeContext: { date: '2026-12-10', timeZone: 'Asia/Shanghai', refreshAt: '2026-12-10T16:00:00Z' },
      rollover: { date: '2026-12-10', removedChanges: 2, previousRevision: 4 },
    } as never);
    const snapshot = await readCurrentCourseChanges(ctx);
    expect(snapshot).toMatchObject({ rollover: { date: '2026-12-10', removedChanges: 2, previousRevision: 4 },
      timeContext: { date: '2026-12-10', timeZone: 'Asia/Shanghai' } });
    expect(currentCourseChangesPrompt(snapshot)).toContain('automatic date rollover');
  });

  it('preserves a failed calendar owner read as unknown rather than an empty pending list', async () => {
    const { ctx, read } = fixture();
    read.mockRejectedValueOnce(new Error('private database details'));
    const snapshot = await readCurrentCourseChanges(ctx);
    expect(snapshot).toMatchObject({
      availability: 'PARTIAL',
      unavailable: ['calendar'],
      sharedDraft: null,
    });
    expect(currentCourseChangesPrompt(snapshot)).not.toContain(
      'private database details',
    );
  });

  it('does not query retired independent workout drafts or legacy branching decisions', async () => {
    const { ctx, additions, decisions } = fixture();
    Object.assign(ctx, { coachBranching: undefined });
    const snapshot = await readCurrentCourseChanges(ctx);
    expect(snapshot).toMatchObject({
      availability: 'CURRENT',
      unavailable: [],
      pendingEntityProposals: [],
    });
    expect(snapshot).not.toHaveProperty('pendingAdditions');
    expect(snapshot).not.toHaveProperty('pendingDecisions');
    expect(snapshot?.sharedDraft?.changeCount).toBe(1);
    expect(additions).not.toHaveBeenCalled();
    expect(decisions).not.toHaveBeenCalled();
  });

  it('distinguishes an unavailable proposal list from an empty one without hiding the draft', async () => {
    const { ctx } = fixture();
    Object.assign(ctx, {
      pendingProposals: {
        listPending: jest.fn(async () => {
          throw new Error('offline');
        }),
      },
    });
    await expect(readCurrentCourseChanges(ctx)).resolves.toMatchObject({
      availability: 'PARTIAL',
      unavailable: ['pendingEntityProposals'],
      sharedDraft: { id: 'draft' },
    });
  });

  it.each([
    'backgroundTask',
    'athleteState',
    'calendarScheduleOnly',
    'planWeekTask',
  ])('keeps fixed %s tasks out of ordinary-chat preflight', async (key) => {
    const { ctx, read, additions, decisions } = fixture();
    Object.assign(ctx, { [key]: {} });
    await expect(readCurrentCourseChanges(ctx)).resolves.toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(additions).not.toHaveBeenCalled();
    expect(decisions).not.toHaveBeenCalled();
  });

  describe('recentlyAppliedDraft receipt (D-P1-7 / I-33)', () => {
    const turnNow = new Date('2026-12-30T10:30:00.000Z');

    it('injects recentlyAppliedDraft when the same session applied a draft within 60 minutes and no active draft exists', async () => {
      const latestRecentlyApplied = jest.fn(async () => ({
        id: 'draft-applied-1',
        appliedAt: '2026-12-30T10:15:00.000Z',
        appliedCount: 2,
        summary: 'Applied 2 calendar changes (1 added, 1 updated)',
      }));
      const ctx = {
        session: { user: { id: 'athlete-1' } },
        sid: 'session-1',
        currentTurnStartedAt: turnNow,
        planService: { getPrimaryPlanId: async () => 'plan-1' },
        calendarDrafts: {
          current: jest.fn(async () => null),
          latestRecentlyApplied,
        },
      } as unknown as AiToolContext;

      const snapshot = await readCurrentCourseChanges(ctx);
      expect(latestRecentlyApplied).toHaveBeenCalledWith(
        'athlete-1',
        'plan-1',
        'session-1',
        { windowMinutes: 60, nowMs: turnNow.getTime() },
      );
      expect(snapshot?.sharedDraft).toBeNull();
      expect(snapshot?.recentlyAppliedDraft).toEqual({
        id: 'draft-applied-1',
        appliedAt: '2026-12-30T10:15:00.000Z',
        appliedCount: 2,
        summary: 'Applied 2 calendar changes (1 added, 1 updated)',
      });
      const prompt = currentCourseChangesPrompt(snapshot);
      expect(prompt).toContain('already confirmed and applied at 2026-12-30T10:15:00.000Z');
      expect(prompt).toContain('do NOT say those changes are still waiting for confirmation');
    });

    it('does not inject recentlyAppliedDraft when expired (>60m) or timestamp is not strictly earlier than now', async () => {
      for (const appliedAt of [
        '2026-12-30T09:29:59.000Z', // 60m01s ago
        '2026-12-30T10:30:00.000Z', // equal to now
        '2026-12-30T10:35:00.000Z', // future
      ]) {
        const ctx = {
          session: { user: { id: 'athlete-1' } },
          sid: 'session-1',
          currentTurnStartedAt: turnNow,
          planService: { getPrimaryPlanId: async () => 'plan-1' },
          calendarDrafts: {
            current: jest.fn(async () => null),
            latestRecentlyApplied: jest.fn(async () => ({
              id: 'draft-edge',
              appliedAt,
              appliedCount: 1,
              summary: 'Applied 1 calendar change',
            })),
          },
        } as unknown as AiToolContext;

        const snapshot = await readCurrentCourseChanges(ctx);
        expect(snapshot).not.toHaveProperty('recentlyAppliedDraft');
      }
    });

    it('does not inject recentlyAppliedDraft when a new active PENDING/READY draft exists', async () => {
      const latestRecentlyApplied = jest.fn(async () => ({
        id: 'draft-old-applied',
        appliedAt: '2026-12-30T10:15:00.000Z',
        appliedCount: 1,
        summary: 'Applied 1 calendar change',
      }));
      const ctx = {
        session: { user: { id: 'athlete-1' } },
        sid: 'session-1',
        currentTurnStartedAt: turnNow,
        planService: { getPrimaryPlanId: async () => 'plan-1' },
        calendarDrafts: {
          current: jest.fn(async () => ({
            id: 'draft-new-pending',
            revision: 2,
            stage: 'READY',
            edits: [{ kind: 'DELETE', workoutId: 'w-1', expectedRevision: 1 }],
          })),
          latestRecentlyApplied,
        },
      } as unknown as AiToolContext;

      const snapshot = await readCurrentCourseChanges(ctx);
      expect(snapshot?.sharedDraft?.id).toBe('draft-new-pending');
      expect(snapshot).not.toHaveProperty('recentlyAppliedDraft');
      expect(latestRecentlyApplied).not.toHaveBeenCalled();
    });

    it('does not query or inject recentlyAppliedDraft when sid is missing or empty', async () => {
      const latestRecentlyApplied = jest.fn();
      const ctx = {
        session: { user: { id: 'athlete-1' } },
        sid: '   ',
        currentTurnStartedAt: turnNow,
        planService: { getPrimaryPlanId: async () => 'plan-1' },
        calendarDrafts: {
          current: jest.fn(async () => null),
          latestRecentlyApplied,
        },
      } as unknown as AiToolContext;

      const snapshot = await readCurrentCourseChanges(ctx);
      expect(snapshot).not.toHaveProperty('recentlyAppliedDraft');
      expect(latestRecentlyApplied).not.toHaveBeenCalled();
    });

    it('PlanCalendarDraftService.latestRecentlyApplied enforces userId isolation, same sessionId, APPLIED-only (excluding DISCARDED), and 60-minute window', async () => {
      const findMany = jest.fn(async () => [
        // Discarded draft in same session must be ignored
        {
          id: 'draft-discarded',
          planId: 'plan-1',
          revision: 3,
          updatedAt: new Date('2026-12-30T10:25:00.000Z'),
          data: {
            title: 'Plan',
            stage: 'DISCARDED',
            sourceSessionId: 'session-A',
            edits: [{ kind: 'DELETE', workoutId: 'w-1', expectedRevision: 1 }],
            workouts: {},
            progress: { completed: 1, total: 1 },
          },
        },
        // Applied draft from a different session must not leak
        {
          id: 'draft-other-session',
          planId: 'plan-1',
          revision: 4,
          updatedAt: new Date('2026-12-30T10:20:00.000Z'),
          data: {
            title: 'Plan',
            stage: 'APPLIED',
            sourceSessionId: 'session-B',
            appliedAt: '2026-12-30T10:20:00.000Z',
            edits: [{ kind: 'DELETE', workoutId: 'w-2', expectedRevision: 1 }],
            workouts: {},
            progress: { completed: 1, total: 1 },
          },
        },
        // Matching APPLIED draft in same session within 60 minutes
        {
          id: 'draft-same-session',
          planId: 'plan-1',
          revision: 5,
          updatedAt: new Date('2026-12-30T10:10:00.000Z'),
          data: {
            title: 'Plan',
            stage: 'APPLIED',
            sourceSessionId: 'session-A',
            appliedAt: '2026-12-30T10:10:00.000Z',
            edits: [],
            workouts: {},
            progress: { completed: 0, total: 0 },
            receipt: {
              planId: 'plan-1',
              versionId: 'v-1',
              readbackVerified: true,
              addedWorkoutCount: 1,
              changedWorkoutCount: 2,
              deletedWorkoutCount: 0,
            },
          },
        },
      ]);

      const service = new PlanCalendarDraftService(
        { planCalendarDraft: { findMany } } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );

      const receipt = await service.latestRecentlyApplied(
        'user-tenant-1',
        'plan-1',
        'session-A',
        { windowMinutes: 60, nowMs: turnNow.getTime() },
      );

      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'user-tenant-1',
            planId: 'plan-1',
            current: null,
          }),
          take: 50,
        }),
      );
      expect(receipt).toEqual({
        id: 'draft-same-session',
        appliedAt: '2026-12-30T10:10:00.000Z',
        appliedCount: 3,
        summary: 'Applied 3 calendar changes (1 added, 2 updated)',
      });

      // Cross-session query returns null when no draft matches session-C
      await expect(
        service.latestRecentlyApplied('user-tenant-1', 'plan-1', 'session-C', {
          windowMinutes: 60,
          nowMs: turnNow.getTime(),
        }),
      ).resolves.toBeNull();
    });

    it('isolates branches under the same sid and ignores synthetic default sid without branchId (P1-1)', async () => {
      expect(
        resolveDraftSourceSessionKey({ sid: 'sess-1', branchId: 'branch-A' }),
      ).toBe('sess-1::branch:branch-A');
      expect(
        resolveDraftSourceSessionKey({ sid: 'sess-1', branchId: 'branch-B' }),
      ).toBe('sess-1::branch:branch-B');
      expect(
        resolveDraftSourceSessionKey({ sid: 'sess-1', branchId: null }),
      ).toBe('sess-1');
      expect(
        resolveDraftSourceSessionKey({ sid: 'default', branchId: null }),
      ).toBeNull();
      expect(
        resolveDraftSourceSessionKey({ sid: '  ', branchId: undefined }),
      ).toBeNull();
      expect(
        resolveDraftSourceSessionKey({ sid: 'default', branchId: 'branch-A' }),
      ).toBe('default::branch:branch-A');

      // Synthetic 'default' sid without branchId must never query or inject receipts
      const defaultLatest = jest.fn();
      const defaultSnap = await readCurrentCourseChanges({
        session: { user: { id: 'athlete-1' } },
        sid: 'default',
        branchId: null,
        currentTurnStartedAt: turnNow,
        planService: { getPrimaryPlanId: async () => 'plan-1' },
        calendarDrafts: {
          current: jest.fn(async () => null),
          latestRecentlyApplied: defaultLatest,
        },
      } as unknown as AiToolContext);
      expect(defaultSnap).not.toHaveProperty('recentlyAppliedDraft');
      expect(defaultLatest).not.toHaveBeenCalled();

      // Same sid across branch A, branch B, and trunk must stay strictly isolated
      const appliedDraftInBranchA = {
        id: 'draft-branch-a',
        planId: 'plan-1',
        title: 'Plan',
        revision: 3,
        stage: 'APPLIED' as const,
        sourceSessionId: 'sess-1::branch:branch-A',
        appliedAt: '2026-12-30T10:15:00.000Z',
        updatedAt: '2026-12-30T10:15:00.000Z',
        edits: [{ kind: 'DELETE' as const, workoutId: 'w-1', expectedRevision: 1 }],
        workouts: {},
        progress: { completed: 1, total: 1 },
      };
      const snapBranchA = await readCurrentCourseChanges({
        session: { user: { id: 'athlete-1' } },
        sid: 'sess-1',
        branchId: 'branch-A',
        currentTurnStartedAt: turnNow,
        planService: { getPrimaryPlanId: async () => 'plan-1' },
        calendarDrafts: { current: jest.fn(async () => appliedDraftInBranchA) },
      } as unknown as AiToolContext);
      expect(snapBranchA?.recentlyAppliedDraft?.id).toBe('draft-branch-a');

      const snapBranchB = await readCurrentCourseChanges({
        session: { user: { id: 'athlete-1' } },
        sid: 'sess-1',
        branchId: 'branch-B',
        currentTurnStartedAt: turnNow,
        planService: { getPrimaryPlanId: async () => 'plan-1' },
        calendarDrafts: { current: jest.fn(async () => appliedDraftInBranchA) },
      } as unknown as AiToolContext);
      expect(snapBranchB).not.toHaveProperty('recentlyAppliedDraft');

      const snapTrunk = await readCurrentCourseChanges({
        session: { user: { id: 'athlete-1' } },
        sid: 'sess-1',
        branchId: null,
        currentTurnStartedAt: turnNow,
        planService: { getPrimaryPlanId: async () => 'plan-1' },
        calendarDrafts: { current: jest.fn(async () => appliedDraftInBranchA) },
      } as unknown as AiToolContext);
      expect(snapTrunk).not.toHaveProperty('recentlyAppliedDraft');
    });

    it('extractRecentlyAppliedFromDraft falls back to updatedAt and edits.length when appliedAt/receipt are absent (P2-2)', () => {
      const result = extractRecentlyAppliedFromDraft(
        {
          id: 'draft-fallback',
          planId: 'plan-1',
          title: 'Plan',
          revision: 4,
          stage: 'APPLIED',
          sourceSessionId: 'sess-1',
          updatedAt: '2026-12-30T10:12:00.000Z',
          edits: [
            { kind: 'DELETE', workoutId: 'w-1', expectedRevision: 1 },
            { kind: 'DELETE', workoutId: 'w-2', expectedRevision: 1 },
          ],
          workouts: {},
          progress: { completed: 2, total: 2 },
        },
        'sess-1',
        turnNow.getTime(),
      );
      expect(result).toEqual({
        id: 'draft-fallback',
        appliedAt: '2026-12-30T10:12:00.000Z',
        appliedCount: 2,
        summary: 'Applied 2 calendar changes',
      });
    });
  });
});

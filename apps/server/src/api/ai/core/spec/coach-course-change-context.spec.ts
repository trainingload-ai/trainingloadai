import {
  readCurrentCourseChanges,
  currentCourseChangesPrompt,
} from '../coach-course-change-context';
import type { AiToolContext } from '../tool.types';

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
      getActivePlan: async () => ({ plan: { id: 'plan' } }),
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
    expect(snapshot?.pendingAdditionCount).toBe(0);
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

  it('preserves a failed owner read as unknown rather than an empty pending list', async () => {
    const { ctx, additions } = fixture();
    additions.mockRejectedValueOnce(new Error('private database details'));
    const snapshot = await readCurrentCourseChanges(ctx);
    expect(snapshot).toMatchObject({
      availability: 'PARTIAL',
      unavailable: ['additions'],
      pendingAdditionCount: null,
      pendingAdditions: null,
    });
    expect(snapshot?.sharedDraft?.changeCount).toBe(1);
    expect(currentCourseChangesPrompt(snapshot)).not.toContain(
      'private database details',
    );
  });

  it('retains available sources when a legacy owner is not configured', async () => {
    const { ctx } = fixture();
    Object.assign(ctx, { coachBranching: undefined });
    const snapshot = await readCurrentCourseChanges(ctx);
    expect(snapshot).toMatchObject({
      availability: 'PARTIAL',
      unavailable: ['decisions'],
      pendingDecisions: null,
      pendingAdditionCount: 0,
    });
    expect(snapshot?.sharedDraft?.changeCount).toBe(1);
  });

  it('does not reintroduce a proposal already represented by the shared draft', async () => {
    const { ctx, decisions } = fixture();
    decisions.mockResolvedValueOnce({
      decisions: [
        {
          id: 'duplicate',
          decisionType: 'PLAN_SCHEDULE',
          payload: { calendarAdjustmentId: 'draft' },
        },
        {
          id: 'retained',
          decisionType: 'PLAN_SCHEDULE',
          payload: {
            presentation: {
              rows: [{ changeKind: 'PRESERVED' }, { changeKind: 'DELETED' }],
            },
          },
        },
      ],
    } as never);
    const snapshot = await readCurrentCourseChanges(ctx);
    expect(snapshot?.pendingDecisions).toEqual([
      { id: 'retained', type: 'PLAN_SCHEDULE', changeCount: 1 },
    ]);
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
});

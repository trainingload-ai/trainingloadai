import { describe, expect, it, jest } from '@jest/globals';
import { activityPlanLinkMutationTool } from '../mutationActivityPlanLink.tool';

function createMockCtx(args: {
  activityStartIso: string;
  activityTimezone?: string;
  activityName?: string;
  workoutScheduledDate: string;
  workoutName?: string;
}) {
  const createProposal = jest.fn(async (input: Record<string, unknown>) => ({
    id: 'prop-link-1',
    category: input.category,
    decisionType: 'ENTITY_ACTIVITY_PLAN_LINK',
    state: 'PROPOSED',
    summary: input.summary,
    rationale: input.rationale,
    payload: input.payload,
    createdAt: '2026-12-31T12:00:00Z',
  }));

  const ctx = {
    session: { user: { id: 'u_037fcd69a170' } },
    i18n: { t: (key: string) => key },
    currentTurnCalendar: { timezone: 'Europe/Rome' },
    planQuery: {
      findActivityForLinkProposal: jest.fn(async () => ({
        activityName: args.activityName ?? 'Morning Run',
        startTime: new Date(args.activityStartIso),
        timezone: args.activityTimezone ?? 'Europe/Rome',
        sportType: 'RUN',
        planWorkoutLinks: [],
      })),
      findWorkoutForLinkProposal: jest.fn(async () => ({
        id: 'wk-today',
        planId: 'plan-1',
        name: args.workoutName ?? 'Corsa facile Z2',
        sportType: 'RUN',
        scheduledDate: new Date(`${args.workoutScheduledDate}T00:00:00.000Z`),
        status: 'PLANNED',
        revision: 3,
        links: [],
      })),
    },
    pendingProposals: {
      listPending: jest.fn(async () => []),
      createProposal,
    },
  };

  return { ctx, createProposal };
}

describe('I-31B mutation_activity_plan_link cross-day guardrails and date summary', () => {
  it('UT-05: rejects linking a 2-day-old activity (2026-12-29) to today’s workout (2026-12-31) without explicit confirmCrossDayLink', async () => {
    const { ctx, createProposal } = createMockCtx({
      activityStartIso: '2026-12-29T07:30:00.000Z',
      workoutScheduledDate: '2026-12-31',
    });

    await expect(
      activityPlanLinkMutationTool.execute(ctx as never, {
        hashId: 'act-dec29',
        workoutId: 'wk-today',
        rationale: "La corsa di oggi (50' Z2 + 5 allunghi, 9,1 km)",
      }),
    ).rejects.toThrow(/ACTIVITY_WORKOUT_DATE_MISMATCH.*2026-12-29.*2026-12-31/);

    expect(createProposal).not.toHaveBeenCalled();
  });

  it('UT-06a: allows same-day linking and includes both activity and workout dates in summary', async () => {
    const { ctx, createProposal } = createMockCtx({
      activityStartIso: '2026-12-31T08:00:00.000Z',
      workoutScheduledDate: '2026-12-31',
    });

    const result = await activityPlanLinkMutationTool.execute(ctx as never, {
      hashId: 'act-dec31',
      workoutId: 'wk-today',
    });

    expect(createProposal).toHaveBeenCalledTimes(1);
    expect(result.proposal.summary).toBe(
      'Link Morning Run (2026-12-31) → Corsa facile Z2 (2026-12-31)',
    );
    expect(result.instruction).toContain('Morning Run (2026-12-31)');
    expect(result.instruction).toContain('Corsa facile Z2 (2026-12-31)');
  });

  it('UT-06b: allows cross-day linking within 7 days ONLY when confirmCrossDayLink is true, and surfaces both dates transparently', async () => {
    const { ctx, createProposal } = createMockCtx({
      activityStartIso: '2026-12-29T07:30:00.000Z',
      workoutScheduledDate: '2026-12-31',
    });

    const result = await activityPlanLinkMutationTool.execute(ctx as never, {
      hashId: 'act-dec29',
      workoutId: 'wk-today',
      confirmCrossDayLink: true,
      rationale: 'Athlete explicitly asked to bind Dec 29 run to Dec 31 slot',
    });

    expect(createProposal).toHaveBeenCalledTimes(1);
    expect(result.proposal.summary).toBe(
      'Link Morning Run (2026-12-29) → Corsa facile Z2 (2026-12-31)',
    );
  });

  it('UT-06c: hard-rejects links more than 7 days apart even when confirmCrossDayLink is true', async () => {
    const { ctx, createProposal } = createMockCtx({
      activityStartIso: '2026-12-20T07:30:00.000Z',
      workoutScheduledDate: '2026-12-31',
    });

    await expect(
      activityPlanLinkMutationTool.execute(ctx as never, {
        hashId: 'act-dec20',
        workoutId: 'wk-today',
        confirmCrossDayLink: true,
      }),
    ).rejects.toThrow(/CROSS_DAY_LINK_TOO_FAR.*11 days apart/);

    expect(createProposal).not.toHaveBeenCalled();
  });

  it('documents the anti-substitution rule in tool description', () => {
    expect(activityPlanLinkMutationTool.description).toContain(
      "NEVER link an activity from an earlier date as a placeholder when today's activity has not synced or imported yet",
    );
  });
});

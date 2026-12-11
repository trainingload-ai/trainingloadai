import { isCoachPlanGeneration } from '@shared/coach-plan-generation';
import {
  coachPlanStageForTool,
  coachPlanTimelineGroups,
} from '@shared/coach-plan-timeline';
import {
  isCoachPlanProgress,
  type CoachActivity,
  type CoachPlanStage,
} from '@shared/ai-coach-run-contract';
import { coachPlanModelProgress, coachPlanToolProgress } from '../coach-plan-progress';
import type { AiToolContext } from '../tool.types';

it.each(['failed', 'interrupted', 'cancelled'] as const)('keeps terminal %s above a pending planning decision', (status) => {
  const rows = [activity('weekly', 0, 40, { kind: 'tool', toolName: 'plan.build_schedule', planning: { stage: 'weekly', currentWeek: 6, totalWeeks: 16, outcome: 'needs_adjustment' } })];
  expect(coachPlanTimelineGroups(rows, status)![0].activity.status).toBe(status);
});

let ordinal = 0;
const time = (seconds: number) =>
  new Date(Date.UTC(2026, 10, 29, 0, 0, seconds)).toISOString();
function activity(
  stage: CoachPlanStage,
  start: number,
  end?: number,
  extra: Partial<CoachActivity> = {},
): CoachActivity {
  return {
    activityId: `a-${++ordinal}`,
    runId: 'run',
    attemptId: 'attempt',
    seq: ordinal,
    revision: 1,
    kind: 'analysis',
    labelKey: 'analysis',
    status: end === undefined ? 'running' : 'completed',
    startedAt: time(start),
    ...(end === undefined ? {} : { endedAt: time(end) }),
    planning: { stage },
    ...extra,
  };
}

it('groups model and overlapping tool work without doubling the weekly duration', () => {
  const items = [
    activity('conditions', 0, 2),
    activity('direction', 2, 23),
    activity('feasibility', 23, 36),
    activity('feasibility', 36, 50),
    activity('weekly', 50, 52),
    activity('weekly', 51, 258, {
      kind: 'tool',
      toolName: 'plan.build_schedule',
      planning: {
        stage: 'weekly',
        currentWeek: 16,
        totalWeeks: 16,
        outcome: 'ready',
      },
    }),
    activity('draft', 258, 263),
    activity('draft', 263, 263, {
      kind: 'tool',
      toolName: 'present_coach_plan_draft',
    }),
    activity('explanation', 263, 272),
  ];
  const groups = coachPlanTimelineGroups(items, 'completed')!;
  expect(groups.map((g) => g.activity.planning?.stage)).toEqual([
    'conditions',
    'direction',
    'feasibility',
    'weekly',
    'draft',
    'explanation',
  ]);
  expect(groups[3].activity).toMatchObject({
    startedAt: time(50),
    endedAt: time(258),
    planning: { currentWeek: 16, totalWeeks: 16 },
  });
  expect(groups[3].details).toHaveLength(2);
});

it.each([
  'running',
  'awaiting_input',
  'failed',
  'cancelled',
  'interrupted',
] as const)(
  'keeps the active legacy business stage aligned with %s after a model call ends',
  (status) => {
    const result = coachPlanTimelineGroups(
      [activity('feasibility', 0, 20)],
      status,
    )!;
    expect(result[0].activity.status).toBe(
      status === 'awaiting_input' ? 'waiting' : status,
    );
    if (status === 'running')
      expect(result[0].activity.endedAt).toBeUndefined();
  },
);

it('returns null for modern single-primary-plan plan-builder timelines without legacy multi-week stages', () => {
  const modernActivities: CoachActivity[] = [
    activity('conditions', 0, 1, {
      kind: 'skill',
      skillName: 'plan-builder',
      planning: undefined,
    }),
    activity('direction', 1, 3, {
      kind: 'analysis',
      planning: { stage: 'direction' },
    }),
    activity('conditions', 3, 4, {
      kind: 'tool',
      toolName: 'plan.schedule_view',
      planning: { stage: 'conditions' },
    }),
    activity('conditions', 4, 5, {
      kind: 'tool',
      toolName: 'plan.day_view',
      planning: { stage: 'conditions' },
    }),
    activity('conditions', 5, 6, {
      kind: 'tool',
      toolName: 'plan.active',
      planning: { stage: 'conditions' },
    }),
    activity('conditions', 6, 7, {
      kind: 'tool',
      toolName: 'calendar.day_markers.list',
      planning: { stage: 'conditions' },
    }),
    activity('conditions', 7, 9, {
      kind: 'tool',
      toolName: 'plan.calendar_edit',
      planning: undefined,
    }),
  ];
  expect(coachPlanTimelineGroups(modernActivities, 'completed')).toBeNull();
  expect(coachPlanTimelineGroups(modernActivities, 'running')).toBeNull();
});

it('recognizes modern read-only plan/calendar tools as conditions inside legacy multi-week runs without splitting groups', () => {
  expect(coachPlanStageForTool('plan.schedule_view')).toBe('conditions');
  expect(coachPlanStageForTool('plan.day_view')).toBe('conditions');
  expect(coachPlanStageForTool('plan.active')).toBe('conditions');
  expect(coachPlanStageForTool('calendar.day_markers.list')).toBe('conditions');

  const legacyWithModernReads: CoachActivity[] = [
    activity('conditions', 0, 1, {
      kind: 'tool',
      toolName: 'profile.current',
      planning: undefined,
    }),
    activity('conditions', 1, 2, {
      kind: 'tool',
      toolName: 'plan.schedule_view',
      planning: undefined,
    }),
    activity('conditions', 2, 3, {
      kind: 'tool',
      toolName: 'plan.day_view',
      planning: undefined,
    }),
    activity('conditions', 3, 4, {
      kind: 'tool',
      toolName: 'plan.active',
      planning: undefined,
    }),
    activity('conditions', 4, 5, {
      kind: 'tool',
      toolName: 'calendar.day_markers.list',
      planning: undefined,
    }),
    activity('conditions', 5, 6, {
      kind: 'tool',
      toolName: 'training.readiness',
      planning: undefined,
    }),
    activity('feasibility', 6, 8, {
      kind: 'tool',
      toolName: 'plan.suitability_assess',
      planning: { stage: 'feasibility', outcome: 'ready' },
    }),
  ];
  const groups = coachPlanTimelineGroups(legacyWithModernReads, 'completed')!;
  expect(groups.map((g) => g.activity.planning?.stage)).toEqual([
    'conditions',
    'feasibility',
  ]);
  expect(groups[0].details).toHaveLength(6);
});

it('keeps a completed feasibility assessment non-failed when it concludes needs_adjustment and continues to explanation', () => {
  const groups = coachPlanTimelineGroups(
    [
      activity('feasibility', 0, 10, {
        planning: { stage: 'feasibility', outcome: 'needs_adjustment' },
      }),
      activity('explanation', 10, 15),
    ],
    'completed',
  )!;
  expect(groups[0].activity.status).toBe('completed');
});

it('projects legacy model calls conservatively from adjacent tools and preserves unrelated failures', () => {
  const legacy = [
    activity('direction', 0, 20, { planning: undefined }),
    activity('feasibility', 20, 20, {
      planning: undefined,
      kind: 'tool',
      toolName: 'plan.suitability_assess',
    }),
    activity('weekly', 20, 22, { planning: undefined }),
    activity('weekly', 22, 100, {
      planning: undefined,
      kind: 'tool',
      toolName: 'plan.build_schedule',
    }),
  ];
  expect(
    coachPlanTimelineGroups(legacy, 'running')!.map(
      (g) => g.activity.planning?.stage,
    ),
  ).toEqual(['direction', 'feasibility', 'weekly']);
  expect(
    coachPlanTimelineGroups(
      [activity('direction', 0, 20, { planning: undefined })],
      'completed',
    ),
  ).toBeNull();
});

it('validates bounded week progress and emits reassessment only from an explicit evidence conflict', () => {
  expect(
    isCoachPlanProgress({ stage: 'weekly', currentWeek: 6, totalWeeks: 16 }),
  ).toBe(true);
  expect(
    isCoachPlanProgress({ stage: 'weekly', currentWeek: 17, totalWeeks: 16 }),
  ).toBe(false);
  const ctx = {
    activeSkillName: 'plan-builder',
    planScheduling: { needsReassessment: true },
  } as AiToolContext;
  expect(
    coachPlanModelProgress(ctx, {
      assessmentAttempted: true,
      delivered: false,
    }),
  ).toEqual({ stage: 'reassessment' });
});

it('preserves a rejected partial week when the model finishes with an explanation', () => {
  const rows = [
    activity('weekly', 0, 40, {
      kind: 'tool',
      toolName: 'plan.build_schedule',
      status: 'failed',
      planning: { stage: 'weekly', currentWeek: 6, totalWeeks: 16 },
    }),
    activity('explanation', 40, 48),
  ];
  expect(coachPlanTimelineGroups(rows, 'completed')![0].activity.status).toBe(
    'failed',
  );
});
it('does not label an internal weekly conflict as waiting or failed while reassessment runs', () => {
  const rows = [
    activity('weekly', 0, 40, {
      kind: 'tool',
      toolName: 'plan.build_schedule',
      planning: {
        stage: 'weekly',
        currentWeek: 6,
        totalWeeks: 16,
        outcome: 'needs_adjustment',
      },
    }),
    activity('reassessment', 40),
  ];
  expect(coachPlanTimelineGroups(rows, 'running')![0].activity.status).toBe(
    'completed',
  );
});
it('labels the first strategy candidate by its purpose, independent of model-call ordinal', () => {
  const ctx = { activeSkillName: 'plan-builder' } as AiToolContext;
  expect(
    coachPlanModelProgress(ctx, {
      assessmentAttempted: false,
      delivered: false,
    }),
  ).toEqual({ stage: 'direction' });
  expect(
    coachPlanModelProgress(ctx, {
      assessmentAttempted: true,
      delivered: false,
      adjusting: true,
    }),
  ).toEqual({ stage: 'direction', adjusting: true });
});


it.each(['completed', 'awaiting_input'] as const)('uses actual interaction state for a weekly conflict in a %s run without marking completed outcomes failed', (status) => {
  const rows = [activity('weekly', 0, 236, {
    kind: 'tool', toolName: 'plan.build_schedule',
    planning: { stage: 'weekly', currentWeek: 17, totalWeeks: 44, outcome: 'needs_adjustment' },
  })];
  expect(coachPlanTimelineGroups(rows, status)![0].activity.status).toBe(status === 'awaiting_input' ? 'waiting' : 'completed');
});

describe('needs_input and needs_adjustment outcome status matrix', () => {
  it.each(['needs_input', 'needs_adjustment'] as const)(
    'never turns completed %s outcomes into failed on cancelled or completed runs (both non-last and last)',
    (outcome) => {
      const nonLastRows = [
        activity('feasibility', 0, 1, {
          kind: 'tool',
          toolName: 'plan.suitability_assess',
          status: 'completed',
          planning: { stage: 'feasibility', outcome },
        }),
        activity('conditions', 1, 5, {
          kind: 'tool',
          toolName: 'ask_user_question',
          status: 'completed',
        }),
      ];
      expect(coachPlanTimelineGroups(nonLastRows, 'running')![0].activity.status).toBe('completed');
      expect(coachPlanTimelineGroups(nonLastRows, 'awaiting_input')![0].activity.status).toBe('waiting');
      expect(coachPlanTimelineGroups(nonLastRows, 'completed')![0].activity.status).toBe('completed');
      expect(coachPlanTimelineGroups(nonLastRows, 'cancelled')![0].activity.status).toBe('completed');
      expect(coachPlanTimelineGroups(nonLastRows, 'cancelled')![1].activity.status).toBe('cancelled');
      expect(coachPlanTimelineGroups(nonLastRows, 'failed')![0].activity.status).toBe('completed');

      const lastRows = [
        activity('feasibility', 0, 1, {
          kind: 'tool',
          toolName: 'plan.suitability_assess',
          status: 'completed',
          planning: { stage: 'feasibility', outcome },
        }),
      ];
      expect(coachPlanTimelineGroups(lastRows, 'running')![0].activity.status).toBe('running');
      expect(coachPlanTimelineGroups(lastRows, 'awaiting_input')![0].activity.status).toBe('waiting');
      expect(coachPlanTimelineGroups(lastRows, 'completed')![0].activity.status).toBe('completed');
      expect(coachPlanTimelineGroups(lastRows, 'cancelled')![0].activity.status).toBe('cancelled');
      expect(coachPlanTimelineGroups(lastRows, 'failed')![0].activity.status).toBe('failed');
    },
  );

  it('still marks the parent group failed when an actual child tool execution failed without recovery', () => {
    const rows = [
      activity('feasibility', 0, 1, {
        kind: 'tool',
        toolName: 'plan.suitability_assess',
        status: 'failed',
        planning: { stage: 'feasibility', outcome: 'needs_input' },
      }),
      activity('conditions', 1, 5),
    ];
    expect(coachPlanTimelineGroups(rows, 'completed')![0].activity.status).toBe('failed');
    expect(coachPlanTimelineGroups(rows, 'cancelled')![0].activity.status).toBe('failed');
  });
});

it('reports the unresolved week after an incomplete scheduling call returns', () => {
  const ctx = {
    activeSkillName: 'plan-builder', planScheduling: { failure: { status: 'NEEDS_DECISION', weekIndex: 17 } },
    planSuitability: {
      latest: { assessmentId: 'assessment', status: 'READY', skillName: 'plan-builder', constraints: { periodWeeks: 44 } },
      stagedPhases: { assessmentId: 'assessment', completedThroughWeek: 16 },
    },
  } as unknown as AiToolContext;
  expect(coachPlanToolProgress(ctx, 'plan.build_schedule', true)).toMatchObject({ currentWeek: 17, totalWeeks: 44, outcome: 'needs_adjustment' });
  ctx.planSuitability!.stagedPhases!.completedThroughWeek = 44;
  expect(coachPlanToolProgress(ctx, 'plan.build_schedule', true)).toMatchObject({ currentWeek: 44, totalWeeks: 44, outcome: 'ready' });
});


it('does not turn completed model work into a red failure while generation continues', () => {
  const rows = [activity('direction', 0, 1), activity('conditions', 1, 2), activity('weekly', 2)];
  const groups = coachPlanTimelineGroups(rows, 'running')!;
  expect(groups.filter(g => g.activity.status === 'failed')).toHaveLength(0);
});

it('keeps recoverable hidden validation rejections out of the public stage list', () => {
  const rows = [
    activity('weekly', 0, 1),
    activity('weekly', 1, 1, {kind:'tool',toolName:'plan.build_schedule',display:'hidden',status:'waiting'}),
    activity('weekly', 1),
  ];
  const groups = coachPlanTimelineGroups(rows, 'running')!;
  expect(groups).toHaveLength(1);
  expect(groups[0].activity.status).toBe('running');
  expect(groups[0].details.some(d => d.display === 'hidden')).toBe(false);
});


it('validates public generation snapshots without accepting unscheduled courses or invalid dates', () => {
  const snapshot={version:1,assessmentId:'a',startDate:'2026-11-30',periodWeeks:44,completedThroughWeek:1,draft:{title:'Plan',periodWeeks:44,workouts:[{weekIndex:1,dayIndex:1,text:'work 30m',sportType:'RUN'}]}};
  expect(isCoachPlanGeneration(snapshot)).toBe(true);
  expect(isCoachPlanGeneration({...snapshot,completedThroughWeek:0})).toBe(false);
  expect(isCoachPlanGeneration({...snapshot,startDate:'2026-02-30'})).toBe(false);
});

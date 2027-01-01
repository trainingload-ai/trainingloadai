import { describe, expect, it } from '@jest/globals';
import {
  projectCoachCompetitionEvents,
  parseCoachCompetitionEvents,
} from '@shared/coach-competition-events';
import {
  coachStepBudgetReached,
  needsCoachDeliverySummary,
  requiresCoachExplanation,
  describeDeliveredCalendarDraft,
} from '../coach-delivery';
import {
  buildCoachUiCardToolUseBlocks,
  stopAfterUiSurfaceTool,
} from '../tool-loop-agent.runtime';
import { planByIdTool } from '../tools/planById.tool';
import { planActiveTool } from '../tools/planActive.tool';
import { planScheduleViewTool } from '../tools/planScheduleView.tool';

describe('evidence projection and final delivery', () => {
  it('keeps tools available after reading an assessed draft so chat confirmation can continue', () => {
    expect(requiresCoachExplanation({toolName:'plan.calendar_edit',output:{stage:'READY',requestedAction:'READ'}})).toBe(false);
    expect(requiresCoachExplanation({toolName:'plan.calendar_edit',output:{stage:'READY'}})).toBe(true);
    expect(requiresCoachExplanation({toolName:'plan.calendar_edit',output:{stage:'APPLIED'}})).toBe(true);
  });

  const range = { startDate: '2026-10-01', endDate: '2026-12-31' };
  it('projects a calendar only when a successful plan read requests one', () => {
    const input = { planId: 'plan', calendarFrom: '2026-11-16', showCalendar: true };
    const call = { id: 'plan-read', name: 'plan_by_id', input };
    const output = {
      asOf: '2026-11-21',
      plan: { id: 'plan', title: 'Base phase', generationMetadata: { private: true } },
      allWorkouts: [{ notes: 'Private data' }],
    };
    const project = (useCalendar: boolean, planFound: boolean) =>
      buildCoachUiCardToolUseBlocks({
        tools: [planByIdTool],
        calls: [{ ...call, input: { ...input, showCalendar: useCalendar } }],
        results: [{ ...call, ok: true, output: planFound ? output : { ...output, plan: null } }],
      });
    expect(project(true, true)).toEqual([
      { type: 'tool_use', ...call },
      {
        type: 'tool_use',
        id: 'plan-read:calendar',
        name: 'PlanCalendarView',
        input: { planId: 'plan', title: 'Base phase', initialDate: '2026-11-16' },
      },
    ]);
    expect(project(false, true)).toHaveLength(1);
    expect(project(true, false)).toHaveLength(1);
    expect(buildCoachUiCardToolUseBlocks({
      tools: [planByIdTool], calls: [{ ...call, input: { ...input, showDetail: true } }],
      results: [{ ...call, ok: true, output }],
    })).toMatchObject([
      { id: call.id },
      { name: 'CoachDetailView', input: { kind: 'plan_detail', planId: 'plan', title: 'Base phase' } },
      { name: 'PlanCalendarView' },
    ]);
  });

  it('projects PlanCalendarView from plan.schedule_view and plan.active only when showCalendar is true', () => {
    const scheduleOutput = {
      kind: 'plan_schedule_view',
      from: '2026-12-09',
      to: '2026-12-20',
      plan: { id: 'plan-1', title: 'Training Plan', status: 'ACTIVE' },
      draft: null,
      workouts: [],
      dayMarkers: [],
      competitions: [],
    };
    const scheduleCall = {
      id: 'sched-open',
      name: 'plan_schedule_view',
      input: { from: '2026-12-09', to: '2026-12-20', showCalendar: true },
    };
    expect(
      buildCoachUiCardToolUseBlocks({
        tools: [planScheduleViewTool],
        calls: [scheduleCall],
        results: [{ ...scheduleCall, ok: true, output: scheduleOutput }],
      }),
    ).toEqual([
      { type: 'tool_use', ...scheduleCall },
      {
        type: 'tool_use',
        id: 'sched-open:calendar',
        name: 'PlanCalendarView',
        input: {
          planId: 'plan-1',
          title: 'Training Plan',
          initialDate: '2026-12-09',
        },
      },
    ]);
    expect(
      buildCoachUiCardToolUseBlocks({
        tools: [planScheduleViewTool],
        calls: [{ ...scheduleCall, input: { from: '2026-12-09' } }],
        results: [{ ...scheduleCall, ok: true, output: scheduleOutput }],
      }),
    ).toHaveLength(1);

    const activeCall = {
      id: 'active-open',
      name: 'plan_active',
      input: { showCalendar: true },
    };
    expect(
      buildCoachUiCardToolUseBlocks({
        tools: [planActiveTool],
        calls: [activeCall],
        results: [
          {
            ...activeCall,
            ok: true,
            output: {
              asOf: '2026-12-10',
              plan: { id: 'plan-1', title: 'Training Plan' },
            },
          },
        ],
      }),
    ).toEqual([
      { type: 'tool_use', ...activeCall },
      {
        type: 'tool_use',
        id: 'active-open:calendar',
        name: 'PlanCalendarView',
        input: {
          planId: 'plan-1',
          title: 'Training Plan',
          initialDate: '2026-12-10',
        },
      },
    ]);
  });
  it('distinguishes an empty query from missing or failed output', () => {
    expect(projectCoachCompetitionEvents(range, { events: [] })).toEqual({
      kind: 'competition_events',
      ...range,
      events: [],
      total: 0,
    });
    for (const output of [
      undefined,
      { error: 'failed' },
      {},
      { events: [null] },
    ])
      expect(projectCoachCompetitionEvents(range, output)).toBeNull();
  });
  it('exposes only the safe competition projection and validates historical cards', () => {
    const data = projectCoachCompetitionEvents(range, {
      events: [
        {
          title: '秋季半马',
          startDate: '2026-11-01',
          id: 'private',
          userId: 'private',
          notes: 'private',
        },
      ],
    });
    expect(data?.events).toEqual([
      { title: '秋季半马', startDate: '2026-11-01', endDate: null },
    ]);
    expect(parseCoachCompetitionEvents(data)).toEqual(data);
    expect(parseCoachCompetitionEvents({ ...data, total: -1 })).toBeNull();
  });
  it('preserves tool call IDs even when parallel evidence payloads are equal when presentCard is true', () => {
    const calls = ['one', 'two'].map((id) => ({
      id,
      name: 'plan.day_view',
      input: { date: '2026-12-10', presentCard: true },
    }));
    const result = buildCoachUiCardToolUseBlocks({
      tools: [],
      calls,
      results: calls.map((call) => ({
        ...call,
        ok: true,
        output: { kind: 'plan_day_view', date: '2026-12-10', workouts: [] },
      })),
    });
    expect(result).toEqual(
      calls.map((call) => ({
        type: 'tool_use',
        id: call.id,
        name: 'PlanDayView',
        input: { kind: 'plan_day_view', date: '2026-12-10', workouts: [] },
      })),
    );
  });

  it('keeps background dual-purpose read lookups silent unless presentCard:true (or activity.day_view section) is set, and keeps retired card tools silent', () => {
    const silentCalls = [
      { id: 'c1', name: 'plan.day_view', input: { date: '2026-12-10' } },
      { id: 'c2', name: 'activity.recent', input: { limit: 5 } },
      { id: 'c3', name: 'activity.day_view', input: { date: '2026-12-10' } },
      { id: 'c4', name: 'pmc.range', input: { from: '2026-11-01', to: '2026-12-09' } },
      { id: 'c5', name: 'profile.zones', input: { sportType: 'RUN', presentCard: true } },
      { id: 'c6', name: 'profile.zone_ranges', input: { sportType: 'RUN', presentCard: false } },
      { id: 'c7', name: 'competition.events.list', input: { ...range, presentCard: true } },
      { id: 'c8', name: 'compare.blocks', input: { periodA: range, periodB: range, presentCard: true } },
    ];
    const silentBlocks = buildCoachUiCardToolUseBlocks({
      tools: [],
      calls: silentCalls,
      results: silentCalls.map((call) => ({
        ...call,
        ok: true,
        output: { kind: 'ok', events: [] },
      })),
    });
    expect(silentBlocks.map((b) => (b.type === 'tool_use' ? b.name : ''))).toEqual(
      silentCalls.map((c) => c.name),
    );

    const explicitCalls = [
      { id: 'e1', name: 'plan.day_view', input: { date: '2026-12-10', presentCard: true } },
      { id: 'e2', name: 'activity.day_view', input: { date: '2026-12-10', section: 'timeline' } },
      { id: 'e3', name: 'profile.zone_ranges', input: { sportType: 'RUN', presentCard: true } },
    ];
    const explicitBlocks = buildCoachUiCardToolUseBlocks({
      tools: [],
      calls: explicitCalls,
      results: explicitCalls.map((call) => ({
        ...call,
        ok: true,
        output: { kind: 'ok' },
      })),
    });
    expect(explicitBlocks.map((b) => (b.type === 'tool_use' ? b.name : ''))).toEqual([
      'PlanDayView',
      'ActivityDayView',
      'ProfileZoneRanges',
    ]);
  });
  it.each([
    ['present_coach_plan_draft', 'coach_plan_draft'],
    ['present_plan_workout_adjustment_draft', 'plan_workout_adjustment_draft'],
    ['coach_decision_draft', 'coach_decision_draft'],
  ])(
    'reserves exactly one tool-free delivery step after %s',
    (toolName, kind) => {
      const steps = [{ toolResults: [{ toolName, output: { kind } }] }];
      expect(needsCoachDeliverySummary(steps)).toBe(true);
      expect(stopAfterUiSurfaceTool({ steps })).toBe(false);
      expect(coachStepBudgetReached(steps, 1)).toBe(false);
      expect(coachStepBudgetReached([...steps, {}], 1)).toBe(true);
      expect(needsCoachDeliverySummary([...steps, {}])).toBe(false);
    },
  );
  it.each(['READY','NEEDS_ATTENTION'])('reserves one final explanation for a %s calendar draft',stage=>{
    const steps=[{toolResults:[{toolName:'plan_calendar_edit',output:{stage}}]}];
    expect(needsCoachDeliverySummary(steps)).toBe(true);expect(stopAfterUiSurfaceTool({steps})).toBe(false);
    const keys:string[]=[];const ctx={lang:'zh',i18n:{t:(key:string)=>{keys.push(key);return 'Calendar draft retained';}}} as never;
    expect(describeDeliveredCalendarDraft(ctx,{stage,edits:[]} as never)).toBe('Calendar draft retained');
    expect(keys[0]).toBe(stage==='READY'?'common.coachRuntime.calendarEditReadyFallback':'common.coachRuntime.calendarEditAttentionFallback');
  });
  it('pauses at questions, and never grants repair steps beyond the normal budget', () => {
    const steps = [
      {
        toolResults: [
          {
            toolName: 'ask_user_question',
            output: { kind: 'ask_user_question' },
          },
        ],
      },
    ];
    expect(stopAfterUiSurfaceTool({ steps })).toBe(true);
    expect(needsCoachDeliverySummary(steps)).toBe(false);
    const invalid = [
      {
        toolResults: [
          {
            toolName: 'present_coach_plan_draft',
            output: { error: 'invalid' },
          },
        ],
      },
    ];
    expect(coachStepBudgetReached(invalid, 1)).toBe(true);
  });
  it('reserves one delivery step for pending entity proposals at the step budget boundary', () => {
    const proposal = { toolResults: [{ toolName: 'memory_propose_update', output: { kind: 'pending_entity_proposal' } }] };
    expect(coachStepBudgetReached([proposal], 1)).toBe(false);
    expect(coachStepBudgetReached([proposal, {}], 1)).toBe(true);
  });
});

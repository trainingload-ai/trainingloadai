import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test';
import { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import { WorkoutCodecRegistry } from '@/api/workout/workout-codec.registry';
import { EnduranceWorkoutCodec } from '@/api/workout/codecs/endurance-workout.codec';
import { StrengthWorkoutCodec } from '@/api/workout/codecs/strength-workout.codec';
import { FreeformWorkoutCodec } from '@/api/workout/codecs/freeform-workout.codec';
import { WorkoutService } from '@/api/workout/workout.service';
import {
  createPlanScheduleTool,
  streamPlanBuilderCoach,
} from './plan-builder-agent';
import { runPlanWeekPlanner } from './plan-week-planner';
import { getCoachSkillByName } from '../core/skill.registry';
import { planSuitabilityAssessTool } from '../core/tools/planSuitabilityAssess.tool';
import { planStagePhaseTool } from '../core/tools/planStagePhase.tool';
import { presentCoachPlanDraftTool } from '../core/tools/presentCoachPlanDraft.tool';
import {
  buildAiTool,
  validateAiToolInput,
  type AiToolContext,
} from '../core/tool.types';
import {
  readPlanScheduleCheckpoint,
  type PlanScheduleCheckpoint,
} from '../core/plan-schedule-state';
import type { CoachQueryYield } from '../core/coach-query-yield';
import { COACH_TOOL_DEFINITIONS } from '../core/tool.registry';

let model: MockLanguageModelV3;
let callSequence = 0;
jest.mock('../core/coach-upstream.adapter', () => ({
  ...jest.requireActual('../core/coach-upstream.adapter'),
  getCoachModel: () => 'test-primary',
  getCoachUpstreamProvider: () => 'openrouter',
  createCoachLanguageModel: () => model,
  getCoachBaseUrlForLog: () => 'test',
}));

const assessmentId = 'd8a4055e-0e1a-4905-9066-117cd6bd2131';
const startDate = '2026-11-30';
const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 20, text: 20, reasoning: 0 },
};
type Chunks =
  Awaited<
    ReturnType<MockLanguageModelV3['doStream']>
  >['stream'] extends ReadableStream<infer T>
    ? T
    : never;

function response(toolName?: string, input?: unknown) {
  const parts: Chunks[] = [
    { type: 'stream-start', warnings: [] },
    ...(toolName
      ? [
          {
            type: 'tool-call' as const,
            toolCallId: `${toolName}-${++callSequence}`,
            toolName,
            input: JSON.stringify(input),
          },
        ]
      : [
          { type: 'text-start' as const, id: 'answer' },
          {
            type: 'text-delta' as const,
            id: 'answer',
            delta: '这份草案按你的可用时间安排了训练。请检查后保存。',
          },
          { type: 'text-end' as const, id: 'answer' },
        ]),
    {
      type: 'finish',
      finishReason: {
        unified: toolName ? 'tool-calls' : 'stop',
        raw: toolName ? 'tool_calls' : 'stop',
      },
      usage,
    },
  ];
  return { stream: convertArrayToReadableStream(parts) };
}

function context(periodWeeks = 2): AiToolContext {
  return {
    session: { user: { id: 'athlete' } },
    activeSkillName: 'plan-builder',
    lang: 'zh',
    signal: new AbortController().signal,
    aiOperationId: 'parent-operation',
    aiUsageKind: 'COACH_CHAT',
    userService: { getPreferredTimezone: async () => 'UTC' },
    i18n: { t: (key: string) => key },
    currentTurnCalendar: { date: '2026-11-29', timezone: 'UTC' },
    coachTools: {
      currentTime: async () => ({ user: { date: '2026-11-29' } }),
      competitionImpactResolve: async () => ({
        events: [],
        result: { eventAssessments: [] },
      }),
    },
    workoutDefinitions: new WorkoutDefinitionService(
      new WorkoutCodecRegistry(
        new EnduranceWorkoutCodec(new WorkoutService({} as never)),
        new StrengthWorkoutCodec(),
        new FreeformWorkoutCodec(),
      ),
    ),
    planScheduling: { evidenceRevision: 'evidence-v1' },
    planSuitability: {
      latest: {
        assessmentId,
        status: 'READY',
        skillName: 'plan-builder',
        goalSummary: 'Build an aerobic habit',
        designSummary: 'Easy training with recovery.',
        executionNotes: ['No gym equipment; run outdoors.'],
        constraints: {
          periodWeeks,
          maxTrainingDaysPerWeek: 1,
          maxDailyMinutes: 45,
          requiredSports: ['RUN'],
          strengthPreference: 'EXCLUDE',
        },
        weekTargets: Array.from({ length: periodWeeks }, (_, index) => ({
          weekIndex: index + 1,
          phase: 'BASE',
          focus: 'Easy aerobic work',
          trainingDays: { min: 1, max: 1 },
          durationMinutes: { min: 25, max: 35 },
        })),
        phases: [
          {
            name: 'Base',
            startWeek: 1,
            endWeek: periodWeeks,
            purpose: 'Build consistency',
          },
        ],
      },
    },
  } as unknown as AiToolContext;
}

function week(weekIndex: number, minutes = 30) {
  return {
    workouts: [
      {
        weekIndex,
        dayIndex: 1,
        sportType: 'RUN',
        structureKind: 'ENDURANCE',
        name: 'Easy run',
        text: `work ${minutes}m`,
        notes: `Run easily for ${minutes} minutes, at conversational effort.`,
        plannedSessionRpe: 4,
      },
    ],
  };
}

const parentTools = [
  planSuitabilityAssessTool,
  planStagePhaseTool,
  presentCoachPlanDraftTool,
];

async function collect(ctx: AiToolContext, tools = parentTools) {
  const events: CoachQueryYield[] = [];
  for await (const event of streamPlanBuilderCoach({
    ctx,
    tools,
    activeSkill: getCoachSkillByName('plan-builder'),
    messages: [{ role: 'user', content: 'PRIVATE_CHAT_HISTORY' }],
    model: 'test-primary',
  }))
    events.push(event);
  return events;
}

beforeEach(() => {
  delete process.env.AI_COACH_MAX_AGENT_STEPS;
  callSequence = 0;
});

it('isolates week generation, repairs locally, exposes summaries and bills every model call to the parent stream', async () => {
  let parentStep = 0;
  let childStep = 0;
  model = new MockLanguageModelV3({
    doStream: async ({ tools }) => {
      if (tools?.some((tool) => tool.name === 'submit_plan_week')) {
        childStep++;
        return response(
          'submit_plan_week',
          childStep === 1 ? week(1, 40) : week(childStep === 2 ? 1 : 2),
        );
      }
      parentStep++;
      if (parentStep === 1)
        return response('plan_build_schedule', { assessmentId, startDate });
      if (parentStep === 2)
        return response('present_coach_plan_draft', {
          assessmentId,
          title: 'Aerobic habit',
          description: 'Build consistency with easy training.',
        });
      return response();
    },
  });
  const ctx = context();
  const rejection = jest.fn(async () => undefined);
  ctx.onPlanValidationRejected = rejection;
  const events = await collect(ctx, [...COACH_TOOL_DEFINITIONS]);
  expect(events.filter((event) => event.type === 'model_usage')).toHaveLength(
    6,
  );
  expect(events.at(-1)).toMatchObject({ type: 'result', is_error: false });
  expect(ctx.planSuitability?.stagedPhases?.completedThroughWeek).toBe(2);
  expect(rejection).toHaveBeenCalledWith(
    expect.objectContaining({
      toolName: 'submit_plan_week',
      code: 'PLAN_QUALITY_INVALID',
    }),
  );
  const calls = model.doStreamCalls;
  const childCalls = calls.filter((call) =>
    call.tools?.some((tool) => tool.name === 'submit_plan_week'),
  );
  expect(childCalls).toHaveLength(3);
  for (const call of childCalls) {
    expect(JSON.stringify(call.prompt)).not.toContain('PRIVATE_CHAT_HISTORY');
    expect(JSON.stringify(call.prompt)).toContain('No gym equipment');
    expect(call.tools?.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'report_plan_week_conflict',
        'submit_plan_week',
        'workout_intensity_strategy',
      ]),
    );
    expect(
      call.tools?.some(
        (tool) =>
          tool.name === 'ask_user_question' ||
          tool.name === 'coach_decision_apply',
      ),
    ).toBe(false);
  }
  const parentCalls = calls.filter(
    (call) => !call.tools?.some((tool) => tool.name === 'submit_plan_week'),
  );
  for (const call of parentCalls) {
    expect(JSON.stringify(call.tools)).not.toContain('sessionTemplates');
    expect(JSON.stringify(call.tools)).not.toContain('work 25m hr');
    expect(JSON.stringify(call.prompt)).not.toContain('work 40m');
    expect(JSON.stringify(call.prompt)).not.toContain('work 30m');
    expect(JSON.stringify(call.prompt)).not.toContain('WEEK_TARGET_DURATION');
  }
  expect(JSON.stringify(parentCalls[1].prompt)).toContain('actualTrainingDays');
  expect(JSON.stringify(parentCalls[1].prompt)).toContain('durationMinutes');
  const cards = events
    .filter((event) => event.type === 'assistant')
    .flatMap((event) => event.message.content)
    .filter(
      (block) =>
        block.type === 'tool_use' && block.name === 'PresentCoachPlanDraft',
    );
  expect(cards).toHaveLength(1);
});

it.each([1, 3, 12])(
  'uses the same weekly path for a %i-week plan',
  async (count) => {
    let parentStep = 0;
    let currentWeek = 0;
    model = new MockLanguageModelV3({
      doStream: async ({ tools }) => {
        if (tools?.some((tool) => tool.name === 'submit_plan_week'))
          return response('submit_plan_week', week(++currentWeek));
        if (++parentStep === 1)
          return response('plan_build_schedule', { assessmentId, startDate });
        if (parentStep === 2)
          return response('present_coach_plan_draft', {
            assessmentId,
            title: 'Aerobic habit',
          });
        return response();
      },
    });
    const ctx = context(count);
    if (count === 1) ctx.rollingPlanDraft = true;
    const events = await collect(ctx);
    expect(currentWeek).toBe(count);
    expect(ctx.planSuitability?.stagedPhases?.draft.workouts).toHaveLength(
      count,
    );
    expect(events.at(-1)).toMatchObject({ is_error: false });
  },
);

it('preserves accepted weeks and the original date across a failed attempt and a private checkpoint restore', async () => {
  let failWeek = true;
  model = new MockLanguageModelV3({
    doStream: async ({ prompt }) => {
      const message = prompt.find((entry) => entry.role === 'user')!;
      const task = JSON.parse((message.content[0] as { text: string }).text);
      const index = task.weekTarget.weekIndex;
      return index === 2 && failWeek
        ? response('submit_plan_week', week(2, 40))
        : response('submit_plan_week', week(index));
    },
  });
  let saved: PlanScheduleCheckpoint | undefined;
  const ctx = context();
  ctx.planScheduling!.save = async (checkpoint) => {
    saved = structuredClone(checkpoint);
  };
  const tool = createPlanScheduleTool({ tools: [], onUsage: () => undefined });
  const input = { assessmentId, startDate };
  expect(await validateAiToolInput(tool, ctx, input)).toEqual({ ok: true });
  expect(await tool.execute(ctx, input)).toMatchObject({
    code: 'PLAN_WEEK_GENERATION_FAILED',
    weekIndex: 2,
  });
  expect(saved?.accepted?.completedThroughWeek).toBe(1);
  const stored = readPlanScheduleCheckpoint(JSON.parse(JSON.stringify(saved)))!;
  expect(stored).toBeDefined();
  const resumed = context();
  resumed.planSuitability = {
    latest: stored.assessment,
    stagedPhases: stored.accepted,
  };
  resumed.planScheduling = {
    originalStartDate: stored.binding.startDate,
    binding: stored.binding,
    evidenceRevision: stored.evidenceRevision,
  };
  expect(
    await validateAiToolInput(tool, resumed, {
      assessmentId,
      startDate: '2026-12-07',
    }),
  ).toMatchObject({ ok: false, code: 'PLAN_PHASE_DATE_INVALID' });
  failWeek = false;
  const before = model.doStreamCalls.length;
  expect(await validateAiToolInput(tool, resumed, { assessmentId })).toEqual({
    ok: true,
  });
  expect(await tool.execute(resumed, { assessmentId })).toMatchObject({
    kind: 'plan_schedule_ready',
    startDate,
  });
  expect(model.doStreamCalls).toHaveLength(before + 1);
  expect(
    resumed.planSuitability?.stagedPhases?.draft.qualityContract?.startDate,
  ).toBe(startDate);
});

it('returns repair instructions that match the complete-week submission interface', async () => {
  const ctx = context(1);
  ctx.planScheduling!.binding = { assessmentId, startDate };
  let calls = 0;
  model = new MockLanguageModelV3({
    doStream: async ({ prompt }) => {
      calls++;
      if (calls > 1) {
        const feedback = JSON.stringify(prompt.filter((entry) => entry.role === 'tool'));
        expect(feedback).toContain('submit_plan_week');
        expect(feedback).not.toContain('plan.stage_phase');
        expect(feedback).not.toContain('omit workouts');
        expect(feedback).toContain('complete');
      }
      return response('submit_plan_week', {
        sessionTemplates: [{
          id: 'easy', structureKind: 'ENDURANCE', sportType: 'RUN',
          text: `work ${calls === 1 ? 40 : 30}m`, plannedSessionRpe: 4,
          name: 'Easy run', notes: 'Run at conversational effort.',
        }],
        workouts: [{ weekIndex: 1, dayIndex: 1, templateId: 'easy' }],
      });
    },
  });
  expect(await runPlanWeekPlanner({ ctx, weekIndex: 1, tools: [], onUsage: () => undefined }))
    .toMatchObject({ status: 'READY' });
  expect(calls).toBe(2);
});

it('retries an ordinary weekly failure without reassessing or regenerating accepted weeks', async () => {
  const ctx = context(2);
  let failedWeekCalls = 0;
  let parentCalls = 0;
  const generatedWeeks: number[] = [];
  model = new MockLanguageModelV3({
    doStream: async ({ tools, prompt, toolChoice }) => {
      if (tools?.some((tool) => tool.name === 'submit_plan_week')) {
        const message = prompt.find((entry) => entry.role === 'user')!;
        const task = JSON.parse((message.content[0] as { text: string }).text);
        const index = task.weekTarget.weekIndex;
        generatedWeeks.push(index);
        return response('submit_plan_week', week(index, index === 2 && ++failedWeekCalls <= 3 ? 40 : 30));
      }
      parentCalls++;
      if (parentCalls === 2) expect(toolChoice).toMatchObject({ type: 'tool', toolName: 'plan_build_schedule' });
      if (parentCalls <= 2) return response('plan_build_schedule', {
        assessmentId, ...(parentCalls === 1 ? { startDate } : {}),
      });
      if (parentCalls === 3) return response('present_coach_plan_draft', { assessmentId, title: 'Aerobic habit' });
      return response();
    },
  });
  const events = await collect(ctx);
  expect(events.at(-1)).toMatchObject({ is_error: false });
  expect(generatedWeeks).toEqual([1, 2, 2, 2, 2]);
  expect(ctx.planSuitability?.latest?.assessmentId).toBe(assessmentId);
});

it('checks recovery against the preceding accepted week instead of validating weeks in isolation', async () => {
  const ctx = context();
  ctx.planSuitability!.latest!.weekTargets![1] = {
    ...ctx.planSuitability!.latest!.weekTargets![1],
    phase: 'RECOVERY',
    durationMinutes: { min: 20, max: 35 },
  };
  let calls = 0;
  model = new MockLanguageModelV3({
    doStream: async () => {
      calls++;
      return response(
        'submit_plan_week',
        calls === 1 ? week(1) : week(2, calls === 2 ? 30 : 20),
      );
    },
  });
  ctx.onPlanValidationRejected = jest.fn(async () => undefined);
  const tool = createPlanScheduleTool({ tools: [], onUsage: () => undefined });
  expect(await tool.execute(ctx, { assessmentId, startDate })).toMatchObject({
    kind: 'plan_schedule_ready',
  });
  expect(calls).toBe(3);
  expect(ctx.onPlanValidationRejected).toHaveBeenCalledWith(
    expect.objectContaining({
      feedback: expect.arrayContaining([
        expect.objectContaining({ code: 'RECOVERY_NOT_REDUCED' }),
      ]),
    }),
  );
});

it('returns hard-constraint conflicts to the Coach and rejects stale or cancelled child results', async () => {
  model = new MockLanguageModelV3({
    doStream: async () =>
      response('report_plan_week_conflict', {
        reason: 'The available day is shorter than the required key session.',
      }),
  });
  const ctx = context();
  const tool = createPlanScheduleTool({ tools: [], onUsage: () => undefined });
  expect(await tool.execute(ctx, { assessmentId, startDate })).toMatchObject({
    kind: 'plan_schedule_needs_decision',
    weekIndex: 1,
  });
  expect(ctx.planSuitability?.stagedPhases).toBeUndefined();

  const stale = context();
  const staleTool = createPlanScheduleTool({
    tools: [],
    onUsage: () => undefined,
    runWeek: async () => {
      stale.planSuitability!.latest!.assessmentId = 'new-assessment';
      return { status: 'FAILED', reason: 'Old result' };
    },
  });
  expect(
    await staleTool.execute(stale, { assessmentId, startDate }),
  ).toMatchObject({ code: 'PLAN_ASSESSMENT_CHANGED' });
  expect(stale.planSuitability?.stagedPhases).toBeUndefined();

  const cancelled = context();
  const controller = new AbortController();
  cancelled.signal = controller.signal;
  const cancelTool = createPlanScheduleTool({
    tools: [],
    onUsage: () => undefined,
    runWeek: async () => {
      controller.abort();
      return { status: 'FAILED', reason: 'Cancelled' };
    },
  });
  await expect(
    cancelTool.execute(cancelled, { assessmentId, startDate }),
  ).rejects.toThrow();
  expect(cancelled.planSuitability?.stagedPhases).toBeUndefined();
});

it('binds weekly execution to the parent operation, cancellation signal and restricted read capabilities', async () => {
  const ctx = context(1);
  ctx.planScheduling!.binding = { assessmentId, startDate };
  ctx.onActivity = jest.fn(async () => undefined);
  let readContext: AiToolContext | undefined;
  const evidence = buildAiTool<object, unknown>({
    name: 'workout.intensity_strategy',
    kind: 'read',
    cost: 'low',
    parameters: { type: 'object' },
    description: 'Read intensity evidence.',
    execute: async (readCtx) => {
      readContext = readCtx;
      return { available: false };
    },
  });
  let step = 0;
  model = new MockLanguageModelV3({
    doStream: async () =>
      ++step === 1
        ? response('workout_intensity_strategy', {})
        : response('submit_plan_week', week(1)),
  });
  const used: CoachQueryYield[] = [];
  expect(
    await runPlanWeekPlanner({
      ctx,
      weekIndex: 1,
      tools: [evidence],
      onUsage: (event) => used.push(event),
    }),
  ).toMatchObject({ status: 'READY' });
  expect(readContext?.aiOperationId).toBe('parent-operation');
  expect(readContext?.aiUsageKind).toBe('COACH_CHAT');
  expect(ctx.onActivity).not.toHaveBeenCalled();
  expect(readContext?.planSuitability).not.toBe(ctx.planSuitability);
  expect(ctx.planSuitability?.stagedPhases).toBeUndefined();
  expect(used).toHaveLength(2);
});

it('offers the actual production evidence tools to the internal weekly skill', async () => {
  const ctx = context(1);
  ctx.planScheduling!.binding = { assessmentId, startDate };
  model = new MockLanguageModelV3({
    doStream: async ({ tools }) => {
      expect(tools?.map((tool) => tool.name)).toEqual(
        expect.arrayContaining([
          'training_plan_context',
          'training_baseline',
          'training_readiness',
          'profile_zones',
          'workout_intensity_strategy',
        ]),
      );
      expect(
        tools?.some(
          (tool) =>
            tool.name === 'skill_activate' ||
            tool.name === 'coach_decision_apply',
        ),
      ).toBe(false);
      return response('submit_plan_week', week(1));
    },
  });
  expect(
    await runPlanWeekPlanner({
      ctx,
      weekIndex: 1,
      tools: COACH_TOOL_DEFINITIONS,
      onUsage: () => undefined,
    }),
  ).toMatchObject({ status: 'READY' });
});

it('inherits normalized fixed-weekday and date-exception rules after the first accepted week', async () => {
  const ctx = context();
  ctx.planSuitability!.latest!.constraints.fixedTrainingWeekdays = [1, 3, 6];
  let index = 0;
  model = new MockLanguageModelV3({
    doStream: async () => response('submit_plan_week', week(++index)),
  });
  const rules = {
    version: 1,
    revision: 1,
    calendarTimeZone: 'UTC',
    effectiveFrom: startDate,
    fixedRestWeekdays: [7],
    unavailableDates: ['2026-12-02'],
    availableDateOverrides: [],
    confirmation: { source: 'USER', reference: 'Confirmed dates' },
  };
  const tool = createPlanScheduleTool({ tools: [], onUsage: () => undefined });
  expect(
    await tool.execute(ctx, {
      assessmentId,
      startDate,
      scheduleConstraints: rules,
    }),
  ).toMatchObject({ kind: 'plan_schedule_ready' });
  expect(
    ctx.planSuitability!.stagedPhases!.draft.scheduleConstraints,
  ).toMatchObject({
    fixedRestWeekdays: [2, 4, 5, 7],
    unavailableDates: ['2026-12-02'],
  });
});

it('invalidates persisted accepted weeks immediately on reassessment and retains the original calendar', async () => {
  const ctx = context();
  let saved: PlanScheduleCheckpoint | undefined;
  ctx.planScheduling!.save = async (checkpoint) => {
    saved = structuredClone(checkpoint);
  };
  model = new MockLanguageModelV3({
    doStream: async () =>
      response('report_plan_week_conflict', {
        reason: 'The preferred day cannot fit the weekly target.',
      }),
  });
  const rules = {
    version: 1,
    revision: 1,
    calendarTimeZone: 'UTC',
    effectiveFrom: startDate,
    fixedRestWeekdays: [7],
    unavailableDates: ['2026-12-02'],
    availableDateOverrides: [],
    confirmation: { source: 'USER', reference: 'Confirmed dates' },
  };
  const tool = createPlanScheduleTool({ tools: [], onUsage: () => undefined });
  await tool.execute(ctx, {
    assessmentId,
    startDate,
    scheduleConstraints: rules,
  });
  expect(saved?.binding.scheduleConstraints).toEqual(rules);
  await planSuitabilityAssessTool.execute(ctx, {
    status: 'NEEDS_INPUT',
    goalSummary: 'A newly clarified goal',
    constraints: {
      ...ctx.planSuitability!.latest!.constraints,
      intent: 'FITNESS_BUILD',
    },
    evidence: [
      {
        source: 'PLAN_BRIEF',
        summary: 'The athlete is reconsidering available training time.',
      },
    ],
    missingFacts: [
      { key: 'availability', reason: 'Confirm the revised training time.' },
    ],
  });
  const checkpoint = readPlanScheduleCheckpoint(
    JSON.parse(JSON.stringify(saved)),
  )!;
  expect(checkpoint.assessment.status).toBe('NEEDS_INPUT');
  expect(checkpoint.assessment.goalSummary).toBe('A newly clarified goal');
  expect(checkpoint.accepted).toBeUndefined();
  expect(checkpoint.calendarBound).toBe(false);
  expect(checkpoint.binding.startDate).toBe(startDate);
  expect(checkpoint.binding.scheduleConstraints).toEqual(rules);
});

it('keeps the parent running while bounded week tasks outlast its model idle and step budgets', async () => {
  const previousIdle = process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS;
  const previousStep = process.env.AI_COACH_STEP_TIMEOUT_MS;
  process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS = '120';
  process.env.AI_COACH_STEP_TIMEOUT_MS = '130';
  let index = 0;
  let parentStep = 0;
  let parentStatus: string | undefined;
  model = new MockLanguageModelV3({
    doStream: async ({ tools }) => {
      if (tools?.some((tool) => tool.name === 'submit_plan_week')) {
        expect(parentStatus).toBe('running');
        await new Promise((resolve) => setTimeout(resolve, 50));
        return response('submit_plan_week', week(++index));
      }
      if (++parentStep === 1)
        return response('plan_build_schedule', { assessmentId, startDate });
      if (parentStep === 2)
        return response('present_coach_plan_draft', {
          assessmentId,
          title: 'Aerobic habit',
        });
      return response();
    },
  });
  const ctx = context(3);
  ctx.onActivity = async (event) => {
    if (event.toolName === 'plan.build_schedule') parentStatus = event.status;
  };
  try {
    const events = await collect(ctx);
    expect(index).toBe(3);
    expect(parentStatus).toBe('completed');
    expect(events.at(-1)).toMatchObject({ is_error: false });
  } finally {
    if (previousIdle === undefined)
      delete process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS;
    else process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS = previousIdle;
    if (previousStep === undefined) delete process.env.AI_COACH_STEP_TIMEOUT_MS;
    else process.env.AI_COACH_STEP_TIMEOUT_MS = previousStep;
  }
});

it('discards an otherwise valid week when authoritative evidence changes during generation', async () => {
  const ctx = context(1);
  ctx.planScheduling!.readEvidence = async () => ({
    revision: 'evidence-v2',
    facts: { changed: true },
  });
  model = new MockLanguageModelV3({
    doStream: async () => response('submit_plan_week', week(1)),
  });
  const tool = createPlanScheduleTool({ tools: [], onUsage: () => undefined });
  expect(await tool.execute(ctx, { assessmentId, startDate })).toMatchObject({
    kind: 'plan_schedule_needs_decision',
    reason: expect.stringContaining('evidence changed'),
  });
  expect(ctx.planSuitability?.stagedPhases).toBeUndefined();
});

it('returns changed facts before accepting a strategy built on the previous evidence', async () => {
  const ctx = context(1);
  ctx.planScheduling!.readEvidence = async () => ({
    revision: 'new-version',
    facts: { ftp: 230 },
  });
  const latest = ctx.planSuitability!.latest!;
  const input = {
    status: 'READY' as const,
    goalSummary: latest.goalSummary!,
    constraints: {
      ...latest.constraints,
      requiredSports: ['RUN' as const],
      intent: 'FITNESS_BUILD' as const,
    },
    evidence: [
      { source: 'TRAINING_BASELINE' as const, summary: 'One weekly easy run' },
    ],
    blueprint: {
      designSummary: 'Easy running',
      sports: ['RUN' as const],
      weeklyTrainingDays: { min: 1, max: 1 },
      longestPlannedSessionMinutes: 30,
      phases: latest.phases!,
      weekTargets: latest.weekTargets!,
    },
  };
  expect(await planSuitabilityAssessTool.execute(ctx, input)).toMatchObject({
    code: 'PLAN_EVIDENCE_CHANGED',
    refreshedFacts: { ftp: 230 },
  });
  expect(ctx.planSuitability?.latest?.status).toBe('NEEDS_ADJUSTMENT');
  expect(await planSuitabilityAssessTool.execute(ctx, input)).toMatchObject({
    kind: 'plan_suitability_assessment',
    status: 'READY',
  });
});

it('restores course summaries for review when generation completed before a failed delivery', async () => {
  const ctx = context(1);
  model = new MockLanguageModelV3({
    doStream: async () => response('submit_plan_week', week(1)),
  });
  const tool = createPlanScheduleTool({ tools: [], onUsage: () => undefined });
  await tool.execute(ctx, { assessmentId, startDate });
  let step = 0;
  model = new MockLanguageModelV3({
    doStream: async ({ prompt }) => {
      expect(JSON.stringify(prompt)).toContain(
        'Accepted weekly schedule summaries',
      );
      expect(JSON.stringify(prompt)).toContain('Easy run');
      expect(JSON.stringify(prompt)).not.toContain('work 30m');
      return ++step === 1
        ? response('present_coach_plan_draft', {
            assessmentId,
            title: 'Aerobic habit',
          })
        : response();
    },
  });
  expect((await collect(ctx)).at(-1)).toMatchObject({ is_error: false });
});

it('keeps model timeouts active when the parent activity checkpoint rejects before a child starts', async () => {
  const previousIdle = process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS;
  process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS = '15';
  let calls = 0;
  model = new MockLanguageModelV3({
    doStream: async () => {
      if (++calls === 1)
        return response('plan_build_schedule', { assessmentId, startDate });
      return { stream: new ReadableStream() };
    },
  });
  const ctx = context(1);
  ctx.onActivity = async (event) => {
    if (event.toolName === 'plan.build_schedule' && event.status === 'running')
      throw new Error('Checkpoint rejected');
  };
  try {
    await expect(collect(ctx)).rejects.toMatchObject({
      code: 'AI_COACH_STREAM_IDLE_TIMEOUT',
    });
    expect(ctx.planSuitability?.stagedPhases).toBeUndefined();
    expect(calls).toBe(2);
  } finally {
    if (previousIdle === undefined)
      delete process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS;
    else process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS = previousIdle;
  }
});

it('preserves intensity capabilities for existing-plan skills when switching into and out of plan-builder', async () => {
  let step = 0;
  model = new MockLanguageModelV3({
    doStream: async ({ tools }) => {
      const names = tools?.map((tool) => tool.name);
      step++;
      if (step === 1) {
        expect(names).toContain('workout_intensity_strategy');
        return response('skill_activate', { name: 'plan-builder' });
      }
      if (step === 2) {
        expect(names).not.toContain('workout_intensity_strategy');
        return response('skill_activate', { name: 'plan-followup' });
      }
      expect(names).toContain('workout_intensity_strategy');
      return response();
    },
  });
  const ctx = context();
  delete ctx.planSuitability!.latest;
  ctx.activeSkillName = 'workout-management';
  for await (const _event of streamPlanBuilderCoach({
    ctx,
    tools: [...COACH_TOOL_DEFINITIONS],
    activeSkill: getCoachSkillByName('workout-management'),
    messages: [{ role: 'user', content: 'Review the training request.' }],
    model: 'test-primary',
  })) {
    /* Consume the complete production tool loop. */
  }
  expect(step).toBe(3);
});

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
import {
  validatePlanSession,
  summarizePlanCourse,
} from './plan-course-prescription';
import {
  planWeekCalendar,
  validateWeekSessions,
  type PlanSessionIntent,
} from '../core/plan-week-state';
import { runPlanWeekPlanner } from './plan-week-planner';
import { getCoachSkillByName } from '../core/skill.registry';
import { askUserQuestionTool } from '../core/tools/askUserQuestion.tool';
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
  isPlanScheduleRetryPrompt,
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

function response(toolName?: string, input?: unknown, text = '这份草案按你的可用时间安排了训练。请检查后保存。') {
  const parts: Chunks[] = [
    { type: 'stream-start', warnings: [] },
    ...(toolName
      ? [
          {
            type: 'tool-call' as const,
            toolCallId: `${toolName}-${++callSequence}`,
            toolName,
            // A string is sent as the raw tool-call text, for malformed-JSON cases.
            input: typeof input === 'string' ? input : JSON.stringify(input),
          },
        ]
      : [
          { type: 'text-start' as const, id: 'answer' },
          {
            type: 'text-delta' as const,
            id: 'answer',
            delta: text,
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
    planGenerationFirst: false,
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

async function collect(
  ctx: AiToolContext,
  tools = parentTools,
  options: { thinking?: boolean; model?: string } = { model: 'test-primary' },
) {
  const events: CoachQueryYield[] = [];
  for await (const event of streamPlanBuilderCoach({
    ctx,
    tools,
    activeSkill: getCoachSkillByName('plan-builder'),
    messages: [{ role: 'user', content: 'PRIVATE_CHAT_HISTORY' }],
    ...options,
  }))
    events.push(event);
  return events;
}

beforeEach(() => {
  delete process.env.AI_COACH_MAX_AGENT_STEPS;
  callSequence = 0;
});

function intent(id = 'easy', dayIndex = 1): PlanSessionIntent {
  return {
    id,
    dayIndex,
    sessionIndex: 1,
    sportType: 'RUN',
    structureKind: 'ENDURANCE',
    sessionType: 'EASY_ENDURANCE',
    purpose: 'Build aerobic consistency',
    stimulus: 'Conversational easy work',
    durationMinutes: { min: 25, max: 35 },
    adjustableParts: ['EASY_WORK'],
  };
}
function course(minutes = 30) {
  const {
    weekIndex: _w,
    dayIndex: _d,
    sportType: _s,
    ...input
  } = week(1, minutes).workouts[0];
  return input;
}
type Call = Parameters<MockLanguageModelV3['doStream']>[0];
function taskOf(call: Call) {
  const entry = call.prompt.find((item) => item.role === 'user')!;
  return JSON.parse((entry.content[0] as { text: string }).text);
}
function hasTool(call: Call, name: string) {
  return call.tools?.some((tool) => tool.name === name);
}
function startedWeekIndexes() {
  return model.doStreamCalls
    .filter(
      (call) =>
        hasTool(call, 'submit_plan_week') &&
        !call.prompt.some((message) => message.role === 'tool'),
    )
    .map((call) => taskOf(call).weekIndex);
}
function batch(call: Call, sessions = [intent()], minutes = 30) {
  return response('submit_plan_week', {
    sessions,
    courses: sessions.map((s) => ({ sessionId: s.id, ...course(minutes) })),
    review: 'Purpose, dose, spacing and recovery reviewed.',
  });
}
function scripted(
  options: {
    week?: (
      call: Call,
    ) => ReturnType<typeof response> | Promise<ReturnType<typeof response>>;
  } = {},
) {
  let parent = 0;
  return new MockLanguageModelV3({
    doStream: async (call) => {
      if (hasTool(call, 'submit_plan_week'))
        return options.week?.(call) ?? batch(call);
      if (++parent === 1)
        return response('plan_build_schedule', { assessmentId, startDate });
      if (parent === 2)
        return response('present_coach_plan_draft', {
          assessmentId,
          title: 'Aerobic habit',
        });
      return response();
    },
  });
}
function schedule(ctx: AiToolContext) {
  return createPlanScheduleTool({
    tools: [],
    onUsage: () => undefined,
  }).execute(ctx, { assessmentId, startDate });
}

it('generates 44 weeks in 44 weekly model calls without per-course agent calls', async () => {
  model = new MockLanguageModelV3({
    doStream: async (call) => {
      expect(call.tools?.map((tool) => tool.name)).not.toContain(
        'compile_plan_week',
      );
      expect(call.tools?.map((tool) => tool.name)).not.toContain(
        'submit_plan_session',
      );
      return response('submit_plan_week', {
        sessions: [intent()],
        courses: [{ sessionId: 'easy', ...course() }],
        review: 'Purpose, dose, spacing and recovery are coherent.',
      });
    },
  });
  const ctx = context(44);
  expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
  expect(model.doStreamCalls).toHaveLength(44);
  expect(ctx.planSuitability?.stagedPhases?.completedThroughWeek).toBe(44);
});

it('keeps valid sibling courses and repairs only the invalid prescription within the same weekly task', async () => {
  const ctx = context(1);
  ctx.planSuitability!.latest!.constraints.maxTrainingDaysPerWeek = 2;
  ctx.planSuitability!.latest!.weekTargets![0].trainingDays = {
    min: 2,
    max: 2,
  };
  ctx.planSuitability!.latest!.weekTargets![0].durationMinutes = {
    min: 50,
    max: 70,
  };
  let step = 0;
  model = new MockLanguageModelV3({
    doStream: async (call) => {
      if (++step === 1)
        return response('submit_plan_week', {
          sessions: [intent('a'), intent('b', 4)],
          courses: [
            { sessionId: 'a', ...course() },
            { sessionId: 'b', ...course(40) },
          ],
          review: 'Review',
        });
      const error = call.prompt
        .flatMap((m) => (m.role === 'tool' ? m.content : []))
        .filter((m) => m.type === 'tool-result')
        .map((m) => JSON.parse((m.output as { value: string }).value))
        .at(-1);
      expect(error).toMatchObject({
        code: 'PLAN_WEEK_COURSES_INVALID',
        retainedSessionIds: ['a'],
        failedSessions: [{ sessionId: 'b', code: 'PLAN_SESSION_DURATION' }],
      });
      return response('submit_plan_week', {
        courses: [{ sessionId: 'b', ...course() }],
        review: 'Repaired complete duration, retained a.',
      });
    },
  });
  expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
  expect(step).toBe(2);
  expect(ctx.planSuitability?.stagedPhases?.draft.workouts).toHaveLength(2);
});

it('does not discard accepted weeks by reassessing after a generation conflict in the same turn', async () => {
  const ctx = context(2);
  ctx.planSuitability!.stagedPhases = {
    assessmentId,
    completedThroughWeek: 1,
    completedWindows: 1,
    templates: [],
    draft: {
      title: 'Retain',
      periodWeeks: 2,
      qualityContract: { startDate },
      workouts: week(1).workouts,
    },
  };
  model = new MockLanguageModelV3({
    doStream: async () =>
      response('report_plan_week_conflict', {
        reason: 'The remaining intent conflicts with availability.',
      }),
  });
  expect(await schedule(ctx)).toMatchObject({
    kind: 'plan_schedule_needs_decision',
  });
  expect(
    await planSuitabilityAssessTool.validateInput!(ctx, {
      status: 'NEEDS_INPUT',
      goalSummary: 'Replan',
      constraints: {
        ...ctx.planSuitability!.latest!.constraints,
        intent: 'FITNESS_BUILD',
      },
      evidence: [{ source: 'PLAN_BRIEF', summary: 'Same existing brief' }],
      missingFacts: [{ key: 'availability', reason: 'Recheck' }],
    }),
  ).toMatchObject({ ok: false, code: 'PLAN_GENERATION_REASSESSMENT_BLOCKED' });
  delete ctx.planScheduling!.generationFailedThisTurn; // A restored unresolved conflict still protects the accepted prefix.
  expect(
    await planSuitabilityAssessTool.execute(ctx, {
      status: 'NEEDS_INPUT',
      goalSummary: 'Replan',
      constraints: {
        ...ctx.planSuitability!.latest!.constraints,
        intent: 'FITNESS_BUILD',
      },
      evidence: [{ source: 'PLAN_BRIEF', summary: 'Same brief' }],
      missingFacts: [{ key: 'availability', reason: 'Recheck' }],
    }),
  ).toMatchObject({ code: 'PLAN_GENERATION_REASSESSMENT_BLOCKED' });
  expect(ctx.planSuitability?.stagedPhases?.completedThroughWeek).toBe(1);
});

it('protects threshold work and between-bout recovery across failed whole-week repairs', () => {
  const ctx = context(1);
  const allocation: PlanSessionIntent = {
    ...intent(),
    sessionType: 'THRESHOLD',
    durationMinutes: { min: 35, max: 50 },
    keyWorkMinutes: { min: 20, max: 20 },
    intervals: {
      count: 2,
      workSeconds: { min: 600, max: 600 },
      recoverySeconds: { min: 180, max: 180 },
    },
    adjustableParts: ['WARMUP', 'COOLDOWN'],
  };
  const original = {
    ...course(),
    text: 'warmup 10m\nwork 10m\nrecovery 3m\nwork 10m\ncooldown 5m',
  };
  const failure = {
    code: 'PLAN_SESSION_DURATION',
    message: 'Retry still wrong',
    protectedCandidate: original,
    candidate: { ...original, text: 'work 50m' },
  };
  expect(
    validatePlanSession(
      ctx,
      allocation,
      { ...original, text: original.text.replace('warmup 10m', 'warmup 12m') },
      failure,
    ),
  ).toEqual({ ok: true });
  expect(
    validatePlanSession(
      ctx,
      allocation,
      {
        ...original,
        text: original.text.replace('recovery 3m', 'recovery 1m'),
      },
      failure,
    ),
  ).toMatchObject({ ok: false, code: 'PLAN_SESSION_RECOVERY_DOSE' });
  expect(
    validatePlanSession(
      ctx,
      allocation,
      { ...original, text: original.text.replace('work 10m', 'work 12m') },
      failure,
    ),
  ).toMatchObject({ ok: false, code: 'PLAN_SESSION_KEY_DOSE' });
  expect(
    validatePlanSession(
      ctx,
      allocation,
      {
        ...original,
        text: original.text.replace('work 10m', 'work 10m hr <150bpm'),
      },
      failure,
    ),
  ).toMatchObject({ ok: false, code: 'PLAN_SESSION_PROTECTED_PART' });
});

it('keeps strength exercises, sets, loads and rests fixed during a week repair', () => {
  const ctx = context(1);
  const allocation: PlanSessionIntent = {
    ...intent(),
    structureKind: 'STRENGTH',
    sportType: 'UNKNOWN',
    sessionType: 'STRENGTH',
    adjustableParts: ['NONE'],
  };
  const original = {
    ...course(),
    structureKind: 'STRENGTH' as const,
    text: 'duration 30m\nsession rpe 4\nexercise "Bodyweight Squat" {\n  work 3x8 bodyweight rpe 5 rest 1m\n}',
  };
  expect(validatePlanSession(ctx, allocation, original)).toEqual({ ok: true });
  expect(
    validatePlanSession(
      ctx,
      allocation,
      { ...original, text: original.text.replace('3x8', '4x8') },
      {
        code: 'WEEK_REVIEW_REQUIRED',
        message: 'Review',
        protectedCandidate: original,
      },
    ),
  ).toMatchObject({ code: 'PLAN_SESSION_PROTECTED_PART' });
});

function swimWithAuxiliaryDrills() {
  const allocation: PlanSessionIntent = {
    ...intent('swim-main', 2),
    sportType: 'SWIM',
    sessionType: 'TECHNIQUE',
    purpose:
      'Maintain technique while completing 1500 meters of main swimming.',
    stimulus:
      '200m warm-up + 600m auxiliary technical drills + 2x750m main swimming + 100m cool-down.',
    durationMinutes: { min: 90, max: 100 },
    keyWorkMeters: { min: 1500, max: 1500 },
    adjustableParts: ['WARMUP', 'COOLDOWN'],
  };
  const failed = {
    ...course(),
    text: 'warmup 200meters\nrepeat 12 {\n  work 50meters\n  recovery 20s\n}\nwork 750meters\nrecovery 2m\nwork 750meters\ncooldown 100meters',
    notes:
      'Swim 2400m total: 600m auxiliary drills and 1500m main work, with warm-up and cool-down.',
  };
  const corrected = {
    ...failed,
    text: failed.text.replace('work 50meters', 'other 50meters'),
  };
  return { allocation, failed, corrected };
}

it('accounts for 600m auxiliary drills separately from 1500m protected swimming without losing total distance', () => {
  const ctx = context(1);
  const { allocation, corrected } = swimWithAuxiliaryDrills();
  expect(validatePlanSession(ctx, allocation, corrected)).toEqual({ ok: true });
  expect(
    summarizePlanCourse(ctx, {
      ...corrected,
      weekIndex: 1,
      dayIndex: 2,
      sportType: 'SWIM',
    }),
  ).toMatchObject({
    mainWorkMeters: 1500,
    auxiliaryWorkMeters: 600,
    knownDistanceMeters: 2400,
  });
  expect(
    validatePlanSession(ctx, allocation, {
      ...corrected,
      text: corrected.text.replaceAll('work 750meters', 'work 800meters'),
    }),
  ).toMatchObject({ code: 'PLAN_SESSION_KEY_DOSE' });
});

it('counts timed auxiliary work toward complete duration while protecting threshold dose and the day budget', () => {
  const ctx = context(1);
  ctx.planScheduling!.binding = { assessmentId, startDate };
  const allocation: PlanSessionIntent = {
    ...intent(),
    sessionType: 'THRESHOLD',
    durationMinutes: { min: 50, max: 50 },
    keyWorkMinutes: { min: 20, max: 20 },
  };
  const prescription = {
    ...course(),
    text: 'warmup 12m\nother 10m\nwork 10m\nrecovery 3m\nwork 10m\ncooldown 5m',
  };
  expect(validatePlanSession(ctx, allocation, prescription)).toEqual({
    ok: true,
  });
  expect(
    summarizePlanCourse(ctx, {
      ...prescription,
      weekIndex: 1,
      dayIndex: 1,
      sportType: 'RUN',
    }),
  ).toMatchObject({
    durationMinutes: 50,
    mainWorkMinutes: 20,
    auxiliaryWorkMinutes: 10,
  });
  expect(
    validatePlanSession(
      ctx,
      { ...allocation, durationMinutes: { min: 40, max: 45 } },
      prescription,
    ),
  ).toMatchObject({ code: 'PLAN_SESSION_DURATION' });
  expect(validateWeekSessions(ctx, 1, [allocation])).toContain(
    '45-minute budget',
  );
  expect(
    validatePlanSession(ctx, allocation, {
      ...prescription,
      text: prescription.text.replace('work 10m', 'other 10m'),
    }),
  ).toMatchObject({ code: 'PLAN_SESSION_KEY_DOSE' });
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
  delete ctx.planScheduling!.generationFailedThisTurn; // A new athlete turn may change direction.
  delete ctx.planScheduling!.failure;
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

it('isolates the Coach from DSL, delivers one card and accounts for every weekly model call', async () => {
  model = scripted();
  const ctx = context(3);
  const events = await collect(ctx, [...COACH_TOOL_DEFINITIONS]);
  expect(events.at(-1)).toMatchObject({ is_error: false });
  expect(events.filter((e) => e.type === 'model_usage')).toHaveLength(
    model.doStreamCalls.length,
  );
  expect(
    model.doStreamCalls.filter((c) => hasTool(c, 'submit_plan_week')),
  ).toHaveLength(3);
  for (const c of model.doStreamCalls.filter(
    (c) => !hasTool(c, 'submit_plan_week'),
  )) {
    expect(JSON.stringify(c.tools)).not.toContain('sessionTemplates');
    expect(JSON.stringify(c.prompt)).not.toContain('work 30m');
  }
  expect(
    JSON.stringify(
      model.doStreamCalls.filter((c) => hasTool(c, 'submit_plan_week'))[0]
        .prompt,
    ),
  ).not.toContain('PRIVATE_CHAT_HISTORY');
});

it('persists failed candidates and valid siblings, then restores only the missing course with the original calendar', async () => {
  const ctx = context(2);
  ctx.planSuitability!.latest!.constraints.maxTrainingDaysPerWeek = 2;
  ctx.planSuitability!.latest!.weekTargets!.forEach((t) => {
    t.trainingDays = { min: 2, max: 2 };
    t.durationMinutes = { min: 50, max: 70 };
  });
  let failing = true;
  model = scripted({
    week: (call) => {
      const task = taskOf(call);
      if (task.weekTarget.weekIndex === 2) {
        if (!failing) {
          expect(task.previousAttempt.sessionFailures.b.candidate.text).toBe(
            'work 40m',
          );
          return response('submit_plan_week', {
            courses: [{ sessionId: 'b', ...course() }],
            review: 'Repair b only',
          });
        }
        return response('submit_plan_week', {
          sessions: [intent('a'), intent('b', 4)],
          courses: [
            { sessionId: 'a', ...course() },
            { sessionId: 'b', ...course(40) },
          ],
          review: 'Review',
        });
      }
      return batch(call, [intent('a'), intent('b', 4)]);
    },
  });
  let saved: PlanScheduleCheckpoint | undefined;
  ctx.planScheduling!.save = async (value) => {
    saved = structuredClone(value);
  };
  expect(await schedule(ctx)).toMatchObject({
    code: 'PLAN_WEEK_GENERATION_FAILED',
    weekIndex: 2,
    next: expect.stringContaining('only this assessmentId'),
  });
  const stored = readPlanScheduleCheckpoint(JSON.parse(JSON.stringify(saved)))!;
  expect(stored.accepted?.completedThroughWeek).toBe(1);
  expect(Object.keys(stored.pendingWeek!.courses)).toEqual(['a']);
  const resumed = context(2);
  resumed.planSuitability = {
    latest: stored.assessment,
    stagedPhases: stored.accepted,
  };
  resumed.planScheduling = {
    binding: stored.binding,
    originalStartDate: stored.binding.startDate,
    pendingWeek: stored.pendingWeek,
    evidenceRevision: stored.evidenceRevision,
  };
  failing = false;
  const before = model.doStreamCalls.length;
  const tool = createPlanScheduleTool({ tools: [], onUsage: () => undefined });
  expect(
    await validateAiToolInput(tool, resumed, {
      assessmentId,
      startDate: '2026-12-07',
    }),
  ).toMatchObject({ ok: false, code: 'PLAN_PHASE_DATE_INVALID' });
  expect(await tool.execute(resumed, { assessmentId })).toMatchObject({
    kind: 'plan_schedule_ready',
    startDate,
  });
  expect(model.doStreamCalls.slice(before)).toHaveLength(1);
  expect(resumed.planSuitability?.stagedPhases?.draft.workouts).toHaveLength(4);
});

it('accepts a reviewed GUIDANCE variance without changing a valid course', async () => {
  const ctx = context(1);
  delete ctx.planSuitability!.latest!.constraints.maxDailyMinutes;
  Object.assign(ctx.planSuitability!.latest!.weekTargets![0], {
    durationMinutes: { min: 320, max: 350 },
    durationPolicy: 'GUIDANCE',
  });
  const allocation = { ...intent(), durationMinutes: { min: 315, max: 319 } };
  let calls = 0;
  model = scripted({
    week: () =>
      ++calls === 1
        ? response('submit_plan_week', {
            sessions: [allocation],
            courses: [{ sessionId: 'easy', ...course(318) }],
            review: 'Purpose met',
          })
        : response('submit_plan_week', {
            courses: [],
            review: 'Keep actual course',
            durationReview: '318 minutes meets the purpose; preserve the dose.',
          }),
  });
  expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
  expect(calls).toBe(2);
  expect(ctx.planSuitability?.stagedPhases?.draft.workouts[0].text).toBe(
    'work 318m',
  );
});

it.each([undefined, 'REQUIRED'] as const)(
  'retains legacy and REQUIRED weekly volume checks (%s)',
  async (policy) => {
    const ctx = context(1);
    delete ctx.planSuitability!.latest!.constraints.maxDailyMinutes;
    Object.assign(ctx.planSuitability!.latest!.weekTargets![0], {
      durationMinutes: { min: 320, max: 350 },
      durationPolicy: policy,
    });
    const allocation = { ...intent(), durationMinutes: { min: 315, max: 325 } };
    model = scripted({
      week: () =>
        response('submit_plan_week', {
          sessions: [allocation],
          courses: [{ sessionId: 'easy', ...course(318) }],
          review: 'Review',
        }),
    });
    expect(await schedule(ctx)).toMatchObject({
      code: 'PLAN_WEEK_GENERATION_FAILED',
    });
    expect(ctx.planSuitability?.stagedPhases).toBeUndefined();
  },
);

it('repairs a recovery course against the actual preceding accepted week', async () => {
  const ctx = context(2);
  ctx.planSuitability!.latest!.weekTargets![1] = {
    ...ctx.planSuitability!.latest!.weekTargets![1],
    phase: 'RECOVERY',
    durationMinutes: { min: 20, max: 35 },
  };
  let second = 0;
  model = scripted({
    week: (call) => {
      if (taskOf(call).weekTarget.weekIndex === 2) {
        if (++second === 1) {
          const i = { ...intent(), durationMinutes: { min: 20, max: 35 } };
          return batch(call, [i]);
        }
        if (second === 2)
          return response('submit_plan_week', {
            courses: [],
            repairSessionIds: ['absent'],
            review: 'Invalid repair id',
          });
        return response('submit_plan_week', {
          courses: [{ sessionId: 'easy', ...course(20) }],
          repairSessionIds: ['easy'],
          review: 'Reduced recovery volume without changing its purpose.',
        });
      }
      return batch(call);
    },
  });
  expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
  expect(second).toBe(3);
});

it('reuses intensity evidence across weeks without extra model turns', async () => {
  const read = jest.fn(async () => ({
    kind: 'intensity_strategy',
    available: false,
  }));
  const evidence = buildAiTool({
    name: 'workout.intensity_strategy',
    kind: 'read',
    isReadOnly: true,
    description: 'Read evidence',
    parameters: { type: 'object' },
    execute: read,
  });
  const ctx = context(3);
  model = scripted();
  const usages: CoachQueryYield[] = [];
  const tool = createPlanScheduleTool({
    tools: [evidence],
    onUsage: (e) => usages.push(e),
  });
  expect(await tool.execute(ctx, { assessmentId, startDate })).toMatchObject({
    kind: 'plan_schedule_ready',
  });
  expect(read).toHaveBeenCalledTimes(1);
  expect(model.doStreamCalls).toHaveLength(3);
  expect(usages).toHaveLength(3);
  for (const call of model.doStreamCalls)
    expect(taskOf(call).intensityEvidence).toHaveLength(1);
  expect(
    model.doStreamCalls.map((call) => [
      taskOf(call).weekIndex,
      taskOf(call).periodWeeks,
    ]),
  ).toEqual([
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
});

it('rejects stale and cancelled results and discards changed-evidence courses', async () => {
  const stale = context(1);
  model = scripted({
    week: (call) => {
      stale.planSuitability!.latest!.assessmentId = 'new';
      return batch(call);
    },
  });
  expect(await schedule(stale)).toMatchObject({
    code: 'PLAN_ASSESSMENT_CHANGED',
  });
  const cancelled = context(1);
  const controller = new AbortController();
  cancelled.signal = controller.signal;
  model = scripted({
    week: (call) => {
      controller.abort();
      return batch(call);
    },
  });
  await expect(schedule(cancelled)).rejects.toThrow();
  const changed = context(1);
  changed.planScheduling!.readEvidence = async () => ({
    revision: 'new',
    facts: { changed: true },
  });
  model = scripted();
  expect(await schedule(changed)).toMatchObject({
    kind: 'plan_schedule_needs_decision',
  });
  expect(changed.planSuitability?.stagedPhases).toBeUndefined();
});

it('resumes a legacy swimming outline using batch repair with all auxiliary distance retained', async () => {
  const ctx = context(2);
  const { allocation, failed, corrected } = swimWithAuxiliaryDrills();
  ctx.planSuitability!.latest!.constraints.requiredSports = ['SWIM'];
  delete ctx.planSuitability!.latest!.constraints.maxDailyMinutes;
  ctx.planSuitability!.latest!.weekTargets![1].durationPolicy = 'GUIDANCE';
  ctx.planSuitability!.stagedPhases = {
    assessmentId,
    completedThroughWeek: 1,
    completedWindows: 1,
    templates: [],
    draft: {
      title: 'Existing',
      periodWeeks: 2,
      qualityContract: { startDate },
      workouts: [{ ...week(1).workouts[0], sportType: 'SWIM' }],
    },
  };
  ctx.planScheduling!.binding = { assessmentId, startDate };
  ctx.planScheduling!.pendingWeek = {
    assessmentId,
    weekIndex: 2,
    allocated: true,
    sessions: [allocation],
    courses: {},
    sessionFailures: {
      [allocation.id]: {
        code: 'PLAN_SESSION_KEY_DOSE',
        message: '2100 vs 1500',
        candidate: failed,
      },
    },
  };
  model = scripted({
    week: (call) => {
      expect(taskOf(call)).toMatchObject({
        binding: { startDate },
        previousAttempt: { weekIndex: 2 },
      });
      return response('submit_plan_week', {
        courses: [{ sessionId: allocation.id, ...corrected }],
        review: 'Keep technical and primary purpose',
        durationReview: 'Distance duration unverified.',
      });
    },
  });
  expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
  expect(model.doStreamCalls).toHaveLength(1);
  const actual = summarizePlanCourse(
    ctx,
    ctx.planSuitability!.stagedPhases!.draft.workouts[1],
  );
  expect(actual).toMatchObject({
    mainWorkMeters: 1500,
    auxiliaryWorkMeters: 600,
    knownDistanceMeters: 2400,
  });
});

it('retains valid first-week courses when a sibling omits its notes', async () => {
  const ctx = context(1);
  ctx.planSuitability!.latest!.constraints.maxTrainingDaysPerWeek = 2;
  ctx.planSuitability!.latest!.weekTargets![0].trainingDays = {
    min: 2,
    max: 2,
  };
  ctx.planSuitability!.latest!.weekTargets![0].durationMinutes = {
    min: 50,
    max: 70,
  };
  let calls = 0;
  model = scripted({
    week: (call) => {
      if (++calls === 1) {
        const { notes: _notes, ...bad } = course();
        return response('submit_plan_week', {
          sessions: [intent('a'), intent('b', 4)],
          courses: [
            { sessionId: 'a', ...course() },
            { sessionId: 'b', ...bad },
          ],
          review: 'Review',
        });
      }
      const error = call.prompt
        .flatMap((m) => (m.role === 'tool' ? m.content : []))
        .filter((m) => m.type === 'tool-result')
        .map((m) => JSON.parse((m.output as { value: string }).value))
        .at(-1);
      expect(error).toMatchObject({
        retainedSessionIds: ['a'],
        failedSessions: [{ sessionId: 'b', code: 'PLAN_COURSE_INPUT_INVALID' }],
      });
      return response('submit_plan_week', {
        courses: [{ sessionId: 'b', ...course() }],
        review: 'Repair b only',
      });
    },
  });
  expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
  expect(calls).toBe(2);
});

it('protects first-week partial progress from automatic reassessment', async () => {
  const ctx = context(1);
  ctx.planSuitability!.latest!.constraints.maxTrainingDaysPerWeek = 2;
  ctx.planSuitability!.latest!.weekTargets![0].trainingDays = {
    min: 2,
    max: 2,
  };
  ctx.planSuitability!.latest!.weekTargets![0].durationMinutes = {
    min: 50,
    max: 70,
  };
  model = scripted({
    week: () =>
      response('submit_plan_week', {
        sessions: [intent('a'), intent('b', 4)],
        courses: [
          { sessionId: 'a', ...course() },
          { sessionId: 'b', ...course(40) },
        ],
        review: 'Review',
      }),
  });
  expect(await schedule(ctx)).toMatchObject({
    code: 'PLAN_WEEK_GENERATION_FAILED',
  });
  expect(ctx.planSuitability?.stagedPhases).toBeUndefined();
  expect(Object.keys(ctx.planScheduling!.pendingWeek!.courses)).toEqual(['a']);
  const input = {
    status: 'NEEDS_INPUT' as const,
    goalSummary: 'Replan',
    constraints: {
      ...ctx.planSuitability!.latest!.constraints,
      intent: 'FITNESS_BUILD' as const,
      requiredSports: ['RUN' as const],
    },
    evidence: [{ source: 'PLAN_BRIEF' as const, summary: 'Same brief' }],
    missingFacts: [{ key: 'availability', reason: 'Recheck' }],
  };
  expect(
    await planSuitabilityAssessTool.validateInput!(ctx, input),
  ).toMatchObject({ code: 'PLAN_GENERATION_REASSESSMENT_BLOCKED' });
  expect(await planSuitabilityAssessTool.execute(ctx, input)).toMatchObject({
    code: 'PLAN_GENERATION_REASSESSMENT_BLOCKED',
  });
  expect(Object.keys(ctx.planScheduling!.pendingWeek!.courses)).toEqual(['a']);
});

it('permits whole-week repairs only for sessions covered by the reported target', async () => {
  const ctx = context(1);
  ctx.planSuitability!.latest!.constraints.maxTrainingDaysPerWeek = 2;
  ctx.planSuitability!.latest!.weekTargets![0].trainingDays = {
    min: 2,
    max: 2,
  };
  ctx.planSuitability!.latest!.weekTargets![0].durationMinutes = {
    min: 50,
    max: 70,
  };
  ctx.planScheduling!.binding = { assessmentId, startDate };
  ctx.planScheduling!.pendingWeek = {
    assessmentId,
    weekIndex: 1,
    allocated: true,
    sessions: [intent('a'), intent('b', 4)],
    courses: {
      a: { ...week(1).workouts[0], sessionIndex: 1 },
      b: { ...week(1).workouts[0], dayIndex: 4, sessionIndex: 1 },
    },
    sessionFailures: {},
    failure: {
      code: 'INVALID_INPUT',
      message: 'Review the name of a',
      feedback: [
        {
          code: 'WORKOUT_NAME_MISMATCH',
          target: { scope: 'DAY', weekIndex: 1, dayIndex: 1, sessionIndex: 1 },
          message: 'Review a',
        },
      ],
    },
  };
  let calls = 0;
  model = scripted({
    week: () =>
      ++calls === 1
        ? response('submit_plan_week', {
            courses: [{ sessionId: 'b', ...course(32) }],
            repairSessionIds: ['b'],
            review: 'Wrong target',
          })
        : response('submit_plan_week', {
            courses: [{ sessionId: 'a', ...course(), name: 'Reviewed a' }],
            repairSessionIds: ['a'],
            review: 'Repair affected course only',
          }),
  });
  expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
  expect(calls).toBe(2);
  expect(
    ctx.planSuitability?.stagedPhases?.draft.workouts.find(
      (w) => w.dayIndex === 4,
    )?.text,
  ).toBe('work 30m');
});


it.each([
  [false, 'explanation'],
  [true, 'explanation'],
  [false, 'empty'],
  [false, 'schedule'],
] as const)(
  'stops repeated weekly failures with a visible result at the parent step limit (thinking=%s, reply=%s)',
  async (thinking, reply) => {
    process.env.AI_COACH_MAX_AGENT_STEPS = reply === 'schedule' ? '8' : '2';
    const ctx = context(2);
    ctx.planGenerationFirst = true;
    const explanation =
      '第1周的课程已保留。第2周有一节课程还未能完成校验，本次先停在这里，之后可以继续生成。';
    const parentCalls: Call[] = [];
    model = new MockLanguageModelV3({
      doStream: async (call) => {
        if (hasTool(call, 'submit_plan_week')) {
          if (taskOf(call).weekIndex === 1) return batch(call);
          return response('submit_plan_week', {
            sessions: [intent()],
            courses: [
              { sessionId: 'easy', ...course(), text: 'not a workout' },
            ],
            review: 'The course still needs repair.',
          });
        }
        parentCalls.push(call);
        if (parentCalls.length <= 2)
          return response('plan_build_schedule', {
            assessmentId,
            ...(parentCalls.length === 1 ? { startDate } : {}),
          });
        return reply === 'schedule'
          ? response('plan_build_schedule', { assessmentId })
          : response(
              undefined,
              undefined,
              reply === 'empty' ? '' : explanation,
            );
      },
    });
    const events = await collect(ctx, parentTools, {
      thinking,
      model: 'test-primary',
    });
    expect(parentCalls).toHaveLength(3);
    expect(parentCalls[2].tools ?? []).toEqual([]);
    expect(parentCalls[2].toolChoice).toEqual({ type: 'none' });
    expect(events.at(-1)).toMatchObject(
      reply === 'explanation'
        ? { type: 'result', is_error: false, result: explanation }
        : {
            type: 'result',
            is_error: true,
            error_code: 'invalid_ui_surface_payload',
          },
    );
    expect(startedWeekIndexes()).toEqual([1, 2, 2]);
    expect(ctx.planSuitability?.stagedPhases?.completedThroughWeek).toBe(1);
    expect(ctx.planScheduling?.binding?.startDate).toBe(startDate);
    expect(ctx.planScheduling?.pendingWeek?.sessionFailures.easy).toBeDefined();
  },
);

it('keeps generation stopped when several scheduling calls were queued in one step', async () => {
  process.env.AI_COACH_MAX_AGENT_STEPS = '2';
  const ctx = context(1);
  let parentCalls = 0;
  model = new MockLanguageModelV3({
    doStream: async (call) => {
      if (hasTool(call, 'submit_plan_week'))
        return response('submit_plan_week', {
          sessions: [intent()],
          courses: [{ sessionId: 'easy', ...course(), text: 'not a workout' }],
          review: 'The course still needs repair.',
        });
      if (++parentCalls === 1)
        return {
          stream: convertArrayToReadableStream([
            { type: 'stream-start', warnings: [] },
            ...[1, 2, 3].map((index) => ({
              type: 'tool-call' as const,
              toolCallId: `queued-schedule-${index}`,
              toolName: 'plan_build_schedule',
              input: JSON.stringify({ assessmentId, startDate }),
            })),
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
              usage,
            },
          ] as Chunks[]),
        };
      return response(
        undefined,
        undefined,
        '这周的课程暂时未能完成，已保留当前进度，之后可以继续生成。',
      );
    },
  });
  const events = await collect(ctx);
  expect(events.at(-1)).toMatchObject({ type: 'result', is_error: false });
  expect(startedWeekIndexes()).toEqual([1, 1]);
  expect(parentCalls).toBe(2);
  expect(ctx.planScheduling?.pendingWeek?.sessionFailures.easy).toBeDefined();
});

it('keeps a fallback model on the failure explanation instead of generating the week again', async () => {
  process.env.AI_COACH_MAX_AGENT_STEPS = '2';
  const previousFallback = process.env.OPENROUTER_DEFAULT_FALLBACK_MODELS;
  process.env.OPENROUTER_DEFAULT_FALLBACK_MODELS = 'test-fallback';
  const ctx = context(2);
  const parentCalls: Call[] = [];
  const explanation =
    '第1周的课程已保留，第2周暂时未能完成，之后可以继续生成。';
  let explanationFailed = false;
  model = new MockLanguageModelV3({
    doStream: async (call) => {
      if (hasTool(call, 'submit_plan_week')) {
        if (taskOf(call).weekIndex === 1) return batch(call);
        return response('submit_plan_week', {
          sessions: [intent()],
          courses: [{ sessionId: 'easy', ...course(), text: 'not a workout' }],
          review: 'The course still needs repair.',
        });
      }
      parentCalls.push(call);
      if (parentCalls.length <= 2)
        return response('plan_build_schedule', {
          assessmentId,
          ...(parentCalls.length === 1 ? { startDate } : {}),
        });
      if (!explanationFailed) {
        explanationFailed = true;
        throw Object.assign(new Error('Service unavailable'), {
          statusCode: 503,
        });
      }
      return response(undefined, undefined, explanation);
    },
  });
  try {
    const events = await collect(ctx, parentTools, {});
    expect(events.at(-1)).toMatchObject({
      type: 'result',
      is_error: false,
      result: explanation,
    });
    expect(parentCalls).toHaveLength(4);
    expect(parentCalls.slice(2).map((call) => call.tools ?? [])).toEqual([
      [],
      [],
    ]);
    expect(
      parentCalls[3].prompt.find((message) => message.role === 'system'),
    ).toMatchObject({
      content: expect.stringContaining('Repair only these courses: easy.'),
    });
    expect(startedWeekIndexes()).toEqual([1, 2, 2]);
    expect(ctx.planSuitability?.stagedPhases?.completedThroughWeek).toBe(1);
  } finally {
    if (previousFallback === undefined)
      delete process.env.OPENROUTER_DEFAULT_FALLBACK_MODELS;
    else process.env.OPENROUTER_DEFAULT_FALLBACK_MODELS = previousFallback;
  }
});

it('delivers a real question after a weekly conflict at the parent step limit', async () => {
  process.env.AI_COACH_MAX_AGENT_STEPS = '1';
  const ctx = context(1);
  let parentCalls = 0;
  model = new MockLanguageModelV3({
    doStream: async (call) => {
      if (hasTool(call, 'submit_plan_week')) return response('report_plan_week_conflict', {
        reason: 'The athlete availability does not fit the remaining week.',
      });
      parentCalls++;
      if (parentCalls === 1) return response('plan_build_schedule', { assessmentId, startDate });
      return response('ask_user_question', { questions: [{
        id: 'week-availability', header: '本周安排', question: '这周的可训练时间需要调整，你倾向哪种安排？',
        options: [
          { value: 'reduce', label: '减少训练量', description: '保留当前可用时间。' },
          { value: 'change', label: '调整可用时间', description: '补充新的训练时间。' },
        ],
      }] });
    },
  });
  const events = await collect(ctx, [...parentTools, askUserQuestionTool]);
  const questions = events.filter(e => e.type === 'assistant' && e.message.content.some(b => b.type === 'tool_use' && b.name === 'AskUserQuestion'));
  expect(questions).toHaveLength(1);
  expect(parentCalls).toBe(2);
});


it('fails visibly with retained progress if a conflict reply delivers no question', async () => {
  process.env.AI_COACH_MAX_AGENT_STEPS = '1';
  const ctx = context(1);
  let parentCalls = 0;
  model = new MockLanguageModelV3({
    doStream: async (call) => {
      if (hasTool(call, 'submit_plan_week')) return response('report_plan_week_conflict', {
        reason: 'The prescription contradicts its allocated dose.',
      });
      parentCalls++;
      if (parentCalls === 1) return response('plan_build_schedule', { assessmentId, startDate });
      expect(call.tools?.map(t => t.name)).toEqual(['ask_user_question']);
      return response(undefined, undefined, '');
    },
  });
  const events = await collect(ctx, [...parentTools, askUserQuestionTool]);
  expect(parentCalls).toBe(2);
  expect(events.at(-1)).toMatchObject({ type: 'result', is_error: true, error_code: 'business', result: 'common.coachRuntime.planScheduleConflictFallback' });
  expect(ctx.planScheduling?.failure).toMatchObject({ status: 'NEEDS_DECISION', weekIndex: 1 });
  expect(ctx.planScheduling?.binding?.startDate).toBe(startDate);
});


it('cannot execute a hidden scheduling tool during the conflict reply', async () => {
  process.env.AI_COACH_MAX_AGENT_STEPS = '1';
  const ctx = context(1);
  let weeklyCalls = 0;
  model = new MockLanguageModelV3({
    doStream: async (call) => {
      if (hasTool(call, 'submit_plan_week')) {
        weeklyCalls++;
        return response('report_plan_week_conflict', { reason: 'The course requires repair.' });
      }
      return response('plan_build_schedule', { assessmentId, startDate });
    },
  });
  const events = await collect(ctx, [...parentTools, askUserQuestionTool]);
  expect(weeklyCalls).toBe(1);
  expect(events.at(-1)).toMatchObject({ type: 'result', is_error: true, error_code: 'business' });
  expect(ctx.planScheduling?.failure?.status).toBe('NEEDS_DECISION');
});


it('keeps authoritative evidence changes on the reassessment path', async () => {
  process.env.AI_COACH_MAX_AGENT_STEPS = '2';
  const ctx = context(1);
  ctx.planScheduling!.readEvidence = async () => ({ revision: 'new-evidence', facts: { changed: true } });
  const parentToolSets: string[][] = [];
  model = new MockLanguageModelV3({
    doStream: async (call) => {
      if (hasTool(call, 'submit_plan_week')) return batch(call);
      parentToolSets.push(call.tools?.map(t => t.name) ?? []);
      if (parentToolSets.length === 1) return response('plan_build_schedule', { assessmentId, startDate });
      return response(undefined, undefined, '');
    },
  });
  const events = await collect(ctx, [...parentTools, askUserQuestionTool]);
  expect(parentToolSets[1]).toEqual(['plan_suitability_assess']);
  expect(ctx.planScheduling?.needsReassessment).toBe(true);
  expect(ctx.planSuitability?.stagedPhases).toBeUndefined();
  expect(events.at(-1)).not.toMatchObject({ error_code: 'business', result: 'common.coachRuntime.planScheduleConflictFallback' });
});


it('repairs a failed course intent without changing its accepted sibling or the weekly direction', async () => {
  const ctx = context(1);
  ctx.planSuitability!.latest!.constraints.maxTrainingDaysPerWeek=2;
  ctx.planSuitability!.latest!.weekTargets![0].trainingDays={min:2,max:2};
  ctx.planSuitability!.latest!.weekTargets![0].durationMinutes={min:50,max:70};
  const a=intent('a'), b={...intent('b',4),keyWorkMinutes:{min:30,max:30}};
  const bad={...course(),text:'warmup 5m\nwork 20m\ncooldown 5m'};
  let count=0;
  model=new MockLanguageModelV3({doStream:async(call)=>{
    if (++count===1) return response('submit_plan_week',{sessions:[a,b],courses:[{sessionId:'a',...course()},{sessionId:'b',...bad}],review:'Initial batch'});
    return response('submit_plan_week',{sessions:[a,{...b,keyWorkMinutes:{min:20,max:20}}],courses:[{sessionId:'b',...bad}],repairSessionIds:['b'],review:'Correct the unaccepted intent; preserve course a and weekly purpose.'});
  }});
  expect(await schedule(ctx)).toMatchObject({kind:'plan_schedule_ready'});
  expect(ctx.planSuitability?.stagedPhases?.draft.workouts).toHaveLength(2);
  expect(ctx.planSuitability?.stagedPhases?.draft.workouts[0].text).toBe('work 30m');
});


it('publishes only accepted weeks as generation advances and retains them after a later failure', async () => {
  const ctx=context(3);
  const snapshots: unknown[]=[];
  ctx.onPlanGeneration=async value=>{snapshots.push(value);};
  model=scripted({week:call=>taskOf(call).weekTarget.weekIndex===3
    ? response('report_plan_week_conflict',{reason:'The final week needs repair.'}) : batch(call)});
  expect(await schedule(ctx)).toMatchObject({kind:'plan_schedule_needs_decision'});
  expect(snapshots.map((s:any)=>s.completedThroughWeek)).toEqual([0,1,2]);
  expect((snapshots.at(-1) as any).draft.workouts.map((w:any)=>w.weekIndex)).toEqual([1,2]);
  expect(JSON.stringify(snapshots)).not.toContain('executionNotes');
  expect(ctx.planSuitability?.stagedPhases?.completedThroughWeek).toBe(2);
});


it('publishes the accepted first week while the second weekly model call is still blocked', async () => {
  let enterSecond!: () => void;
  let resumeSecond!: () => void;
  const secondEntered = new Promise<void>(resolve => { enterSecond = resolve; });
  const secondReleased = new Promise<void>(resolve => { resumeSecond = resolve; });
  const ctx = context(2);
  const snapshots: import('@shared/coach-plan-generation').CoachPlanGeneration[] = [];
  ctx.onPlanGeneration = async generation => { snapshots.push(generation); };
  model = new MockLanguageModelV3({ doStream: async call => {
    if (taskOf(call).weekTarget.weekIndex === 2) { enterSecond(); await secondReleased; }
    return batch(call);
  }});
  let complete = false;
  const planning = schedule(ctx).then(result => { complete = true; return result; });
  try {
    await secondEntered;
    expect(complete).toBe(false);
    expect(snapshots.map(snapshot => snapshot.completedThroughWeek)).toEqual([0, 1]);
    expect(snapshots.at(-1)?.draft.workouts.map(workout => workout.weekIndex)).toEqual([1]);
  } finally { resumeSecond(); }
  expect(await planning).toMatchObject({kind:'plan_schedule_ready'});
});


it('accepts mixed timed technique bouts and distance swimming without making either dose impossible', () => {
  const ctx = context(1);
  const allocation: PlanSessionIntent = {
    ...intent('swim'), sportType: 'SWIM', sessionType: 'TECHNIQUE',
    purpose: 'Timed technique practice followed by easy swimming.',
    stimulus: 'Ten 2-minute technique bouts with 1-minute recovery, then 200m easy swimming.',
    durationMinutes: { min: 45, max: 50 },
    keyWorkMinutes: { min: 20, max: 20 }, keyWorkMeters: { min: 200, max: 200 },
    intervals: { count: 10, workSeconds: { min: 120, max: 120 }, recoverySeconds: { min: 60, max: 60 } },
  };
  const prescription = {
    ...course(), text: 'warmup 5m\nrepeat 10 {\n work 2m\n recovery 1m\n}\nrepeat 4 {\n work 50meters\n recovery 1m\n}\ncooldown 5m',
    notes: 'Practice technique for 20 minutes with all recoveries, then swim four easy 50m lengths. Warm up and cool down for five minutes each.',
  };
  expect(validatePlanSession(ctx, allocation, prescription)).toEqual({ ok: true });
});


it('merges partial failed-session intent repairs without losing the accepted days', async () => {
  const ctx = context(1);
  ctx.planSuitability!.latest!.constraints.maxTrainingDaysPerWeek = 2;
  ctx.planSuitability!.latest!.weekTargets![0].trainingDays = { min: 2, max: 2 };
  ctx.planSuitability!.latest!.weekTargets![0].durationMinutes = { min: 50, max: 70 };
  const a = intent('a'), b = { ...intent('b', 4), keyWorkMinutes: { min: 30, max: 30 } };
  const bad = { ...course(), text: 'warmup 5m\nwork 20m\ncooldown 5m' };
  let count = 0;
  model = new MockLanguageModelV3({ doStream: async () => {
    if (++count === 1) return response('submit_plan_week', {
      sessions: [a, b], courses: [{ sessionId: 'a', ...course() }, { sessionId: 'b', ...bad }], review: 'Initial batch',
    });
    return response('submit_plan_week', {
      sessions: [{ ...b, keyWorkMinutes: { min: 20, max: 20 } }],
      courses: [{ sessionId: 'b', ...bad }], repairSessionIds: ['b'], review: 'Repair the failed course only.',
    });
  }});
  expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
  expect(ctx.planSuitability?.stagedPhases?.draft.workouts.map(w => w.dayIndex)).toEqual([1, 4]);
  expect(count).toBe(2);
});

it('does not reset accepted weeks when a resumed attempt redundantly reassesses', async () => {
  const ctx = context(3);
  ctx.planScheduling!.binding = { assessmentId, startDate };
  (ctx.planScheduling as unknown as { resuming: boolean }).resuming = true;
  ctx.planSuitability!.stagedPhases = {
    assessmentId, completedThroughWeek: 2, completedWindows: 2, templates: [],
    draft: { title: 'Original plan', periodWeeks: 3, qualityContract: { startDate }, workouts: [...week(1).workouts, ...week(2).workouts] },
  } as never;
  const original = structuredClone(ctx.planSuitability!.stagedPhases);
  expect(await planSuitabilityAssessTool.execute(ctx, {
    status: 'NEEDS_INPUT', goalSummary: 'Same goal', constraints: ctx.planSuitability!.latest!.constraints,
    evidence: [], missingFacts: [],
  } as never)).toMatchObject({ code: 'PLAN_GENERATION_REASSESSMENT_BLOCKED' });
  expect(ctx.planSuitability!.stagedPhases).toEqual(original);
});


it('reviews estimated complete-duration variance while preserving real daily limits and key dose', async () => {
  const ctx = context(1);
  ctx.planGenerationFirst = true;
  ctx.planSuitability!.latest!.weekTargets![0].durationPolicy = 'GUIDANCE';
  model = new MockLanguageModelV3({ doStream: async () => response('submit_plan_week', {
    sessions: [intent()], courses: [{ sessionId: 'easy', ...course(40) }],
    review: 'Easy endurance within the athlete availability.', durationReview: 'Forty minutes suits the course purpose; the estimate was 25 to 35 and the actual daily cap remains 45.',
  }) });
  expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
  const protectedIntent = { ...intent(), keyWorkMinutes: { min: 30, max: 30 } };
  expect(validatePlanSession(context(1), protectedIntent, { ...course(20), text: 'warmup 5m\nwork 20m\ncooldown 5m' })).toMatchObject({ code: 'PLAN_SESSION_KEY_DOSE' });
  const limited = context(1);
  limited.planGenerationFirst = true;
  limited.planSuitability!.latest!.weekTargets![0].durationPolicy = 'GUIDANCE';
  model = new MockLanguageModelV3({ doStream: async () => response('submit_plan_week', {
    sessions: [intent()], courses: [{ sessionId: 'easy', ...course(60) }], review: 'Review', durationReview: 'An estimate is not an availability override.',
  }) });
  expect(await schedule(limited)).toMatchObject({ code: 'PLAN_WEEK_GENERATION_FAILED' });
});

it('counts short work bouts separately from surrounding primary endurance work', () => {
  const ctx = context(1);
  const allocation = {
    ...intent(), durationMinutes: { min: 60, max: 70 }, keyWorkMinutes: { min: 47, max: 47 },
    intervals: { count: 4, workSeconds: { min: 60, max: 60 }, recoverySeconds: { min: 120, max: 120 } },
  };
  const prescription = { ...course(), text: 'warmup 5m\nwork 10m\nrepeat 4 {\n work 1m\n recovery 2m\n}\nwork 33m\ncooldown 5m' };
  expect(validatePlanSession(ctx, allocation, prescription)).toEqual({ ok: true });
  expect(validatePlanSession(ctx, allocation, { ...prescription, text: prescription.text.replace('repeat 4', 'repeat 3').replace('work 33m', 'work 34m') })).toMatchObject({ code: 'PLAN_SESSION_INTERVAL_DOSE' });
});


it.each(['继续', '请继续', '继续生成', '接着', '生成失败了，重试'])('recognizes a plain continuation without choosing a new planning objective: %s', prompt => {
  expect(isPlanScheduleRetryPrompt(prompt)).toBe(true);
});
it.each(['请从头生成一个新计划', '继续生成一个新的半马计划'])('keeps a changed objective outside automatic schedule continuation: %s', prompt => {
  expect(isPlanScheduleRetryPrompt(prompt)).toBe(false);
});


it('retains a weekday-specific availability cap when estimated course durations vary', async () => {
  const ctx = context(1);
  ctx.planGenerationFirst = true;
  delete ctx.planSuitability!.latest!.constraints.maxDailyMinutes;
  ctx.planSuitability!.latest!.constraints.maxMinutesByIsoWeekday = { 1: 20 };
  ctx.planSuitability!.latest!.weekTargets![0].durationPolicy = 'GUIDANCE';
  model = new MockLanguageModelV3({ doStream: async () => response('submit_plan_week', {
    sessions: [{ ...intent(), durationMinutes: { min: 15, max: 20 } }],
    courses: [{ sessionId: 'easy', ...course(40) }], review: 'Review', durationReview: 'This cannot override the Monday availability.',
  }) });
  expect(await schedule(ctx)).toMatchObject({ code: 'PLAN_WEEK_GENERATION_FAILED' });
});


it('generates and presents 44 weeks without blocking on its own dose, volume, training-day and recovery estimates', async () => {
  const ctx = context(44);
  delete ctx.planGenerationFirst;
  delete ctx.planSuitability!.latest!.constraints.maxDailyMinutes;
  ctx.planSuitability!.latest!.constraints.maxTrainingDaysPerWeek = 4;
  ctx.planSuitability!.latest!.constraints.requiredSports = ['RUN', 'SWIM', 'CYCLING'];
  ctx.planSuitability!.latest!.weekTargets!.forEach((target, i) => {
    target.trainingDays = { min: 5, max: 5 };
    target.durationMinutes = { min: 120, max: 140 };
    target.durationPolicy = 'GUIDANCE';
    target.phase = (i + 1) % 4 === 0 ? 'RECOVERY' : 'BASE';
  });
  const sessions = [
    { ...intent('swim1', 2), sportType: 'SWIM' },
    intent('run', 4), { ...intent('bike', 6), sportType: 'CYCLING' },
    { ...intent('swim2', 7), sportType: 'SWIM' },
  ].map(session => ({ ...session, durationMinutes: { min: 5, max: 10 }, keyWorkMinutes: { min: 99, max: 99 },
    intervals: { count: 20, workSeconds: { min: 30, max: 30 }, recoverySeconds: { min: 60, max: 60 } } }));
  const blueprint = ctx.planSuitability!.latest!;
  delete ctx.planSuitability!.latest;
  let parent = 0;
  model = new MockLanguageModelV3({ doStream: async call => {
    if (hasTool(call, 'submit_plan_week')) return response('submit_plan_week', {
      sessions, courses: sessions.map(session => ({ sessionId: session.id, ...course(40) })), review: 'Coherent aerobic training from the brief; estimates remain advisory.',
    });
    if (++parent === 1) return response('plan_suitability_assess', {
      status: 'READY', goalSummary: blueprint.goalSummary,
      constraints: { ...blueprint.constraints, intent: 'FITNESS_BUILD', maxDailyMinutes: null, fixedTrainingWeekdays: null },
      evidence: [{ source: 'PLAN_BRIEF', summary: 'Four available days, swim, bike and run, no fixed weekly total.' }],
      blueprint: { designSummary: 'Steady aerobic training.', sports: ['RUN', 'SWIM', 'CYCLING'],
        weeklyTrainingDays: { min: 5, max: 5 }, longestPlannedSessionMinutes: 240,
        executionNotes: ['Use the four available days.'], weekTargets: blueprint.weekTargets,
        phases: blueprint.phases!.map(phase => ({ ...phase, durationMinutes: { min: 1, max: 5 } })),
      },
    });
    if (parent === 2) return response('plan_build_schedule', { assessmentId: ctx.planSuitability!.latest!.assessmentId, startDate });
    if (parent === 3) return response('present_coach_plan_draft', { assessmentId: ctx.planSuitability!.latest!.assessmentId, title: 'Complete triathlon plan' });
    return response();
  } });
  const events = await collect(ctx);
  expect(ctx.planSuitability?.stagedPhases?.completedThroughWeek).toBe(44);
  expect(model.doStreamCalls.filter(call => hasTool(call, 'submit_plan_week'))).toHaveLength(44);
  expect(events.some(event => event.type === 'result' && event.is_error)).toBe(false);
  const drafts = events.filter(event => event.type === 'assistant').flatMap((event: any) => event.message.content).filter((part: any) => part.type === 'tool_use' && part.name === 'PresentCoachPlanDraft');
  expect(drafts).toHaveLength(1);
});

it('retains accepted weeks and passes fresh facts to subsequent weeks instead of restarting on a new revision', async () => {
  const ctx = context(3);
  ctx.planGenerationFirst = true;
  ctx.planScheduling!.readEvidence = async () => ({ revision: 'new-facts', facts: { athlete: { status: 'AVAILABLE', revision: 'new-facts' } } });
  let calls = 0;
  model = scripted({ week: call => {
    if (++calls > 1) expect(taskOf(call).currentFacts).toMatchObject({ athlete: { revision: 'new-facts' } });
    return batch(call);
  } });
  expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
  expect(calls).toBe(3);
  expect(ctx.planSuitability?.stagedPhases?.completedThroughWeek).toBe(3);
});

describe('generation-first weekly repair', () => {
  const overCap = () => {
    const ctx = context(1);
    ctx.planGenerationFirst = true;
    ctx.planSuitability!.latest!.weekTargets![0].durationPolicy = 'GUIDANCE';
    return ctx;
  };

  it('accepts a corrected intent together with its replacement course after a daily-limit finding', async () => {
    const ctx = overCap();
    const rejections: string[] = [];
    ctx.onPlanValidationRejected = async (event) => { rejections.push(event.code); };
    let count = 0;
    model = new MockLanguageModelV3({ doStream: async () => {
      if (++count === 1) return response('submit_plan_week', {
        sessions: [intent()], courses: [{ sessionId: 'easy', ...course(60) }], review: 'Initial batch',
      });
      return response('submit_plan_week', {
        sessions: [{ ...intent(), stimulus: 'Shorter conversational run', durationMinutes: { min: 40, max: 40 } }],
        courses: [{ sessionId: 'easy', ...course(40) }], repairSessionIds: ['easy'],
        review: 'Shortened the run to fit the daily limit.',
      });
    } });
    expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
    expect(count).toBe(2);
    expect(rejections).toEqual(['PLAN_QUALITY_INVALID']);
    expect(ctx.planSuitability?.stagedPhases?.draft.workouts.map((w) => w.text)).toEqual(['work 40m']);
  });

  it('accepts a distance session and a RACE-week goal event without a daily-limit rejection', async () => {
    const submitOnce = async (ctx: ReturnType<typeof overCap>, prescription: ReturnType<typeof course>) => {
      const rejections: string[] = [];
      ctx.onPlanValidationRejected = async (event) => { rejections.push(event.code); };
      let count = 0;
      model = new MockLanguageModelV3({ doStream: async () => {
        count++;
        return response('submit_plan_week', { sessions: [intent()], courses: [{ sessionId: 'easy', ...prescription }], review: 'Single batch' });
      } });
      expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
      expect([count, rejections]).toEqual([1, []]);
      return ctx.planSuitability!.stagedPhases!.draft.workouts.map((w) => w.text);
    };
    // No exact duration can be derived from a distance: it is reviewed, not rejected.
    expect(await submitOnce(overCap(), { ...course(), text: 'work 10km' })).toEqual(['work 10km']);
    // The goal event of a RACE week is not truncated to the ordinary daily budget.
    const race = overCap();
    race.planSuitability!.latest!.weekTargets![0].phase = 'RACE';
    expect(await submitOnce(race, course(60))).toEqual(['work 60m']);
  });

  it('replaces a stored course that is resubmitted without a repair list and ignores intent fields on courses', async () => {
    const ctx = overCap();
    let count = 0;
    model = new MockLanguageModelV3({ doStream: async () => {
      if (++count === 1) return response('submit_plan_week', {
        sessions: [intent()], courses: [{ sessionId: 'easy', ...course(60) }], review: 'Initial batch',
      });
      return response('submit_plan_week', {
        courses: [{ sessionId: 'easy', ...course(40), keyWorkMinutes: { min: 30, max: 30 }, adjustableParts: ['EASY_WORK'] }],
        repairSessionIds: ['unknown-session'], review: 'Shortened the run to fit the daily limit.',
      });
    } });
    expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
    expect(count).toBe(2);
    const [stored] = ctx.planSuitability!.stagedPhases!.draft.workouts;
    expect(stored).toMatchObject({ text: 'work 40m', dayIndex: 1 });
    expect(stored).not.toHaveProperty('keyWorkMinutes');
  });

  it('keeps a stored sibling course and its intent when only the failed day is corrected', async () => {
    const ctx = overCap();
    ctx.planSuitability!.latest!.constraints.maxTrainingDaysPerWeek = 2;
    const a = intent('a'), b = intent('b', 4);
    let count = 0;
    model = new MockLanguageModelV3({ doStream: async () => {
      if (++count === 1) return response('submit_plan_week', {
        sessions: [a, b], courses: [{ sessionId: 'a', ...course() }, { sessionId: 'b', ...course(60) }], review: 'Initial batch',
      });
      return response('submit_plan_week', {
        sessions: [{ ...a, dayIndex: 2, purpose: 'Unrequested change' }, { ...b, durationMinutes: { min: 40, max: 40 } }],
        courses: [{ sessionId: 'b', ...course(40) }], review: 'Only the long day changed.',
      });
    } });
    expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
    expect(ctx.planSuitability?.stagedPhases?.draft.workouts.map((w) => [w.dayIndex, w.text]))
      .toEqual([[1, 'work 30m'], [4, 'work 40m']]);
  });

  it('gives the weekly planner the resolved calendar and names valid days when a rest day is used', async () => {
    const ctx = context(1);
    ctx.planGenerationFirst = true;
    // A Wednesday start: ISO weekday numbers and dayIndex values differ.
    ctx.planScheduling!.binding = {
      assessmentId, startDate: '2026-12-02',
      scheduleConstraints: {
        version: 1, revision: 1, calendarTimeZone: 'UTC', fixedRestWeekdays: [1, 5], unavailableDates: ['2026-12-06'],
        availableDateOverrides: [], effectiveFrom: '2026-12-02', confirmation: { source: 'USER', reference: 'test' },
      },
    } as never;
    ctx.planSuitability!.latest!.constraints.maxMinutesByIsoWeekday = { 6: 30 };
    expect(planWeekCalendar(ctx, 1)).toEqual([
      { dayIndex: 1, date: '2026-12-02', weekday: 'Wednesday', available: true, maxMinutes: 45 },
      { dayIndex: 2, date: '2026-12-03', weekday: 'Thursday', available: true, maxMinutes: 45 },
      { dayIndex: 3, date: '2026-12-04', weekday: 'Friday', available: false, unavailableReason: 'FIXED_REST_DAY', maxMinutes: 45 },
      { dayIndex: 4, date: '2026-12-05', weekday: 'Saturday', available: true, maxMinutes: 30 },
      { dayIndex: 5, date: '2026-12-06', weekday: 'Sunday', available: false, unavailableReason: 'UNAVAILABLE_DATE', maxMinutes: 45 },
      { dayIndex: 6, date: '2026-12-07', weekday: 'Monday', available: false, unavailableReason: 'FIXED_REST_DAY', maxMinutes: 45 },
      { dayIndex: 7, date: '2026-12-08', weekday: 'Tuesday', available: true, maxMinutes: 45 },
    ]);
    const message = validateWeekSessions(ctx, 1, [intent('wed', 3)]);
    for (const part of [
      'FIXED_REST_DAY:2026-12-04', 'wed on dayIndex 3 (Friday 2026-12-04): FIXED_REST_DAY',
      'dayIndex 1 = Wednesday 2026-12-02', 'not an ISO weekday number',
      'Available this week: dayIndex 1 (Wednesday 2026-12-02), dayIndex 2 (Thursday 2026-12-03), dayIndex 4 (Saturday 2026-12-05), dayIndex 7 (Tuesday 2026-12-08).',
    ]) expect(message).toContain(part);
    expect(validateWeekSessions(ctx, 1, [intent('wed', 1)])).toBeUndefined();

    ctx.planSuitability!.latest!.constraints.fixedTrainingWeekdays = [3, 6];
    expect(planWeekCalendar(ctx, 1).filter((day) => day.available).map((day) => day.dayIndex)).toEqual([1, 4]);
    expect(validateWeekSessions(ctx, 1, [intent('thu', 2)])).toContain('thu on dayIndex 2 (Thursday 2026-12-03): NOT_A_FIXED_TRAINING_WEEKDAY');
  });

  it('passes weekCalendar in the weekly task input', async () => {
    const ctx = overCap();
    let calendar: unknown;
    model = new MockLanguageModelV3({ doStream: async (call) => { calendar = taskOf(call).weekCalendar; return batch(call); } });
    expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
    expect(calendar).toHaveLength(7);
    expect(calendar).toEqual(expect.arrayContaining([
      { dayIndex: 1, date: startDate, weekday: 'Monday', available: true, maxMinutes: 45 },
    ]));
  });

  it('rejects an allocation over the agreed training days with the count and the same-day alternative', async () => {
    const ctx = overCap();
    ctx.planScheduling!.binding = { assessmentId, startDate } as never;
    ctx.planSuitability!.latest!.constraints.maxTrainingDaysPerWeek = 2;
    const strength = { ...intent('gym', 5), structureKind: 'STRENGTH' as const, sessionType: 'STRENGTH' as const, durationMinutes: { min: 20, max: 20 } };
    const message = validateWeekSessions(ctx, 1, [{ ...intent('a', 1), durationMinutes: { min: 25, max: 25 } }, intent('b', 3), strength]);
    for (const part of [
      '3 sessions on 3 distinct days (dayIndex 1: a; dayIndex 3: b; dayIndex 5: gym)', 'at most 2 training days per week',
      // The strength session moves onto the day whose limit still holds it: 25 + 20 fits 45.
      'One way that fits every day\'s limit: set gym to dayIndex 1, sessionIndex 2.', 'an unchanged allocation is rejected again',
    ]) expect(message).toContain(part);
    // Nothing combines within the 45-minute days, so the feedback names a session to remove instead.
    expect(validateWeekSessions(ctx, 1, [intent('a', 1), intent('b', 3), intent('c', 5)])).toContain('remove sessions until 2 days remain, for example a, and omit their courses');
    expect(validateWeekSessions(ctx, 1, [intent('a', 1), intent('b', 3), { ...intent('c', 3), sessionIndex: 2 }])).toBeUndefined();
  });

  it('accepts a plan-wide duration policy on the blueprint instead of rejecting the assessment', async () => {
    const ctx = overCap();
    const { constraints, weekTargets, phases, goalSummary } = ctx.planSuitability!.latest!;
    const input = {
      status: 'READY', goalSummary,
      constraints: { ...constraints, intent: 'FITNESS_BUILD', fixedTrainingWeekdays: null },
      evidence: [{ source: 'PLAN_BRIEF', summary: 'One easy run each week.' }],
      blueprint: {
        designSummary: 'Easy aerobic work.', sports: ['RUN'], weeklyTrainingDays: { min: 1, max: 1 },
        longestPlannedSessionMinutes: 35, durationPolicy: 'GUIDANCE',
        weekTargets: weekTargets!.map(({ durationPolicy: _policy, ...target }) => target), phases,
      },
    };
    delete ctx.planSuitability!.latest;
    expect(await validateAiToolInput(planSuitabilityAssessTool, ctx, input as never)).toEqual({ ok: true });
    await planSuitabilityAssessTool.execute(ctx, input as never);
    expect(ctx.planSuitability!.latest!.weekTargets!.map((target) => target.durationPolicy)).toEqual(['GUIDANCE']);
  });

  it('keeps a weekly task repairing past three input rejections, within its step budget', async () => {
    const ctx = overCap();
    const codes: string[] = [];
    ctx.onPlanValidationRejected = async (event) => { codes.push(event.code); };
    let count = 0;
    model = new MockLanguageModelV3({ doStream: async (call) => {
      if (++count <= 4) return response('submit_plan_week', { courses: [{ sessionId: 'easy', ...course() }], review: 'Missing intents' });
      return batch(call);
    } });
    expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
    expect(count).toBe(5);
    expect(codes).toEqual(Array(4).fill('PLAN_WEEK_ALLOCATION_REQUIRED'));
  });

  it('accepts a weekly submission whose JSON only lacks its closing brace', async () => {
    const ctx = overCap();
    const codes: string[] = [];
    ctx.onPlanValidationRejected = async (event) => { codes.push(event.code); };
    let count = 0;
    model = new MockLanguageModelV3({ doStream: async () => {
      count++;
      const complete = JSON.stringify({ review: 'Single batch', sessions: [intent()], courses: [{ sessionId: 'easy', ...course() }] });
      return response('submit_plan_week', complete.slice(0, -1));
    } });
    expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
    expect([count, codes]).toEqual([1, []]);
  });

  it('rejects a weekday rule that ends before the last plan date before binding it', async () => {
    const ctx = overCap();
    ctx.planSuitability!.latest!.constraints.fixedTrainingWeekdays = [1];
    const rule = (effectiveUntil?: string) => ({
      assessmentId, startDate,
      scheduleConstraints: {
        version: 1, revision: 1, calendarTimeZone: 'UTC', fixedRestWeekdays: [], unavailableDates: [], availableDateOverrides: [],
        effectiveFrom: startDate, ...(effectiveUntil ? { effectiveUntil } : {}), confirmation: { source: 'USER', reference: 'test' },
      },
    });
    const tool = createPlanScheduleTool({ tools: [], onUsage: () => undefined });
    // One week from 2026-11-30 runs through 2026-12-06; an event-day end on the 5th leaves a gap.
    const short = await validateAiToolInput(tool, ctx, rule('2026-12-05'));
    expect(short).toMatchObject({
      ok: false, code: 'PLAN_PHASE_CONSTRAINTS_WINDOW_INVALID', message: expect.stringContaining('run through 2026-12-06'),
    });
    expect(ctx.planScheduling!.binding).toBeUndefined();
    expect(await validateAiToolInput(tool, ctx, rule('2026-12-06'))).toEqual({ ok: true });
    expect(await validateAiToolInput(tool, ctx, rule())).toEqual({ ok: true });
  });

  it('tells the planner to resend the allocation when none has been accepted', async () => {
    const ctx = overCap();
    const messages: string[] = [];
    ctx.onPlanValidationRejected = async (event) => { messages.push(event.message); };
    let count = 0;
    model = new MockLanguageModelV3({ doStream: async (call) => {
      if (++count === 1) return response('submit_plan_week', { courses: [{ sessionId: 'easy', ...course() }], review: 'Missing intents' });
      return batch(call);
    } });
    expect(await schedule(ctx)).toMatchObject({ kind: 'plan_schedule_ready' });
    expect(messages).toEqual([expect.stringContaining('Resend sessions with every session intent together with all courses')]);
  });
});

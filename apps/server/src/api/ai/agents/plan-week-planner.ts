import { isDeepStrictEqual } from 'node:util';
import type { PlanRepairTarget } from '@shared/plan-quality';
import { toolSchemaValidator } from '../core/tool-input-validation';
import { addCalendarDays } from '@shared/plan-calendar';
import {
  planCourseInputSchema,
  summarizePlanCourse,
  validatePlanSession,
  type PlanCourseSubmission,
} from './plan-course-prescription';
import {
  planWeekCalendar,
  planWeekSessionsSchema,
  validateWeekSessions,
  type PlanCourse,
  type PlanSessionIntent,
} from '../core/plan-week-state';
import { checkpointPlanSchedule } from '../core/plan-schedule-state';
import type { CoachQueryYield } from '../core/coach-query-yield';
import { stableJson } from '../core/ai-common.util';
import { buildPlanWeekPlannerPrompt } from '../core/prompt-contracts/plan-week-planner.contract';
import { getCoachSkillByName } from '../core/skill.registry';
import {
  PLAN_WEEK_PLANNER_MAX_STEPS,
  PLAN_WEEK_READ_TOOLS,
} from '../core/skills/planWeekPlanner.skill';
import { streamCoachAnswer } from '../core/tool-loop-agent.runtime';
import {
  aiToolError,
  buildAiTool,
  validateAiToolInput,
  type AiToolContext,
  type AiToolDef,
  type AiToolCheckError,
} from '../core/tool.types';
import { planStagePhaseTool } from '../core/tools/planStagePhase.tool';

export type PlanWeekResult =
  | {
      status: 'READY';
      accepted: NonNullable<
        NonNullable<AiToolContext['planSuitability']>['stagedPhases']
      >;
    }
  | { status: 'NEEDS_DECISION' | 'FAILED'; reason: string };

/** Actual course summaries let the Coach review strategy without receiving the course grammar. */
export function summarizeScheduledWeeks(ctx: AiToolContext, fromWeek = 1) {
  const draft = ctx.planSuitability?.stagedPhases?.draft;
  if (!draft) return [];
  const startDate = draft.qualityContract!.startDate!;
  return Array.from(
    {
      length:
        ctx.planSuitability!.stagedPhases!.completedThroughWeek - fromWeek + 1,
    },
    (_, index) => {
      const weekIndex = fromWeek + index;
      const courses = draft.workouts
        .filter((workout) => workout.weekIndex === weekIndex)
        .map((workout) => {
          const definition = ctx.workoutDefinitions.resolve({
            kind: workout.structureKind ?? 'ENDURANCE',
            version: 1,
            source: 'TEXT',
            text: workout.text,
          });
          return {
            date: addCalendarDays(
              startDate,
              (weekIndex - 1) * 7 + workout.dayIndex - 1,
            ),
            name: workout.name,
            sportType: workout.sportType,
            sportDefinitionCode: workout.sportDefinitionCode,
            durationMinutes:
              definition.summary.durationSeconds == null
                ? null
                : definition.summary.durationSeconds / 60,
            plannedSessionRpe: workout.plannedSessionRpe,
            hardSession: definition.summary.hardSession,
            executionNotes: workout.notes?.slice(0, 360),
          };
        });
      return {
        weekIndex,
        review: ctx.planSuitability?.stagedPhases?.reviews?.[weekIndex],
        target: ctx.planSuitability?.latest?.weekTargets?.[weekIndex - 1],
        actualTrainingDays: new Set(courses.map((course) => course.date)).size,
        knownDurationMinutes: courses.reduce(
          (sum, course) => sum + (course.durationMinutes ?? 0),
          0,
        ),
        unknownDurationSessions: courses.filter(
          (course) => course.durationMinutes == null,
        ).length,
        courses,
      };
    },
  );
}

type WeekSubmission = {
  sessions?: PlanSessionIntent[];
  courses: PlanCourseSubmission[];
  repairSessionIds?: string[];
  review: string;
  durationReview?: string;
};

export async function runPlanWeekPlanner(args: {
  ctx: AiToolContext;
  weekIndex: number;
  tools: readonly AiToolDef[];
  model?: string;
  thinking?: boolean;
  onUsage: (event: Extract<CoachQueryYield, { type: 'model_usage' }>) => void;
}): Promise<PlanWeekResult> {
  const { ctx, weekIndex } = args;
  const assessment = ctx.planSuitability!.latest!;
  const state = ctx.planScheduling!;
  const binding = state.binding!;
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(180_000)]);
  let active = true;
  let accepted = false;
  let conflict: string | undefined;
  let pending =
    state.pendingWeek?.assessmentId === assessment.assessmentId &&
    state.pendingWeek.weekIndex === weekIndex
      ? structuredClone(state.pendingWeek)
      : undefined;
  const owns = () =>
    active &&
    !signal.aborted &&
    ctx.planSuitability?.latest?.assessmentId === assessment.assessmentId &&
    state.binding === binding;
  const assertOwner = () => {
    ctx.signal.throwIfAborted();
    if (!owns()) throw Error('Coach weekly planning ownership changed');
  };
  const save = async () => {
    assertOwner();
    if (pending) state.pendingWeek = pending;
    await checkpointPlanSchedule(ctx);
  };
  const audit = async (
    taskCtx: AiToolContext,
    error: AiToolCheckError,
    candidate: unknown,
    suffix = 'week',
  ) => {
    await ctx.onPlanValidationRejected?.({
      toolCallId: `${ctx.currentToolCallId ?? 'schedule'}:week:${weekIndex}:${taskCtx.currentToolCallId ?? 'submit'}:${suffix}`,
      toolName: 'submit_plan_week',
      stage: 'validate_input',
      code: error.code ?? 'INVALID_INPUT',
      message: error.message,
      modelRepair: error.modelRepair,
      candidate,
      feedback: error.feedback,
      diagnostics: error.diagnostics,
    });
  };
  const isolated: AiToolContext = {
    ...ctx,
    activeSkillName: 'plan-week-planner',
    planWeekTask: { weekIndex },
    planSuitability: {
      latest: structuredClone(assessment),
      stagedPhases: structuredClone(ctx.planSuitability?.stagedPhases),
      rejectedRecoveryPrescriptions: new Map(
        ctx.planSuitability?.rejectedRecoveryPrescriptions,
      ),
    },
    planScheduling: undefined,
    planQuestionReview: undefined,
    currentUserPrompt: undefined,
    questionResponse: undefined,
    onActivity: undefined,
    rollingPlanDraft: false,
    signal,
    onPlanValidationRejected: async (event) => {
      if (!owns()) return;
      pending ??= {
        assessmentId: assessment.assessmentId,
        weekIndex,
        sessions: [],
        courses: {},
        sessionFailures: {},
      };
      pending.failure = {
        code: event.code,
        message: event.message,
        candidate: event.candidate as Record<string, unknown>,
        feedback:
          event.feedback ?? event.diagnostics ?? pending.failure?.feedback,
      };
      await save();
      await ctx.onPlanValidationRejected?.({
        ...event,
        toolCallId: `${ctx.currentToolCallId ?? 'schedule'}:week:${weekIndex}:${event.toolCallId}`,
      });
    },
    backgroundTask: {
      taskType: 'PLAN_WEEK',
      resultToolName: 'submit_plan_week',
      allowedToolNames: [...PLAN_WEEK_READ_TOOLS, 'report_plan_week_conflict'],
      submitResult: () => undefined,
    },
  };
  const candidate = () => ({
    assessmentId: assessment.assessmentId,
    startWeek: weekIndex,
    endWeek: weekIndex,
    startDate: binding.startDate,
    scheduleConstraints: binding.scheduleConstraints,
    workouts: Object.values(pending?.courses ?? {}),
  });
  const repairable = (sessionId: string) =>
    Array.isArray(pending?.failure?.feedback) &&
    pending.failure.feedback.some(
      (f: { code?: string; target?: PlanRepairTarget }) => {
        if (
          !f.target ||
          ['WEEK_TARGET_DURATION', 'PHASE_TARGET_DURATION'].includes(
            f.code ?? '',
          )
        )
          return false;
        const intent = pending!.sessions.find((s) => s.id === sessionId)!;
        const target = f.target;
        if (target.scope === 'PLAN') return true;
        if (target.scope === 'BLOCK')
          return target.firstWeek <= weekIndex && weekIndex <= target.lastWeek;
        if (target.weekIndex !== weekIndex) return false;
        return (
          target.scope === 'WEEK' ||
          (target.dayIndex === intent.dayIndex &&
            (target.sessionIndex === undefined ||
              target.sessionIndex === intent.sessionIndex))
        );
      },
    );
  const toCourse = (
    intent: PlanSessionIntent,
    input: PlanCourseSubmission,
  ): PlanCourse => {
    const { sessionId: _id, ...prescription } = input;
    return {
      ...prescription,
      weekIndex,
      dayIndex: intent.dayIndex,
      sessionIndex: intent.sessionIndex,
      sportType: intent.sportType as PlanCourse['sportType'],
      ...(intent.structureKind === 'STRENGTH'
        ? { sportDefinitionCode: 'STRENGTH_TRAINING' }
        : {}),
    };
  };
  const sameCourse = (a: PlanCourse, b: PlanCourse) =>
    isDeepStrictEqual(
      Object.fromEntries(
        Object.keys(planCourseInputSchema.properties)
          .filter((k) => k !== 'sessionId')
          .map((k) => [k, a[k]]),
      ),
      Object.fromEntries(
        Object.keys(planCourseInputSchema.properties)
          .filter((k) => k !== 'sessionId')
          .map((k) => [k, b[k]]),
      ),
    );
  const submittedSessions = (input: WeekSubmission) => {
    if (!input.sessions) return pending?.allocated ? pending.sessions : undefined;
    if (!pending?.allocated) return input.sessions;
    const replacements = new Map(input.sessions.map(session => [session.id, session]));
    const resubmitted = new Set(
      input.courses.map((course) => course.sessionId),
    );
    return pending.sessions.map((session) => {
      const replacement = replacements.get(session.id);
      if (!replacement) return session;
      // A stored course stays bound to its intent; a resubmitted or still-missing course may take the corrected intent.
      return ctx.planGenerationFirst &&
        pending!.courses[session.id] &&
        !resubmitted.has(session.id)
        ? session
        : replacement;
    });
  };
  const courseFields = Object.keys(planCourseInputSchema.properties);
  /** Keep the prescription fields only; intent fields repeated on a course are not a reason to reject the week. */
  const normalize = (input: WeekSubmission): WeekSubmission => ({
    ...input,
    courses: input.courses.map(
      (course) =>
        Object.fromEntries(
          Object.entries(course).filter(([key]) => courseFields.includes(key)),
        ) as PlanCourseSubmission,
    ),
  });
  const submit = buildAiTool<WeekSubmission, unknown>({
    name: 'submit_plan_week',
    description:
      'Submit all course intents and prescriptions for this week together. The server validates every course and the accumulated week without per-course model calls. After a rejection resend only the courses that must change: each resubmitted course replaces the stored one for its sessionId, and the allocation and other courses are retained. Review actual purpose, dose, spacing and recovery; explain any GUIDANCE volume variance.',
    applicableSkills: ['plan-week-planner'],
    requiresActiveSkill: true,
    kind: 'read',
    isReadOnly: true,
    isConcurrencySafe: false,
    cost: 'low',
    maxResultChars: 24000,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['courses', 'review'],
      properties: {
        sessions: planWeekSessionsSchema,
        courses: {
          type: 'array',
          maxItems: 28,
          items: {
            ...planCourseInputSchema,
            // Unknown fields are dropped during normalization instead of failing the whole week.
            additionalProperties: true,
            required: ['sessionId'],
            description:
              'Each course needs structureKind, text, name and notes. Dose and interval fields belong to sessions, not courses. The server checks these per course so a missing field retains the valid sibling courses.',
          },
        },
        repairSessionIds: {
          type: 'array',
          uniqueItems: true,
          maxItems: 28,
          items: { type: 'string', minLength: 1 },
          description:
            'Optional list of stored courses being replaced. A resubmitted course replaces the stored one either way.',
        },
        review: {
          type: 'string',
          minLength: 1,
          maxLength: 2000,
          description:
            'Concise review of the actual week: purposes, key-session spacing and recovery.',
        },
        durationReview: {
          type: 'string',
          minLength: 1,
          maxLength: 1200,
          description:
            'When actual complete durations fall outside the estimated session or week ranges, explain the variance by purpose and recovery instead of stretching courses.',
        },
      },
    },
    validateInput: (_taskCtx, rawInput) => {
      if (!owns())
        return aiToolError(
          'The weekly task is no longer current.',
          'PLAN_ASSESSMENT_CHANGED',
        );
      if (accepted) return { ok: true };
      const input = normalize(rawInput);
      const sessions = submittedSessions(input);
      if (pending?.allocated && input.sessions && (new Set(input.sessions.map(s => s.id)).size !== input.sessions.length || input.sessions.some(s => !pending!.sessions.some(old => old.id === s.id))))
        return aiToolError(
          `Repair intents must use unique IDs from the existing allocation: ${pending.sessions.map((s) => s.id).join(', ')}. Omit sessions to keep it unchanged.`,
          'PLAN_WEEK_ALLOCATION_INVALID',
        );
      if (!sessions)
        return aiToolError(
          'No allocation has been accepted for this week yet. Resend sessions with every session intent together with all courses; sessions may be omitted only after the allocation is accepted.',
          'PLAN_WEEK_ALLOCATION_REQUIRED',
        );
      const error = validateWeekSessions(ctx, weekIndex, sessions);
      if (error) return aiToolError(error, 'PLAN_WEEK_ALLOCATION_INVALID');
      const ids = new Set(sessions.map((s) => s.id));
      if (
        new Set(input.courses.map((c) => c.sessionId)).size !==
          input.courses.length ||
        input.courses.some((c) => !ids.has(c.sessionId))
      )
        return aiToolError(
          'Each submitted course needs one unique sessionId from the accepted allocation.',
          'PLAN_WEEK_COURSE_IDS_INVALID',
        );
      // Generation-first treats every resubmitted course as a replacement, so a repair list cannot be wrong.
      if (
        !ctx.planGenerationFirst &&
        input.repairSessionIds?.some(
          (id) =>
            !ids.has(id) ||
            (pending?.courses[id] ? !repairable(id) : !pending?.sessionFailures[id]) ||
            !input.courses.some((c) => c.sessionId === id),
        )
      )
        return aiToolError(
          'Select failed courses, or existing courses covered by a non-volume accumulated-plan finding. Send their replacements; preserve accepted purposes and dose.',
          'PLAN_SESSION_REPAIR_INVALID',
        );
      for (const inputCourse of input.courses) {
        const cached = pending?.courses[inputCourse.sessionId];
        if (
          !ctx.planGenerationFirst && cached &&
          !sameCourse(
            cached,
            toCourse(
              sessions.find((s) => s.id === inputCourse.sessionId)!,
              inputCourse,
            ),
          ) &&
          !input.repairSessionIds?.includes(inputCourse.sessionId)
        )
          return aiToolError(
            `Course ${inputCourse.sessionId} is already valid. Omit it; replace only failed courses or explicitly selected whole-week repairs.`,
            'PLAN_SESSION_ALREADY_ACCEPTED',
          );
      }
      return { ok: true };
    },
    execute: async (taskCtx, rawInput) => {
      assertOwner();
      if (accepted)
        return { kind: 'coach_task_result_accepted', taskType: 'PLAN_WEEK' };
      const input = normalize(rawInput);
      pending ??= {
        assessmentId: assessment.assessmentId,
        weekIndex,
        sessions: [],
        courses: {},
        sessionFailures: {},
      };
      if (input.sessions) {
        pending.sessions = structuredClone(submittedSessions(input)!);
        pending.allocated = true;
      }
      if (ctx.planGenerationFirst)
        for (const { sessionId } of input.courses)
          delete pending.courses[sessionId];
      for (const id of input.repairSessionIds ?? []) {
        if (!pending.courses[id]) continue;
        pending.sessionFailures[id] = {
          code: 'WEEK_REVIEW_REQUIRED',
          message:
            'Repair the identified whole-week findings while preserving the accepted purpose and dose.',
          candidate: { ...pending.courses[id] },
          protectedCandidate: { ...pending.courses[id] },
          feedback: pending.failure?.feedback,
        };
        delete pending.courses[id];
      }
      for (const inputCourse of input.courses) {
        assertOwner();
        const intent = pending.sessions.find(
          (s) => s.id === inputCourse.sessionId,
        )!;
        if (pending.courses[intent.id]) continue;
        const shape = toolSchemaValidator<PlanCourseSubmission>(
          planCourseInputSchema,
        )(inputCourse);
        if (shape.success === false) {
          const error = aiToolError(
            shape.error.message,
            'PLAN_COURSE_INPUT_INVALID',
          );
          pending.sessionFailures[intent.id] = {
            ...pending.sessionFailures[intent.id],
            code: error.code!,
            message: error.message,
            candidate: { ...inputCourse },
            feedback: shape.error.issues,
          };
          await audit(taskCtx, error, inputCourse, intent.id);
          continue;
        }
        const course = toCourse(intent, inputCourse);
        const previous = pending.sessionFailures[intent.id];
        const result = validatePlanSession(
          taskCtx,
          intent,
          inputCourse,
          previous,
        );
        if (result.ok === false) {
          pending.sessionFailures[intent.id] = {
            ...previous,
            code: result.code!,
            message: result.message,
            candidate: { ...course },
            feedback: result.feedback ?? result.diagnostics,
          };
          await audit(taskCtx, result, inputCourse, intent.id);
        } else {
          pending.courses[intent.id] = course;
          delete pending.sessionFailures[intent.id];
        }
      }
      // Revalidate restored courses without regenerating their prescriptions.
      for (const intent of pending.sessions) {
        const cached = pending.courses[intent.id];
        if (!cached) continue;
        const result = validatePlanSession(
          taskCtx,
          intent,
          {
            ...cached,
            structureKind: cached.structureKind ?? 'ENDURANCE',
            name: cached.name ?? '',
            notes: cached.notes ?? '',
          },
          pending.sessionFailures[intent.id],
        );
        if (result.ok === false) {
          pending.sessionFailures[intent.id] = {
            code: result.code!,
            message: result.message,
            candidate: { ...cached },
            feedback: result.feedback ?? result.diagnostics,
          };
          delete pending.courses[intent.id];
        }
      }
      const failedSessions = pending.sessions
        .filter((s) => !pending!.courses[s.id])
        .map((s) => ({
          sessionId: s.id,
          ...(pending!.sessionFailures[s.id] ?? {
            code: 'PLAN_SESSION_REQUIRED',
            message: 'Submit this missing course.',
          }),
        }));
      if (failedSessions.length) {
        pending.failure = {
          code: 'PLAN_WEEK_COURSES_INVALID',
          message: `Repair only these courses: ${failedSessions.map((s) => s.sessionId).join(', ')}.`,
          feedback: failedSessions,
        };
        await save();
        return {
          error: pending.failure.message,
          code: pending.failure.code,
          stage: 'execute',
          retainedSessionIds: Object.keys(pending.courses),
          failedSessions,
          next: 'Call submit_plan_week with only the corrected courses and review. Omit sessions to reuse the accepted allocation; to move or re-dose a failed course, also send that one intent with the same id.',
        };
      }
      const actualCourses = pending.sessions.map((intent) => ({
        sessionId: intent.id,
        purpose: intent.purpose,
        assignedDurationMinutes: intent.durationMinutes,
        ...summarizePlanCourse(ctx, pending!.courses[intent.id]),
      }));
      const total = actualCourses.reduce(
        (sum, c) => sum + (c.durationMinutes ?? 0),
        0,
      );
      const target = assessment.weekTargets![weekIndex - 1];
      if (
        !ctx.planGenerationFirst && target.durationPolicy === 'GUIDANCE' &&
        (total < target.durationMinutes.min ||
          total > target.durationMinutes.max ||
          actualCourses.some(c => c.durationMinutes != null && (c.durationMinutes < c.assignedDurationMinutes.min || c.durationMinutes > c.assignedDurationMinutes.max))) &&
        !input.durationReview?.trim()
      ) {
        pending.failure = {
          code: 'PLAN_WEEK_DURATION_REVIEW_REQUIRED',
          message: `Known complete volume is ${total} minutes against estimated ${target.durationMinutes.min}–${target.durationMinutes.max}. Review the actual complete durations against estimated session/week ranges. Explain the variance without stretching key work to fill time.`,
        };
        await save();
        return {
          error: pending.failure.message,
          code: pending.failure.code,
          stage: 'execute',
          retainedSessionIds: Object.keys(pending.courses),
          actualCourses,
          next: 'Keep courses unchanged and submit courses: [] plus review and durationReview.',
        };
      }
      const checked = await planStagePhaseTool.validateInput!(
        taskCtx,
        candidate(),
      );
      assertOwner();
      if (checked.ok === false) {
        pending.failure = {
          code: checked.code!,
          message: checked.message,
          candidate: candidate(),
          feedback: checked.feedback ?? checked.diagnostics,
        };
        await audit(taskCtx, checked, candidate());
        await save();
        return {
          error: checked.message,
          code: checked.code,
          stage: 'execute',
          feedback: checked.feedback,
          actualCourses,
          retainedSessionIds: Object.keys(pending.courses),
          // Generation-first downgrades estimated-volume variances to warnings, so they never cause this rejection.
          next: ctx.planGenerationFirst
            ? 'Resend only the courses named in feedback, corrected, in courses with review: each resubmitted course replaces the stored one and the others are retained. Omit sessions unless a resubmitted course must move day or change its planned duration; then send only that intent with the same id. A material conflict between athlete requirements needs report_plan_week_conflict.'
            : 'Replace only the affected courses via repairSessionIds and courses in submit_plan_week. Preserve intents and protected dose. A GUIDANCE variance needs durationReview; A material conflict between athlete requirements needs report_plan_week_conflict.',
        };
      }
      const reviews = taskCtx.planSuitability?.stagedPhases?.reviews;
      await planStagePhaseTool.execute(taskCtx, candidate());
      assertOwner();
      taskCtx.planSuitability!.stagedPhases!.reviews = {
        ...reviews,
        [weekIndex]: {
          review: input.review,
          ...(input.durationReview
            ? { durationReview: input.durationReview }
            : {}),
        },
      };
      accepted = true;
      return { kind: 'coach_task_result_accepted', taskType: 'PLAN_WEEK' };
    },
  });
  const report = buildAiTool<{ reason: string }, unknown>({
    name: 'report_plan_week_conflict',
    description:
      'Report the specific remaining conflict without resetting accepted weeks.',
    applicableSkills: ['plan-week-planner'],
    requiresActiveSkill: true,
    kind: 'read',
    isReadOnly: true,
    isConcurrencySafe: false,
    cost: 'low',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['reason'],
      properties: { reason: { type: 'string', minLength: 1, maxLength: 1200 } },
    },
    execute: async (_ctx, input) => {
      assertOwner();
      conflict = input.reason;
      return { kind: 'coach_task_result_accepted', taskType: 'PLAN_WEEK' };
    },
  });
  state.readCache ??= new Map();
  const tools = args.tools
    .filter(
      (tool) =>
        PLAN_WEEK_READ_TOOLS.includes(tool.name) &&
        tool.isReadOnly !== false &&
        !['draft', 'mutation'].includes(tool.kind),
    )
    .map((tool) => ({
      ...tool,
      applicableSkills: ['plan-week-planner'],
      requiresActiveSkill: true,
      execute: async (taskCtx: AiToolContext, input: unknown) => {
        assertOwner();
        const key = stableJson({
          revision: state.evidenceRevision,
          name: tool.name,
          input,
        });
        if (state.readCache!.has(key))
          return structuredClone(state.readCache!.get(key));
        const result = await tool.execute(taskCtx, input as never);
        assertOwner();
        if (!result || typeof result !== 'object' || !('error' in result))
          state.readCache!.set(key, structuredClone(result));
        return result;
      },
    }));
  try {
    const intensityTool = tools.find(
      (tool) => tool.name === 'workout.intensity_strategy',
    );
    const intensityEvidence = [];
    if (intensityTool)
      for (const sportType of assessment.constraints.requiredSports.filter(
        (s) => ['RUN', 'SWIM', 'CYCLING'].includes(s),
      )) {
        const input = {
          sportType,
          workoutGoal: 'mixed',
          asOf: ctx.currentTurnCalendar?.date,
        };
        const permission = await intensityTool.checkPermissions?.(
          isolated,
          input,
        );
        if (permission?.ok === false) continue;
        const check = await validateAiToolInput(intensityTool, isolated, input);
        if (check.ok === false) continue;
        try {
          intensityEvidence.push(await intensityTool.execute(isolated, input));
        } catch {
          signal.throwIfAborted();
        }
      }
    assertOwner();
    for await (const event of streamCoachAnswer({
      ctx: isolated,
      activeSkill: getCoachSkillByName('plan-week-planner'),
      model: args.model,
      thinking: args.thinking,
      maxSteps: PLAN_WEEK_PLANNER_MAX_STEPS,
      tools: [...tools, submit, report],
      systemPrompt: (clock) => buildPlanWeekPlannerPrompt(ctx.lang, clock),
      messages: [
        {
          role: 'user',
          content: stableJson({
            assessmentId: assessment.assessmentId,
            weekIndex,
            periodWeeks: assessment.constraints.periodWeeks,
            goal: assessment.goalSummary,
            designSummary: assessment.designSummary,
            executionNotes: assessment.executionNotes,
            evidence: assessment.evidence,
            constraints: assessment.constraints,
            phase: assessment.phases?.find(
              (p) => p.startWeek <= weekIndex && weekIndex <= p.endWeek,
            ),
            weekTarget: assessment.weekTargets![weekIndex - 1],
            neighboringTargets: assessment.weekTargets!.slice(
              Math.max(0, weekIndex - 2),
              weekIndex + 1,
            ),
            binding,
            weekCalendar: planWeekCalendar(ctx, weekIndex),
            previousWeeks: summarizeScheduledWeeks(
              ctx,
              Math.max(1, weekIndex - 2),
            ),
            currentFacts: state.currentFacts,
            previousAttempt: pending,
            intensityEvidence,
          }),
        },
      ],
    })) {
      if (event.type === 'model_usage') args.onUsage(event);
      if (event.type === 'result' && event.is_error) break;
    }
    ctx.signal.throwIfAborted();
    if (conflict) return { status: 'NEEDS_DECISION', reason: conflict };
    if (
      accepted &&
      owns() &&
      isolated.planSuitability?.stagedPhases?.completedThroughWeek === weekIndex
    )
      return {
        status: 'READY',
        accepted: isolated.planSuitability.stagedPhases,
      };
    if (owns()) await save();
    return {
      status: 'FAILED',
      reason:
        pending?.failure?.message ??
        'The week did not produce a validated batch.',
    };
  } catch {
    ctx.signal.throwIfAborted();
    if (owns()) await save();
    return {
      status: 'FAILED',
      reason:
        pending?.failure?.message ?? 'The weekly task could not complete.',
    };
  } finally {
    active = false;
  }
}

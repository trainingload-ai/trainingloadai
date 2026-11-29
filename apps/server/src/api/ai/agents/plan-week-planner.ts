import { addCalendarDays } from '@shared/plan-calendar';
import type { CoachQueryYield } from '../core/coach-query-yield';
import { stableJson } from '../core/ai-common.util';
import { buildPlanWeekPlannerPrompt } from '../core/prompt-contracts/plan-week-planner.contract';
import { getCoachSkillByName } from '../core/skill.registry';
import { PLAN_WEEK_READ_TOOLS } from '../core/skills/planWeekPlanner.skill';
import { streamCoachAnswer } from '../core/tool-loop-agent.runtime';
import {
  buildAiTool,
  type AiToolContext,
  type AiToolDef,
} from '../core/tool.types';
import { planStagePhaseTool } from '../core/tools/planStagePhase.tool';
import { compactCoachPlanDraftToolParametersSchema } from '../core/tools/presentCoachPlanDraft.tool';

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
  const binding = ctx.planScheduling!.binding!;
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(120_000)]);
  const completedToolNames = new Set<string>();
  let conflict: string | undefined;
  let accepted = false;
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
    rollingPlanDraft: false,
    currentUserPrompt: undefined,
    questionResponse: undefined,
    onActivity: undefined,
    onPlanValidationRejected: ctx.onPlanValidationRejected
      ? (event) =>
          ctx.onPlanValidationRejected!({
            ...event,
            toolCallId: `${ctx.currentToolCallId ?? 'schedule'}:week:${weekIndex}:${event.toolCallId}`,
          })
      : undefined,
    backgroundTask: {
      taskType: 'PLAN_WEEK',
      resultToolName: 'submit_plan_week',
      allowedToolNames: [...PLAN_WEEK_READ_TOOLS, 'report_plan_week_conflict'],
      completedToolNames,
      submitResult: () => {
        throw new Error('Use the weekly result tools.');
      },
    },
    signal,
  };
  const candidate = (input: Record<string, unknown>) => ({
    ...input,
    assessmentId: assessment.assessmentId,
    startWeek: weekIndex,
    endWeek: weekIndex,
    startDate: binding.startDate,
    scheduleConstraints: binding.scheduleConstraints,
  });
  const submit = buildAiTool<Record<string, unknown>, unknown>({
    name: 'submit_plan_week',
    description:
      'Submit this complete week for parsing and accumulated-plan validation. Correct reported errors and resubmit. An accepted result terminates the task.',
    applicableSkills: ['plan-week-planner'],
    requiresActiveSkill: true,
    kind: 'read',
    isReadOnly: true,
    isConcurrencySafe: false,
    cost: 'low',
    maxResultChars: 24_000,
    parameters: {
      type: 'object',
      additionalProperties: false,
      description: compactCoachPlanDraftToolParametersSchema.description,
      required: ['workouts'],
      properties: {
        sessionTemplates:
          compactCoachPlanDraftToolParametersSchema.properties.sessionTemplates,
        workouts: {
          ...compactCoachPlanDraftToolParametersSchema.properties.workouts,
          minItems: 0,
        },
      },
    },
    validateInput: (taskCtx, input) =>
      planStagePhaseTool.validateInput!(taskCtx, candidate(input)),
    async execute(taskCtx, input) {
      await planStagePhaseTool.execute(taskCtx, candidate(input));
      accepted = true;
      return { kind: 'coach_task_result_accepted', taskType: 'PLAN_WEEK' };
    },
  });
  const reportConflict = buildAiTool<{ reason: string }, unknown>({
    name: 'report_plan_week_conflict',
    description:
      'Return an actual strategy or hard-constraint conflict for the Coach to decide. Ordinary DSL or duration errors must be repaired locally.',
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
      properties: {
        reason: { type: 'string', minLength: 1, maxLength: 1_200 },
      },
    },
    async execute(_ctx, input) {
      conflict = input.reason;
      return { kind: 'coach_task_result_accepted', taskType: 'PLAN_WEEK' };
    },
  });
  const tools = args.tools
    .filter(
      (tool) =>
        PLAN_WEEK_READ_TOOLS.includes(tool.name) &&
        tool.kind !== 'mutation' &&
        tool.kind !== 'draft' &&
        tool.isReadOnly !== false,
    )
    .map((tool) => ({
      ...tool,
      applicableSkills: ['plan-week-planner'],
      requiresActiveSkill: true,
    }));
  const stream = streamCoachAnswer({
    ctx: isolated,
    activeSkill: getCoachSkillByName('plan-week-planner'),
    model: args.model,
    thinking: args.thinking,
    maxSteps: 6,
    tools: [...tools, submit, reportConflict],
    systemPrompt: (clock) => buildPlanWeekPlannerPrompt(ctx.lang, clock),
    messages: [
      {
        role: 'user',
        content: stableJson({
          assessmentId: assessment.assessmentId,
          goal: assessment.goalSummary,
          designSummary: assessment.designSummary,
          executionNotes: assessment.executionNotes,
          evidence: assessment.evidence,
          constraints: assessment.constraints,
          phase: assessment.phases?.find(
            (phase) =>
              phase.startWeek <= weekIndex && weekIndex <= phase.endWeek,
          ),
          weekTarget: assessment.weekTargets![weekIndex - 1],
          neighboringTargets: assessment.weekTargets!.slice(
            Math.max(0, weekIndex - 2),
            weekIndex + 1,
          ),
          binding,
          previousWeeks: summarizeScheduledWeeks(
            ctx,
            Math.max(1, weekIndex - 2),
          ),
        }),
      },
    ],
  });
  try {
    for await (const event of stream) {
      if (event.type === 'model_usage') args.onUsage(event);
      if (event.type === 'result' && event.is_error)
        return {
          status: 'FAILED',
          reason:
            'The weekly planner could not produce a validated week within its execution limit.',
        };
    }
    ctx.signal.throwIfAborted();
    if (signal.aborted)
      return {
        status: 'FAILED',
        reason: 'The weekly planning time limit was reached.',
      };
    if (conflict) return { status: 'NEEDS_DECISION', reason: conflict };
    if (
      accepted &&
      isolated.planSuitability?.stagedPhases?.completedThroughWeek === weekIndex
    )
      return {
        status: 'READY',
        accepted: isolated.planSuitability.stagedPhases,
      };
    return {
      status: 'FAILED',
      reason: 'The weekly planner did not submit an accepted result.',
    };
  } catch {
    ctx.signal.throwIfAborted();
    return {
      status: 'FAILED',
      reason: 'The weekly planner could not complete this week.',
    };
  }
}

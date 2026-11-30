import { isDeepStrictEqual } from 'node:util';
import type {
  EndurancePlanBlock,
  EnduranceWorkRestStep,
} from '@shared/endurance-workout-ir';
import { stableJson } from '../core/ai-common.util';
import { aiToolError, type AiToolContext } from '../core/tool.types';
import type {
  PlanCourse,
  PlanSessionIntent,
  PlanTaskFailure,
} from '../core/plan-week-state';
import { compactCoachPlanDraftToolParametersSchema } from '../core/tools/presentCoachPlanDraft.tool';
import { PLAN_SESSION_WORK_ROLES_CONTRACT_LINES } from '../core/prompt-contracts/plan-session-work-roles.contract';

type Input = {
  structureKind: PlanSessionIntent['structureKind'];
  text: string;
  name: string;
  notes: string;
  plannedSessionRpe?: number;
  sportDefinitionCode?: string;
};

function workSteps(blocks: EndurancePlanBlock[]) {
  const steps: Array<{
    kind?: string;
    seconds: number | null;
    meters: number | null;
    block: EnduranceWorkRestStep;
  }> = [];
  for (const block of blocks) {
    const count = block.type === 'repeat' ? block.count : 1;
    if (
      block.type === 'repeat' &&
      (block.until || !Number.isInteger(count) || count > 1000)
    )
      return undefined;
    const children = block.type === 'repeat' ? block.children : [block];
    for (let index = 0; index < count; index++)
      for (const child of children) {
        for (const step of child.steps)
          steps.push({
            kind: step.stepKind,
            seconds: step.durationMeta?.kind === 'TIME' ? step.duration : null,
            meters:
              step.durationMeta?.kind === 'DISTANCE'
                ? (step.durationMeta.value ?? step.duration) *
                  (step.durationMeta.unit === 'KILOMETERS' ? 1000 : 1)
                : null,
            block: step,
          });
      }
  }
  return steps;
}

/** Actual parsed dose is separate from the weekly planner's intended dose. */
export function summarizePlanCourse(ctx: AiToolContext, course: PlanCourse) {
  const definition = ctx.workoutDefinitions.resolve({
    kind: course.structureKind ?? 'ENDURANCE',
    version: 1,
    source: 'TEXT',
    text: course.text,
  });
  return summarizePrescription(definition, course.plannedSessionRpe);
}

function summarizePrescription(
  definition: ReturnType<AiToolContext['workoutDefinitions']['resolve']>,
  plannedSessionRpe?: number,
) {
  const steps =
    definition.structure.kind === 'ENDURANCE'
      ? workSteps(definition.structure.blocks)
      : undefined;
  const group = (selected: NonNullable<typeof steps>) => {
    const groups = new Map<
      string,
      {
        count: number;
        kind?: string;
        seconds: number | null;
        meters: number | null;
        target: EnduranceWorkRestStep['primaryTargetMeta'];
      }
    >();
    for (const step of selected) {
      const value = {
        kind: step.kind,
        seconds: step.seconds,
        meters: step.meters,
        target: step.block.primaryTargetMeta,
      };
      const key = stableJson(value);
      const existing = groups.get(key);
      if (existing) existing.count++;
      else groups.set(key, { ...value, count: 1 });
    }
    return [...groups.values()];
  };
  const work = steps?.filter((step) => step.kind === 'WORK');
  const auxiliary = steps?.filter((step) => step.kind === 'OTHER');
  return {
    durationMinutes:
      definition.summary.durationSeconds == null
        ? null
        : definition.summary.durationSeconds / 60,
    plannedSessionRpe,
    hardSession: definition.summary.hardSession,
    mainWorkMinutes:
      !work || work.some((s) => s.seconds == null)
        ? null
        : work.reduce((sum, s) => sum + s.seconds!, 0) / 60,
    mainWorkMeters:
      !work || work.some((s) => s.meters == null)
        ? null
        : work.reduce((sum, s) => sum + s.meters!, 0),
    auxiliaryWorkMinutes:
      !auxiliary || auxiliary.some((s) => s.seconds == null)
        ? null
        : auxiliary.reduce((sum, s) => sum + s.seconds!, 0) / 60,
    auxiliaryWorkMeters:
      !auxiliary || auxiliary.some((s) => s.meters == null)
        ? null
        : auxiliary.reduce((sum, s) => sum + s.meters!, 0),
    knownDistanceMeters:
      steps?.reduce((sum, s) => sum + (s.meters ?? 0), 0) ?? null,
    workBouts: work ? group(work) : undefined,
    auxiliaryBouts: auxiliary ? group(auxiliary) : undefined,
    preparationAndRecovery: steps
      ? group(steps.filter((s) => s.kind !== 'WORK' && s.kind !== 'OTHER'))
      : undefined,
    strength:
      definition.structure.kind === 'STRENGTH'
        ? definition.structure
        : undefined,
  };
}

function keyDoseRejection(
  message: string,
  intent: PlanSessionIntent,
  definition: ReturnType<AiToolContext['workoutDefinitions']['resolve']>,
  plannedSessionRpe?: number,
) {
  return {
    ...aiToolError(message, 'PLAN_SESSION_KEY_DOSE'),
    modelRepair: [message, ...PLAN_SESSION_WORK_ROLES_CONTRACT_LINES].join(
      '\n',
    ),
    diagnostics: {
      assigned: {
        keyWorkMinutes: intent.keyWorkMinutes,
        keyWorkMeters: intent.keyWorkMeters,
      },
      actual: summarizePrescription(definition, plannedSessionRpe),
    },
  };
}

export function validatePlanSession(
  ctx: AiToolContext,
  intent: PlanSessionIntent,
  input: Input,
  previous?: PlanTaskFailure,
) {
  if (input.structureKind !== intent.structureKind)
    return aiToolError(
      'Retain the assigned workout grammar.',
      'PLAN_SESSION_INTENT_INVALID',
    );
  if (!input.notes.trim() || input.notes.trim() === input.text.trim())
    return aiToolError(
      'Explain the complete course in natural-language notes.',
      'WORKOUT_NOTES_REQUIRED',
    );
  let definition: ReturnType<AiToolContext['workoutDefinitions']['resolve']>;
  try {
    definition = ctx.workoutDefinitions.resolve({
      kind: input.structureKind,
      version: 1,
      source: 'TEXT',
      text: input.text,
    });
  } catch (error) {
    return aiToolError(
      `Repair the workout grammar: ${error instanceof Error ? error.message : 'invalid DSL'}`,
      'INVALID_WORKOUT_PRESCRIPTION',
    );
  }
  const seconds = definition.summary.durationSeconds;
  if (
    !ctx.planGenerationFirst && seconds != null &&
    (seconds / 60 < intent.durationMinutes.min ||
      seconds / 60 > intent.durationMinutes.max)
  )
    return aiToolError(
      `Complete course duration is ${seconds == null ? 'unknown' : seconds / 60} minutes; assigned range is ${intent.durationMinutes.min}–${intent.durationMinutes.max}. Recalculate the complete course while preserving protected dose and recovery.`,
      'PLAN_SESSION_DURATION',
    );
  if (definition.structure.kind === 'ENDURANCE') {
    if (!ctx.planGenerationFirst && input.plannedSessionRpe == null)
      return aiToolError(
        'Set whole-session plannedSessionRpe from 1 to 10.',
        'PLAN_SESSION_RPE_REQUIRED',
      );
    const steps = workSteps(definition.structure.blocks);
    const work = steps?.filter((step) => step.kind === 'WORK');
    if (!ctx.planGenerationFirst && intent.keyWorkMinutes) {
      const timedWork = work?.filter(step => step.seconds != null);
      if (!timedWork?.length)
        return keyDoseRejection(
          'Protected timed key work needs exactly measurable WORK steps.',
          intent,
          definition,
          input.plannedSessionRpe,
        );
      const minutes = timedWork.reduce((sum, step) => sum + step.seconds!, 0) / 60;
      if (
        minutes < intent.keyWorkMinutes.min ||
        minutes > intent.keyWorkMinutes.max
      )
        return keyDoseRejection(
          `Protected main WORK is ${minutes} minutes; retain ${intent.keyWorkMinutes.min}–${intent.keyWorkMinutes.max}. Adjust only declared surrounding parts.`,
          intent,
          definition,
          input.plannedSessionRpe,
        );
    }
    if (!ctx.planGenerationFirst && intent.keyWorkMeters) {
      const distanceWork = work?.filter(step => step.meters != null);
      if (!distanceWork?.length)
        return keyDoseRejection(
          'Protected distance work needs measurable distance WORK steps.',
          intent,
          definition,
          input.plannedSessionRpe,
        );
      const meters = distanceWork.reduce((sum, step) => sum + step.meters!, 0);
      if (
        meters < intent.keyWorkMeters.min ||
        meters > intent.keyWorkMeters.max
      )
        return keyDoseRejection(
          `Protected main WORK is ${meters} meters; retain ${intent.keyWorkMeters.min}–${intent.keyWorkMeters.max}.`,
          intent,
          definition,
          input.plannedSessionRpe,
        );
    }
    if (!ctx.planGenerationFirst && intent.intervals) {
      const spec = intent.intervals;
      const matchesBout = (step: NonNullable<typeof steps>[number]) => {
        const value = spec.workSeconds ? step.seconds : step.meters;
        const range = spec.workSeconds ?? spec.workMeters!;
        return step.kind === 'WORK' && value != null && value >= range.min && value <= range.max;
      };
      const bouts = steps?.filter(matchesBout);
      if (
        !bouts ||
        bouts.length !== spec.count
      )
        return aiToolError(
          'Retain the allocated number and duration of key work bouts.',
          'PLAN_SESSION_INTERVAL_DOSE',
        );
      const workIndexes = steps!.flatMap((step, index) =>
        matchesBout(step) ? [index] : [],
      );
      for (let i = 1; i < workIndexes.length; i++) {
        const between = steps!.slice(workIndexes[i - 1] + 1, workIndexes[i]);
        const seconds = between.reduce(
          (sum, step) => sum + (step.seconds ?? 0),
          0,
        );
        if (
          between.some((step) => step.seconds == null || step.kind === 'WORK') ||
          seconds < spec.recoverySeconds.min ||
          seconds > spec.recoverySeconds.max
        )
          return aiToolError(
            'Retain the allocated between-bout recovery.',
            'PLAN_SESSION_RECOVERY_DOSE',
          );
      }
    }
    if (!ctx.planGenerationFirst && previous?.protectedCandidate?.text) {
      const original = ctx.workoutDefinitions.resolve({
        kind: 'ENDURANCE',
        version: 1,
        source: 'TEXT',
        text: String(previous.protectedCandidate.text),
      });
      const old =
        original.structure.kind === 'ENDURANCE'
          ? workSteps(original.structure.blocks)
          : undefined;
      const canChange = (kind?: string) =>
        kind === 'WARMUP'
          ? intent.adjustableParts.includes('WARMUP')
          : kind === 'COOLDOWN'
            ? intent.adjustableParts.includes('COOLDOWN')
            : kind === 'WORK' &&
              ['EASY_ENDURANCE', 'LONG_ENDURANCE', 'RECOVERY'].includes(
                intent.sessionType,
              ) &&
              intent.adjustableParts.includes('EASY_WORK');
      if (
        !old ||
        !steps ||
        old.length !== steps.length ||
        old.some((step, i) => {
          if (step.kind !== steps[i].kind) return true;
          const stripDuration = (value: unknown) => {
            const {
              duration: _duration,
              durationMeta,
              ...rest
            } = value as Record<string, unknown>;
            const { value: _value, ...meta } = (durationMeta ?? {}) as Record<
              string,
              unknown
            >;
            return { ...rest, durationMeta: meta };
          };
          return canChange(step.kind)
            ? !isDeepStrictEqual(
                stripDuration(step.block),
                stripDuration(steps[i].block),
              )
            : !isDeepStrictEqual(step.block, steps[i].block);
        })
      )
        return aiToolError(
          'The week repair changes protected work, recovery, targets or course structure. Change only the declared adjustable parts, or report a strategy conflict.',
          'PLAN_SESSION_PROTECTED_PART',
        );
    }
  }
  if (
    !ctx.planGenerationFirst && definition.structure.kind !== 'ENDURANCE' &&
    previous?.protectedCandidate?.text
  ) {
    const original = ctx.workoutDefinitions.resolve({
      kind: input.structureKind,
      version: 1,
      source: 'TEXT',
      text: String(previous.protectedCandidate.text),
    });
    if (!isDeepStrictEqual(original.structure, definition.structure))
      return aiToolError(
        'This course has no adjustable prescription parts. Preserve its exercises, sets, loads and rests, or report a strategy conflict.',
        'PLAN_SESSION_PROTECTED_PART',
      );
  }
  return { ok: true as const };
}

const courseProperties =
  compactCoachPlanDraftToolParametersSchema.properties.sessionTemplates.items
    .properties;
export const planCourseInputSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['sessionId', 'structureKind', 'text', 'name', 'notes'],
  properties: {
    sessionId: { type: 'string', minLength: 1, maxLength: 48 },
    structureKind: courseProperties.structureKind,
    text: courseProperties.text,
    name: courseProperties.name,
    notes: courseProperties.notes,
    plannedSessionRpe: courseProperties.plannedSessionRpe,
    sportDefinitionCode: courseProperties.sportDefinitionCode,
  },
} as const;
export type PlanCourseSubmission = Input & { sessionId: string };

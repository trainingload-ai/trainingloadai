import { ConflictException } from '@nestjs/common';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';

type Input = { draftId: string; revision: number; userRequest: string };
type Output = {
  kind: 'pending_course_addition_undone';
  draftId: string;
  revision: number;
  state: 'DISCARDED';
};

/** Cancel retained additions from the former draft surface without publishing or deleting a course. */
export const pendingCourseAdditionUndoTool: AiToolDef<Input, Output> =
  buildAiTool({
    name: 'plan.pending_addition_undo',
    description:
      'Undo an existing pending course addition listed in the current pending-change snapshot when the athlete rejects or cancels it. This only discards that never-published addition; it does not delete a published course, affect other pending changes, create a replacement or reschedule anything. Use plan.calendar_edit UNDO for additions in the shared calendar draft. Read the exact id/revision first and quote the current athlete request unchanged.',
    kind: 'draft',
    cost: 'low',
    isReadOnly: false,
    isConcurrencySafe: false,
    applicableSkills: ['plan-builder', 'plan-followup', 'workout-management'],
    isEnabled: async (ctx) =>
      hasSignedInUser(ctx) &&
      !ctx.backgroundTask &&
      !ctx.athleteState &&
      !ctx.calendarScheduleOnly &&
      !ctx.planWeekTask &&
      typeof ctx.planService?.transitionIndependentWorkoutDraft === 'function',
    checkPermissions: requireSignedInUser,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['draftId', 'revision', 'userRequest'],
      properties: {
        draftId: { type: 'string', minLength: 1 },
        revision: { type: 'integer', minimum: 1 },
        userRequest: {
          type: 'string',
          minLength: 1,
          description:
            'Exact full current user message rejecting this pending addition.',
        },
      },
    },
    validateInput: (ctx, input) => {
      if (
        !ctx.currentUserPrompt?.trim() ||
        input.userRequest !== ctx.currentUserPrompt
      )
        return aiToolError(
          'Quote the exact current request to cancel this pending addition.',
          'INVALID_INPUT',
        );
      return { ok: true };
    },
    execute: async (ctx, input) => {
      const draft = await ctx.planService.transitionIndependentWorkoutDraft(
        ctx.session.user.id,
        input.draftId,
        {
          action: 'DISCARD',
          expectedRevision: input.revision,
        },
      );
      if (draft.state !== 'DISCARDED')
        throw new ConflictException('Pending addition was not cancelled');
      return {
        kind: 'pending_course_addition_undone',
        draftId: draft.id,
        revision: draft.revision,
        state: 'DISCARDED',
      };
    },
  });

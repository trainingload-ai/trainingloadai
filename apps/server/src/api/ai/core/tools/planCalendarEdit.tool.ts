import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  hasCalendarConflictApproval,
  hasCurrentCalendarConfirmation,
} from '../calendar-draft-confirmation';
import { createHash } from 'node:crypto';
import type { PlanCalendarEdit } from '@shared/plan-proposal';
import {
  calendarCourseEditsSchema,
  validatedCalendarCourseEdits,
} from './calendar-course-edits';
import type {
  CalendarDraftOperation,
  CalendarWorkingDraft,
} from '@shared/plan-calendar-draft';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';

type Input = {
  action: 'READ' | 'EDIT' | 'REVIEW' | 'RESUME' | 'UNDO' | 'CONFIRM';
  planId: string;
  draftId?: string;
  revision?: number;
  operation?: CalendarDraftOperation;
  edits?: PlanCalendarEdit[];
  workoutIds?: string[];
  userConfirmation?: string;
  conflictAcknowledgement?: string;
};
const weekdays = {
  type: 'array',
  minItems: 1,
  maxItems: 7,
  uniqueItems: true,
  items: { type: 'integer', minimum: 1, maximum: 7 },
};
export const planCalendarEditTool: AiToolDef<
  Input,
  CalendarWorkingDraft & { requestedAction?: Input['action'] }
> = buildAiTool({
  name: 'plan.calendar_edit',
  aliases: ['plan_calendar_edit'],
  kind: 'draft',
  isReadOnly: false,
  isConcurrencySafe: false,
  cost: 'low',
  description:
    'One durable calendar working draft per plan across conversations. READ first to recover it. RESUME continues a frozen interrupted operation without selecting or postponing courses again. All course reads, additions, deletions and updates target the athlete’s single current plan; there is no inside/outside-plan distinction. EDIT uses edits for ADD/UPDATE/DELETE (single or batch, complete prescriptions) or operation for server-selected date changes/deletions. It merges into this same shared draft and streams progress to the calendar. READ restores retained unconfirmed additions. Move a pending ADD with UPDATE using its candidateKey as workoutId, expectedRevision=0 and the new targetDate; it remains one ADD, never a new candidate. REVIEW checks adjacent courses, weekly impact and plan rules for the whole draft. CONFIRM applies the existing draft after explicit current-turn user approval; quote the full user message in userConfirmation. The existing draft must already be READY after the coaching assessment; use the same confirmation service as the calendar button. Do not treat choosing a weekday or asking about the schedule as approval. On review failure preserve the draft, explain the issues and stop repeating unchanged requests.',
  applicableSkills: [
    'plan-builder',
    'plan-followup',
    'workout-management',
    'plan-week-review',
  ],
  isEnabled: async (ctx) => hasSignedInUser(ctx) && Boolean(ctx.calendarDrafts),
  checkPermissions: requireSignedInUser,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['action', 'planId'],
    properties: {
      action: {
        type: 'string',
        enum: ['READ', 'EDIT', 'REVIEW', 'RESUME', 'UNDO', 'CONFIRM'],
      },
      planId: { type: 'string', minLength: 1 },
      draftId: { type: 'string' },
      userConfirmation: {
        type: 'string',
        description:
          'Exact full current user message authorizing application of this existing draft. Required for CONFIRM; never paraphrase or quote an earlier turn.',
      },
      conflictAcknowledgement: {
        type: 'string',
        pattern: '^[a-f0-9]{64}$',
        description:
          'The current calendarContext.confirmationToken, only after explaining its exact date conflicts and receiving a separate current user message explicitly accepting those conflicts.',
      },
      revision: { type: 'integer', minimum: 1 },
      workoutIds: {
        type: 'array',
        minItems: 1,
        maxItems: 2000,
        items: { type: 'string' },
      },
      edits: calendarCourseEditsSchema,
      operation: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'selection'],
        properties: {
          kind: {
            type: 'string',
            enum: ['MOVE', 'DELETE', 'POSTPONE'],
          },
          selection: {
            type: 'object',
            additionalProperties: false,
            properties: {
              workoutIds: {
                type: 'array',
                minItems: 1,
                maxItems: 2000,
                uniqueItems: true,
                items: { type: 'string' },
              },
              from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
              to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
              weekdays,
              sportTypes: {
                type: 'array',
                items: { type: 'string' },
                maxItems: 20,
              },
            },
          },
          targetDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
          targetWeekdays: weekdays,
          days: { type: 'integer', minimum: 1, maximum: 366 },
          fixedRestWeekdays: {
            ...weekdays,
            minItems: 0,
            description:
              'Only when the athlete explicitly changed their recurring availability; include the complete confirmed set, never infer from the selected workouts.',
          },
        },
      },
    },
  },
  validateInput: (ctx, input) => {
    if (input.operation?.kind === 'SKIP')
      return {
        ok: false,
        code: 'INVALID_INPUT',
        message: 'Courses have no skipped status. Use DELETE to propose removing a course, or move it to another date.',
      };
    if (
      input.action === 'CONFIRM' &&
      !hasCurrentCalendarConfirmation(
        ctx.currentUserPrompt,
        input.userConfirmation ?? '',
      )
    )
      return {
        ok: false,
        code: 'CONFIRMATION_REQUIRED',
        message:
          'Ask for explicit confirmation in this conversation; calendar clicking is optional.',
      };
    return input.action === 'READ' ||
      (input.draftId &&
        input.revision &&
        (input.action !== 'EDIT' ||
          Boolean(input.operation) !== Boolean(input.edits?.length)) &&
        (input.action !== 'UNDO' || input.workoutIds?.length))
      ? { ok: true }
      : {
          ok: false,
          code: 'CALENDAR_DRAFT_READ_REQUIRED',
          message:
            'READ the current working draft, then provide its id and revision.',
        };
  },
  maxResultChars: 8000,
  summarizeForModel: ({ output }) => ({
    id: output.id,
    planId: output.planId,
    revision: output.revision,
    requestedAction: output.requestedAction,
    stage: output.stage,
    coachAssessmentComplete: output.review?.coachAssessmentComplete,
    changes: output.edits.length,
    progress: output.progress,
    issues: output.issues,
    calendarContext: output.calendarContext,
    timeContext: output.timeContext,
    rollover: output.rollover,
    edits: output.edits.map((e) =>
      e.kind === 'ADD'
        ? { kind: e.kind, id: e.candidateKey, candidateKey: e.candidateKey, expectedRevision: 0, date: e.targetDate }
        : {
            kind: e.kind,
            id: e.workoutId,
            ...(e.kind === 'UPDATE' ? { date: e.targetDate } : {}),
          },
    ),
    unfinished: Boolean(output.operation),
    ...(output.rollover
      ? {
          dateReminder:
            'The date rollover automatically discarded these past-date changes and advanced the shared revision. Briefly remind the athlete when relevant; all conversations show this same current draft. Never restore or confirm the old revision.',
        }
      : {}),
    instruction:
      output.stage !== 'APPLIED' && output.calendarContext?.conflicts.length
        ? 'Explain the real dated rest/illness/injury/vacation/competition conflicts and ask for separate explicit conflict approval. A generic approval or choosing a weekday is not conflict acceptance.'
        : output.stage === 'NEEDS_ATTENTION'
          ? 'The draft is retained. Explain these issues; do not repeat REVIEW without changing the failing content.'
          : output.stage === 'APPLIED'
            ? 'These changes are applied to the published schedule. Confirm completion in the conversation; do not ask for another calendar click.'
            : output.stage === 'READY' &&
                output.review?.coaching &&
                !output.review.coachAssessmentComplete
              ? 'Validation passed, but the coaching reply has not completed. Explain the assessment in this turn. If the previous coaching attempt failed, REVIEW again and deliver its result before asking for confirmation.'
              : output.stage === 'READY'
                ? 'The draft is ready. The athlete can confirm in this conversation or with the calendar button; do not claim it is applied yet.'
                : 'Continue this current draft; never recreate already completed operations.',
  }),
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    const drafts = ctx.calendarDrafts!;
    const primary = await ctx.planService.getActivePlan(userId);
    if (primary.plan?.id !== input.planId)
      throw new BadRequestException(
        'Use plan.active to read the athlete’s single current plan before editing courses',
      );
    const event = async (
      draft: CalendarWorkingDraft,
      status: 'running' | 'completed' = 'running',
    ) =>
      ctx.onActivity?.({
        key: `calendar-edit:${draft.id}`,
        kind: 'tool',
        status,
        labelKey: 'calendarEditing',
        toolName: 'plan.calendar_edit',
        calendarEdit: {
          planId: input.planId,
          title: draft.title,
          initialDate:
            draft.edits.flatMap((e) =>
              e.kind === 'UPDATE' ? [e.targetDate] : [],
            )[0] ??
            ctx.currentTurnCalendar?.date ??
            new Date().toISOString().slice(0, 10),
        },
      });
    if (input.action === 'READ') {
      const draft =
        (await drafts.current(userId, input.planId)) ??
        (await drafts.begin(userId, input.planId));
      await event(draft, 'completed');
      return { ...draft, requestedAction: 'READ' as const };
    }
    if (input.action === 'CONFIRM') {
      if (
        !hasCurrentCalendarConfirmation(
          ctx.currentUserPrompt,
          input.userConfirmation ?? '',
        )
      )
        throw new BadRequestException({
          code: 'CONFIRMATION_REQUIRED',
          message: 'Explicit current-turn confirmation is required.',
        });
      const current = await drafts.current(userId, input.planId);
      if (!current) {
        const applied = await drafts.confirm(
          userId,
          input.planId,
          input.draftId!,
          input.revision!,
        );
        await event(applied, 'completed');
        return applied;
      }
      if (current.id !== input.draftId || current.revision !== input.revision)
        throw new ConflictException({
          code: 'CALENDAR_DRAFT_CHANGED',
          message: 'READ the current working draft before confirming.',
        });
      if (
        !current.edits.length ||
        ['ARRANGING', 'CHECKING'].includes(current.stage)
      )
        throw new ConflictException({
          code: 'CALENDAR_DRAFT_BUSY',
          message: 'Finish preparing the draft before asking for confirmation.',
        });
      if (
        !ctx.currentTurnStartedAt ||
        Date.parse(current.updatedAt) > ctx.currentTurnStartedAt.getTime()
      )
        throw new ConflictException({
          code: 'CONFIRMATION_REQUIRED',
          message:
            'The draft changed during this turn. Show the new changes and ask for confirmation in the conversation.',
        });
      if (current.stage !== 'READY')
        throw new ConflictException({
          code: 'CALENDAR_REVIEW_REQUIRED',
          message:
            'Assess the saved changes in this conversation first, explain the result, then ask for confirmation.',
        });
      if (
        current.calendarContext?.conflicts.length &&
        !hasCalendarConflictApproval(ctx.currentUserPrompt)
      )
        throw new ConflictException({
          code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED',
          message:
            'Explain the dated conflicts and ask the athlete to explicitly accept them before confirming.',
          calendarContext: current.calendarContext,
        });
      const result = await drafts.confirm(
        userId,
        input.planId,
        current.id,
        current.revision,
        input.conflictAcknowledgement,
      );
      await event(result, 'completed');
      return result;
    }
    if (input.action === 'UNDO') {
      const result = await drafts.undo(
        userId,
        input.planId,
        input.draftId!,
        input.revision!,
        input.workoutIds!,
      );
      await event(result, 'completed');
      return { ...result, requestedAction: 'UNDO' as const };
    }
    if (input.action === 'RESUME') {
      const result = await drafts.resume(
        userId,
        input.planId,
        input.draftId!,
        input.revision!,
        (d) => event(d),
        ctx.signal,
        ctx.mutationRun,
      );
      await event(result, 'completed');
      return result;
    }
    if (input.action === 'REVIEW') {
      const current = await drafts.current(userId, input.planId);
      if (current) await event(current);
      const result = await drafts.review(
        userId,
        input.planId,
        input.draftId!,
        input.revision!,
        ctx.mutationRun,
      );
      await event(result, 'completed');
      return result;
    }
    if (input.edits?.length) {
      if (
        ctx.backgroundTask ||
        ctx.calendarScheduleOnly ||
        (ctx.athleteStateSafetyMode === 'HIGH_CONCERN' &&
          input.edits.some(
            (edit) =>
              edit.kind === 'ADD' || (edit.kind === 'UPDATE' && edit.workout),
          ))
      )
        throw new BadRequestException(
          'Course prescriptions require an eligible athlete conversation',
        );
      if (input.action !== 'EDIT' || input.operation)
        throw new BadRequestException(
          'Choose edits or a selection operation for EDIT',
        );
      const draft = await drafts.patch(
        userId,
        input.planId,
        input.draftId!,
        input.revision!,
        validatedCalendarCourseEdits(input.edits),
      );
      await event(draft, 'completed');
      return draft;
    }
    const key = createHash('sha256')
      .update(
        JSON.stringify([
          ctx.currentUserMessageId ?? ctx.mutationRun?.runId ?? ctx.sid,
          input.operation,
        ]),
      )
      .digest('hex');
    const draft = await drafts.operate(
      userId,
      input.planId,
      input.draftId!,
      input.revision!,
      key,
      input.operation!,
      (d) => event(d),
      ctx.signal,
    );
    await event(draft, 'completed');
    return draft;
  },
});

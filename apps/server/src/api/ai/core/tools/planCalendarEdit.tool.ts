import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  calendarCourseEditsSchema,
  validatedCalendarCourseEdits,
  type CalendarToolCourseEdit,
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
import { extractDurationMinutes } from './plan-schedule-view.shared';

type OperationSelectionInput = CalendarDraftOperation['selection'] & {
  draftItemIds?: string[];
};

type OperationInput = Omit<CalendarDraftOperation, 'selection'> & {
  selection: OperationSelectionInput;
};

type Input = {
  action: 'READ' | 'EDIT' | 'REVIEW' | 'RESUME' | 'CANCEL_DRAFT_ITEM' | 'UNDO';
  planId: string;
  draftId?: string;
  revision?: number;
  operation?: OperationInput;
  edits?: CalendarToolCourseEdit[];
  workoutIds?: string[];
  draftItemIds?: string[];
  workoutId?: string;
  draftItemId?: string;
};

const weekdays = {
  type: 'array',
  minItems: 1,
  maxItems: 7,
  uniqueItems: true,
  items: { type: 'integer', minimum: 1, maximum: 7 },
};

function collectCancelIds(input: Input): string[] {
  const ids = [
    ...(input.draftItemIds ?? []),
    ...(input.workoutIds ?? []),
    ...(input.draftItemId ? [input.draftItemId] : []),
    ...(input.workoutId ? [input.workoutId] : []),
  ]
    .map((id) => id.trim())
    .filter(Boolean);
  return [...new Set(ids)];
}

type DraftWorkoutSnapshot = {
  name?: string | null;
  sportType?: string | null;
  scheduledDate?: string | null;
  plannedDurationSeconds?: number | null;
  summary?: { durationSeconds?: number | null } | null;
};

function summarizeDraftEdit(
  output: CalendarWorkingDraft,
  edit: CalendarWorkingDraft['edits'][number],
) {
  const itemId = edit.kind === 'ADD' ? edit.candidateKey : edit.workoutId;
  const before = output.workouts?.[itemId] as DraftWorkoutSnapshot | undefined;
  const after = output.afterWorkouts?.[itemId] as
    | DraftWorkoutSnapshot
    | undefined;
  const name =
    (edit.kind === 'ADD' || edit.kind === 'UPDATE'
      ? edit.workout?.name
      : undefined) ??
    after?.name ??
    before?.name ??
    null;
  const sportType =
    (edit.kind === 'ADD' || edit.kind === 'UPDATE'
      ? edit.workout?.sportType
      : undefined) ??
    after?.sportType ??
    before?.sportType ??
    null;
  const originalDate =
    edit.kind === 'ADD'
      ? null
      : (before?.scheduledDate?.slice(0, 10) ?? null);
  const targetDate =
    edit.kind === 'ADD' || edit.kind === 'UPDATE' ? edit.targetDate : null;
  const durationMinutes =
    extractDurationMinutes({
      plannedDurationSeconds: after?.plannedDurationSeconds,
      summary: after?.summary,
    }) ??
    extractDurationMinutes({
      plannedDurationSeconds: before?.plannedDurationSeconds,
      summary: before?.summary,
    });
  const conflicts = targetDate
    ? (output.calendarContext?.conflicts ?? []).filter(
        (c) => c.date === targetDate,
      )
    : [];
  const summaryKind =
    edit.kind === 'UPDATE' && edit.intent === 'MOVE' && !edit.workout
      ? 'MOVE'
      : edit.kind;

  return {
    itemId,
    ...(edit.kind === 'ADD'
      ? { draftItemId: edit.candidateKey, candidateKey: edit.candidateKey }
      : { workoutId: edit.workoutId }),
    kind: summaryKind,
    name,
    sportType,
    originalDate,
    targetDate,
    durationMinutes,
    conflicts,
  };
}

function summarizeInstruction(
  output: CalendarWorkingDraft & { requestedAction?: Input['action'] },
): string {
  if (output.warnings?.length) {
    return 'WARNING: A similar pending ADD already exists in this draft. Check warnings[].existingDraftItemId — if you intended to move or revise that pending workout, cancel the duplicate with CANCEL_DRAFT_ITEM and use MOVE/UPDATE with the existing draftItemId.';
  }
  if (output.stage === 'APPLIED') {
    return 'These changes are already applied to the published schedule. Confirm completion concisely in prose.';
  }
  if (output.stage === 'NEEDS_ATTENTION') {
    return 'The draft is retained but blocked by validation issues. Explain the specific issues and offer a concrete fix or alternative; do not ask the athlete to click a disabled confirm button or repeat REVIEW unchanged.';
  }
  if (
    (output.requestedAction === 'CANCEL_DRAFT_ITEM' ||
      output.requestedAction === 'UNDO') &&
    output.edits.length === 0
  ) {
    return 'The selected pending changes were cancelled and no pending edits remain. The published schedule is unchanged.';
  }
  if (output.stage === 'READY' && output.calendarContext?.conflicts.length) {
    return 'The draft is ready with dated calendar conflicts. Explain the exact conflict dates, reasons, and coaching trade-offs factually. Keep the athlete’s markers untouched and guide the athlete to click "Confirm changes" in the confirmation bar below (which will present a conflict confirmation dialog) or tell you a different date. Never ask the athlete to reply with a text confirmation phrase.';
  }
  if (output.stage === 'READY') {
    return 'The draft is ready. Briefly explain what changed, why, and any material load/recovery impact, then guide the athlete to click "Confirm changes" in the confirmation bar below. Never claim changes are applied yet and never ask for a text confirmation phrase.';
  }
  return 'Continue this current draft; never recreate already completed operations.';
}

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
    'One durable calendar working draft for the athlete’s single active primary plan across conversations. Always read plan.schedule_view / plan.day_view and READ the draft first. EDIT stages ADD, MOVE, UPDATE, DELETE, or CANCEL_DRAFT_ITEM changes and automatically validates the draft into READY or NEEDS_ATTENTION. MOVE and UPDATE accept either a published workoutId or a pending draftItemId (updating a PENDING_ADD in place so it stays one item with no leftover old date). CANCEL_DRAFT_ITEM (alias UNDO) removes selected pending draft items by draftItemId or workoutId without touching the published schedule. There is NO CONFIRM action: pending changes are committed ONLY when the athlete clicks the confirmation button in the UI.',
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
        enum: ['READ', 'EDIT', 'REVIEW', 'RESUME', 'CANCEL_DRAFT_ITEM', 'UNDO'],
      },
      planId: { type: 'string', minLength: 1 },
      draftId: { type: 'string' },
      revision: { type: 'integer', minimum: 1 },
      draftItemId: {
        type: 'string',
        minLength: 1,
        description:
          'Single pending draft item id to withdraw when action is CANCEL_DRAFT_ITEM or UNDO.',
      },
      draftItemIds: {
        type: 'array',
        minItems: 1,
        maxItems: 2000,
        items: { type: 'string' },
        description:
          'Pending draft item ids to withdraw when action is CANCEL_DRAFT_ITEM or UNDO.',
      },
      workoutId: {
        type: 'string',
        minLength: 1,
        description:
          'Single workout id whose pending edit should be withdrawn when action is CANCEL_DRAFT_ITEM or UNDO.',
      },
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
              draftItemIds: {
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
  validateInput: (_ctx, input) => {
    if ((input as { action?: string }).action === 'CONFIRM') {
      return {
        ok: false,
        code: 'UI_CONFIRMATION_ONLY',
        message:
          'Pending calendar changes can only be confirmed when the athlete clicks the confirmation button in the UI. Do not confirm from chat text.',
      };
    }
    if (input.operation?.kind === 'SKIP') {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        message:
          'Courses have no skipped status. Use DELETE to propose removing a course, or MOVE to reschedule it.',
      };
    }
    if (input.action === 'READ') return { ok: true };
    if (!input.draftId || !input.revision) {
      return {
        ok: false,
        code: 'CALENDAR_DRAFT_READ_REQUIRED',
        message:
          'READ the current working draft, then provide its id and revision.',
      };
    }
    if (input.action === 'EDIT') {
      return Boolean(input.operation) !== Boolean(input.edits?.length)
        ? { ok: true }
        : {
            ok: false,
            code: 'INVALID_INPUT',
            message: 'Provide either edits or operation for EDIT.',
          };
    }
    if (input.action === 'CANCEL_DRAFT_ITEM' || input.action === 'UNDO') {
      return collectCancelIds(input).length > 0
        ? { ok: true }
        : {
            ok: false,
            code: 'INVALID_INPUT',
            message:
              'Provide draftItemId/draftItemIds or workoutId/workoutIds to cancel pending items.',
          };
    }
    return { ok: true };
  },
  maxResultChars: 10_000,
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
    ...(output.warnings?.length
      ? {
          warning: output.warnings[0].code,
          warnings: output.warnings,
        }
      : {}),
    calendarContext: output.calendarContext,
    timeContext: output.timeContext,
    rollover: output.rollover,
    edits: output.edits.map((edit) => summarizeDraftEdit(output, edit)),
    unfinished: Boolean(output.operation),
    ...(output.rollover
      ? {
          dateReminder:
            'The date rollover automatically discarded these past-date changes and advanced the shared revision. Briefly remind the athlete when relevant; all conversations show this same current draft.',
        }
      : {}),
    instruction: summarizeInstruction(output),
  }),
  execute: async (ctx, input) => {
    if ((input as { action?: string }).action === 'CONFIRM') {
      throw new BadRequestException({
        code: 'UI_CONFIRMATION_ONLY',
        message:
          'Pending calendar changes can only be confirmed via the UI confirmation button.',
      });
    }
    const userId = ctx.session.user.id;
    const drafts = ctx.calendarDrafts!;
    const primary = await ctx.planService.getActivePlan(userId);
    if (primary.plan?.id !== input.planId) {
      throw new BadRequestException(
        'Use plan.active to read the athlete’s single current plan before editing courses',
      );
    }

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
              e.kind === 'ADD' || e.kind === 'UPDATE' ? [e.targetDate] : [],
            )[0] ??
            ctx.currentTurnCalendar?.date ??
            new Date().toISOString().slice(0, 10),
        },
      });

    const autoReviewIfReady = async (
      draft: CalendarWorkingDraft,
    ): Promise<CalendarWorkingDraft> => {
      if (
        draft.stage === 'EDITING' &&
        draft.edits.length > 0 &&
        typeof drafts.review === 'function'
      ) {
        const reviewed = await drafts.review(
          userId,
          input.planId,
          draft.id,
          draft.revision,
          ctx.mutationRun,
        );
        return draft.warnings?.length && !reviewed.warnings?.length
          ? { ...reviewed, warnings: draft.warnings }
          : reviewed;
      }
      return draft;
    };

    if (input.action === 'READ') {
      const draft =
        (await drafts.current(userId, input.planId)) ??
        (await drafts.begin(userId, input.planId));
      await event(draft, 'completed');
      return { ...draft, requestedAction: 'READ' as const };
    }

    if (input.action === 'CANCEL_DRAFT_ITEM' || input.action === 'UNDO') {
      const cancelIds = collectCancelIds(input);
      if (!cancelIds.length) {
        throw new BadRequestException(
          'Provide draftItemId/draftItemIds or workoutId/workoutIds to cancel pending items.',
        );
      }
      const undone = await drafts.undo(
        userId,
        input.planId,
        input.draftId!,
        input.revision!,
        cancelIds,
      );
      const finalDraft = await autoReviewIfReady(undone);
      await event(finalDraft, 'completed');
      return { ...finalDraft, requestedAction: input.action };
    }

    if (input.action === 'RESUME') {
      const resumed = await drafts.resume(
        userId,
        input.planId,
        input.draftId!,
        input.revision!,
        (d) => event(d),
        ctx.signal,
        ctx.mutationRun,
      );
      const finalDraft = await autoReviewIfReady(resumed);
      await event(finalDraft, 'completed');
      return { ...finalDraft, requestedAction: 'RESUME' as const };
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
      return { ...result, requestedAction: 'REVIEW' as const };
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
      ) {
        throw new BadRequestException(
          'Course prescriptions require an eligible athlete conversation',
        );
      }
      if (input.action !== 'EDIT' || input.operation) {
        throw new BadRequestException(
          'Choose edits or a selection operation for EDIT',
        );
      }
      const { patchEdits, cancelDraftItemIds } = validatedCalendarCourseEdits(
        input.edits,
      );
      let draft: CalendarWorkingDraft | undefined;
      let currentRevision = input.revision!;
      if (cancelDraftItemIds.length) {
        draft = await drafts.undo(
          userId,
          input.planId,
          input.draftId!,
          currentRevision,
          cancelDraftItemIds,
        );
        currentRevision = draft.revision;
      }
      if (patchEdits.length) {
        draft = await drafts.patch(
          userId,
          input.planId,
          input.draftId!,
          currentRevision,
          patchEdits,
        );
      }
      const finalDraft = await autoReviewIfReady(draft!);
      await event(finalDraft, 'completed');
      return { ...finalDraft, requestedAction: 'EDIT' as const };
    }

    const selection = input.operation!.selection;
    const mergedWorkoutIds = [
      ...(selection.workoutIds ?? []),
      ...(selection.draftItemIds ?? []),
    ];
    const normalizedOperation: CalendarDraftOperation = {
      ...input.operation!,
      selection: {
        ...(mergedWorkoutIds.length
          ? { workoutIds: [...new Set(mergedWorkoutIds)] }
          : {}),
        ...(selection.from ? { from: selection.from } : {}),
        ...(selection.to ? { to: selection.to } : {}),
        ...(selection.weekdays ? { weekdays: selection.weekdays } : {}),
        ...(selection.sportTypes ? { sportTypes: selection.sportTypes } : {}),
      },
    };
    const key = createHash('sha256')
      .update(
        JSON.stringify([
          ctx.currentUserMessageId ?? ctx.mutationRun?.runId ?? ctx.sid,
          normalizedOperation,
        ]),
      )
      .digest('hex');
    const operated = await drafts.operate(
      userId,
      input.planId,
      input.draftId!,
      input.revision!,
      key,
      normalizedOperation,
      (d) => event(d),
      ctx.signal,
    );
    const finalDraft = await autoReviewIfReady(operated);
    await event(finalDraft, 'completed');
    return { ...finalDraft, requestedAction: 'EDIT' as const };
  },
});

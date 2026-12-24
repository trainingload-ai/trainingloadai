import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  calendarCourseEditsSchema,
  calendarCourseEditsValidationSchema,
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
  planId?: string;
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
  estimatedLoad?: number | null;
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

  const estimatedLoad =
    typeof after?.estimatedLoad === 'number' && Number.isFinite(after.estimatedLoad)
      ? after.estimatedLoad
      : typeof before?.estimatedLoad === 'number' &&
          Number.isFinite(before.estimatedLoad)
        ? before.estimatedLoad
        : null;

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
    ...(estimatedLoad != null ? { estimatedLoad } : {}),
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
    return 'Draft READY with dated calendar conflicts. State conflict dates/reasons/trade-offs factually, keep markers untouched, and guide the athlete in their own language to review and confirm in the confirmation bar below (opens conflict dialog) or pick another date. Never ask the athlete to reply with a text confirmation phrase.';
  }
  if (output.stage === 'READY' && output.loadPreview?.loadGuardrailWarnings?.length) {
    return 'Draft READY with soft load guardrail warnings in loadPreview.loadGuardrailWarnings. Explain projected weekly load/TSB risk, offer a gentler option, and guide the athlete in their own language to confirm in the confirmation bar below if proceeding. Never ask the athlete to reply with a text confirmation phrase.';
  }
  if (output.stage === 'READY') {
    return 'Draft READY (not yet applied). Summarize what changed, rationale, and load/recovery impact, then guide the athlete in their own language to confirm in the confirmation bar below. Never ask the athlete to reply with a text confirmation phrase.';
  }
  return 'Continue this current draft; never recreate already completed operations.';
}

const sharedPlanCalendarEditProperties = {
  planId: {
    type: 'string',
    minLength: 1,
    description:
      'Optional. Omit to automatically target the athlete’s single active primary plan.',
  },
  draftId: {
    type: 'string',
    description:
      'Optional for EDIT (server auto-initializes or loads the current draft when omitted). Pass draft.id from CURRENT_COURSE_CHANGES or plan.schedule_view when continuing an existing draft.',
  },
  revision: {
    type: 'integer',
    minimum: 1,
    description:
      'Optional for EDIT when starting a new draft. Pass draft.revision from CURRENT_COURSE_CHANGES or plan.schedule_view when continuing an existing draft to guard against concurrent edits.',
  },
  draftItemId: {
    type: 'string',
    minLength: 1,
    description:
      'Single pending draft item id to withdraw when action is CANCEL_DRAFT_ITEM.',
  },
  draftItemIds: {
    type: 'array',
    minItems: 1,
    maxItems: 2000,
    items: { type: 'string' },
    description:
      'Pending draft item ids to withdraw when action is CANCEL_DRAFT_ITEM.',
  },
  workoutId: {
    type: 'string',
    minLength: 1,
    description:
      'Single workout id whose pending edit should be withdrawn when action is CANCEL_DRAFT_ITEM.',
  },
  workoutIds: {
    type: 'array',
    minItems: 1,
    maxItems: 2000,
    items: { type: 'string' },
  },
  operation: {
    type: 'object',
    additionalProperties: false,
    description:
      'Bulk range operation (MOVE, DELETE, or POSTPONE across a date range or weekday filter). Use edits[] for all normal single or multi-item add/move/update/delete/cancel.',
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
    },
  },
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
    'Stage, inspect, or withdraw edits on the shared calendar draft (`planId` auto-resolves; `EDIT` auto-initializes when `draftId`/`revision` are omitted and auto-validates to `READY` or `NEEDS_ATTENTION`, returning `loadPreview` and `loadGuardrailWarnings`). Use `edits[]` (`ADD`/`MOVE`/`UPDATE`/`DELETE`/`CANCEL_DRAFT_ITEM`) with `workoutId` (published) or `draftItemId` (pending ADD); use `operation` only for bulk range `MOVE`/`DELETE`/`POSTPONE`. Workouts with `origin: "EXTERNAL_AI"` or `"THIRD_PARTY"` are read-only for the coach (never stage UPDATE/MOVE/DELETE for them). No `CONFIRM` action (commits only via UI confirmation button).',
  isEnabled: async (ctx) => hasSignedInUser(ctx) && Boolean(ctx.calendarDrafts),
  checkPermissions: requireSignedInUser,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['action'],
    properties: {
      action: {
        type: 'string',
        enum: ['READ', 'EDIT', 'REVIEW', 'RESUME', 'CANCEL_DRAFT_ITEM'],
      },
      ...sharedPlanCalendarEditProperties,
      edits: calendarCourseEditsSchema,
    },
  },
  validationParameters: {
    type: 'object',
    additionalProperties: false,
    required: ['action'],
    properties: {
      action: {
        type: 'string',
        enum: ['READ', 'EDIT', 'REVIEW', 'RESUME', 'CANCEL_DRAFT_ITEM', 'UNDO'],
      },
      ...sharedPlanCalendarEditProperties,
      edits: calendarCourseEditsValidationSchema,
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
    if (!input.draftId || !input.revision) {
      return {
        ok: false,
        code: 'CALENDAR_DRAFT_READ_REQUIRED',
        message:
          'READ the current working draft, then provide its id and revision.',
      };
    }
    return { ok: true };
  },
  maxResultChars: 10_000,
  summarizeForModel: ({ output }) => {
    if (output.requestedAction === 'READ' && !output.id) {
      return {
        id: null,
        planId: output.planId,
        revision: 0,
        requestedAction: 'READ',
        stage: 'NONE',
        changes: 0,
        edits: [],
        instruction:
          'No pending calendar draft exists. Use action:"EDIT" directly when staging new course changes.',
      };
    }
    return {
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
      ...(output.protectedWorkouts?.length
        ? { protectedWorkouts: output.protectedWorkouts }
        : {}),
      calendarContext: output.calendarContext,
      ...(output.loadPreview ? { loadPreview: output.loadPreview } : {}),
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
    };
  },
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
    const planId = await ctx.planService.getPrimaryPlanId(userId);
    const requestedPlanId = input.planId?.trim();
    if (!planId || (requestedPlanId && planId !== requestedPlanId)) {
      throw new BadRequestException(
        'Use plan.active to read the athlete’s single current plan before editing courses',
      );
    }

    const resolveDraftHandle = async (options?: {
      allowCreate?: boolean;
    }): Promise<{ draftId: string | null; revision: number | null }> => {
      if (input.draftId && typeof input.revision === 'number') {
        return { draftId: input.draftId, revision: input.revision };
      }
      const existing =
        typeof drafts.current === 'function'
          ? await drafts.current(userId, planId)
          : null;
      if (existing) {
        if (
          typeof input.revision === 'number' &&
          existing.revision !== input.revision
        ) {
          // Preserve optimistic concurrency protection when a caller provides a
          // stale revision against an existing draft.
          return {
            draftId: input.draftId ?? existing.id,
            revision: input.revision,
          };
        }
        if (input.draftId && input.draftId !== existing.id) {
          return {
            draftId: input.draftId,
            revision: input.revision ?? existing.revision,
          };
        }
        return { draftId: existing.id, revision: existing.revision };
      }
      if (!options?.allowCreate) {
        throw new BadRequestException(
          'No pending calendar draft exists to update or cancel.',
        );
      }
      return {
        draftId: input.draftId ?? null,
        revision: typeof input.revision === 'number' ? input.revision : null,
      };
    };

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
          planId,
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
          planId,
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
      const draft = await drafts.current(userId, planId);
      if (!draft) {
        return {
          id: '',
          planId,
          title: '',
          revision: 0,
          stage: 'DISCARDED',
          edits: [],
          workouts: {},
          progress: { completed: 0, total: 0 },
          updatedAt: new Date().toISOString(),
          requestedAction: 'READ' as const,
        };
      }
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
      const handle = await resolveDraftHandle({ allowCreate: false });
      const undone = await drafts.undo(
        userId,
        planId,
        handle.draftId!,
        handle.revision!,
        cancelIds,
      );
      const finalDraft = await autoReviewIfReady(undone);
      await event(finalDraft, 'completed');
      return { ...finalDraft, requestedAction: input.action };
    }

    if (input.action === 'RESUME') {
      const resumed = await drafts.resume(
        userId,
        planId,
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
      const current = await drafts.current(userId, planId);
      if (current) await event(current);
      const result = await drafts.review(
        userId,
        planId,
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
      const handle = await resolveDraftHandle({
        allowCreate: patchEdits.length > 0,
      });
      let draft: CalendarWorkingDraft | undefined;
      const currentRevision = handle.revision;
      if (cancelDraftItemIds.length && patchEdits.length) {
        // Atomically apply undo + patch inside a single draft transaction so a
        // conflicting patch never leaves the undo partially committed (Spec:S11).
        draft = await drafts.patch(
          userId,
          planId,
          handle.draftId,
          currentRevision,
          patchEdits,
          {
            ...(typeof drafts.review === 'function'
              ? { skipLoadPreview: true }
              : {}),
            cancelWorkoutIds: cancelDraftItemIds,
          },
        );
      } else if (cancelDraftItemIds.length) {
        draft = await drafts.undo(
          userId,
          planId,
          handle.draftId!,
          currentRevision!,
          cancelDraftItemIds,
        );
      } else if (patchEdits.length) {
        // When autoReviewIfReady() will immediately follow with review(),
        // skip the intermediate loadPreview inside patch() so review()
        // computes a single fresh preview against the latest published plan.
        draft =
          typeof drafts.review === 'function'
            ? await drafts.patch(
                userId,
                planId,
                handle.draftId,
                currentRevision,
                patchEdits,
                { skipLoadPreview: true },
              )
            : await drafts.patch(
                userId,
                planId,
                handle.draftId,
                currentRevision,
                patchEdits,
              );
      }
      const finalDraft = await autoReviewIfReady(draft!);
      await event(finalDraft, 'completed');
      return { ...finalDraft, requestedAction: 'EDIT' as const };
    }

    const handle = await resolveDraftHandle({ allowCreate: true });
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
      planId,
      handle.draftId,
      handle.revision,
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

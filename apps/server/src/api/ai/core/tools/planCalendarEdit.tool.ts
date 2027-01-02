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
  type AiToolContext,
  type AiToolDef,
} from '../tool.types';
import {
  extractDurationMinutes,
  loadProjectedSchedule,
} from './plan-schedule-view.shared';
import {
  buildProjectedScheduleSummary,
  dayOfWeekLabel,
  type ProjectedScheduleSummary,
} from '../calendar-facts.util';
import { resolveDraftSourceSessionKey } from '../coach-course-change-context';
import { calendarWeekRange } from '@shared/calendar-week';
import { isCalendarDate } from '@shared/plan-calendar';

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
    ...(edit.kind === 'ADD'
      ? { draftItemId: edit.candidateKey }
      : { workoutId: edit.workoutId }),
    kind: summaryKind,
    name,
    sportType,
    ...(originalDate
      ? {
          originalDate,
          originalDayOfWeek: dayOfWeekLabel(originalDate).dayOfWeek,
        }
      : {}),
    ...(targetDate
      ? {
          targetDate,
          targetDayOfWeek: dayOfWeekLabel(targetDate).dayOfWeek,
        }
      : {}),
    ...(durationMinutes != null ? { durationMinutes } : {}),
    ...(estimatedLoad != null ? { estimatedLoad } : {}),
    ...(conflicts.length ? { conflicts } : {}),
  };
}

function summarizeInstruction(
  output: CalendarWorkingDraft & { requestedAction?: Input['action'] },
): string {
  const warningNote = output.warnings?.length
    ? ' Note: warnings[] flags a same-day duplicate pending ADD; only cancel the duplicate if unintended, and do not block delivery.'
    : '';
  if (output.stage === 'APPLIED') {
    return 'Changes are already applied to the published schedule. Confirm concisely.';
  }
  if (output.stage === 'NEEDS_ATTENTION') {
    if (output.requestedAction === 'EDIT' && output.issues?.length) {
      return 'Draft retained but blocked by hard schedule rules in issues[]. Inspect issues[] and scheduleRules: if you can resolve the blocker within this turn without contradicting the athlete’s core goal (for example moving a workout off a fixed rest day or staying within the weekly session cap), call plan.calendar_edit once more reusing this draftId and revision. Only if resolving the blocker requires relaxing an explicit rule or athlete input should you stop, explain the specific blockers, and propose a concrete fix without asking to click a disabled confirm button.';
    }
    return 'Draft retained but blocked by validation issues. Explain the specific blockers and propose a concrete fix; do not ask the athlete to click a disabled confirm button or repeat REVIEW unchanged.';
  }
  if (
    (output.requestedAction === 'CANCEL_DRAFT_ITEM' ||
      output.requestedAction === 'UNDO') &&
    output.edits.length === 0
  ) {
    return 'Selected pending changes were cancelled and no pending edits remain; the published schedule is unchanged.';
  }
  if (output.stage === 'READY' && output.calendarContext?.conflicts.length) {
    return `Draft READY with dated calendar conflicts (pending UI confirmation in the confirmation bar below). Ground counts/days in projectedScheduleSummary, state conflict dates/reasons factually without altering markers, and avoid repeating prior disclaimers. Never ask the athlete to reply with a text confirmation phrase.${warningNote}`;
  }
  if (
    output.stage === 'READY' &&
    output.loadPreview?.loadGuardrailWarnings?.length
  ) {
    return `Draft READY with soft guardrail warnings in loadPreview.loadGuardrailWarnings (pending UI confirmation in the confirmation bar below). Ground counts/days in projectedScheduleSummary, address the specific warning transparently, and state only what changed in this turn without repeating prior disclaimers. Never ask the athlete to reply with a text confirmation phrase.${warningNote}`;
  }
  if (output.stage === 'READY') {
    return `Draft READY (pending UI confirmation in the confirmation bar below). Ground counts/days strictly in projectedScheduleSummary; state only what changed in this turn without repeating prior disclaimers or unchanged full-week tables. Never ask the athlete to reply with a text confirmation phrase.${warningNote}`;
  }
  if (output.warnings?.length) {
    return 'WARNING: A similar same-day pending ADD already exists in this draft. Check warnings[].existingDraftItemId — if you intended to revise that pending workout, cancel the duplicate with CANCEL_DRAFT_ITEM and use UPDATE with the existing draftItemId.';
  }
  return 'Continue this current draft; never recreate already completed operations.';
}

type PlanCalendarEditOutput = CalendarWorkingDraft & {
  requestedAction?: Input['action'];
  requestedDraftIdMismatch?: boolean;
  projectedScheduleSummary?: ProjectedScheduleSummary;
};

function buildDraftFallbackProjectedSummary(
  draft: CalendarWorkingDraft,
  calendarWeekStart?: AiToolContext['calendarWeekStart'],
): ProjectedScheduleSummary | undefined {
  const dates: string[] = [];
  const workouts: Array<{
    date: string | null;
    state: string;
    name?: string | null;
    sportType?: string | null;
    durationMinutes?: number | null;
  }> = [];
  for (const edit of draft.edits) {
    const itemId = edit.kind === 'ADD' ? edit.candidateKey : edit.workoutId;
    const before = draft.workouts?.[itemId] as DraftWorkoutSnapshot | undefined;
    const after = draft.afterWorkouts?.[itemId] as
      | DraftWorkoutSnapshot
      | undefined;
    const date =
      edit.kind === 'ADD' || edit.kind === 'UPDATE'
        ? edit.targetDate
        : (before?.scheduledDate?.slice(0, 10) ?? null);
    if (date && isCalendarDate(date)) dates.push(date);
    if (edit.kind === 'DELETE' || edit.kind === 'SKIP') continue;
    workouts.push({
      date,
      state: edit.kind === 'ADD' ? 'PENDING_ADD' : 'PENDING_UPDATE',
      name: edit.workout?.name ?? after?.name ?? before?.name ?? null,
      sportType:
        edit.workout?.sportType ?? after?.sportType ?? before?.sportType ?? null,
      durationMinutes:
        extractDurationMinutes({
          plannedDurationSeconds: after?.plannedDurationSeconds,
          summary: after?.summary,
        }) ??
        extractDurationMinutes({
          plannedDurationSeconds: before?.plannedDurationSeconds,
          summary: before?.summary,
        }),
    });
  }
  if (!dates.length) return undefined;
  dates.sort();
  const firstWeek = calendarWeekRange(dates[0], calendarWeekStart);
  const lastWeek = calendarWeekRange(dates[dates.length - 1], calendarWeekStart);
  return buildProjectedScheduleSummary(
    workouts,
    firstWeek.from,
    lastWeek.to,
    calendarWeekStart,
  );
}

async function resolveProjectedScheduleSummaryForDraft(
  ctx: AiToolContext,
  planId: string,
  draft: CalendarWorkingDraft,
): Promise<ProjectedScheduleSummary | undefined> {
  if (!['READY', 'NEEDS_ATTENTION'].includes(draft.stage)) return undefined;
  const affectedDates: string[] = [];
  for (const edit of draft.edits) {
    const itemId = edit.kind === 'ADD' ? edit.candidateKey : edit.workoutId;
    const before = draft.workouts?.[itemId] as DraftWorkoutSnapshot | undefined;
    const beforeDate = before?.scheduledDate?.slice(0, 10);
    if (beforeDate && isCalendarDate(beforeDate)) affectedDates.push(beforeDate);
    if (
      (edit.kind === 'ADD' || edit.kind === 'UPDATE') &&
      isCalendarDate(edit.targetDate)
    ) {
      affectedDates.push(edit.targetDate);
    }
  }
  if (!affectedDates.length) {
    const anchor = draft.timeContext?.date ?? ctx.currentTurnCalendar?.date;
    if (anchor && isCalendarDate(anchor)) affectedDates.push(anchor);
  }
  if (!affectedDates.length) return undefined;
  affectedDates.sort();
  const firstWeek = calendarWeekRange(affectedDates[0], ctx.calendarWeekStart);
  const lastWeek = calendarWeekRange(
    affectedDates[affectedDates.length - 1],
    ctx.calendarWeekStart,
  );

  if (
    typeof ctx.planQuery?.findCoachPlanSnapshot === 'function' &&
    typeof ctx.planService?.getPlanDetail === 'function'
  ) {
    try {
      const snapshot = await loadProjectedSchedule({
        ctx,
        from: firstWeek.from,
        to: lastWeek.to,
        planId,
      });
      return buildProjectedScheduleSummary(
        snapshot.workouts,
        firstWeek.from,
        lastWeek.to,
        ctx.calendarWeekStart,
      );
    } catch {
      // Fall back to draft-local summary if read fails.
    }
  }
  return buildDraftFallbackProjectedSummary(draft, ctx.calendarWeekStart);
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

export const planCalendarEditTool: AiToolDef<Input, PlanCalendarEditOutput> =
  buildAiTool({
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
    const cappedWarnings = output.warnings?.length
      ? output.warnings.slice(0, 5)
      : undefined;
    const omittedWarningsCount =
      (output.warningsOmittedCount ?? 0) +
      Math.max(0, (output.warnings?.length ?? 0) - 5);
    const compactCalendarContext =
      output.calendarContext &&
      (output.calendarContext.conflicts.length > 0 ||
        output.calendarContext.competitions.length > 0)
        ? {
            ...(output.calendarContext.conflicts.length > 0
              ? { conflicts: output.calendarContext.conflicts }
              : {}),
            ...(output.calendarContext.competitions.length > 0
              ? {
                  competitions: output.calendarContext.competitions.map((c) => ({
                    startDate: c.startDate,
                    endDate: c.endDate,
                    title: c.title,
                    importance: c.importance,
                  })),
                }
              : {}),
          }
        : undefined;
    const compactProjectedSchedule = output.projectedScheduleSummary
      ? output.projectedScheduleSummary.days.length > 14
        ? {
            from: output.projectedScheduleSummary.from,
            to: output.projectedScheduleSummary.to,
            weeks: output.projectedScheduleSummary.weeks,
          }
        : output.projectedScheduleSummary
      : undefined;
    const showProgress =
      output.progress &&
      output.progress.total > 0 &&
      output.progress.completed !== output.progress.total;
    return {
      id: output.id,
      planId: output.planId,
      revision: output.revision,
      requestedAction: output.requestedAction,
      ...(output.requestedDraftIdMismatch
        ? { requestedDraftIdMismatch: true }
        : {}),
      stage: output.stage,
      ...(output.review?.coachAssessmentComplete !== undefined
        ? { coachAssessmentComplete: output.review.coachAssessmentComplete }
        : {}),
      changes: output.edits.length,
      ...(showProgress ? { progress: output.progress } : {}),
      ...(output.issues?.length ? { issues: output.issues } : {}),
      ...(cappedWarnings?.length
        ? {
            warning: cappedWarnings[0].code,
            warnings: cappedWarnings,
            warningsTotalCount:
              (output.warnings?.length ?? 0) +
              (output.warningsOmittedCount ?? 0),
            warningsReturnedCount: cappedWarnings.length,
            warningsTruncated: omittedWarningsCount > 0,
            ...(omittedWarningsCount > 0
              ? { warningsOmittedCount: omittedWarningsCount }
              : {}),
          }
        : {}),
      ...(output.protectedWorkouts?.length
        ? { protectedWorkouts: output.protectedWorkouts }
        : {}),
      ...(compactCalendarContext
        ? { calendarContext: compactCalendarContext }
        : {}),
      ...(output.loadPreview ? { loadPreview: output.loadPreview } : {}),
      ...(compactProjectedSchedule
        ? { projectedScheduleSummary: compactProjectedSchedule }
        : {}),
      ...(output.timeContext ? { timeContext: output.timeContext } : {}),
      ...(output.rollover ? { rollover: output.rollover } : {}),
      edits: output.edits.map((edit) => summarizeDraftEdit(output, edit)),
      ...(output.operation ? { unfinished: true } : {}),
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

    const requestedDraftId = input.draftId?.trim() || undefined;
    const resolveDraftHandle = async (options?: {
      allowCreate?: boolean;
    }): Promise<{ draftId: string | null; revision: number | null }> => {
      // Single active draft server authority: DB enforces at most one
      // current=true draft per (userId, planId). Always resolve against the
      // authoritative draft id so hallucinated/truncated UUIDs never trap the
      // model in a reload loop, while still preserving optimistic concurrency
      // conflict checks on stale revision numbers.
      const existing =
        typeof drafts.current === 'function'
          ? await drafts.current(userId, planId)
          : null;
      if (existing) {
        if (
          typeof input.revision === 'number' &&
          existing.revision !== input.revision
        ) {
          return {
            draftId: existing.id,
            revision: input.revision,
          };
        }
        return { draftId: existing.id, revision: existing.revision };
      }
      if (!options?.allowCreate) {
        if (requestedDraftId && typeof input.revision === 'number') {
          return { draftId: requestedDraftId, revision: input.revision };
        }
        throw new BadRequestException(
          'No pending calendar draft exists to update or cancel.',
        );
      }
      return {
        draftId: requestedDraftId ?? null,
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
      const requestedDraftIdMismatch = Boolean(
        requestedDraftId && draft.id && requestedDraftId !== draft.id,
      );
      await event(draft, 'completed');
      return {
        ...draft,
        ...(requestedDraftIdMismatch ? { requestedDraftIdMismatch: true } : {}),
        requestedAction: 'READ' as const,
      };
    }

    const sessionKey = resolveDraftSourceSessionKey(ctx);

    if (input.action === 'CANCEL_DRAFT_ITEM' || input.action === 'UNDO') {
      const cancelIds = collectCancelIds(input);
      if (!cancelIds.length) {
        throw new BadRequestException(
          'Provide draftItemId/draftItemIds or workoutId/workoutIds to cancel pending items.',
        );
      }
      const handle = await resolveDraftHandle({ allowCreate: false });
      const undone = sessionKey
        ? await drafts.undo(
            userId,
            planId,
            handle.draftId!,
            handle.revision!,
            cancelIds,
            { sessionId: sessionKey },
          )
        : await drafts.undo(
            userId,
            planId,
            handle.draftId!,
            handle.revision!,
            cancelIds,
          );
      const finalDraft = await autoReviewIfReady(undone);
      await event(finalDraft, 'completed');
      const projectedScheduleSummary =
        await resolveProjectedScheduleSummaryForDraft(ctx, planId, finalDraft);
      return {
        ...finalDraft,
        ...(projectedScheduleSummary ? { projectedScheduleSummary } : {}),
        requestedAction: input.action,
      };
    }

    if (input.action === 'RESUME') {
      const handle = await resolveDraftHandle({ allowCreate: false });
      const resumed = await drafts.resume(
        userId,
        planId,
        handle.draftId!,
        handle.revision!,
        (d) => event(d),
        ctx.signal,
        ctx.mutationRun,
      );
      const finalDraft = await autoReviewIfReady(resumed);
      await event(finalDraft, 'completed');
      const projectedScheduleSummary =
        await resolveProjectedScheduleSummaryForDraft(ctx, planId, finalDraft);
      return {
        ...finalDraft,
        ...(projectedScheduleSummary ? { projectedScheduleSummary } : {}),
        requestedAction: 'RESUME' as const,
      };
    }

    if (input.action === 'REVIEW') {
      const current = await drafts.current(userId, planId);
      if (current) await event(current);
      const handle = await resolveDraftHandle({ allowCreate: false });
      const result = await drafts.review(
        userId,
        planId,
        handle.draftId!,
        handle.revision!,
        ctx.mutationRun,
      );
      await event(result, 'completed');
      const projectedScheduleSummary =
        await resolveProjectedScheduleSummaryForDraft(ctx, planId, result);
      return {
        ...result,
        ...(projectedScheduleSummary ? { projectedScheduleSummary } : {}),
        requestedAction: 'REVIEW' as const,
      };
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
      const sessionOption = sessionKey ? { sessionId: sessionKey } : {};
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
            ...sessionOption,
          },
        );
      } else if (cancelDraftItemIds.length) {
        draft = sessionKey
          ? await drafts.undo(
              userId,
              planId,
              handle.draftId!,
              currentRevision!,
              cancelDraftItemIds,
              { sessionId: sessionKey },
            )
          : await drafts.undo(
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
        const patchOptions = {
          ...(typeof drafts.review === 'function'
            ? { skipLoadPreview: true }
            : {}),
          ...sessionOption,
        };
        draft =
          Object.keys(patchOptions).length > 0
            ? await drafts.patch(
                userId,
                planId,
                handle.draftId,
                currentRevision,
                patchEdits,
                patchOptions,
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
      const projectedScheduleSummary =
        await resolveProjectedScheduleSummaryForDraft(ctx, planId, finalDraft);
      return {
        ...finalDraft,
        ...(projectedScheduleSummary ? { projectedScheduleSummary } : {}),
        requestedAction: 'EDIT' as const,
      };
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
    const operated = sessionKey
      ? await drafts.operate(
          userId,
          planId,
          handle.draftId,
          handle.revision,
          key,
          normalizedOperation,
          (d) => event(d),
          ctx.signal,
          { sessionId: sessionKey },
        )
      : await drafts.operate(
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
    const projectedScheduleSummary =
      await resolveProjectedScheduleSummaryForDraft(ctx, planId, finalDraft);
    return {
      ...finalDraft,
      ...(projectedScheduleSummary ? { projectedScheduleSummary } : {}),
      requestedAction: 'EDIT' as const,
    };
  },
});

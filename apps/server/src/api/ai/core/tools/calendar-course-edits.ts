import { randomUUID } from 'node:crypto';
import { WORKOUT_DSL_CONTRACT_LINES } from '../prompt-contracts/workout-generation.contract';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import { CalendarEditDto } from '@/api/plan/dto/apply-calendar-edits.dto';
import { PLAN_SPORT_TYPES } from '@/api/plan/plan.constants';
import type { PlanCalendarEditWorkout } from '@shared/plan-proposal';
import type { CalendarWorkingEdit } from '@shared/plan-calendar-draft';

export type CalendarToolCourseEdit =
  | {
      kind: 'ADD';
      candidateKey?: string;
      draftItemId?: string;
      targetDate: string;
      workout: PlanCalendarEditWorkout;
    }
  | {
      kind: 'MOVE';
      workoutId?: string;
      draftItemId?: string;
      candidateKey?: string;
      expectedRevision?: number;
      targetDate: string;
    }
  | {
      kind: 'UPDATE';
      workoutId?: string;
      draftItemId?: string;
      candidateKey?: string;
      expectedRevision?: number;
      targetDate?: string;
      workout?: PlanCalendarEditWorkout;
    }
  | {
      kind: 'DELETE';
      workoutId?: string;
      draftItemId?: string;
      candidateKey?: string;
      expectedRevision?: number;
    }
  | {
      kind: 'CANCEL_DRAFT_ITEM';
      draftItemId?: string;
      candidateKey?: string;
      workoutId?: string;
    };

const calendarCourseEditItemProperties = {
  kind: {
    type: 'string',
    enum: ['ADD', 'MOVE', 'UPDATE', 'DELETE', 'CANCEL_DRAFT_ITEM'],
  },
  draftItemId: {
    type: 'string',
    minLength: 1,
    description:
      'ID of a PENDING_ADD draft item (from plan.schedule_view / plan.day_view / plan.calendar_edit). Use with MOVE, UPDATE, or CANCEL_DRAFT_ITEM to modify or withdraw it in place.',
  },
  workoutId: {
    type: 'string',
    minLength: 1,
    description:
      'ID of a published workout (from plan.schedule_view / plan.day_view). Use with MOVE, UPDATE, DELETE, or CANCEL_DRAFT_ITEM.',
  },
  expectedRevision: { type: 'integer', minimum: 0 },
  targetDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  workout: {
    type: 'object',
    additionalProperties: false,
    required: ['sportType', 'definition'],
    properties: {
      sportType: { type: 'string', enum: [...PLAN_SPORT_TYPES] },
      sportDefinitionCode: { type: 'string' },
      name: { type: 'string', maxLength: 160 },
      notes: {
        type: 'string',
        maxLength: 2000,
        description:
          'Athlete-facing execution notes. Keep concise (recommended <= 800 chars to avoid watch truncation).',
      },
      poolLength: {
        type: 'number',
        minimum: 10,
        maximum: 1000,
        description:
          'Pool length for SWIM workouts (e.g. 25, 50, 33.3). Always pass the athlete’s defaultSwimPoolLength unless they explicitly request another pool for this session.',
      },
      poolLengthUnit: {
        type: 'string',
        enum: ['METER', 'YARD'],
        description:
          'Pool length unit for SWIM workouts (METER or YARD). Always pass the athlete’s defaultSwimPoolLengthUnit unless they explicitly request another pool.',
      },
      definition: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'version', 'source', 'text'],
        properties: {
          kind: { type: 'string', enum: ['ENDURANCE', 'STRENGTH'] },
          version: { type: 'integer', enum: [1] },
          source: { type: 'string', enum: ['TEXT'] },
          text: {
            type: 'string',
            minLength: 1,
            maxLength: 6000,
            description: WORKOUT_DSL_CONTRACT_LINES.join('\n').replace(
              /`structureKind`/g,
              '`definition.kind`',
            ),
          },
        },
      },
    },
  },
};

export const calendarCourseEditsSchema = {
  type: 'array',
  minItems: 1,
  maxItems: 200,
  description:
    'Primary path for adding, moving, updating, deleting courses, or cancelling pending draft items in the current plan. Use workoutId for published courses and draftItemId for pending ADD items. MOVE/UPDATE on a draftItemId updates it in place without duplicates.',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['kind'],
    properties: calendarCourseEditItemProperties,
  },
};

/** Validation-only superset silently accepting legacy candidateKey alias. */
export const calendarCourseEditsValidationSchema = {
  ...calendarCourseEditsSchema,
  items: {
    ...calendarCourseEditsSchema.items,
    properties: {
      ...calendarCourseEditItemProperties,
      candidateKey: { type: 'string', minLength: 1 },
    },
  },
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validateDto(payload: Record<string, unknown>) {
  const dto = plainToInstance(CalendarEditDto, payload);
  const errors = validateSync(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  if (errors.length) {
    throw new BadRequestException(
      'Provide valid course ids, revisions, dates and workout definitions',
    );
  }
  return dto;
}

/** Tool calls must use the same validated calendar edit DTO as the product. */
export function validatedCalendarCourseEdits(
  value: CalendarToolCourseEdit[],
): {
  patchEdits: CalendarWorkingEdit[];
  cancelDraftItemIds: string[];
} {
  if (!Array.isArray(value) || !value.length || value.length > 200) {
    throw new BadRequestException('Provide one to 200 calendar course edits');
  }
  const patchEdits: CalendarWorkingEdit[] = [];
  const cancelDraftItemIds: string[] = [];

  for (const edit of value) {
    if (edit.kind === 'CANCEL_DRAFT_ITEM') {
      const targetId = (
        edit.draftItemId ??
        edit.candidateKey ??
        edit.workoutId ??
        ''
      ).trim();
      if (!targetId) {
        throw new BadRequestException(
          'Provide draftItemId or workoutId for CANCEL_DRAFT_ITEM',
        );
      }
      cancelDraftItemIds.push(targetId);
      continue;
    }

    if (edit.kind === 'ADD') {
      const candidateKey = edit.candidateKey ?? edit.draftItemId ?? randomUUID();
      const dto = validateDto({
        kind: 'ADD',
        candidateKey,
        targetDate: edit.targetDate,
        workout: edit.workout,
      });
      patchEdits.push(dto as unknown as CalendarWorkingEdit);
      continue;
    }

    if (edit.kind === 'MOVE') {
      const targetId = (
        edit.draftItemId ??
        edit.candidateKey ??
        edit.workoutId ??
        ''
      ).trim();
      if (!targetId || !edit.targetDate || !DATE_RE.test(edit.targetDate)) {
        throw new BadRequestException(
          'Provide valid course ids, revisions, dates and workout definitions',
        );
      }
      const hasExplicitRevision = typeof edit.expectedRevision === 'number';
      validateDto({
        kind: 'UPDATE',
        workoutId: targetId,
        expectedRevision: hasExplicitRevision ? edit.expectedRevision : 0,
        targetDate: edit.targetDate,
      });
      patchEdits.push({
        kind: 'UPDATE',
        intent: 'MOVE',
        workoutId: targetId,
        expectedRevision: (hasExplicitRevision
          ? edit.expectedRevision
          : undefined) as unknown as number,
        targetDate: edit.targetDate,
      });
      continue;
    }

    if (edit.kind === 'UPDATE') {
      const targetId = (
        edit.workoutId ??
        edit.draftItemId ??
        edit.candidateKey ??
        ''
      ).trim();
      if (!targetId || (!edit.targetDate && !edit.workout)) {
        throw new BadRequestException(
          'Provide valid course ids, revisions, dates and workout definitions',
        );
      }
      const hasExplicitRevision = typeof edit.expectedRevision === 'number';
      const hasExplicitDate = typeof edit.targetDate === 'string';
      const dto = validateDto({
        kind: 'UPDATE',
        workoutId: targetId,
        expectedRevision: hasExplicitRevision ? edit.expectedRevision : 0,
        targetDate: hasExplicitDate ? edit.targetDate : '2099-01-01',
        ...(edit.workout ? { workout: edit.workout } : {}),
      });
      patchEdits.push({
        kind: 'UPDATE',
        workoutId: targetId,
        expectedRevision: (hasExplicitRevision
          ? edit.expectedRevision
          : undefined) as unknown as number,
        targetDate: hasExplicitDate ? edit.targetDate! : '',
        ...(dto.workout
          ? { workout: dto.workout as unknown as PlanCalendarEditWorkout }
          : {}),
      });
      continue;
    }

    if (edit.kind === 'DELETE') {
      const targetId = (
        edit.workoutId ??
        edit.draftItemId ??
        edit.candidateKey ??
        ''
      ).trim();
      const hasExplicitRevision = typeof edit.expectedRevision === 'number';
      const dto = validateDto({
        kind: 'DELETE',
        workoutId: targetId,
        expectedRevision: hasExplicitRevision ? edit.expectedRevision : 0,
      });
      patchEdits.push({
        kind: 'DELETE',
        workoutId: dto.workoutId!,
        expectedRevision: (hasExplicitRevision
          ? edit.expectedRevision
          : undefined) as unknown as number,
      });
      continue;
    }

    throw new BadRequestException(
      'Provide valid course ids, revisions, dates and workout definitions',
    );
  }

  return { patchEdits, cancelDraftItemIds };
}

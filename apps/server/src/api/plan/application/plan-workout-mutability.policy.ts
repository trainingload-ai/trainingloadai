import { Injectable } from '@nestjs/common';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';

export type WorkoutOrigin = 'TRAININGLOADAI' | 'EXTERNAL_AI' | 'THIRD_PARTY';

export type WorkoutOriginCapabilities = {
  origin: WorkoutOrigin;
  canEdit: boolean;
  canMove: boolean;
  canDelete: boolean;
  canDeliver: boolean;
  readOnly: boolean;
};

export type WorkoutMutationKind =
  | 'PRESCRIPTION'
  | 'SCHEDULE'
  | 'DELETE'
  | 'STATUS';

export type WorkoutMutabilityInput = {
  planStatus: string;
  workoutStatus: string;
  scheduledDateYmd?: string | null;
  athleteTodayYmd: string;
  activeActivityLinkCount: number;
  pendingSupersessionYmd?: string | null;
  workoutOrigin?: WorkoutOrigin | string | null;
  actorOrigin?: WorkoutOrigin | null;
};

export type WorkoutImmutabilityReason =
  | 'PLAN_STATUS'
  | 'WORKOUT_STATUS'
  | 'ACTIVITY_LINKED'
  | 'HISTORY'
  | 'PENDING_SUPERSESSION'
  | 'WORKOUT_READ_ONLY_ORIGIN';

export function normalizeWorkoutOrigin(
  origin?: WorkoutOrigin | string | null,
): WorkoutOrigin {
  if (origin === 'EXTERNAL_AI' || origin === 'THIRD_PARTY') {
    return origin;
  }
  return 'TRAININGLOADAI';
}

/**
 * Single source of truth for the symmetric workout ownership matrix:
 * - TRAININGLOADAI caller (Web, Mobile, built-in Coach):
 *   - TRAININGLOADAI workouts: full control (edit, move, delete, deliver).
 *   - EXTERNAL_AI / THIRD_PARTY workouts: read + delete only (edit/move/deliver blocked).
 * - EXTERNAL_AI caller (MCP / Actions):
 *   - EXTERNAL_AI workouts: full control (edit, move, delete, deliver/withdraw).
 *   - TRAININGLOADAI / THIRD_PARTY workouts: strictly read-only.
 */
export function workoutOriginCapabilities(
  workoutOrigin?: WorkoutOrigin | string | null,
  actorOrigin: WorkoutOrigin = 'TRAININGLOADAI',
): WorkoutOriginCapabilities {
  const origin = normalizeWorkoutOrigin(workoutOrigin);
  if (actorOrigin === 'TRAININGLOADAI') {
    const owned = origin === 'TRAININGLOADAI';
    return {
      origin,
      canEdit: owned,
      canMove: owned,
      canDelete: true,
      canDeliver: owned,
      readOnly: !owned,
    };
  }
  const owned = origin === actorOrigin;
  return {
    origin,
    canEdit: owned,
    canMove: owned,
    canDelete: owned,
    canDeliver: actorOrigin === 'EXTERNAL_AI' && owned,
    readOnly: !owned,
  };
}

export function workoutOriginReadOnlyReason(
  workoutOrigin?: WorkoutOrigin | string | null,
  actorOrigin?: WorkoutOrigin | null,
  kind: WorkoutMutationKind = 'PRESCRIPTION',
): 'WORKOUT_READ_ONLY_ORIGIN' | null {
  const actor = actorOrigin ?? 'TRAININGLOADAI';
  const caps = workoutOriginCapabilities(workoutOrigin, actor);
  if (kind === 'DELETE') {
    return caps.canDelete ? null : 'WORKOUT_READ_ONLY_ORIGIN';
  }
  if (kind === 'SCHEDULE') {
    return caps.canMove ? null : 'WORKOUT_READ_ONLY_ORIGIN';
  }
  return caps.canEdit ? null : 'WORKOUT_READ_ONLY_ORIGIN';
}

export function isWorkoutMutableByOrigin(
  workoutOrigin?: WorkoutOrigin | string | null,
  actorOrigin?: WorkoutOrigin | null,
  kind: WorkoutMutationKind = 'PRESCRIPTION',
): boolean {
  return workoutOriginReadOnlyReason(workoutOrigin, actorOrigin, kind) === null;
}

export function workoutImmutabilityReason(
  input: WorkoutMutabilityInput,
  kind: WorkoutMutationKind = 'PRESCRIPTION',
): WorkoutImmutabilityReason | null {
  const originReason = workoutOriginReadOnlyReason(
    input.workoutOrigin,
    input.actorOrigin,
    kind,
  );
  if (originReason) return originReason;
  if (!['DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED'].includes(input.planStatus)) {
    return 'PLAN_STATUS';
  }
  if (input.workoutStatus !== 'PLANNED') return 'WORKOUT_STATUS';
  if (input.activeActivityLinkCount > 0) return 'ACTIVITY_LINKED';

  if (
    input.pendingSupersessionYmd &&
    input.scheduledDateYmd &&
    input.scheduledDateYmd >= input.pendingSupersessionYmd
  ) {
    return 'PENDING_SUPERSESSION';
  }

  if (
    ['ACTIVE', 'PAUSED'].includes(input.planStatus) &&
    (!input.scheduledDateYmd || input.scheduledDateYmd < input.athleteTodayYmd)
  ) {
    return 'HISTORY';
  }
  return null;
}

@Injectable()
export class PlanWorkoutMutabilityPolicy {
  reason(input: WorkoutMutabilityInput, kind: WorkoutMutationKind) {
    if (kind === 'STATUS')
      return this.statusTransitionImmutabilityReason(input);
    const reason = workoutImmutabilityReason(input, kind);
    return reason;
  }

  assertMutable(input: WorkoutMutabilityInput, kind: WorkoutMutationKind) {
    const reason = this.reason(input, kind);
    if (!reason) return;
    const messages: Record<WorkoutImmutabilityReason, string> = {
      PLAN_STATUS: 'This plan is not editable',
      WORKOUT_STATUS: 'Only planned workouts can be changed',
      ACTIVITY_LINKED:
        'This workout is linked to an activity. Remove all active links before changing it.',
      HISTORY: 'Historical workouts cannot be changed',
      PENDING_SUPERSESSION:
        'This workout is already covered by a scheduled replacement plan',
      WORKOUT_READ_ONLY_ORIGIN:
        'WORKOUT_READ_ONLY_ORIGIN: This workout belongs to another source and is read-only for this operation',
    };
    throw new BusinessException({
      code: BUSINESS_ERROR_CODE.WORKOUT_IMMUTABLE,
      message: messages[reason],
    });
  }

  private statusTransitionImmutabilityReason(
    input: WorkoutMutabilityInput,
  ): WorkoutImmutabilityReason | null {
    const originReason = workoutOriginReadOnlyReason(
      input.workoutOrigin,
      input.actorOrigin,
      'STATUS',
    );
    if (originReason) return originReason;
    if (!['DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED'].includes(input.planStatus))
      return 'PLAN_STATUS';
    if (!['PLANNED', 'IN_PROGRESS'].includes(input.workoutStatus))
      return 'WORKOUT_STATUS';
    if (
      input.pendingSupersessionYmd &&
      input.scheduledDateYmd &&
      input.scheduledDateYmd >= input.pendingSupersessionYmd
    )
      return 'PENDING_SUPERSESSION';
    return null;
  }
}

/** Identical source protection for adjustment validation and read-only previews. */
export function calendarWorkoutProtection(
  row: {
    status: string;
    scheduledDate: Date | null;
    links: readonly unknown[];
    origin?: WorkoutOrigin | string | null;
  },
  planStatus: string,
  today: string,
  successorStart?: Date | null,
  actorOrigin?: WorkoutOrigin | null,
  kind: WorkoutMutationKind = 'PRESCRIPTION',
) {
  return workoutImmutabilityReason(
    {
      planStatus,
      workoutStatus: row.status,
      scheduledDateYmd: row.scheduledDate?.toISOString().slice(0, 10),
      athleteTodayYmd: today,
      activeActivityLinkCount: row.links.length,
      pendingSupersessionYmd: successorStart?.toISOString().slice(0, 10),
      workoutOrigin: row.origin,
      actorOrigin,
    },
    kind,
  );
}

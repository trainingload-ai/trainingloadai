import {
  isTodaySuggestionIntentType,
  isTodaySuggestionProactiveSignalKind,
  type TodaySuggestionIntensity,
  type TodaySuggestionProactiveSignal,
  type TodaySuggestionRecommendationKind,
} from '@shared/ai-today-suggestion-contract';
import { CoachTaskResultValidationError } from '../core/coach-task-result-error';
import { coachReplyHasExpectedScript } from '../core/coach-reply-script';
import type {
  TodaySuggestionConstraintProjection,
  TodaySuggestionDraft,
} from './today-suggestion.types';
import {
  hasRecentTrainingActivity,
  todaySuggestionScheduledWorkout,
} from './today-suggestion.types';

const RECOMMENDATION_KINDS = new Set<TodaySuggestionRecommendationKind>([
  'TRAIN',
  'RECOVER',
  'REST',
  'CHECK_IN',
  'SYNC_DATA',
  'ADJUST_PLAN',
  'REVIEW_ACTIVITY',
]);
const INTENSITIES = new Set<TodaySuggestionIntensity>([
  'VERY_EASY',
  'EASY',
  'MODERATE',
  'HARD',
]);
const ALLOWED_DECISION_HANDLING = new Set([
  'FOLLOW',
  'CONDITIONAL',
  'DEPART',
  'HISTORY',
  'IGNORE',
]);

/**
 * Server-enforced draft limits. The task instructions quote these values so the
 * model writes to fit instead of learning them from a rejection.
 */
export const TODAY_SUGGESTION_DRAFT_LIMITS = {
  headline: 120,
  summary: 700,
  detailCount: 4,
  detail: 160,
  uncertainty: 240,
  trainingBasisReason: 240,
  decisionReason: 320,
  proactiveSuggestedAction: 180,
} as const;

export function todaySuggestionHasExpectedScript(
  draft: Pick<
    TodaySuggestionDraft,
    | 'headline'
    | 'summary'
    | 'recommendation'
    | 'uncertainty'
    | 'proactiveSignal'
  >,
  locale: string,
) {
  const details = draft.recommendation?.details;
  if (details !== undefined && !Array.isArray(details)) return false;
  return [
    draft.headline,
    draft.summary,
    ...(details ?? []),
    draft.uncertainty ?? '',
    draft.proactiveSignal?.suggestedAction ?? '',
  ].every(
    (text) =>
      typeof text === 'string' &&
      coachReplyHasExpectedScript(
        text.replace(/^ {0,3}(?:`{3,}|~{3,})[^\n]*$/gm, ''),
        locale,
        4,
      ),
  );
}

const TODAY_BLOCKING_DAY_MARKER_CONSTRAINTS = new Set([
  'TODAY_DAY_MARKER_REST',
  'TODAY_DAY_MARKER_SICK',
  'TODAY_DAY_MARKER_INJURED',
  'TODAY_DAY_MARKER_VACATION',
]);

const TRAINING_BASIS_CORRECTIONS = {
  TRAINING_BASIS_WORKOUT_UNAVAILABLE:
    'Select a PLANNED or IN_PROGRESS workout for the projected date, or omit trainingBasis.',
} as const;

function rejectTrainingBasis(
  code: keyof typeof TRAINING_BASIS_CORRECTIONS,
): never {
  throw new CoachTaskResultValidationError(
    'TODAY_SUGGESTION_OUTPUT_REJECTED_TRAINING_BASIS',
    code,
    TRAINING_BASIS_CORRECTIONS[code],
  );
}

function rejectDraftField(code: string, correction: string): never {
  throw new CoachTaskResultValidationError(
    'TODAY_SUGGESTION_OUTPUT_REJECTED_DRAFT',
    code,
    correction,
  );
}

function rejectUnsupportedRecommendation(
  code: string,
  correction: string,
): never {
  throw new CoachTaskResultValidationError(
    `TODAY_SUGGESTION_OUTPUT_REJECTED_${code}`,
    code,
    correction,
  );
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function fieldTooLongCode(field: string) {
  return `${field
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .toUpperCase()}_TOO_LONG`;
}

function requiredText(
  value: unknown,
  max: number,
  code: string,
  field: string,
) {
  const text = String(value ?? '').trim();
  if (!text) rejectDraftField(code, `Provide a non-empty ${field} field.`);
  if (/\b(?:https?:\/\/|www\.)/i.test(text)) {
    rejectDraftField(
      'URL_NOT_ALLOWED',
      'Remove URLs from athlete-facing text.',
    );
  }
  if (text.length > max) {
    rejectDraftField(
      fieldTooLongCode(field),
      `Shorten ${field} to at most ${max} characters using complete sentences without dropping key limitations or next steps (received ${text.length}).`,
    );
  }
  return text;
}

function optionalText(value: unknown, max: number, field: string) {
  const text = String(value ?? '').trim();
  if (/\b(?:https?:\/\/|www\.)/i.test(text)) {
    rejectDraftField(
      'URL_NOT_ALLOWED',
      'Remove URLs from athlete-facing text.',
    );
  }
  if (!text) return undefined;
  if (text.length > max) {
    rejectDraftField(
      fieldTooLongCode(field),
      `Shorten ${field} to at most ${max} characters using complete sentences without dropping key limitations (received ${text.length}).`,
    );
  }
  return text;
}

function stringList(
  value: unknown,
  maxItems: number,
  maxLength: number,
  rejectOverlongField?: string,
) {
  const items = Array.isArray(value)
    ? [
        ...new Set(
          value.map((item) => String(item ?? '').trim()).filter(Boolean),
        ),
      ].slice(0, maxItems)
    : [];
  if (items.some((item) => /\b(?:https?:\/\/|www\.)/i.test(item))) {
    rejectDraftField(
      'URL_NOT_ALLOWED',
      'Remove URLs from athlete-facing text.',
    );
  }
  if (rejectOverlongField) {
    const tooLong = items.find((item) => item.length > maxLength);
    if (tooLong) {
      rejectDraftField(
        fieldTooLongCode(rejectOverlongField),
        `Shorten each entry in ${rejectOverlongField} to at most ${maxLength} characters using complete sentences (received ${tooLong.length}).`,
      );
    }
    return items;
  }
  return items.map((item) => item.slice(0, maxLength));
}

function parseProactiveSignal(
  value: unknown,
): TodaySuggestionProactiveSignal | undefined {
  if (value == null) return undefined;
  const signal = record(value);
  if (!signal) {
    rejectDraftField(
      'INVALID_PROACTIVE_SIGNAL',
      'Provide proactiveSignal as an object with kind (and optional suggestedAction), or omit it.',
    );
  }
  const kind = String(signal.kind ?? '').toUpperCase();
  if (!isTodaySuggestionProactiveSignalKind(kind)) {
    rejectDraftField(
      'INVALID_PROACTIVE_SIGNAL_KIND',
      'Use OVERLOAD_WARNING, UNPLANNED_TRAINING, POOR_RECOVERY, PLAN_UPDATE, or DAILY_BRIEF for proactiveSignal.kind.',
    );
  }
  const suggestedAction = optionalText(
    signal.suggestedAction,
    TODAY_SUGGESTION_DRAFT_LIMITS.proactiveSuggestedAction,
    'proactiveSignal.suggestedAction',
  );
  return { kind, ...(suggestedAction ? { suggestedAction } : {}) };
}

function trainingBasis(value: unknown): TodaySuggestionDraft['trainingBasis'] {
  if (value == null) return undefined;
  const basis = record(value);
  if (basis?.kind === 'SCHEDULED')
    return {
      kind: 'SCHEDULED',
      workoutId: requiredText(
        basis.workoutId,
        160,
        'TRAINING_BASIS_WORKOUT_REQUIRED',
        'trainingBasis.workoutId',
      ),
    };
  if (basis?.kind === 'ADDITIONAL')
    return {
      kind: 'ADDITIONAL',
      reason: requiredText(
        typeof basis.reason === 'string' ? basis.reason : undefined,
        TODAY_SUGGESTION_DRAFT_LIMITS.trainingBasisReason,
        'TRAINING_BASIS_REASON_REQUIRED',
        'trainingBasis.reason',
      ),
    };
  rejectDraftField(
    'INVALID_TRAINING_BASIS',
    'Use SCHEDULED or ADDITIONAL for trainingBasis.kind, or omit trainingBasis.',
  );
}

function parseCoachDecisionHandling(
  value: unknown,
): NonNullable<TodaySuggestionDraft['coachDecisionHandling']> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const handling = record(item);
    const decisionId = String(handling?.decisionId ?? '').trim();
    const action = String(handling?.handling ?? '')
      .trim()
      .toUpperCase();
    if (!decisionId || !ALLOWED_DECISION_HANDLING.has(action)) return [];
    return [
      {
        decisionId,
        handling: action as NonNullable<
          TodaySuggestionDraft['coachDecisionHandling']
        >[number]['handling'],
        reason:
          optionalText(
            handling?.reason,
            TODAY_SUGGESTION_DRAFT_LIMITS.decisionReason,
            'coachDecisionHandling.reason',
          ) ?? null,
      },
    ];
  });
}

export function validateTodaySuggestionDraft(
  raw: unknown,
): TodaySuggestionDraft {
  const row = record(raw);
  const recommendation = record(row?.recommendation);
  if (!row || !recommendation) {
    rejectDraftField(
      'INVALID_DRAFT',
      'Submit a draft object with a recommendation object.',
    );
  }
  const kind = String(recommendation.kind ?? '').toUpperCase();
  const preferredIntent =
    row.preferredIntent == null
      ? null
      : String(row.preferredIntent).toUpperCase();
  if (!RECOMMENDATION_KINDS.has(kind as TodaySuggestionRecommendationKind)) {
    rejectDraftField(
      'INVALID_RECOMMENDATION',
      'Use a supported recommendation.kind from the task contract.',
    );
  }
  if (
    preferredIntent !== null &&
    !isTodaySuggestionIntentType(preferredIntent)
  ) {
    rejectDraftField(
      'INVALID_INTENT',
      'Use an allowed preferredIntent or set it to null.',
    );
  }
  const rawIntensity = String(recommendation.intensity ?? '').toUpperCase();
  const intensity = rawIntensity
    ? (rawIntensity as TodaySuggestionIntensity)
    : undefined;
  if (intensity && !INTENSITIES.has(intensity)) {
    rejectDraftField(
      'INVALID_INTENSITY',
      'Use VERY_EASY, EASY, MODERATE or HARD, or omit intensity.',
    );
  }
  const rawDuration = Number(recommendation.durationMinutes);
  const durationMinutes = Number.isInteger(rawDuration)
    ? Math.min(240, Math.max(5, rawDuration))
    : undefined;
  const secondaryIntents = stringList(row.secondaryIntents, 4, 48).filter(
    isTodaySuggestionIntentType,
  );
  const basis = trainingBasis(row.trainingBasis);
  const proactiveSignal = parseProactiveSignal(row.proactiveSignal);
  const details = stringList(
    recommendation.details,
    TODAY_SUGGESTION_DRAFT_LIMITS.detailCount,
    TODAY_SUGGESTION_DRAFT_LIMITS.detail,
    'recommendation.details',
  );
  const uncertainty = optionalText(
    row.uncertainty,
    TODAY_SUGGESTION_DRAFT_LIMITS.uncertainty,
    'uncertainty',
  );
  const coachDecisionHandling = parseCoachDecisionHandling(
    row.coachDecisionHandling,
  );
  return {
    headline: requiredText(
      row.headline,
      TODAY_SUGGESTION_DRAFT_LIMITS.headline,
      'HEADLINE_REQUIRED',
      'headline',
    ),
    summary: requiredText(
      row.summary,
      TODAY_SUGGESTION_DRAFT_LIMITS.summary,
      'SUMMARY_REQUIRED',
      'summary',
    ),
    ...(proactiveSignal ? { proactiveSignal } : {}),
    recommendation: {
      kind: kind as TodaySuggestionRecommendationKind,
      ...(durationMinutes ? { durationMinutes } : {}),
      ...(intensity ? { intensity } : {}),
      ...(details.length ? { details } : {}),
    },
    confidence: ['HIGH', 'MEDIUM', 'LOW'].includes(
      String(row.confidence ?? '').toUpperCase(),
    )
      ? (String(
          row.confidence,
        ).toUpperCase() as TodaySuggestionDraft['confidence'])
      : 'LOW',
    ...(uncertainty ? { uncertainty } : {}),
    evidenceCodes: stringList(row.evidenceCodes, 6, 64),
    preferredIntent: isTodaySuggestionIntentType(preferredIntent)
      ? preferredIntent
      : null,
    secondaryIntents,
    tags: stringList(row.tags, 5, 32),
    ...(basis ? { trainingBasis: basis } : {}),
    ...(coachDecisionHandling.length ? { coachDecisionHandling } : {}),
  };
}

/**
 * Validate a background Agent draft against format rules and hard enum safety
 * redlines only. Natural-language coaching prose is never regex-policed or
 * sentence-stripped here; data hygiene and the core Coach Prompt own copy craft.
 */
export function validateTodaySuggestionDraftForProjection(
  raw: unknown,
  projection: TodaySuggestionConstraintProjection,
): TodaySuggestionDraft {
  const draft = validateTodaySuggestionDraft(raw);

  // Hard Safety Redline 1: Today suggestion never creates standalone workouts.
  if (
    draft.preferredIntent === 'CREATE_TODAY_WORKOUT' ||
    draft.secondaryIntents.includes('CREATE_TODAY_WORKOUT')
  ) {
    rejectUnsupportedRecommendation(
      'WORKOUT_CREATION_DISABLED',
      'Today suggestion provides guidance only and does not create workouts directly. Use ASK_COACH as preferredIntent and leave secondaryIntents empty.',
    );
  }

  // Hard Safety Redline 2: Respect explicit today day markers (REST/SICK/INJURED/VACATION).
  const hasBlockingDayMarker = (projection.constraints ?? []).some((code) =>
    TODAY_BLOCKING_DAY_MARKER_CONSTRAINTS.has(code),
  );
  if (hasBlockingDayMarker) {
    if (
      draft.recommendation.kind === 'TRAIN' ||
      draft.recommendation.intensity === 'HARD'
    ) {
      rejectUnsupportedRecommendation(
        'DAY_MARKER_CONFLICT',
        'Today is marked as a rest, sick, injured, or vacation day. Recommend REST, RECOVER, or ADJUST_PLAN without prescribing training or hard intensity.',
      );
    }
    if (
      draft.recommendation.kind === 'ADJUST_PLAN' ||
      draft.recommendation.kind === 'REST'
    ) {
      delete draft.recommendation.intensity;
      delete draft.recommendation.durationMinutes;
    }
  }

  // Hard Safety Redline 3: Never recommend training or hard intensity under HIGH_CONCERN.
  if (
    projection.highConcern &&
    (draft.recommendation.kind === 'TRAIN' ||
      draft.recommendation.intensity === 'HARD')
  ) {
    rejectUnsupportedRecommendation(
      'HIGH_CONCERN',
      'Account for the high-concern evidence without recommending training or hard intensity.',
    );
  }

  // Hard Safety Redline 4: Honor explicit athlete feedback for today.
  if (
    ['REST_TODAY', 'TRAINED_ELSEWHERE', 'DATA_PENDING'].includes(
      projection.userFeedback?.feedback ?? '',
    ) &&
    (draft.recommendation.kind === 'TRAIN' ||
      ['OPEN_TODAY_WORKOUT', 'SCHEDULE_REMINDER'].includes(
        draft.preferredIntent ?? '',
      ))
  ) {
    rejectUnsupportedRecommendation(
      'EXPLICIT_FEEDBACK',
      'Honor the athlete’s feedback and remove training recommendations and training actions for today.',
    );
  }

  // Lenient trainingBasis handling: optional, auto-link single remaining scheduled
  // workout on TRAIN when omitted, reject only an explicitly invalid workoutId,
  // and drop trainingBasis cleanly on non-TRAIN recommendations.
  const scheduledWorkout = todaySuggestionScheduledWorkout(projection, draft);
  if (draft.recommendation.kind === 'TRAIN') {
    const basis = draft.trainingBasis;
    if (!basis) {
      const remainingScheduled = (projection.todayWorkouts ?? []).filter(
        (workout) =>
          ['PLANNED', 'IN_PROGRESS'].includes(workout.status) &&
          (!workout.scheduledDate || workout.scheduledDate === projection.date),
      );
      if (remainingScheduled.length === 1) {
        draft.trainingBasis = {
          kind: 'SCHEDULED',
          workoutId: remainingScheduled[0].id,
        };
      }
    } else if (basis.kind === 'SCHEDULED' && !scheduledWorkout) {
      rejectTrainingBasis('TRAINING_BASIS_WORKOUT_UNAVAILABLE');
    }
  } else if (draft.trainingBasis) {
    delete draft.trainingBasis;
  }

  const load = record(projection.lightContext?.load);
  const factualEvidence = new Set<string>(projection.constraints ?? []);
  if (hasRecentTrainingActivity(projection))
    factualEvidence.add('RECENT_ACTIVITY');
  if (projection.activePlan) factualEvidence.add('PLAN_CONTEXT');
  if (projection.pendingCalendarDraft?.affectingTodayOrTomorrow.length) {
    factualEvidence.add('PENDING_CALENDAR_DRAFT');
  }
  if (load && Object.values(load).some((value) => typeof value === 'number'))
    factualEvidence.add('RECENT_LOAD');
  const competition = record(projection.lightContext?.competition);
  if (
    Array.isArray(competition?.activeInfluences) &&
    competition.activeInfluences.length
  )
    factualEvidence.add('COMPETITION_CONTEXT');
  draft.evidenceCodes = draft.evidenceCodes.filter((code) =>
    factualEvidence.has(code),
  );
  return draft;
}

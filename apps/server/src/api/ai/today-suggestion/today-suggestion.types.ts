import type {
  TodaySuggestionAccessState,
  TodaySuggestionFeedback,
  TodaySuggestionIntentType,
  TodaySuggestionProactiveSignal,
  TodaySuggestionRecommendationKind,
  TodaySuggestionTriggerReason,
  TodaySuggestionWorkout,
} from '@shared/ai-today-suggestion-contract';
import {
  PREVIEW_BACKED_PLAN_DECISION_TYPES,
  type TodayAdviceCoachDecision,
  type TodayAdviceCoachState,
} from '../coach-state-context.service';
import type { ActivityEvidenceSnapshot } from '../core/training-data-coverage-query.service';
import type {
  TodayWeatherImpact,
  WeatherAttribution,
} from '@/weather/weather.types';
import type { ScheduleAdherenceSummary } from '../core/calendar-facts.util';

export const TODAY_SUGGESTION_POLICY_VERSION = 'today-proactive-whitelist-v12';

export type TodaySuggestionConstraintCode =
  | 'NEVER_RECORDED_ACTIVITY'
  | 'LAST_ACTIVITY_OVER_30_DAYS'
  | 'ACTIVITY_PROCESSING_PENDING'
  | 'TODAY_WORKOUT_COMPLETED'
  | 'TODAY_WORKOUT_AVAILABLE'
  | 'TODAY_DAY_MARKER_REST'
  | 'TODAY_DAY_MARKER_SICK'
  | 'TODAY_DAY_MARKER_INJURED'
  | 'TODAY_DAY_MARKER_VACATION'
  | 'NO_ACTIVE_PLAN'
  | 'WAITING_FOR_USER'
  | 'WAITING_FOR_DATA'
  | 'HIGH_CONCERN'
  | 'AI_DISABLED'
  | 'ACCESS_DENIED';

export type TodaySuggestionDayMarkerFact = {
  date: string;
  type: 'REST' | 'SICK' | 'INJURED' | 'VACATION' | 'NOTE';
  note: string | null;
  updatedAt?: string | null;
};

export type TodaySuggestionPendingDraftItemFact = {
  kind: 'ADD' | 'UPDATE' | 'DELETE' | 'SKIP';
  id: string;
  name: string | null;
  sportType: string | null;
  originalDate: string | null;
  targetDate: string | null;
  durationMinutes: number | null;
};

export type TodaySuggestionPendingDraftFact = {
  draftId: string;
  revision: number;
  stage: string;
  confirmed: false;
  ageHours: number;
  note: string;
  totalEditCount: number;
  affectingTodayOrTomorrow: TodaySuggestionPendingDraftItemFact[];
};

export type TodaySuggestionWorkoutFact = {
  id: string;
  planId: string | null;
  scheduledDate: string | null;
  name: string;
  sportType: string;
  status: string;
  plannedDurationSeconds: number | null;
  linkedActivityCount: number;
  revision?: number;
  updatedAt?: string | null;
};

export type TodaySuggestionRecentChatTurn = {
  role: 'USER' | 'ASSISTANT';
  text: string;
  createdAt: string;
};

export type TodaySuggestionRecentChatDigest = {
  title?: string;
  summary?: string;
  updatedAt: string;
  recentTurns?: TodaySuggestionRecentChatTurn[];
};

export type TodaySuggestionConstraintProjection = {
  userId: string;
  locale: string;
  date: string;
  timezone: string | null;
  edition: 'self-host' | 'cloud';
  allowAi: boolean;
  featureAllowed: boolean;
  accessState: TodaySuggestionAccessState;
  aiState?: string;
  factHash: string;
  whitelistTriggerHash: string;
  activityTriggerHash: string;
  planTriggerHash: string;
  isSyncing: boolean;
  memoryRevision?: string;
  trainingFactVersion?: string | null;
  constraintHash: string;
  continuityHash: string;
  validUntil: Date;
  localTime: string;
  minutesUntilDayEnd: number;
  constraints: TodaySuggestionConstraintCode[];
  requiredToolNames: string[];
  lightContext: Record<string, unknown>;
  activePlan: {
    id: string;
    title: string;
    goal: string | null;
    currentWeekIndex: number | null;
  } | null;
  todayWorkouts: TodaySuggestionWorkoutFact[];
  tomorrowWorkouts: TodaySuggestionWorkoutFact[];
  dayMarkers?: TodaySuggestionDayMarkerFact[];
  pendingCalendarDraft?: TodaySuggestionPendingDraftFact | null;
  pendingCalendarDraftReadStatus?: 'AVAILABLE' | 'UNAVAILABLE';
  latestActivityId: string | null;
  matchingActivityId?: string | null;
  latestActivityAt: string | null;
  todayActivityCount?: number;
  coverageDiagnosis?: Record<string, unknown> | null;
  activityEvidence: ActivityEvidenceSnapshot;
  coachState: TodayAdviceCoachState;
  latestAthleteState?: TodayAdviceCoachState['athleteState'];
  pendingInquiry: {
    caseId: string;
    questionId: string;
  } | null;
  activeDecisionId: string | null;
  highConcern: boolean;
  userFeedback?: {
    feedback: TodaySuggestionFeedback;
    recordedAt: string;
    quietUntil: string | null;
  } | null;
  weatherImpact: TodayWeatherImpact;
  weatherAttribution: WeatherAttribution | null;
  recentChatDigest?: TodaySuggestionRecentChatDigest[];
  scheduleAdherence?: ScheduleAdherenceSummary;
  triggerReason?: TodaySuggestionTriggerReason;
};

export type TodaySuggestionDraft = {
  headline: string;
  summary: string;
  proactiveSignal?: TodaySuggestionProactiveSignal;
  recommendation: {
    kind: TodaySuggestionRecommendationKind;
    durationMinutes?: number;
    intensity?: 'VERY_EASY' | 'EASY' | 'MODERATE' | 'HARD';
    details?: string[];
  };
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  uncertainty?: string;
  evidenceCodes: string[];
  preferredIntent: TodaySuggestionIntentType | null;
  secondaryIntents: TodaySuggestionIntentType[];
  generatedWorkout?: TodaySuggestionWorkout;
  tags: string[];
  trainingBasis?:
    | { kind: 'SCHEDULED'; workoutId: string }
    | { kind: 'ADDITIONAL'; reason: string };
  coachDecisionHandling?: Array<{
    decisionId: string;
    handling: 'FOLLOW' | 'CONDITIONAL' | 'DEPART' | 'HISTORY' | 'IGNORE';
    reason: string | null;
  }>;
};

export function isRelevantTodaySuggestionDecision(
  decision: TodayAdviceCoachDecision,
): boolean {
  return (
    !(
      decision.stateRole === 'ACTIVE_PROPOSAL' &&
      PREVIEW_BACKED_PLAN_DECISION_TYPES.includes(decision.decisionType)
    ) &&
    ['TODAY', 'TOMORROW', 'UNKNOWN'].includes(decision.relevance) &&
    ['ACTIVE_PROPOSAL', 'REJECTED_HISTORY', 'APPLIED_HISTORY'].includes(
      decision.stateRole,
    )
  );
}

export function todaySuggestionCoachAvailable(
  projection: Partial<
    Pick<
      TodaySuggestionConstraintProjection,
      'allowAi' | 'featureAllowed' | 'aiState'
    >
  >,
) {
  return (
    projection.allowAi !== false &&
    projection.featureAllowed !== false &&
    !['not_configured', 'disabled', 'misconfigured'].includes(
      projection.aiState ?? '',
    )
  );
}

export function todaySuggestionScheduledWorkout(
  projection: Pick<
    TodaySuggestionConstraintProjection,
    'date' | 'todayWorkouts'
  >,
  draft: Pick<TodaySuggestionDraft, 'trainingBasis'>,
) {
  const basis = draft.trainingBasis;
  return projection.todayWorkouts.find(
    (workout) =>
      ['PLANNED', 'IN_PROGRESS'].includes(workout.status) &&
      (!workout.scheduledDate || workout.scheduledDate === projection.date) &&
      (basis?.kind !== 'SCHEDULED' || workout.id === basis.workoutId),
  );
}

export type TodaySuggestionAgentRun = {
  draft: TodaySuggestionDraft;
  provider: string | null;
  model: string;
  runId: string;
  operationId: string;
  replayed: boolean;
};

export function hasRecentTrainingActivity(
  projection: TodaySuggestionConstraintProjection,
) {
  return (
    !(projection.constraints ?? []).includes('LAST_ACTIVITY_OVER_30_DAYS') &&
    Boolean(
      projection.latestActivityId ||
      projection.activityEvidence?.activities?.readyCount > 0,
    )
  );
}

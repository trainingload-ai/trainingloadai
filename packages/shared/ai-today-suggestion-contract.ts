import type {
  WorkoutStructure,
  WorkoutStructureKind,
} from "./workout-structure";
import type { WorkoutSummary } from "./workout-summary";

export const TODAY_SUGGESTION_VERSION = 2 as const;
export const TODAY_SUGGESTION_CONTRACT_VERSION = 3 as const;

export const TODAY_SUGGESTION_ACCESS_STATES = [
  "ENABLED",
  "AI_DISABLED",
  "ACCESS_DENIED",
  "AI_NOT_CONFIGURED",
] as const;

export type TodaySuggestionAccessState =
  (typeof TODAY_SUGGESTION_ACCESS_STATES)[number];

export const TODAY_SUGGESTION_REFRESH_STATES = [
  "IDLE",
  "SYNCING",
  "GENERATING",
  "ERROR",
] as const;

export type TodaySuggestionRefreshState =
  (typeof TODAY_SUGGESTION_REFRESH_STATES)[number];

export const TODAY_SUGGESTION_TRIGGER_REASONS = [
  "DAY_ROLLOVER",
  "ACTIVITY_SYNCED",
  "PLAN_CHANGED",
] as const;

export type TodaySuggestionTriggerReason =
  (typeof TODAY_SUGGESTION_TRIGGER_REASONS)[number];

export const TODAY_SUGGESTION_PROACTIVE_SIGNAL_KINDS = [
  "OVERLOAD_WARNING",
  "UNPLANNED_TRAINING",
  "POOR_RECOVERY",
  "PLAN_UPDATE",
  "DAILY_BRIEF",
] as const;

export type TodaySuggestionProactiveSignalKind =
  (typeof TODAY_SUGGESTION_PROACTIVE_SIGNAL_KINDS)[number];

export type TodaySuggestionProactiveSignal = {
  kind: TodaySuggestionProactiveSignalKind;
  suggestedAction?: string;
};

export type TodaySuggestionWeatherAttribution = {
  serviceName: string;
  modified: true;
  legalPageUrl?: string;
};

export const TODAY_SUGGESTION_INTENT_TYPES = [
  "OPEN_TODAY_WORKOUT",
  "OPEN_PLAN",
  "OPEN_ASSESSMENT",
  "OPEN_PROVIDER_SETTINGS",
  "OPEN_IMPORT",
  "OPEN_ACTIVITY_REVIEW",
  "OPEN_DECISION",
  "ASK_COACH",
  "VIEW_TOMORROW",
  "CREATE_TODAY_WORKOUT",
  "SCHEDULE_REMINDER",
] as const;

export type TodaySuggestionIntentType =
  (typeof TODAY_SUGGESTION_INTENT_TYPES)[number];

type IntentBase<T extends TodaySuggestionIntentType> = {
  type: T;
  label: string;
};

export type TodaySuggestionIntent =
  | (IntentBase<"OPEN_TODAY_WORKOUT"> & {
      workoutId: string;
      scheduledDate: string;
      planId?: string | null;
    })
  | (IntentBase<"OPEN_PLAN"> & { planId: string })
  | (IntentBase<"OPEN_ASSESSMENT"> & { caseId: string })
  | (IntentBase<"OPEN_PROVIDER_SETTINGS"> & { provider?: string })
  | IntentBase<"OPEN_IMPORT">
  | (IntentBase<"OPEN_ACTIVITY_REVIEW"> & { activityId: string })
  | (IntentBase<"OPEN_DECISION"> & { decisionId: string })
  | (IntentBase<"ASK_COACH"> & {
      starterCode: string;
      prompt?: string;
      conversationKey?: string;
      workoutId?: string;
    })
  | (IntentBase<"VIEW_TOMORROW"> & { date: string })
  | (IntentBase<"CREATE_TODAY_WORKOUT"> & {
      proposalToken: string;
      preview: TodaySuggestionWorkout;
    })
  | (IntentBase<"SCHEDULE_REMINDER"> & {
      earliestAt: string;
      latestAt: string;
      reminderId?: string | null;
    });

export type TodaySuggestionDeliveryState =
  | "GENERATED"
  | "CACHED"
  | "FACT_FALLBACK"
  | "AI_UNAVAILABLE";

export type TodaySuggestionDeliveryReason =
  | "GENERATED"
  | "CACHE_HIT"
  | "COACH_STATE_UNAVAILABLE"
  | "FACTS_CHANGED"
  | "GENERATION_IN_PROGRESS"
  | "RETRY_COOLDOWN"
  | "AI_DISABLED"
  | "AI_NOT_CONFIGURED"
  | "ACCESS_DENIED"
  | "CONTEXT_TOO_LARGE"
  | "OUTPUT_REJECTED"
  | "UPSTREAM_TIMEOUT"
  | "UPSTREAM_ERROR";

export type TodaySuggestionRecommendationKind =
  | "TRAIN"
  | "RECOVER"
  | "REST"
  | "CHECK_IN"
  | "SYNC_DATA"
  | "ADJUST_PLAN"
  | "REVIEW_ACTIVITY";

export type TodaySuggestionIntensity =
  | "VERY_EASY"
  | "EASY"
  | "MODERATE"
  | "HARD";

export type TodaySuggestionWorkout = {
  sportType: "RUN" | "CYCLING" | "SWIM" | "STRETCHING" | "STRENGTH" | "UNKNOWN";
  sportDefinitionCode?: string | null;
  name: string;
  notes: string;
  structureKind: WorkoutStructureKind;
  dslVersion: 1;
  text: string;
  structure: WorkoutStructure;
  summary: WorkoutSummary;
};

export function isTodaySuggestionWorkout(
  value: unknown,
): value is TodaySuggestionWorkout {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    ["RUN", "CYCLING", "SWIM", "STRETCHING", "STRENGTH", "UNKNOWN"].includes(
      String(row.sportType ?? ""),
    ) &&
    typeof row.name === "string" &&
    typeof row.notes === "string" &&
    ["ENDURANCE", "STRENGTH", "FREEFORM"].includes(
      String(row.structureKind ?? ""),
    ) &&
    row.dslVersion === 1 &&
    typeof row.text === "string" &&
    Boolean(row.structure && typeof row.structure === "object") &&
    Boolean(row.summary && typeof row.summary === "object")
  );
}

export type TodaySuggestionEvidence = {
  code: string;
  label: string;
  evidenceRefs?: string[];
};

export type TodaySuggestionPayloadV3 = {
  generationToken: string;
  date: string;
  triggerReason: TodaySuggestionTriggerReason;
  generatedAt: string;
  hasUnreadUpdate: boolean;
  headline: string;
  summary: string;
  proactiveSignal?: TodaySuggestionProactiveSignal;
  recommendation?: {
    kind: TodaySuggestionRecommendationKind;
    durationMinutes?: number;
    intensity?: TodaySuggestionIntensity;
    details?: string[];
  };
  confidence?: "HIGH" | "MEDIUM" | "LOW";
  uncertainty?: string;
  evidence: TodaySuggestionEvidence[];
  primaryIntent: TodaySuggestionIntent | null;
  tags?: string[];
  weatherAttribution?: TodaySuggestionWeatherAttribution;
  assessmentCaseRef?: { caseId: string; questionId: string };
  decisionRef?: { decisionId: string };
  validUntil?: string;
};

export type TodaySuggestionResponseV3 = {
  version: typeof TODAY_SUGGESTION_CONTRACT_VERSION;
  accessState: TodaySuggestionAccessState;
  refreshState: TodaySuggestionRefreshState;
  suggestion: TodaySuggestionPayloadV3 | null;
  retryAfter?: string | null;
};

export type TodaySuggestionOpenRequest = {
  generationToken: string;
};

export type TodaySuggestionOpenResponse = {
  ok: true;
  openedGenerationToken: string | null;
  openedAt: string | null;
};

/** Legacy v2 snapshot shape retained for stored row reading and cross-client rollout compatibility. */
export type TodaySuggestionV2 = {
  version: typeof TODAY_SUGGESTION_VERSION;
  suggestionId: string;
  delivery: {
    state: TodaySuggestionDeliveryState;
    reasonCode: TodaySuggestionDeliveryReason;
    generatedAt: string | null;
    cached?: boolean;
  };
  headline: string;
  summary: string;
  recommendation: {
    kind: TodaySuggestionRecommendationKind;
    durationMinutes?: number;
    intensity?: TodaySuggestionIntensity;
    details?: string[];
  };
  confidence: "HIGH" | "MEDIUM" | "LOW";
  uncertainty?: string;
  evidence: Array<{
    code: string;
    label: string;
    evidenceRefs: string[];
  }>;
  primaryIntent: TodaySuggestionIntent | null;
  secondaryIntents: TodaySuggestionIntent[];
  assessmentCaseRef?: { caseId: string; questionId: string };
  decisionRef?: { decisionId: string };
  validUntil: string;
};

export const TODAY_SUGGESTION_INTERACTION_KINDS = [
  "PRESENTED",
  "INTENT_SELECTED",
  "FEEDBACK",
] as const;

export type TodaySuggestionInteractionKind =
  (typeof TODAY_SUGGESTION_INTERACTION_KINDS)[number];

export const TODAY_SUGGESTION_FEEDBACK_VALUES = [
  "REST_TODAY",
  "TRAINED_ELSEWHERE",
  "DATA_PENDING",
  "LATER",
] as const;

export type TodaySuggestionFeedback =
  (typeof TODAY_SUGGESTION_FEEDBACK_VALUES)[number];

export type TodaySuggestionInteractionInput =
  | { kind: "PRESENTED" }
  | { kind: "INTENT_SELECTED"; intentType: TodaySuggestionIntentType }
  | { kind: "FEEDBACK"; feedback: TodaySuggestionFeedback };

export type TodaySuggestionWorkoutExecutionResult = {
  workoutId: string;
  actionId: string;
  undoUntil: string | null;
  intent: Extract<TodaySuggestionIntent, { type: "OPEN_TODAY_WORKOUT" }>;
};

export type TodaySuggestionReminderResult = {
  reminderId: string;
  remindAt: string;
};

export function isTodaySuggestionAccessState(
  value: unknown,
): value is TodaySuggestionAccessState {
  return TODAY_SUGGESTION_ACCESS_STATES.includes(
    String(value ?? "") as TodaySuggestionAccessState,
  );
}

export function isTodaySuggestionRefreshState(
  value: unknown,
): value is TodaySuggestionRefreshState {
  return TODAY_SUGGESTION_REFRESH_STATES.includes(
    String(value ?? "") as TodaySuggestionRefreshState,
  );
}

export function isTodaySuggestionTriggerReason(
  value: unknown,
): value is TodaySuggestionTriggerReason {
  return TODAY_SUGGESTION_TRIGGER_REASONS.includes(
    String(value ?? "") as TodaySuggestionTriggerReason,
  );
}

export function isTodaySuggestionProactiveSignalKind(
  value: unknown,
): value is TodaySuggestionProactiveSignalKind {
  return TODAY_SUGGESTION_PROACTIVE_SIGNAL_KINDS.includes(
    String(value ?? "") as TodaySuggestionProactiveSignalKind,
  );
}

export function isTodaySuggestionResponseV3(
  value: unknown,
): value is TodaySuggestionResponseV3 {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    isTodaySuggestionAccessState(row.accessState) &&
    isTodaySuggestionRefreshState(row.refreshState) &&
    (row.suggestion === null ||
      (Boolean(row.suggestion) && typeof row.suggestion === "object"))
  );
}

export function isTodaySuggestionIntentType(
  value: unknown,
): value is TodaySuggestionIntentType {
  return TODAY_SUGGESTION_INTENT_TYPES.includes(
    String(value ?? "") as TodaySuggestionIntentType,
  );
}

export function isTodaySuggestionFeedback(
  value: unknown,
): value is TodaySuggestionFeedback {
  return TODAY_SUGGESTION_FEEDBACK_VALUES.includes(
    String(value ?? "") as TodaySuggestionFeedback,
  );
}

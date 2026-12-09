/**
 * Unified contract for non-calendar Tier-1 pending entity proposals staged by AI Coach
 * and committed exclusively via UI confirmation button clicks.
 */

export const PENDING_PROPOSAL_CATEGORIES = [
  "dayMarkers",
  "metrics",
  "competitions",
  "memory",
  "activities",
] as const;

export type PendingProposalCategory =
  (typeof PENDING_PROPOSAL_CATEGORIES)[number];

export const COACH_ENTITY_PROPOSAL_DECISION_TYPES: Record<
  PendingProposalCategory,
  string
> = {
  dayMarkers: "ENTITY_DAY_MARKER_UPDATE",
  metrics: "ENTITY_FITNESS_METRIC_MUTATION",
  competitions: "ENTITY_COMPETITION_EVENT_MUTATION",
  memory: "ENTITY_ATHLETE_MEMORY_UPDATE",
  activities: "ENTITY_ACTIVITY_DELETE",
};

export const ALL_ENTITY_PROPOSAL_DECISION_TYPES = Object.values(
  COACH_ENTITY_PROPOSAL_DECISION_TYPES,
);

const DECISION_TYPE_TO_CATEGORY = new Map<string, PendingProposalCategory>(
  (
    Object.entries(COACH_ENTITY_PROPOSAL_DECISION_TYPES) as Array<
      [PendingProposalCategory, string]
    >
  ).map(([category, decisionType]) => [decisionType, category]),
);

export function categoryForEntityProposalDecisionType(
  decisionType: string,
): PendingProposalCategory | null {
  return DECISION_TYPE_TO_CATEGORY.get(decisionType) ?? null;
}

export type CalendarDayMarkerKind =
  | "REST"
  | "SICK"
  | "INJURED"
  | "VACATION"
  | "NOTE";

export type DayMarkerProposalPayload = {
  kind: "day_marker_update";
  dates: string[];
  type: CalendarDayMarkerKind | null;
  note: string | null;
  existingMarkers?: Array<{
    date: string;
    type: CalendarDayMarkerKind;
    note: string | null;
  }>;
};

export type FitnessMetricProposalPayload = {
  kind: "fitness_metric_mutation";
  action: "UPSERT" | "DELETE";
  metricType: string;
  sportType: string;
  effectiveDate: string;
  value?: number;
  value2?: number | null;
  previousValue?: number | null;
  previousValue2?: number | null;
  unit?: string | null;
  zoneImpact?: string | null;
};

export type CompetitionProposalPayload = {
  kind: "competition_event_mutation";
  action: "CREATE" | "UPDATE" | "CANCEL" | "RESTORE" | "DELETE";
  eventId?: string;
  expectedVersion?: number;
  title?: string;
  sportType?: string;
  sportDefinitionCode?: string | null;
  distanceMeters?: number | null;
  startDate?: string;
  endDate?: string | null;
  startTimeMinute?: number | null;
  timezone?: string | null;
  importance?: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  goalType?: "FINISH" | "TARGET_TIME" | "PERFORMANCE" | "EXPERIENCE";
  targetTimeSeconds?: number | null;
  location?: string | null;
  notes?: string | null;
  previousTitle?: string | null;
  previousStartDate?: string | null;
};

export type AthleteMemoryProposalPayload = {
  kind: "athlete_memory_update";
  operation: "UPDATE" | "FORGET";
  summary: string;
  section?: string | null;
  expectedDocumentVersion: number;
  beforeMarkdown: string;
  afterMarkdown: string;
  addedLines: string[];
  removedLines: string[];
};

export type ActivityDeleteProposalPayload = {
  kind: "activity_delete";
  hashId: string;
  activityName?: string | null;
  sportType?: string | null;
  activityDate?: string | null;
  distanceMeters?: number | null;
  durationSeconds?: number | null;
};

export type CoachPendingEntityProposalPayload =
  | DayMarkerProposalPayload
  | FitnessMetricProposalPayload
  | CompetitionProposalPayload
  | AthleteMemoryProposalPayload
  | ActivityDeleteProposalPayload;

export type CoachPendingEntityProposal = {
  id: string;
  category: PendingProposalCategory;
  decisionType: string;
  state: "PROPOSED" | "APPLIED" | "REJECTED" | "SUPERSEDED";
  summary: string;
  rationale?: string | null;
  payload: CoachPendingEntityProposalPayload;
  createdAt: string;
};

export type ConfirmPendingEntityProposalsResponse = {
  appliedIds: string[];
  failed: Array<{
    id: string;
    category: PendingProposalCategory;
    code: string;
    message: string;
  }>;
};

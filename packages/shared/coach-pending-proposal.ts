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

export const COACH_ACTIVITY_PLAN_LINK_DECISION_TYPE =
  "ENTITY_ACTIVITY_PLAN_LINK" as const;
export const COACH_ACTIVITY_PLAN_UNLINK_DECISION_TYPE =
  "ENTITY_ACTIVITY_PLAN_UNLINK" as const;

export const ALL_ENTITY_PROPOSAL_DECISION_TYPES: string[] = [
  ...Object.values(COACH_ENTITY_PROPOSAL_DECISION_TYPES),
  COACH_ACTIVITY_PLAN_LINK_DECISION_TYPE,
  COACH_ACTIVITY_PLAN_UNLINK_DECISION_TYPE,
];

const DECISION_TYPE_TO_CATEGORY = new Map<string, PendingProposalCategory>([
  ...(
    Object.entries(COACH_ENTITY_PROPOSAL_DECISION_TYPES) as Array<
      [PendingProposalCategory, string]
    >
  ).map(([category, decisionType]) => [decisionType, category] as const),
  [COACH_ACTIVITY_PLAN_LINK_DECISION_TYPE, "activities"],
  [COACH_ACTIVITY_PLAN_UNLINK_DECISION_TYPE, "activities"],
]);

export function categoryForEntityProposalDecisionType(
  decisionType: string,
): PendingProposalCategory | null {
  return DECISION_TYPE_TO_CATEGORY.get(decisionType) ?? null;
}

export function decisionTypesForCategory(
  category: PendingProposalCategory,
): string[] {
  if (category === "activities") {
    return [
      COACH_ENTITY_PROPOSAL_DECISION_TYPES.activities,
      COACH_ACTIVITY_PLAN_LINK_DECISION_TYPE,
      COACH_ACTIVITY_PLAN_UNLINK_DECISION_TYPE,
    ];
  }
  return [COACH_ENTITY_PROPOSAL_DECISION_TYPES[category]];
}

export function decisionTypeForProposalPayload(
  category: PendingProposalCategory,
  payload: CoachPendingEntityProposalPayload,
): string {
  if (payload.kind === "activity_plan_link") {
    return COACH_ACTIVITY_PLAN_LINK_DECISION_TYPE;
  }
  if (payload.kind === "activity_plan_unlink") {
    return COACH_ACTIVITY_PLAN_UNLINK_DECISION_TYPE;
  }
  return COACH_ENTITY_PROPOSAL_DECISION_TYPES[category];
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
    updatedAt?: string | null;
  }>;
};

export type FitnessAssessmentProposalRef = {
  calculationId: string;
  applyOptionId: string;
  proposalDigest: string;
  methodId?: string | null;
  methodVersion?: string | null;
  policyVersion?: string | null;
  expiresAt?: string | null;
  sessionId?: string | null;
  branchId?: string | null;
  changes?: Array<{
    metric: string;
    value: number;
    unit: string;
    currentValue?: number | null;
    delta?: number | null;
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
  /** Distinguishes target-day manual value vs effective-on-date fallback for historical edits (Spec:S03). */
  previousValueSource?: "TARGET_DATE_MANUAL" | "EFFECTIVE_ON_DATE" | "NONE";
  targetDateManualRecordId?: string | null;
  targetDateManualValue?: number | null;
  targetDateManualValue2?: number | null;
  targetDateEffectiveValue?: number | null;
  targetDateEffectiveValue2?: number | null;
  unit?: string | null;
  unit2?: string | null;
  zoneImpact?: string | null;
  assessment?: FitnessAssessmentProposalRef;
};

export type CompetitionFieldChangeStatus = "SET" | "UPDATED" | "CLEARED";

export type CompetitionFieldChange = {
  field:
    | "title"
    | "sportType"
    | "sportDefinitionCode"
    | "distanceMeters"
    | "startDate"
    | "endDate"
    | "startTimeMinute"
    | "timezone"
    | "importance"
    | "goalType"
    | "targetTimeSeconds"
    | "location"
    | "notes";
  status: CompetitionFieldChangeStatus;
  before: string | number | null;
  after: string | number | null;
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
  /** Unified field-level diff for UPDATE proposals (EV01). */
  fieldChanges?: CompetitionFieldChange[];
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
  /** Timing rules active on the base document when the proposal was staged. */
  baseTiming?: Array<{
    text: string;
    validUntil?: string;
    reviewAfter?: string;
  }>;
  /** Originating user chat message ID so background extraction can skip duplicate writes. */
  sourceMessageId?: string | null;
};

export type ActivityDeleteProposalPayload = {
  kind: "activity_delete";
  hashId: string;
  activityName?: string | null;
  sportType?: string | null;
  activityDate?: string | null;
  /** Activity-local start time (HH:mm) to disambiguate same-day activities (UL01). */
  activityTime?: string | null;
  timezone?: string | null;
  distanceMeters?: number | null;
  durationSeconds?: number | null;
};

export type ActivityPlanLinkProposalPayload = {
  kind: "activity_plan_link";
  hashId: string;
  workoutId: string;
  planId?: string | null;
  activityName?: string | null;
  activityDate?: string | null;
  sportType?: string | null;
  workoutName?: string | null;
  workoutDate?: string | null;
  previousWorkoutId?: string | null;
  previousWorkoutName?: string | null;
  /** Existing PRIMARY activity on the target workout that would be replaced on confirm (MA12). */
  replacedActivityHashId?: string | null;
  replacedActivityName?: string | null;
  /** Optimistic concurrency snapshot captured at proposal staging time (MA12). */
  expectedWorkoutRevision?: number | null;
  expectedWorkoutStatus?: string | null;
  expectedWorkoutDate?: string | null;
};

export type ActivityPlanUnlinkProposalPayload = {
  kind: "activity_plan_unlink";
  hashId: string;
  activityName?: string | null;
  activityDate?: string | null;
  sportType?: string | null;
  linkedWorkouts?: Array<{
    linkId?: string | null;
    planId?: string | null;
    workoutId: string;
    workoutName?: string | null;
    workoutDate?: string | null;
    source?: string | null;
    linkedAt?: string | null;
  }>;
};

export type CoachPendingEntityProposalPayload =
  | DayMarkerProposalPayload
  | FitnessMetricProposalPayload
  | CompetitionProposalPayload
  | AthleteMemoryProposalPayload
  | ActivityDeleteProposalPayload
  | ActivityPlanLinkProposalPayload
  | ActivityPlanUnlinkProposalPayload;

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

export type PendingProposalTerminalStatus =
  | "APPLIED"
  | "ALREADY_APPLIED"
  | "ALREADY_REJECTED"
  | "ALREADY_SUPERSEDED"
  | "CONFLICT"
  | "NOT_FOUND"
  | "FAILED";

export type ConfirmPendingProposalItemResult = {
  id: string;
  category?: PendingProposalCategory;
  status: PendingProposalTerminalStatus;
  code?: string;
  message?: string;
};

export type ConfirmPendingEntityProposalsResponse = {
  appliedIds: string[];
  results?: ConfirmPendingProposalItemResult[];
  failed: Array<{
    id: string;
    category: PendingProposalCategory;
    code: string;
    message: string;
  }>;
};

export type DiscardPendingEntityProposalsResponse = {
  discarded: number;
  discardedIds?: string[];
};

export type CalendarConflictKindLike =
  | "REST"
  | "SICK"
  | "INJURED"
  | "VACATION"
  | "COMPETITION";

export type CalendarConflictLike = {
  date: string;
  kind: CalendarConflictKindLike;
  title?: string;
};

const BLOCKING_MARKER_KINDS = new Set<string>([
  "REST",
  "SICK",
  "INJURED",
  "VACATION",
]);

/**
 * Projects pending day-marker and competition proposals onto persisted calendar
 * context so same-batch workout + marker/race confirmations detect conflicts
 * before any write occurs (CF06 / Spec:S10).
 */
export function overlayBatchCalendarConflicts(args: {
  targetDates: readonly string[];
  baseMarkers?: ReadonlyArray<{
    date: string;
    type: string;
    note?: string | null;
  }>;
  baseCompetitions?: ReadonlyArray<{
    id: string;
    title: string;
    startDate: string;
    endDate?: string | null;
  }>;
  baseConflicts?: ReadonlyArray<CalendarConflictLike>;
  proposals: ReadonlyArray<
    Pick<CoachPendingEntityProposal, "id" | "payload">
  >;
}): CalendarConflictLike[] {
  const sortedDates = Array.from(
    new Set(args.targetDates.filter((d) => typeof d === "string" && d.length > 0)),
  ).sort();
  if (sortedDates.length === 0) return [];

  const markersByDate = new Map<string, { type: string; note: string | null }>();
  if (args.baseMarkers && args.baseMarkers.length > 0) {
    for (const marker of args.baseMarkers) {
      markersByDate.set(marker.date, {
        type: String(marker.type),
        note: marker.note ?? null,
      });
    }
  } else if (args.baseConflicts) {
    for (const conflict of args.baseConflicts) {
      if (conflict.kind !== "COMPETITION") {
        markersByDate.set(conflict.date, {
          type: conflict.kind,
          note: conflict.title ?? null,
        });
      }
    }
  }

  const competitionsById = new Map<
    string,
    { title: string; startDate: string; endDate: string }
  >();
  if (args.baseCompetitions && args.baseCompetitions.length > 0) {
    for (const event of args.baseCompetitions) {
      competitionsById.set(event.id, {
        title: event.title,
        startDate: event.startDate,
        endDate: event.endDate ?? event.startDate,
      });
    }
  } else if (args.baseConflicts) {
    for (const conflict of args.baseConflicts) {
      if (conflict.kind === "COMPETITION") {
        competitionsById.set(`base:${conflict.date}:${conflict.title ?? ""}`, {
          title: conflict.title ?? "",
          startDate: conflict.date,
          endDate: conflict.date,
        });
      }
    }
  }

  for (const proposal of args.proposals) {
    const payload = proposal.payload;
    if (payload.kind === "day_marker_update") {
      for (const date of payload.dates) {
        if (payload.type === null) {
          markersByDate.delete(date);
        } else {
          markersByDate.set(date, {
            type: payload.type,
            note: payload.note ?? null,
          });
        }
      }
      continue;
    }
    if (payload.kind === "competition_event_mutation") {
      if (payload.action === "CREATE" && payload.startDate) {
        competitionsById.set(`pending:${proposal.id}`, {
          title: payload.title ?? "",
          startDate: payload.startDate,
          endDate: payload.endDate ?? payload.startDate,
        });
      } else if (payload.action === "UPDATE" && payload.eventId) {
        const prev = competitionsById.get(payload.eventId);
        const startDate =
          payload.startDate ?? prev?.startDate ?? payload.previousStartDate ?? null;
        if (startDate) {
          const endDate =
            payload.endDate !== undefined
              ? (payload.endDate ?? startDate)
              : (prev?.endDate ?? startDate);
          competitionsById.set(payload.eventId, {
            title: payload.title ?? prev?.title ?? payload.previousTitle ?? "",
            startDate,
            endDate,
          });
        }
      } else if (
        (payload.action === "CANCEL" || payload.action === "DELETE") &&
        payload.eventId
      ) {
        competitionsById.delete(payload.eventId);
      }
    }
  }

  const conflicts: CalendarConflictLike[] = [];
  const seen = new Set<string>();
  const pushUnique = (conflict: CalendarConflictLike) => {
    const key = `${conflict.date}|${conflict.kind}|${conflict.title ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    conflicts.push(conflict);
  };

  for (const date of sortedDates) {
    const marker = markersByDate.get(date);
    if (marker && BLOCKING_MARKER_KINDS.has(marker.type)) {
      pushUnique({
        date,
        kind: marker.type as CalendarConflictKindLike,
        ...(marker.note ? { title: marker.note } : {}),
      });
    }
    for (const event of competitionsById.values()) {
      if (event.startDate <= date && event.endDate >= date) {
        pushUnique({
          date,
          kind: "COMPETITION",
          ...(event.title ? { title: event.title } : {}),
        });
      }
    }
  }

  return conflicts;
}

/**
 * Deterministic fingerprint for a pending entity proposal so confirmation bars
 * detect silent swaps or content edits across refetches (CF09 / UL02).
 */
export function pendingEntityProposalFingerprint(
  proposal: Pick<
    CoachPendingEntityProposal,
    "id" | "category" | "decisionType" | "summary" | "payload"
  >,
): string {
  return JSON.stringify({
    id: proposal.id,
    category: proposal.category,
    decisionType: proposal.decisionType,
    summary: proposal.summary,
    payload: proposal.payload,
  });
}

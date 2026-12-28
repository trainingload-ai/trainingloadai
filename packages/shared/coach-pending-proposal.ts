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

/**
 * Active Tier-1 entity proposal types that require UI confirmation.
 * Athlete memory (`ENTITY_ATHLETE_MEMORY_UPDATE`) is auto-maintained directly
 * and intentionally excluded from pending confirmation queries.
 */
export const CONFIRMABLE_ENTITY_PROPOSAL_DECISION_TYPES: string[] = [
  COACH_ENTITY_PROPOSAL_DECISION_TYPES.dayMarkers,
  COACH_ENTITY_PROPOSAL_DECISION_TYPES.metrics,
  COACH_ENTITY_PROPOSAL_DECISION_TYPES.competitions,
  COACH_ENTITY_PROPOSAL_DECISION_TYPES.activities,
  COACH_ACTIVITY_PLAN_LINK_DECISION_TYPE,
  COACH_ACTIVITY_PLAN_UNLINK_DECISION_TYPE,
];

export function isLegacyMemoryEntityProposal(
  proposal:
    | Pick<CoachPendingEntityProposal, "category" | "decisionType" | "payload">
    | null
    | undefined,
): boolean {
  if (!proposal) return false;
  return (
    proposal.category === "memory" ||
    proposal.decisionType === COACH_ENTITY_PROPOSAL_DECISION_TYPES.memory ||
    proposal.payload?.kind === "athlete_memory_update"
  );
}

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
  unitSystem?: "METRIC" | "IMPERIAL" | null;
  swimPoolLengthUnit?: "METER" | "YARD" | null;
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

export const MAX_PENDING_PROPOSAL_IDS = 100;

export type NormalizeRequiredProposalIdsResult =
  | { ok: true; ids: string[] }
  | { ok: false; code: "INVALID_PROPOSAL_IDS"; message: string };

/**
 * Validates, trims, deduplicates, and bounds a required `proposalIds` list.
 * Shared across controller and service boundaries to keep validation single-sourced.
 */
export function normalizeRequiredProposalIds(
  proposalIds: unknown,
  maxCount = MAX_PENDING_PROPOSAL_IDS,
): NormalizeRequiredProposalIdsResult {
  if (!Array.isArray(proposalIds) || proposalIds.length === 0) {
    return {
      ok: false,
      code: "INVALID_PROPOSAL_IDS",
      message: "proposalIds must be a non-empty array of valid proposal IDs",
    };
  }
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const raw of proposalIds) {
    if (typeof raw !== "string" || raw.trim().length === 0) {
      return {
        ok: false,
        code: "INVALID_PROPOSAL_IDS",
        message: "Every proposalId must be a non-empty string",
      };
    }
    const trimmed = raw.trim();
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      normalized.push(trimmed);
    }
  }
  if (normalized.length === 0 || normalized.length > maxCount) {
    return {
      ok: false,
      code: "INVALID_PROPOSAL_IDS",
      message: `proposalIds must contain between 1 and ${maxCount} unique IDs`,
    };
  }
  return { ok: true, ids: normalized };
}

const BLOCKING_MARKER_KINDS = new Set<string>([
  "REST",
  "SICK",
  "INJURED",
  "VACATION",
]);

function matchesDayMarkerClearSnapshot(args: {
  payload: DayMarkerProposalPayload;
  markersByDate: ReadonlyMap<
    string,
    { type: string; note: string | null; updatedAt?: string | null }
  >;
  targetDateSet: ReadonlySet<string>;
  minTargetDate: string;
  maxTargetDate: string;
  hasFullBaseMarkers: boolean;
}): boolean {
  const {
    payload,
    markersByDate,
    targetDateSet,
    minTargetDate,
    maxTargetDate,
    hasFullBaseMarkers,
  } = args;
  if (!Array.isArray(payload.existingMarkers)) {
    return false;
  }
  const expectedByDate = new Map(
    payload.existingMarkers.map((item) => [
      item.date,
      {
        type: String(item.type),
        note: item.note ?? null,
        updatedAt: item.updatedAt ?? undefined,
      },
    ]),
  );
  const uniqueDates = Array.from(new Set(payload.dates));
  for (const date of uniqueDates) {
    const current = markersByDate.get(date) ?? null;
    const expected = expectedByDate.get(date) ?? null;
    if (!current && !expected) continue;
    if (current && !expected) {
      return false;
    }
    if (!current && expected) {
      if (
        targetDateSet.has(date) ||
        (hasFullBaseMarkers &&
          date >= minTargetDate &&
          date <= maxTargetDate)
      ) {
        return false;
      }
      continue;
    }
    if (!current || !expected) {
      return false;
    }
    if (current.type !== expected.type) {
      return false;
    }
    if (hasFullBaseMarkers) {
      if ((current.note ?? null) !== (expected.note ?? null)) {
        return false;
      }
      if (
        expected.updatedAt !== undefined &&
        current.updatedAt != null &&
        current.updatedAt !== expected.updatedAt
      ) {
        return false;
      }
    } else if ((current.note || null) !== (expected.note || null)) {
      return false;
    }
  }
  return true;
}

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
    updatedAt?: string | null;
  }>;
  baseCompetitions?: ReadonlyArray<{
    id: string;
    title: string;
    startDate: string;
    endDate?: string | null;
    version?: number;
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
  const targetDateSet = new Set(sortedDates);
  const minTargetDate = sortedDates[0]!;
  const maxTargetDate = sortedDates[sortedDates.length - 1]!;

  const hasFullBaseMarkers = Boolean(
    args.baseMarkers && args.baseMarkers.length > 0,
  );
  const markersByDate = new Map<
    string,
    { type: string; note: string | null; updatedAt?: string | null }
  >();
  if (hasFullBaseMarkers && args.baseMarkers) {
    for (const marker of args.baseMarkers) {
      markersByDate.set(marker.date, {
        type: String(marker.type),
        note: marker.note ?? null,
        ...(marker.updatedAt !== undefined
          ? { updatedAt: marker.updatedAt }
          : {}),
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
    { title: string; startDate: string; endDate: string; version?: number }
  >();
  if (args.baseCompetitions && args.baseCompetitions.length > 0) {
    for (const event of args.baseCompetitions) {
      competitionsById.set(event.id, {
        title: event.title,
        startDate: event.startDate,
        endDate: event.endDate ?? event.startDate,
        ...(event.version !== undefined ? { version: event.version } : {}),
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
      if (payload.type === null) {
        if (
          !matchesDayMarkerClearSnapshot({
            payload,
            markersByDate,
            targetDateSet,
            minTargetDate,
            maxTargetDate,
            hasFullBaseMarkers,
          })
        ) {
          continue;
        }
        for (const date of payload.dates) {
          markersByDate.delete(date);
        }
      } else {
        for (const date of payload.dates) {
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
        if (
          prev?.version !== undefined &&
          payload.expectedVersion !== undefined &&
          prev.version !== payload.expectedVersion
        ) {
          continue;
        }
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
      } else if (payload.action === "RESTORE") {
        const eventKey = payload.eventId ?? `pending:${proposal.id}`;
        const prev = payload.eventId
          ? competitionsById.get(payload.eventId)
          : undefined;
        const startDate =
          payload.startDate ?? prev?.startDate ?? payload.previousStartDate ?? null;
        if (startDate) {
          const endDate =
            payload.endDate !== undefined
              ? (payload.endDate ?? startDate)
              : (prev?.endDate ?? startDate);
          competitionsById.set(eventKey, {
            title: payload.title ?? prev?.title ?? payload.previousTitle ?? "",
            startDate,
            endDate,
          });
        }
      } else if (
        (payload.action === "CANCEL" || payload.action === "DELETE") &&
        payload.eventId
      ) {
        const prev = competitionsById.get(payload.eventId);
        if (
          prev?.version !== undefined &&
          payload.expectedVersion !== undefined &&
          prev.version !== payload.expectedVersion
        ) {
          continue;
        }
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

export type PendingEntityProposalFailureItem =
  ConfirmPendingEntityProposalsResponse["failed"][number];

export type PendingEntityProposalErrorKind =
  | "version_conflict"
  | "already_applied"
  | "already_rejected"
  | "already_superseded"
  | "target_workout_conflict"
  | "not_found"
  | "proposal_failed";

export type ClassifiedPendingEntityProposalError = {
  kind: PendingEntityProposalErrorKind;
  code?: string;
  category?: PendingProposalCategory;
  serverMessage?: string;
  shouldRefresh: boolean;
  shouldExpand: boolean;
};

type PendingEntityProposalErrorLike = {
  code?: unknown;
  errorCode?: unknown;
  category?: unknown;
  message?: unknown;
  status?: unknown;
  failed?: ReadonlyArray<{
    id?: unknown;
    category?: unknown;
    code?: unknown;
    message?: unknown;
  }>;
  data?: unknown;
};

const PENDING_ENTITY_PROPOSAL_SEVERITY: Record<
  PendingEntityProposalErrorKind,
  number
> = {
  target_workout_conflict: 4,
  version_conflict: 4,
  proposal_failed: 3,
  not_found: 2,
  already_superseded: 1,
  already_rejected: 1,
  already_applied: 1,
};

function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parsePendingProposalCategory(
  value: unknown,
): PendingProposalCategory | undefined {
  return typeof value === "string" &&
    (PENDING_PROPOSAL_CATEGORIES as readonly string[]).includes(value)
    ? (value as PendingProposalCategory)
    : undefined;
}

function readErrorDataObject(data: unknown): Record<string, unknown> | null {
  return data && typeof data === "object" && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : null;
}

function readFailureList(
  error: PendingEntityProposalErrorLike,
): ReadonlyArray<{
  category?: PendingProposalCategory;
  code?: string;
  message?: string;
}> {
  const dataObj = readErrorDataObject(error.data);
  const rawList = Array.isArray(error.failed)
    ? error.failed
    : dataObj && Array.isArray(dataObj.failed)
      ? (dataObj.failed as Array<Record<string, unknown>>)
      : [];
  return rawList
    .filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === "object"),
    )
    .map((item) => ({
      category: parsePendingProposalCategory(item.category),
      code: readNonEmptyString(item.code),
      message: readNonEmptyString(item.message),
    }));
}

function classifySinglePendingEntityProposalCode(input: {
  rawCode: string;
  category?: PendingProposalCategory;
  serverMessage?: string;
  status?: unknown;
  isEntityProposalContext: boolean;
  hasFailures: boolean;
}): ClassifiedPendingEntityProposalError | null {
  const code = input.rawCode.toUpperCase();
  const { category, serverMessage, status, isEntityProposalContext, hasFailures } =
    input;

  if (
    code === "VERSION_CONFLICT" ||
    code === "REFERENCE_CONFLICT" ||
    code === "MEMORY_DOCUMENT_CONFLICT" ||
    code === "MEMORY_DOCUMENT_CONFLICT_REFRESHED" ||
    code === "CONFLICT"
  ) {
    return {
      kind: "version_conflict",
      code,
      category,
      serverMessage,
      shouldRefresh: true,
      shouldExpand: true,
    };
  }
  if (code === "ALREADY_APPLIED") {
    return {
      kind: "already_applied",
      code,
      category,
      serverMessage,
      shouldRefresh: true,
      shouldExpand: false,
    };
  }
  if (code === "ALREADY_REJECTED") {
    return {
      kind: "already_rejected",
      code,
      category,
      serverMessage,
      shouldRefresh: true,
      shouldExpand: false,
    };
  }
  if (code === "ALREADY_SUPERSEDED") {
    return {
      kind: "already_superseded",
      code,
      category,
      serverMessage,
      shouldRefresh: true,
      shouldExpand: false,
    };
  }
  if (code === "TARGET_WORKOUT_CONFLICT") {
    return {
      kind: "target_workout_conflict",
      code,
      category: category ?? "activities",
      serverMessage,
      shouldRefresh: true,
      shouldExpand: true,
    };
  }
  if (code === "NOT_FOUND" || (isEntityProposalContext && status === 404)) {
    return {
      kind: "not_found",
      code: code || "NOT_FOUND",
      category,
      serverMessage,
      shouldRefresh: true,
      shouldExpand: false,
    };
  }
  if (
    hasFailures ||
    code === "APPLY_FAILED" ||
    code === "INVALID_PROPOSAL" ||
    code === "INVALID_PROPOSAL_IDS" ||
    isEntityProposalContext
  ) {
    return {
      kind: "proposal_failed",
      code: code || "APPLY_FAILED",
      category,
      serverMessage,
      shouldRefresh: true,
      shouldExpand: true,
    };
  }
  return null;
}

/**
 * Classifies structured failures from `/ai/coach/pending-proposals/*` so UI
 * surfaces never conflate entity proposal conflicts/status changes with
 * calendar working draft update failures.
 */
export function classifyPendingEntityProposalError(
  error: PendingEntityProposalErrorLike | null | undefined,
  options?: { isEntityProposalContext?: boolean },
): ClassifiedPendingEntityProposalError | null {
  if (!error || typeof error !== "object") return null;
  const isEntityProposalContext = Boolean(options?.isEntityProposalContext);
  const dataObj = readErrorDataObject(error.data);
  const topRawCode =
    readNonEmptyString(error.code) ||
    readNonEmptyString(error.errorCode) ||
    readNonEmptyString(dataObj?.code) ||
    readNonEmptyString(dataObj?.errorCode) ||
    "";
  const topCategory =
    parsePendingProposalCategory(error.category) ??
    parsePendingProposalCategory(dataObj?.category);
  const topServerMessage =
    readNonEmptyString(error.message) || readNonEmptyString(dataObj?.message);

  const failures = readFailureList(error);
  if (failures.length > 0) {
    let best: ClassifiedPendingEntityProposalError | null = null;
    for (const item of failures) {
      const candidate = classifySinglePendingEntityProposalCode({
        rawCode: item.code ?? "",
        category: item.category ?? topCategory,
        serverMessage: item.message ?? topServerMessage,
        status: error.status,
        isEntityProposalContext,
        hasFailures: true,
      });
      if (
        candidate &&
        (!best ||
          PENDING_ENTITY_PROPOSAL_SEVERITY[candidate.kind] >
            PENDING_ENTITY_PROPOSAL_SEVERITY[best.kind])
      ) {
        best = candidate;
      }
    }
    return best;
  }

  return classifySinglePendingEntityProposalCode({
    rawCode: topRawCode,
    category: topCategory,
    serverMessage: topServerMessage,
    status: error.status,
    isEntityProposalContext,
    hasFailures: false,
  });
}

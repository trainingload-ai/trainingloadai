import type {
  PlanCalendarEdit,
  PlanSchedulePreviewRequest,
  CalendarAdjustmentReceipt,
} from "./plan-proposal";

export type CalendarWorkingEdit =
  | (PlanCalendarEdit & { intent?: "MOVE" | "POSTPONE" })
  | { kind: "SKIP"; workoutId: string; expectedRevision: number };

export type CalendarDraftStage =
  | "EDITING"
  | "ARRANGING"
  | "CHECKING"
  | "READY"
  | "NEEDS_ATTENTION"
  | "APPLIED"
  | "DISCARDED";
export type CalendarDraftOperation = {
  kind: "MOVE" | "DELETE" | "POSTPONE" | "SKIP";
  selection: {
    workoutIds?: string[];
    from?: string;
    to?: string;
    weekdays?: number[];
    sportTypes?: string[];
  };
  targetDate?: string;
  targetWeekdays?: number[];
  days?: number;
  fixedRestWeekdays?: number[];
};
export type CalendarDraftRules = Pick<
  PlanSchedulePreviewRequest,
  "scheduleConstraints" | "qualityContractTransition"
>;
export type CalendarDateContext = {
  markers: Array<{
    id: string;
    date: string;
    type: string;
    note: string | null;
    updatedAt: string;
  }>;
  competitions: Array<{
    id: string;
    title: string;
    startDate: string;
    endDate: string;
    importance: string;
    version: number;
  }>;
  conflicts: Array<{
    date: string;
    kind: "REST" | "SICK" | "INJURED" | "VACATION" | "COMPETITION";
    title?: string;
  }>;
  confirmationToken?: string;
};
export type CalendarDraftWarning = {
  code: "SIMILAR_PENDING_ADD_EXISTS";
  draftItemId: string;
  existingDraftItemId: string;
  existingDate: string;
  targetDate: string;
  name: string;
  sportType: string;
  message: string;
};
export type CalendarDraftWeeklyLoadSummary = {
  weekStart: string;
  weekEnd: string;
  actualLoad: number;
  plannedLoad: number;
  draftTotalLoad: number;
  deltaLoad: number;
  rampPct: number | null;
  unestimatedWorkoutCount?: number;
};
export type CalendarDraftProjectedPmcPoint = {
  date: string;
  ctl: number;
  atl: number;
  tsb: number;
  ctlDelta: number | null;
  tsbDelta: number | null;
};
export type CalendarDraftProjectedPmcSummary = {
  current: { ctl: number; atl: number; tsb: number } | null;
  endOfThisWeek: CalendarDraftProjectedPmcPoint | null;
  endOfNextWeek: CalendarDraftProjectedPmcPoint | null;
  day14: CalendarDraftProjectedPmcPoint | null;
  minTsb: { date: string; tsb: number } | null;
  peakAtl: { date: string; atl: number } | null;
};
export type CalendarDraftLoadGuardrailCode =
  | "WEEKLY_RAMP_HIGH"
  | "PROJECTED_TSB_DEEP_FATIGUE"
  | "CONSECUTIVE_HARD_DAYS"
  | "SAME_DAY_DOUBLE_IMPACT"
  | "SAME_DAY_MULTIPLE_SESSIONS";
export type CalendarDraftLoadGuardrailWarning = {
  code: CalendarDraftLoadGuardrailCode;
  severity: "warning";
  weekStart?: string;
  date?: string;
  dayOfWeek?: string;
  rampPct?: number;
  projectedTsb?: number;
  consecutiveDays?: number;
  sessionCount?: number;
  sports?: string[];
  workoutNames?: string[];
  message: string;
};
export type CalendarDraftLoadPreview = {
  estimatedLoadDelta: number;
  weeklyLoads: CalendarDraftWeeklyLoadSummary[];
  projectedPmc: CalendarDraftProjectedPmcSummary | null;
  loadGuardrailWarnings: CalendarDraftLoadGuardrailWarning[];
  unestimatedWorkoutCount?: number;
};
export type CalendarDraftProtectedCourse = {
  workoutId: string;
  date: string;
  reason: string;
};
export type CalendarWorkingDraft = {
  id: string;
  planId: string;
  title: string;
  revision: number;
  stage: CalendarDraftStage;
  protectedWorkouts?: CalendarDraftProtectedCourse[];
  timeContext?: { date: string; timeZone: string; refreshAt: string };
  /** The last automatic removal of pending changes whose calendar dates passed. */
  rollover?: { date: string; removedChanges: number; previousRevision: number };
  calendarContext?: CalendarDateContext;
  edits: CalendarWorkingEdit[];
  /** Transport snapshots of the original courses, using the calendar workout mapper. */
  workouts: Record<string, unknown>;
  afterWorkouts?: Record<string, unknown>;
  rules?: CalendarDraftRules;
  progress: { completed: number; total: number };
  operation?: {
    key: string;
    fingerprint: string;
    edits: CalendarWorkingEdit[];
    completed: number;
  };
  operationHistory?: Array<{ key: string; fingerprint: string }>;
  review?: {
    adjustmentId: string;
    versionId: string;
    revision: number;
    coaching?: { runId: string; attemptId: string };
    coachAssessmentComplete?: boolean;
  };
  checkingCoach?: { runId: string; attemptId: string };
  issues?: Array<{
    code: string;
    date?: string;
    weekIndex?: number;
    message?: string;
    target?: import("./plan-quality").PlanRepairTarget;
  }>;
  warnings?: CalendarDraftWarning[];
  warningsOmittedCount?: number;
  loadPreview?: CalendarDraftLoadPreview;
  receipt?: CalendarAdjustmentReceipt;
  /** ISO timestamp when this working draft was first created. */
  createdAt?: string;
  /** ISO timestamp of the last explicit user/coach edit (never refreshed by rollover). */
  lastUserEditAt?: string;
  /** Optional machine-readable reason when a draft is automatically discarded. */
  discardReason?: string;
  /** Coach chat session ID that last edited this draft (used for same-session applied receipts). */
  sourceSessionId?: string;
  /** ISO timestamp when this working draft was confirmed and applied. */
  appliedAt?: string;
  updatedAt: string;
};

export type RecentlyAppliedCalendarDraft = {
  id: string;
  appliedAt: string;
  appliedCount: number;
  summary: string;
};
export type CalendarDraftActivity = {
  planId: string;
  title: string;
  initialDate: string;
};

/** A user saved calendar edits for coaching, without authorizing application. */
export type CalendarDraftSaved = {
  kind: "calendar_draft_saved";
  planId: string;
  draftId: string;
  revision: number;
  title: string;
  changes: number;
};
export function readCalendarDraftSaved(
  value: unknown,
): CalendarDraftSaved | null {
  if (!value || typeof value !== "object") return null;
  const v = value as CalendarDraftSaved;
  return v.kind === "calendar_draft_saved" &&
    typeof v.planId === "string" &&
    v.planId.length > 0 &&
    v.planId.length < 160 &&
    typeof v.draftId === "string" &&
    v.draftId.length > 0 &&
    v.draftId.length < 160 &&
    Number.isInteger(v.revision) &&
    v.revision > 0 &&
    typeof v.title === "string" &&
    v.title.length < 500 &&
    Number.isInteger(v.changes) &&
    v.changes > 0
    ? v
    : null;
}
export function isCalendarDraftActivity(
  value: unknown,
): value is CalendarDraftActivity {
  if (!value || typeof value !== "object") return false;
  const v = value as CalendarDraftActivity;
  return (
    typeof v.planId === "string" &&
    v.planId.length > 0 &&
    v.planId.length < 160 &&
    typeof v.title === "string" &&
    v.title.length < 500 &&
    /^\d{4}-\d{2}-\d{2}$/.test(v.initialDate)
  );
}

export const CALENDAR_CONCURRENT_CONFLICT_CODE =
  "CALENDAR_CONCURRENT_CONFLICT" as const;

export type CalendarDraftErrorKind =
  | "draft_changed"
  | "date_conflict"
  | "review_required"
  | "coach_review_incomplete"
  | "plan_changed"
  | "operation_in_progress"
  | "concurrent_conflict"
  | "schedule_invalid"
  | "other";

export type CalendarDraftErrorIssue = {
  code: string;
  date?: string;
  weekIndex?: number;
  message?: string;
};

function cleanDraftServerMessage(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (/^Request failed \(\d+\)$/.test(trimmed)) return undefined;
  if (/^[A-Z0-9_]+(?::.*)?$/.test(trimmed)) return undefined;
  return trimmed;
}

function extractCalendarDraftIssues(
  value: unknown,
): CalendarDraftErrorIssue[] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const nested =
    record.data && typeof record.data === "object"
      ? (record.data as Record<string, unknown>)
      : undefined;
  const rawList = Array.isArray(record.issues)
    ? record.issues
    : Array.isArray(nested?.issues)
      ? nested.issues
      : undefined;
  if (!rawList) return undefined;
  const issues: CalendarDraftErrorIssue[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const code = typeof entry.code === "string" ? entry.code.trim() : "";
    if (!code) continue;
    issues.push({
      code,
      ...(typeof entry.date === "string" && entry.date.trim()
        ? { date: entry.date.trim() }
        : {}),
      ...(typeof entry.weekIndex === "number" && Number.isFinite(entry.weekIndex)
        ? { weekIndex: entry.weekIndex }
        : {}),
      ...(cleanDraftServerMessage(entry.message)
        ? { message: cleanDraftServerMessage(entry.message) }
        : {}),
    });
  }
  return issues.length > 0 ? issues : undefined;
}

function extractCalendarDateContext(value: unknown): CalendarDateContext | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const candidate =
    record.calendarContext && typeof record.calendarContext === "object"
      ? (record.calendarContext as Record<string, unknown>)
      : record;
  if (!Array.isArray(candidate.conflicts)) return undefined;
  return {
    markers: Array.isArray(candidate.markers)
      ? (candidate.markers as CalendarDateContext["markers"])
      : [],
    competitions: Array.isArray(candidate.competitions)
      ? (candidate.competitions as CalendarDateContext["competitions"])
      : [],
    conflicts: candidate.conflicts as CalendarDateContext["conflicts"],
    ...(typeof candidate.confirmationToken === "string" &&
    candidate.confirmationToken.trim().length > 0
      ? { confirmationToken: candidate.confirmationToken }
      : {}),
  };
}

/**
 * Classifies HTTP/API failures from calendar working draft commands so callers
 * never misreport non-revision 409 conflicts (date conflict, stale plan,
 * missing review, incomplete coach review) or 422 schedule validation errors
 * as generic update failures.
 */
export function classifyCalendarDraftError(
  error:
    | {
        status?: number;
        errorCode?: string;
        data?: unknown;
        message?: string;
      }
    | null
    | undefined,
): {
  kind: CalendarDraftErrorKind;
  calendarContext?: CalendarDateContext;
  issues?: CalendarDraftErrorIssue[];
  serverMessage?: string;
} {
  if (!error) return { kind: "other" };
  const code =
    typeof error.errorCode === "string" ? error.errorCode.trim() : "";

  if (code === "CALENDAR_DRAFT_CHANGED") {
    return { kind: "draft_changed" };
  }
  if (code === "CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED") {
    return {
      kind: "date_conflict",
      calendarContext: extractCalendarDateContext(error.data),
    };
  }
  if (code === "CALENDAR_DRAFT_REVIEW_REQUIRED") {
    return { kind: "review_required" };
  }
  if (code === "CALENDAR_COACH_REVIEW_INCOMPLETE") {
    return { kind: "coach_review_incomplete" };
  }
  if (
    code === "CALENDAR_PLAN_CHANGED" ||
    code === "CALENDAR_COURSE_CHANGED" ||
    code === "PLAN_PROPOSAL_CONFLICT" ||
    code === "10018"
  ) {
    return { kind: "plan_changed" };
  }
  if (code === "CALENDAR_DRAFT_OPERATION_IN_PROGRESS") {
    return { kind: "operation_in_progress" };
  }
  if (code === CALENDAR_CONCURRENT_CONFLICT_CODE) {
    return { kind: "concurrent_conflict" };
  }
  const issues = extractCalendarDraftIssues(error.data);
  const serverMessage = cleanDraftServerMessage(error.message);
  if (
    code === "PLAN_SCHEDULE_INVALID" ||
    code === "PLAN_QUALITY_INVALID" ||
    (error.status === 422 && (Boolean(issues?.length) || Boolean(serverMessage)))
  ) {
    return {
      kind: "schedule_invalid",
      ...(issues ? { issues } : {}),
      ...(serverMessage ? { serverMessage } : {}),
    };
  }
  return { kind: "other" };
}

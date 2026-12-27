"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Alert02Icon,
  AlertCircleIcon,
  ArrowUp01Icon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  useIsMutating,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  getCalendarWorkingDraft,
  writeCalendarWorkingDraft,
} from "@/api/calendar-working-draft";
import { Button } from "@/components/ui/button";
import {
  CoachPlanChangeComparison,
  type CalendarDateConflict,
} from "@/app/[locale]/(main)/ai-coach/cards/coach-plan-change-comparison";
import {
  calendarWorkingDraftKey,
  calendarWorkingDraftQueryOptions,
  calendarWorkingDraftListQueryOptions,
  resolveWorkingDraftErrorMessage,
} from "@/app/[locale]/(main)/calendar/components/use-calendar-working-draft";
import {
  calendarWorkingChangeRows,
  canConfirmCalendarWorkingDraft,
  isCheckingCalendarWorkingDraft,
  isWaitingForCoachAssessment,
} from "@/app/[locale]/(main)/calendar/components/calendar-working-draft-model";
import { cn } from "@/lib/utils";
import {
  classifyCalendarDraftError,
  type CalendarDateContext,
  type CalendarDraftLoadGuardrailWarning,
  type CalendarWorkingDraft,
} from "@shared/plan-calendar-draft";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY,
  confirmPendingEntityProposals,
  discardPendingEntityProposals,
  fetchPendingEntityProposals,
  withdrawPendingEntityProposal,
} from "@/api/ai-coach";
import {
  classifyPendingEntityProposalError,
  isLegacyMemoryEntityProposal,
  overlayBatchCalendarConflicts,
  type ActivityDeleteProposalPayload,
  type ClassifiedPendingEntityProposalError,
  type CoachPendingEntityProposal,
  type PendingProposalCategory,
} from "@shared/coach-pending-proposal";
import { CALENDAR_MARKER_QUERY_KEY } from "@/api/calendar-markers";
import {
  CoachPendingProposalList,
  formatActivityDeleteMeta,
  localizeDeleteProposalActivityTitle,
} from "./CoachPendingProposalItems";
import { queryKeys } from "@/lib/query-keys";
import {
  invalidateActivityDerivedCaches,
  invalidateAfterPlanMutation,
} from "@/lib/query-invalidation";
import { toast } from "sonner";
import { ApiFetchError } from "@/lib/api";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import {
  useOptionalCoachActions,
  useOptionalCoachThread,
  type CoachMessageView,
} from "@/app/[locale]/(main)/ai-coach/coach-chat-provider";
import { runSnapshot } from "@/app/[locale]/(main)/ai-coach/coach-run-view-model";
import {
  isCoachTurnErrorEchoText,
  readCoachTurnError,
  shouldOfferCoachRetry,
} from "@/app/[locale]/(main)/ai-coach/coach-turn-error-model";
import { useCoachTurnRetry } from "@/app/[locale]/(main)/ai-coach/coach-turn-retry-context";
import styles from "./CoachPendingChangesBar.module.css";

const EMPTY_COACH_MESSAGES: readonly CoachMessageView[] = [];

export type FailedLatestCoachTurn = {
  status: "failed" | "interrupted";
  messageId: string;
  canRetry: boolean;
};

/**
 * Detects whether the latest turn in the current coach thread failed or was
 * interrupted before producing a reply, meaning any existing pending changes
 * may omit the user's latest follow-up request.
 */
export function detectFailedLatestCoachTurn(
  messages: readonly CoachMessageView[],
): FailedLatestCoachTurn | null {
  const lastMessage = [...messages]
    .reverse()
    .find((message) => !message.id.startsWith("retry:"));
  if (!lastMessage || lastMessage.role !== "assistant") return null;

  const turnError = readCoachTurnError(lastMessage.content);
  const run = runSnapshot(lastMessage.ui);
  if (run) {
    if (run.status !== "failed" && run.status !== "interrupted") return null;
    const canRetry =
      !run.retryBlocked && (!turnError || shouldOfferCoachRetry(turnError));
    return {
      status: run.status,
      messageId: lastMessage.id,
      canRetry,
    };
  }

  if (!turnError) return null;
  const substantiveProseLength = lastMessage.content.reduce((sum, part) => {
    if (part.type !== "text") return sum;
    if (isCoachTurnErrorEchoText(part.text, turnError)) return sum;
    return sum + part.text.trim().length;
  }, 0);
  if (substantiveProseLength >= 24) return null;
  return {
    status: "failed",
    messageId: lastMessage.id,
    canRetry: shouldOfferCoachRetry(turnError),
  };
}

type ChangeSelection = {
  drafts: CalendarWorkingDraft[];
  proposals: CoachPendingEntityProposal[];
};
type ConflictReview = {
  context: CalendarDateContext;
  selection: ChangeSelection;
};
type DestructiveReview = {
  selection: ChangeSelection;
  items: Array<
    CoachPendingEntityProposal & { payload: ActivityDeleteProposalPayload }
  >;
};

/**
 * Ordered category registry for the unified confirmation bar.
 * Consumes solely PlanCalendarDraft (schedule) and active Tier-1
 * CoachPendingEntityProposal categories (dayMarkers, metrics, competitions,
 * activities). Athlete memory is auto-maintained directly and excluded here.
 */
export type PendingChangeCategoryId =
  | "schedule"
  | "dayMarkers"
  | "metrics"
  | "competitions"
  | "activities";

export type PendingEntityProposalErrorFailure = {
  id?: string;
  category?: PendingProposalCategory;
  code: string;
  message?: string;
};

export class PendingEntityProposalError extends Error {
  readonly code: string;
  readonly category?: PendingProposalCategory;
  readonly failed: PendingEntityProposalErrorFailure[];
  readonly action: "confirm" | "discard" | "withdraw";

  constructor(args: {
    action: "confirm" | "discard" | "withdraw";
    code: string;
    message: string;
    category?: PendingProposalCategory;
    failed?: PendingEntityProposalErrorFailure[];
  }) {
    super(args.message);
    this.name = "PendingEntityProposalError";
    this.action = args.action;
    this.code = args.code;
    this.category = args.category;
    this.failed = args.failed ?? [];
  }
}

export function resolvePendingEntityProposalErrorMessage(
  classified: ClassifiedPendingEntityProposalError,
  t: {
    (key: string): string;
    has?: (key: string) => boolean;
  },
): string {
  switch (classified.kind) {
    case "version_conflict":
      return t("proposalVersionConflict");
    case "already_applied":
      return t("proposalAlreadyApplied");
    case "already_rejected":
      return t("proposalAlreadyRejected");
    case "already_superseded":
      return t("proposalAlreadySuperseded");
    case "target_workout_conflict":
      return t("proposalTargetWorkoutConflict");
    case "not_found":
      return t("proposalNotFound");
    case "proposal_failed":
    default:
      return t("proposalApplyFailed");
  }
}

type PendingChangeCategoryGroup = {
  id: PendingChangeCategoryId;
  label: string;
  count: number;
  content: ReactNode;
};

function canonicalizeEditValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeEditValue);
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const next = record[key];
      if (next !== undefined) {
        sorted[key] = canonicalizeEditValue(next);
      }
    }
    return sorted;
  }
  return value;
}

export function calendarWorkingDraftEditsFingerprint(
  edits: CalendarWorkingDraft["edits"],
): string {
  return JSON.stringify(
    edits.map((edit) => JSON.stringify(canonicalizeEditValue(edit))).sort(),
  );
}

function isSameReviewedCalendarDraft(
  reviewed: CalendarWorkingDraft,
  refreshed: CalendarWorkingDraft | null,
): refreshed is CalendarWorkingDraft {
  if (!refreshed) return false;
  if (refreshed.id !== reviewed.id) return false;
  if (refreshed.revision !== reviewed.revision) return false;
  if (refreshed.stage !== reviewed.stage) return false;
  if (!canConfirmCalendarWorkingDraft(refreshed)) return false;
  return (
    calendarWorkingDraftEditsFingerprint(refreshed.edits) ===
    calendarWorkingDraftEditsFingerprint(reviewed.edits)
  );
}

function conflictIdentityKey(conflict: CalendarDateConflict): string {
  return `${conflict.date}:${conflict.kind}:${conflict.title ?? ""}`;
}

function hasUnreviewedCalendarConflicts(
  reviewedConflicts: CalendarDateConflict[],
  refreshedConflicts: CalendarDateConflict[] | undefined,
): boolean {
  if (!refreshedConflicts?.length) return false;
  const reviewedKeys = new Set(reviewedConflicts.map(conflictIdentityKey));
  return refreshedConflicts.some(
    (conflict) => !reviewedKeys.has(conflictIdentityKey(conflict)),
  );
}

function groupConflictsByDate(
  conflicts: CalendarDateConflict[],
): Record<string, CalendarDateConflict[]> {
  const byDate: Record<string, CalendarDateConflict[]> = {};
  for (const conflict of conflicts) {
    (byDate[conflict.date] ??= []).push(conflict);
  }
  return byDate;
}

function formatSignedNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function formatGuardrailWarning(
  warning: CalendarDraftLoadGuardrailWarning,
  t: ReturnType<typeof useTranslations<"CalendarMove.workingDraft">>,
): string {
  if (
    warning.code === "WEEKLY_RAMP_HIGH" &&
    typeof warning.rampPct === "number" &&
    warning.weekStart
  ) {
    return t("loadGuardrailWeeklyRamp", {
      pct: Math.round(warning.rampPct),
      weekStart: warning.weekStart,
    });
  }
  if (
    warning.code === "PROJECTED_TSB_DEEP_FATIGUE" &&
    typeof warning.projectedTsb === "number" &&
    warning.date
  ) {
    return t("loadGuardrailDeepFatigue", {
      tsb: formatSignedNumber(warning.projectedTsb),
      date: warning.date,
    });
  }
  if (
    warning.code === "CONSECUTIVE_HARD_DAYS" &&
    typeof warning.consecutiveDays === "number" &&
    warning.date
  ) {
    return t("loadGuardrailConsecutiveHard", {
      days: warning.consecutiveDays,
      date: warning.date,
    });
  }
  return warning.message;
}

export type CoachPendingChangesPlacementVariant =
  | "start"
  | "footer"
  | "embedded";

const POPOVER_GAP_PX = 8;
const POPOVER_VIEWPORT_PADDING_PX = 12;
const POPOVER_CLIP_PADDING_PX = 8;
const POPOVER_MIN_HEIGHT_PX = 160;
const POPOVER_FLIP_THRESHOLD_PX = 180;
const COACH_ASSESSMENT_FALLBACK_MAX_RETRIES = 3;
const COACH_ASSESSMENT_FALLBACK_INTERVAL_MS = 1500;
const AUTO_REVIEW_MAX_ATTEMPTS = 2;

function findVerticalClipBounds(element: HTMLElement): {
  top: number;
  bottom: number;
} {
  let top = POPOVER_VIEWPORT_PADDING_PX;
  let bottom = window.innerHeight - POPOVER_VIEWPORT_PADDING_PX;
  let current = element.parentElement;
  while (
    current &&
    current !== document.body &&
    current !== document.documentElement
  ) {
    const overflowY = window.getComputedStyle(current).overflowY;
    if (
      overflowY === "hidden" ||
      overflowY === "clip" ||
      overflowY === "auto" ||
      overflowY === "scroll"
    ) {
      const rect = current.getBoundingClientRect();
      if (rect.height > 0) {
        top = Math.max(top, rect.top + POPOVER_CLIP_PADDING_PX);
        bottom = Math.min(bottom, rect.bottom - POPOVER_CLIP_PADDING_PX);
      }
    }
    current = current.parentElement;
  }
  return { top, bottom };
}

function isInsideTopLayerOrDialog(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      '[role="dialog"], [role="alertdialog"], [data-slot="dialog-content"], [data-slot="dialog-overlay"], [data-vaul-drawer], [data-vaul-overlay], [data-coach-preview-sheet], [data-radix-popper-content-wrapper], [data-sonner-toaster]',
    ),
  );
}

function hasOpenModalDialog(): boolean {
  return Boolean(
    document.querySelector(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
    ),
  );
}

export function CoachPendingChangesBar({
  enabled = true,
  running = false,
  placementVariant = "footer",
}: {
  enabled?: boolean;
  running?: boolean;
  placementVariant?: CoachPendingChangesPlacementVariant;
}) {
  const {
    data: drafts = [],
    isError: draftsError,
    refetch: retryDrafts,
  } = useQuery(calendarWorkingDraftListQueryOptions(enabled));
  const draftQueries = useQueries({
    queries: drafts.map((draft) =>
      calendarWorkingDraftQueryOptions(draft.planId, enabled),
    ),
  });
  const working = draftQueries.flatMap((query) =>
    query.data?.edits.length &&
    !["APPLIED", "DISCARDED"].includes(query.data.stage)
      ? [query.data]
      : [],
  );
  const {
    data: rawPendingProposals = [],
    isError: proposalsError,
    refetch: retryProposals,
  } = useQuery({
    queryKey: COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY,
    queryFn: fetchPendingEntityProposals,
    enabled,
    retry: false,
    staleTime: 30_000,
  });
  const pendingProposals = useMemo(
    () =>
      rawPendingProposals.filter(
        (proposal) => !isLegacyMemoryEntityProposal(proposal),
      ),
    [rawPendingProposals],
  );
  const queryClient = useQueryClient();
  const publicDemo = usePublicDemo();
  const demoReadOnly = publicDemo.active;
  const t = useTranslations("CalendarMove.workingDraft");
  const schedule = useTranslations("CalendarSchedule.types");
  const tActivityTitle = useTranslations("ActivityTitle");
  const [expanded, setExpanded] = useState(false);
  const [conflictReview, setConflictReview] = useState<ConflictReview | null>(
    null,
  );
  const [destructiveReview, setDestructiveReview] =
    useState<DestructiveReview | null>(null);
  const [staleConfirmReview, setStaleConfirmReview] =
    useState<ChangeSelection | null>(null);
  const threadMessages = useOptionalCoachThread(
    (state) => state.messages,
    EMPTY_COACH_MESSAGES,
  );
  const coachActions = useOptionalCoachActions();
  const retryControls = useCoachTurnRetry();
  const latestFailedTurn = useMemo(
    () => (running ? null : detectFailedLatestCoachTurn(threadMessages)),
    [running, threadMessages],
  );
  const autoReviewAttemptsRef = useRef<Map<string, number>>(new Map());
  const [autoReviewFailedKeys, setAutoReviewFailedKeys] = useState<string[]>(
    [],
  );
  const popoverRef = useRef<HTMLDivElement>(null);
  const calendarPending = useIsMutating({
    mutationKey: ["calendar-working-command"],
  });
  const scheduleCount = working.reduce(
    (sum, draft) => sum + draft.edits.length,
    0,
  );
  const proposalsByCategory: Record<
    PendingProposalCategory,
    CoachPendingEntityProposal[]
  > = {
    dayMarkers: [],
    metrics: [],
    competitions: [],
    memory: [],
    activities: [],
  };
  for (const proposal of pendingProposals) {
    proposalsByCategory[proposal.category]?.push(proposal);
  }
  const count = scheduleCount + pendingProposals.length;
  const loadFailed =
    draftsError ||
    proposalsError ||
    draftQueries.some((query) => query.isError);
  const panelId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [popoverPlacement, setPopoverPlacement] = useState<"top" | "bottom">(
    "top",
  );
  const [popoverMaxHeight, setPopoverMaxHeight] = useState<number | null>(null);

  const measurePopoverBounds = useCallback(() => {
    const container = containerRef.current;
    if (!container || typeof window === "undefined") return;
    const rect = container.getBoundingClientRect();
    // Skip dynamic calculation in non-layout environments such as jsdom.
    if (rect.height <= 0 || window.innerHeight <= 0) {
      setPopoverPlacement("top");
      setPopoverMaxHeight(null);
      return;
    }
    const { top: clipTop, bottom: clipBottom } =
      findVerticalClipBounds(container);
    const preferredMax =
      placementVariant === "start"
        ? Math.min(window.innerHeight * 0.42, 360)
        : Math.min(window.innerHeight * 0.52, 440);
    const availableAbove = Math.floor(rect.top - clipTop - POPOVER_GAP_PX);
    const availableBelow = Math.floor(clipBottom - rect.bottom - POPOVER_GAP_PX);

    if (
      availableAbove < POPOVER_FLIP_THRESHOLD_PX &&
      availableBelow > availableAbove + 60
    ) {
      setPopoverPlacement("bottom");
      setPopoverMaxHeight(
        Math.max(
          POPOVER_MIN_HEIGHT_PX,
          Math.floor(Math.min(preferredMax, availableBelow)),
        ),
      );
      return;
    }

    setPopoverPlacement("top");
    setPopoverMaxHeight(
      Math.max(
        POPOVER_MIN_HEIGHT_PX,
        Math.floor(Math.min(preferredMax, Math.max(0, availableAbove))),
      ),
    );
  }, [placementVariant]);

  useLayoutEffect(() => {
    if (!expanded) return;
    measurePopoverBounds();
  }, [expanded, count, measurePopoverBounds]);

  useEffect(() => {
    if (!expanded) return;
    const handleResize = () => measurePopoverBounds();
    window.addEventListener("resize", handleResize);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined" && containerRef.current) {
      observer = new ResizeObserver(handleResize);
      observer.observe(containerRef.current);
      if (containerRef.current.parentElement) {
        observer.observe(containerRef.current.parentElement);
      }
    }
    return () => {
      window.removeEventListener("resize", handleResize);
      observer?.disconnect();
    };
  }, [expanded, measurePopoverBounds]);

  useEffect(() => {
    if (count === 0) {
      if (expanded) setExpanded(false);
    }
  }, [count, expanded]);

  useEffect(() => {
    if (!expanded) return;
    const handleOutside = (event: MouseEvent | PointerEvent) => {
      if (
        conflictReview ||
        destructiveReview ||
        staleConfirmReview ||
        hasOpenModalDialog()
      )
        return;
      const target = event.target;
      if (
        target instanceof Node &&
        containerRef.current &&
        containerRef.current.contains(target)
      ) {
        return;
      }
      if (isInsideTopLayerOrDialog(target)) return;
      setExpanded(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (
        conflictReview ||
        destructiveReview ||
        staleConfirmReview ||
        hasOpenModalDialog()
      )
        return;
      event.preventDefault();
      setExpanded(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [expanded, conflictReview, destructiveReview, staleConfirmReview]);

  const invalidatePendingQueries = () => {
    void Promise.all([
      queryClient.invalidateQueries({
        queryKey: COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY,
      }),
      queryClient.invalidateQueries({
        queryKey: ["calendar-working-drafts"],
      }),
      queryClient.invalidateQueries({ queryKey: ["calendar-working-draft"] }),
      queryClient.invalidateQueries({ queryKey: ["ai-coach-messages"] }),
    ]).catch((error) => {
      console.warn("Failed to refresh pending coach queries:", error);
    });
  };

  const invalidateAppliedProposalDomains = async (
    applied: CoachPendingEntityProposal[],
    alreadyInvalidatedPlanIds?: ReadonlySet<string>,
  ) => {
    const categories = new Set(applied.map((item) => item.category));
    const tasks: Promise<unknown>[] = [];
    if (categories.has("dayMarkers")) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: CALENDAR_MARKER_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ["v2-home-today-advice"] }),
      );
    }
    if (categories.has("metrics")) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: queryKeys.root.userProfile }),
        queryClient.invalidateQueries({ queryKey: queryKeys.root.userZones }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.root.userFitnessMetricPairs,
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.root.fitnessStatusMetricPair,
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.pmc.data() }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.pmc.fitnessStatus(),
        }),
      );
    }
    if (categories.has("competitions")) {
      tasks.push(
        queryClient.invalidateQueries({
          queryKey: queryKeys.root.competitionEvents,
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.competitionImpact.all(),
        }),
      );
    }
    if (categories.has("memory")) {
      tasks.push(
        queryClient.invalidateQueries({
          queryKey: ["athlete-memory", "document"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["athlete-memory", "preference"],
        }),
      );
    }
    if (categories.has("activities")) {
      tasks.push(invalidateActivityDerivedCaches(queryClient));
      const linkedPlanIds = new Set<string>();
      let touchesPlanLink = false;
      for (const item of applied) {
        if (item.payload.kind === "activity_plan_link") {
          touchesPlanLink = true;
          if (item.payload.planId) linkedPlanIds.add(item.payload.planId);
        } else if (item.payload.kind === "activity_plan_unlink") {
          touchesPlanLink = true;
          for (const wk of item.payload.linkedWorkouts ?? []) {
            if (wk.planId) linkedPlanIds.add(wk.planId);
          }
        }
      }
      if (touchesPlanLink) {
        if (linkedPlanIds.size > 0) {
          for (const planId of linkedPlanIds) {
            if (alreadyInvalidatedPlanIds?.has(planId)) continue;
            tasks.push(invalidateAfterPlanMutation(queryClient, { planId }));
          }
        } else if (!alreadyInvalidatedPlanIds?.size) {
          tasks.push(invalidateAfterPlanMutation(queryClient));
        }
      }
    }
    if (tasks.length) {
      await Promise.all(tasks);
    }
  };

  // Fire-and-forget cross-domain cache invalidations so slow derived queries
  // (e.g. today-suggestion) never block subsequent write APIs or button state.
  const scheduleConfirmedDomainInvalidations = (
    confirmedPlanIds: string[],
    appliedProposals: CoachPendingEntityProposal[],
  ) => {
    const uniquePlanIds = new Set(confirmedPlanIds);
    const tasks: Promise<unknown>[] = [];
    for (const planId of uniquePlanIds) {
      tasks.push(invalidateAfterPlanMutation(queryClient, { planId }));
    }
    if (appliedProposals.length > 0) {
      tasks.push(
        invalidateAppliedProposalDomains(appliedProposals, uniquePlanIds),
      );
    }
    if (tasks.length > 0) {
      void Promise.all(tasks).catch((error) => {
        console.warn("Failed to refresh confirmed coach domain queries:", error);
      });
    }
  };

  const command = useMutation({
    mutationKey: ["coach-pending-course-changes"],
    scope: { id: "coach-pending-course-changes" },
    mutationFn: async ({
      action,
      selection,
    }: {
      action: "confirm" | "discard";
      selection: ChangeSelection;
    }) => {
      let completedChanges = 0;
      let failedDraftId: string | undefined;
      let failedPlanId: string | undefined;
      const confirmedPlanIds: string[] = [];
      let appliedProposals: CoachPendingEntityProposal[] = [];
      try {
        const batchProposalIds = selection.proposals.map((item) => item.id);
        for (const draft of selection.drafts) {
          failedDraftId = draft.id;
          failedPlanId = draft.planId;
          await queryClient.cancelQueries({
            queryKey: calendarWorkingDraftKey(draft.planId),
          });
          let targetDraft = draft;
          if (
            action === "confirm" &&
            !targetDraft.calendarContext?.confirmationToken &&
            batchProposalIds.length > 0
          ) {
            const reviewedConflicts = overlayBatchCalendarConflicts({
              targetDates: targetDraft.edits.flatMap((e) =>
                e.kind === "ADD" || e.kind === "UPDATE" ? [e.targetDate] : [],
              ),
              baseMarkers: targetDraft.calendarContext?.markers,
              baseCompetitions: targetDraft.calendarContext?.competitions,
              baseConflicts: targetDraft.calendarContext?.conflicts,
              proposals: selection.proposals,
            });
            if (reviewedConflicts.length > 0) {
              const refreshed = await getCalendarWorkingDraft(
                targetDraft.planId,
              );
              if (
                !isSameReviewedCalendarDraft(targetDraft, refreshed) ||
                hasUnreviewedCalendarConflicts(
                  reviewedConflicts,
                  refreshed.calendarContext?.conflicts,
                )
              ) {
                const finalized =
                  !refreshed ||
                  refreshed.edits.length === 0 ||
                  ["APPLIED", "DISCARDED"].includes(refreshed.stage);
                queryClient.setQueryData(
                  calendarWorkingDraftKey(targetDraft.planId),
                  finalized ? null : refreshed,
                );
                if (finalized) {
                  queryClient.setQueryData<Array<{ id: string }>>(
                    ["calendar-working-drafts"],
                    (current) =>
                      current?.filter((item) => item.id !== targetDraft.id) ??
                      current,
                  );
                } else {
                  queryClient.setQueryData<
                    Array<{
                      id: string;
                      planId: string;
                      title: string;
                      stage: CalendarWorkingDraft["stage"];
                      revision: number;
                      updatedAt: string;
                    }>
                  >(["calendar-working-drafts"], (current) =>
                    current?.map((item) =>
                      item.planId === targetDraft.planId
                        ? {
                            ...item,
                            id: refreshed.id,
                            title: refreshed.title,
                            stage: refreshed.stage,
                            revision: refreshed.revision,
                            updatedAt: refreshed.updatedAt,
                          }
                        : item,
                    ) ?? current,
                  );
                }
                throw new ApiFetchError(
                  "Draft changed before conflict confirmation token refresh",
                  409,
                  "CALENDAR_DRAFT_CHANGED",
                );
              }
              targetDraft = {
                ...targetDraft,
                calendarContext: refreshed.calendarContext,
              };
            }
          }
          const next =
            action === "confirm" && batchProposalIds.length > 0
              ? await writeCalendarWorkingDraft(
                  targetDraft,
                  action,
                  undefined,
                  undefined,
                  targetDraft.calendarContext?.confirmationToken,
                  batchProposalIds,
                )
              : await writeCalendarWorkingDraft(
                  targetDraft,
                  action,
                  undefined,
                  undefined,
                  action === "confirm"
                    ? targetDraft.calendarContext?.confirmationToken
                    : undefined,
                );
          const finalized = ["APPLIED", "DISCARDED"].includes(next.stage);
          queryClient.setQueryData(
            calendarWorkingDraftKey(draft.planId),
            finalized ? null : next,
          );
          if (finalized) {
            queryClient.setQueryData<Array<{ id: string }>>(
              ["calendar-working-drafts"],
              (current) =>
                current?.filter((item) => item.id !== draft.id) ?? current,
            );
          }
          completedChanges += draft.edits.length;
          failedDraftId = undefined;
          failedPlanId = undefined;
          if (action === "confirm") {
            confirmedPlanIds.push(draft.planId);
          }
        }
        if (selection.proposals.length > 0) {
          const proposalIds = batchProposalIds;
          if (action === "discard") {
            const res = await discardPendingEntityProposals(proposalIds);
            const discardedCount = Number.isFinite(res.discarded)
              ? res.discarded
              : 0;
            completedChanges += discardedCount;
            const removedIds =
              res.discardedIds && res.discardedIds.length > 0
                ? res.discardedIds
                : discardedCount >= proposalIds.length
                  ? proposalIds
                  : [];
            if (removedIds.length > 0) {
              const discardedSet = new Set(removedIds);
              queryClient.setQueryData<CoachPendingEntityProposal[]>(
                COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY,
                (current) =>
                  current?.filter((item) => !discardedSet.has(item.id)) ??
                  current,
              );
            }
            if (discardedCount < proposalIds.length) {
              throw new PendingEntityProposalError({
                action: "discard",
                code: "ALREADY_REJECTED",
                message: t("proposalAlreadyRejected"),
              });
            }
          } else {
            const res = await confirmPendingEntityProposals(proposalIds);
            const appliedSet = new Set(res.appliedIds);
            appliedProposals = selection.proposals.filter((item) =>
              appliedSet.has(item.id),
            );
            completedChanges += appliedProposals.length;
            if (appliedSet.size > 0) {
              queryClient.setQueryData<CoachPendingEntityProposal[]>(
                COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY,
                (current) =>
                  current?.filter((item) => !appliedSet.has(item.id)) ??
                  current,
              );
            }
            const missingIds = proposalIds.filter((id) => !appliedSet.has(id));
            if (res.failed.length > 0 || missingIds.length > 0) {
              const effectiveFailed =
                res.failed.length > 0
                  ? res.failed
                  : (res.results ?? [])
                      .filter((item) => item.status !== "APPLIED")
                      .map((item) => ({
                        id: item.id,
                        category: item.category,
                        code: item.code || item.status,
                        message: item.message,
                      }));
              const firstFailed = effectiveFailed[0];
              const code = firstFailed?.code || "VERSION_CONFLICT";
              const category = firstFailed?.category;
              const message = firstFailed?.message || t("proposalApplyFailed");
              throw new PendingEntityProposalError({
                action: "confirm",
                code,
                category,
                message,
                failed: effectiveFailed,
              });
            }
          }
        }
      } catch (error) {
        throw Object.assign(
          error instanceof Error ? error : new Error(String(error)),
          { completedChanges, failedDraftId, failedPlanId },
        );
      } finally {
        if (confirmedPlanIds.length > 0 || appliedProposals.length > 0) {
          scheduleConfirmedDomainInvalidations(
            confirmedPlanIds,
            appliedProposals,
          );
        }
      }
    },
    onSuccess: (_data, { action }) => {
      if (action === "confirm") {
        toast.success(t("applied"));
      } else if (action === "discard") {
        toast.message(t("stages.DISCARDED"));
      }
    },
    onError: (error, { action, selection }) => {
      const meta = error as Error & {
        completedChanges?: number;
        failedDraftId?: string;
        failedPlanId?: string;
      };
      const completed = meta.completedChanges ?? 0;
      const isEntityProposalFailure =
        error instanceof PendingEntityProposalError ||
        (selection.proposals.length > 0 && !meta.failedDraftId);
      const classifiedProposal = isEntityProposalFailure
        ? classifyPendingEntityProposalError(
            error instanceof PendingEntityProposalError
              ? {
                  code: error.code,
                  category: error.category,
                  message: error.message,
                  failed: error.failed,
                }
              : error instanceof ApiFetchError
                ? {
                    errorCode: error.errorCode,
                    status: error.status,
                    message: error.message,
                    data: error.data,
                  }
                : {
                    message:
                      error instanceof Error ? error.message : String(error),
                  },
            { isEntityProposalContext: true },
          )
        : null;
      if (classifiedProposal) {
        if (classifiedProposal.shouldExpand) {
          setConflictReview(null);
          setDestructiveReview(null);
          setExpanded(true);
        }
        if (classifiedProposal.shouldRefresh) {
          invalidatePendingQueries();
        }
        const proposalMessage = resolvePendingEntityProposalErrorMessage(
          classifiedProposal,
          t,
        );
        toast.error(
          completed > 0
            ? `${t(
                action === "confirm"
                  ? "partiallyApplied"
                  : "partiallyCancelled",
                { count: completed },
              )} ${proposalMessage}`
            : proposalMessage,
        );
        return;
      }
      if (completed > 0) {
        toast.error(
          t(
            action === "confirm" ? "partiallyApplied" : "partiallyCancelled",
            { count: completed },
          ),
        );
        return;
      }
      const classified =
        error instanceof ApiFetchError
          ? classifyCalendarDraftError(error)
          : { kind: "other" as const };
      if (
        action === "confirm" &&
        classified.kind === "date_conflict" &&
        classified.calendarContext?.conflicts.length
      ) {
        const freshContext = classified.calendarContext;
        const nextSelection: ChangeSelection = {
          ...selection,
          drafts: selection.drafts.map((draft) =>
            draft.id === meta.failedDraftId ||
            draft.planId === meta.failedPlanId
              ? { ...draft, calendarContext: freshContext }
              : draft,
          ),
        };
        if (meta.failedPlanId) {
          queryClient.setQueryData<CalendarWorkingDraft | null>(
            calendarWorkingDraftKey(meta.failedPlanId),
            (current) =>
              current ? { ...current, calendarContext: freshContext } : current,
          );
        }
        setConflictReview({
          selection: nextSelection,
          context: freshContext,
        });
        toast.message(t("conflictRefreshNeeded"));
        return;
      }
      if (classified.kind === "draft_changed") {
        setConflictReview(null);
        setDestructiveReview(null);
        setExpanded(true);
      }
      toast.error(resolveWorkingDraftErrorMessage(classified, t));
    },
    onSettled: invalidatePendingQueries,
  });

  const withdraw = useMutation({
    mutationKey: ["coach-pending-course-changes", "withdraw"],
    scope: { id: "coach-pending-course-changes" },
    mutationFn: async (
      target:
        | { kind: "working"; draft: CalendarWorkingDraft; itemId: string }
        | { kind: "proposal"; proposalId: string },
    ) => {
      if (target.kind === "proposal") {
        const res = await withdrawPendingEntityProposal(target.proposalId);
        if (!res.withdrawn) {
          throw new PendingEntityProposalError({
            action: "withdraw",
            code: "ALREADY_REJECTED",
            message: t("proposalAlreadyRejected"),
          });
        }
        return;
      }
      await queryClient.cancelQueries({
        queryKey: calendarWorkingDraftKey(target.draft.planId),
      });
      let next = await writeCalendarWorkingDraft(
        target.draft,
        "undo",
        undefined,
        [target.itemId],
      );
      if (next.edits.length > 0 && next.stage === "EDITING") {
        next = await writeCalendarWorkingDraft(next, "review");
      }
      queryClient.setQueryData(
        calendarWorkingDraftKey(target.draft.planId),
        next.edits.length === 0 ||
          ["APPLIED", "DISCARDED"].includes(next.stage)
          ? null
          : next,
      );
    },
    onSuccess: () => {
      requestAnimationFrame(() => {
        if (!expanded) return;
        const active = document.activeElement;
        if (active && containerRef.current?.contains(active)) return;
        const nextFocusable = popoverRef.current?.querySelector<HTMLElement>(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        );
        if (nextFocusable) {
          nextFocusable.focus({ preventScroll: true });
        } else {
          triggerRef.current?.focus({ preventScroll: true });
        }
      });
    },
    onError: (error, target) => {
      const classifiedProposal =
        target.kind === "proposal"
          ? classifyPendingEntityProposalError(
              error instanceof PendingEntityProposalError
                ? {
                    code: error.code,
                    category: error.category,
                    message: error.message,
                    failed: error.failed,
                  }
                : error instanceof ApiFetchError
                  ? {
                      errorCode: error.errorCode,
                      status: error.status,
                      message: error.message,
                      data: error.data,
                    }
                  : {
                      message:
                        error instanceof Error ? error.message : String(error),
                    },
              { isEntityProposalContext: true },
            )
          : null;
      if (classifiedProposal) {
        if (classifiedProposal.shouldExpand) {
          setConflictReview(null);
          setDestructiveReview(null);
          setExpanded(true);
        }
        if (classifiedProposal.shouldRefresh) {
          invalidatePendingQueries();
        }
        toast.error(
          resolvePendingEntityProposalErrorMessage(classifiedProposal, t),
        );
        return;
      }
      const classified =
        error instanceof ApiFetchError
          ? classifyCalendarDraftError(error)
          : { kind: "other" as const };
      if (classified.kind === "draft_changed") {
        setConflictReview(null);
        setDestructiveReview(null);
        setExpanded(true);
      }
      toast.error(resolveWorkingDraftErrorMessage(classified, t));
    },
    onSettled: invalidatePendingQueries,
  });

  const pending = command.isPending || withdraw.isPending;
  const stuckEditingDrafts = working.filter(
    (draft) => draft.stage === "EDITING" && draft.edits.length > 0,
  );
  const stuckEditingKey = stuckEditingDrafts
    .map((draft) => `${draft.planId}:${draft.id}:${draft.revision}`)
    .sort()
    .join(",");
  const failedAutoReviewDrafts = stuckEditingDrafts.filter((draft) =>
    autoReviewFailedKeys.includes(`${draft.id}:${draft.revision}`),
  );
  const autoReviewFailed =
    stuckEditingDrafts.length > 0 &&
    failedAutoReviewDrafts.length === stuckEditingDrafts.length;
  const checking =
    working.some((draft) => isCheckingCalendarWorkingDraft(draft)) &&
    !autoReviewFailed;
  const waitingCoachDrafts = working.filter((draft) =>
    isWaitingForCoachAssessment(draft),
  );
  const waitingForCoach = waitingCoachDrafts.length > 0;
  const waitingCoachTargetKey = waitingCoachDrafts
    .map((draft) => JSON.stringify([draft.planId, draft.id, draft.revision]))
    .sort()
    .join(",");
  const blocked = working.some((draft) => draft.stage === "NEEDS_ATTENTION");
  const busy = pending || calendarPending > 0 || checking || waitingForCoach;

  const triggerDraftReview = useCallback(
    async (draft: CalendarWorkingDraft, isManualRetry = false) => {
      const key = `${draft.id}:${draft.revision}`;
      try {
        const reviewed = await writeCalendarWorkingDraft(draft, "review");
        autoReviewAttemptsRef.current.delete(key);
        setAutoReviewFailedKeys((prev) => prev.filter((item) => item !== key));
        queryClient.setQueryData(
          calendarWorkingDraftKey(draft.planId),
          reviewed.edits.length === 0 ||
            ["APPLIED", "DISCARDED"].includes(reviewed.stage)
            ? null
            : reviewed,
        );
      } catch (error) {
        const attempts = autoReviewAttemptsRef.current.get(key) ?? 0;
        if (isManualRetry || attempts >= AUTO_REVIEW_MAX_ATTEMPTS) {
          setAutoReviewFailedKeys((prev) =>
            prev.includes(key) ? prev : [...prev, key],
          );
          const classified =
            error instanceof ApiFetchError
              ? classifyCalendarDraftError(error)
              : { kind: "other" as const };
          toast.error(resolveWorkingDraftErrorMessage(classified, t));
        }
      } finally {
        void queryClient.invalidateQueries({
          queryKey: ["calendar-working-drafts"],
        });
      }
    },
    [queryClient, t],
  );

  // Recover any legacy or interrupted draft still lingering in EDITING so the
  // pending bar never stays stuck on "Checking changes..." indefinitely.
  useEffect(() => {
    if (
      !enabled ||
      running ||
      demoReadOnly ||
      pending ||
      calendarPending > 0 ||
      !stuckEditingKey
    ) {
      return;
    }
    const candidates = stuckEditingDrafts.filter((draft) => {
      const key = `${draft.id}:${draft.revision}`;
      if (autoReviewFailedKeys.includes(key)) return false;
      const attempts = autoReviewAttemptsRef.current.get(key) ?? 0;
      if (attempts >= AUTO_REVIEW_MAX_ATTEMPTS) return false;
      autoReviewAttemptsRef.current.set(key, attempts + 1);
      return true;
    });
    if (!candidates.length) return;

    let cancelled = false;
    void Promise.allSettled(
      candidates.map(async (draft) => {
        if (cancelled) return;
        await triggerDraftReview(draft);
      }),
    );

    return () => {
      cancelled = true;
    };
  }, [
    enabled,
    running,
    demoReadOnly,
    pending,
    calendarPending,
    stuckEditingKey,
    autoReviewFailedKeys,
    triggerDraftReview,
  ]);

  // Bounded safety valve for reconnect/history-restore edge cases where the
  // turn is no longer running but a READY draft is still cached with
  // coachAssessmentComplete=false. Never polls indefinitely.
  useEffect(() => {
    if (!enabled || running || !waitingCoachTargetKey) return;
    const planIds = [
      ...new Set(
        (
          JSON.parse(`[${waitingCoachTargetKey}]`) as Array<
            [string, string, number]
          >
        ).map(([planId]) => planId),
      ),
    ];
    if (!planIds.length) return;

    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const scheduleNext = () => {
      if (cancelled || attempts >= COACH_ASSESSMENT_FALLBACK_MAX_RETRIES) {
        return;
      }
      timer = setTimeout(() => {
        if (cancelled) return;
        attempts += 1;
        void Promise.allSettled(
          planIds.map((planId) =>
            queryClient.refetchQueries({
              queryKey: calendarWorkingDraftKey(planId),
              type: "active",
            }),
          ),
        ).finally(() => {
          if (!cancelled) {
            scheduleNext();
          }
        });
      }, COACH_ASSESSMENT_FALLBACK_INTERVAL_MS);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    };
  }, [enabled, running, waitingCoachTargetKey, queryClient]);

  if (!enabled) return null;
  if (loadFailed)
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-2 rounded-card bg-destructive-soft px-3 py-2 text-caption text-destructive"
      >
        <span>{t("loadFailed")}</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            void Promise.all([
              retryDrafts(),
              retryProposals(),
              ...draftQueries.map((query) => query.refetch()),
            ])
          }
        >
          {t("retry")}
        </Button>
      </div>
    );
  if (!count) return null;

  const selection: ChangeSelection = {
    drafts: working,
    proposals: pendingProposals,
  };

  const overlaidConflictsByDraftId = new Map(
    working.map((draft) => {
      const targetDates = draft.edits.flatMap((edit) =>
        edit.kind === "ADD" || edit.kind === "UPDATE" ? [edit.targetDate] : [],
      );
      const overlaid = overlayBatchCalendarConflicts({
        targetDates,
        baseMarkers: draft.calendarContext?.markers,
        baseCompetitions: draft.calendarContext?.competitions,
        baseConflicts: draft.calendarContext?.conflicts,
        proposals: pendingProposals,
      });
      return [draft.id, overlaid] as const;
    }),
  );

  const allConflicts = [
    ...new Map(
      working
        .flatMap((draft) => overlaidConflictsByDraftId.get(draft.id) ?? [])
        .map((conflict) => [
          `${conflict.date}:${conflict.kind}:${conflict.title ?? ""}`,
          conflict,
        ]),
    ).values(),
  ];

  const destructiveProposals = pendingProposals.filter(
    (
      proposal,
    ): proposal is CoachPendingEntityProposal & {
      payload: ActivityDeleteProposalPayload;
    } => proposal.payload.kind === "activity_delete",
  );

  const blockingIssues = working.flatMap((draft) =>
    (draft.issues ?? []).map((issue, idx) => ({
      key: `${draft.id}:${idx}`,
      date: issue.date,
      code: issue.code,
      message: issue.message,
    })),
  );

  const loadPreviews = working.flatMap((draft) =>
    draft.loadPreview ? [{ draftId: draft.id, preview: draft.loadPreview }] : [],
  );

  const scheduleContent = (
    <div className="space-y-2">
      {blockingIssues.length > 0 ? (
        <div
          role="alert"
          className="space-y-1 rounded-control bg-destructive-soft px-3 py-2 text-xs text-destructive"
        >
          {blockingIssues.map((issue) => (
            <p key={issue.key}>
              {issue.date ? `${issue.date} · ` : ""}
              {t.has(`issues.${issue.code}`)
                ? t(`issues.${issue.code}`)
                : issue.message || t("issueFallback")}
            </p>
          ))}
        </div>
      ) : null}
      {loadPreviews.map(({ draftId, preview }) => {
        const nextTsbPoint =
          preview.projectedPmc?.endOfNextWeek ??
          preview.projectedPmc?.day14 ??
          preview.projectedPmc?.endOfThisWeek ??
          null;
        const hasSummary =
          preview.estimatedLoadDelta !== 0 ||
          preview.weeklyLoads.length > 0 ||
          nextTsbPoint != null;
        if (!hasSummary && preview.loadGuardrailWarnings.length === 0) {
          return null;
        }
        return (
          <div
            key={`load-preview:${draftId}`}
            data-draft-load-preview
            className="space-y-2"
          >
            {hasSummary ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control bg-surface px-3 py-2 text-xs tabular-nums text-muted-foreground dark:bg-card">
                <span>
                  {t("loadPreviewSummary", {
                    delta: formatSignedNumber(preview.estimatedLoadDelta),
                  })}
                </span>
                {nextTsbPoint ? (
                  <span>
                    {t("loadPreviewNextWeekTsb", {
                      tsb: formatSignedNumber(nextTsbPoint.tsb),
                    })}
                  </span>
                ) : null}
              </div>
            ) : null}
            {preview.loadGuardrailWarnings.length > 0 ? (
              <div
                role="status"
                data-draft-load-guardrails
                className="space-y-1 rounded-control bg-warning-soft px-3 py-2 text-xs text-warning"
              >
                {preview.loadGuardrailWarnings.map((warning, idx) => (
                  <p
                    key={`${draftId}:guardrail:${warning.code}:${idx}`}
                    className="flex items-start gap-2"
                  >
                    <HugeIcon
                      icon={Alert02Icon}
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-warning"
                    />
                    <span>{formatGuardrailWarning(warning, t)}</span>
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
      {working.map((draft) => (
        <CoachPlanChangeComparison
          key={draft.id}
          rows={calendarWorkingChangeRows(draft)}
          mode="SCHEDULE"
          layout="compact"
          conflictsByDate={groupConflictsByDate(
            overlaidConflictsByDraftId.get(draft.id) ?? [],
          )}
          withdrawDisabled={pending || running || demoReadOnly}
          onWithdrawItem={(itemId) => {
            if (demoReadOnly) return;
            withdraw.mutate({ kind: "working", draft, itemId });
          }}
        />
      ))}
    </div>
  );

  const entityCategoryMeta: Array<{
    id: Exclude<PendingProposalCategory, "memory">;
    labelKey:
      | "groupDayMarkers"
      | "groupMetrics"
      | "groupCompetitions"
      | "groupActivities";
  }> = [
    { id: "dayMarkers", labelKey: "groupDayMarkers" },
    { id: "metrics", labelKey: "groupMetrics" },
    { id: "competitions", labelKey: "groupCompetitions" },
    { id: "activities", labelKey: "groupActivities" },
  ];

  const groups: PendingChangeCategoryGroup[] = [
    ...(scheduleCount > 0
      ? [
          {
            id: "schedule" as const,
            label: t("groupSchedule"),
            count: scheduleCount,
            content: scheduleContent,
          },
        ]
      : []),
    ...entityCategoryMeta.flatMap(({ id, labelKey }) => {
      const items = proposalsByCategory[id];
      if (!items.length) return [];
      return [
        {
          id,
          label: t(labelKey),
          count: items.length,
          content: (
            <CoachPendingProposalList
              proposals={items}
              withdrawDisabled={pending || running || demoReadOnly}
              onWithdraw={(proposalId) => {
                if (demoReadOnly) return;
                withdraw.mutate({ kind: "proposal", proposalId });
              }}
            />
          ),
        },
      ];
    }),
  ];
  const showGroupHeaders = groups.length > 1;

  const summaryLabel = blocked
    ? t("summaryBlocked")
    : checking
      ? t("summaryChecking", { count })
      : waitingForCoach
        ? t("summaryWaitingCoach", { count })
        : t("summaryReady", { count });

  const openConflictOrConfirm = (targetSelection: ChangeSelection) => {
    if (allConflicts.length) {
      setConflictReview({
        selection: targetSelection,
        context: {
          markers: [],
          competitions: [],
          conflicts: allConflicts,
        },
      });
      return;
    }
    if (demoReadOnly) return;
    command.mutate({ action: "confirm", selection: targetSelection });
  };

  const proceedWithConfirm = (targetSelection: ChangeSelection) => {
    if (destructiveProposals.length > 0) {
      setDestructiveReview({
        selection: targetSelection,
        items: destructiveProposals,
      });
      return;
    }

    openConflictOrConfirm(targetSelection);
  };

  const handleConfirmClick = () => {
    if (latestFailedTurn) {
      setStaleConfirmReview(selection);
      return;
    }

    proceedWithConfirm(selection);
  };

  const handleRetryAutoReview = () => {
    if (demoReadOnly || pending || running) return;
    for (const draft of failedAutoReviewDrafts) {
      const key = `${draft.id}:${draft.revision}`;
      autoReviewAttemptsRef.current.set(key, 1);
      setAutoReviewFailedKeys((prev) => prev.filter((item) => item !== key));
      void triggerDraftReview(draft, true);
    }
  };

  const handleAskCoachFix = () => {
    if (!coachActions || pending || running || demoReadOnly) return;
    const issueSummary = blockingIssues
      .slice(0, 5)
      .map((issue) => {
        const label = t.has(`issues.${issue.code}`)
          ? t(`issues.${issue.code}`)
          : issue.message || t("issueFallback");
        return issue.date ? `${issue.date}: ${label}` : label;
      })
      .join("; ");
    const prompt = issueSummary
      ? `${t("reassessPrompt")}\n${issueSummary}`
      : t("reassessPrompt");
    void coachActions.append(prompt);
  };

  const handleRetryLatestTurn = () => {
    if (!latestFailedTurn || !coachActions || pending || running) return;
    setStaleConfirmReview(null);
    retryControls?.prepareRetry();
    void coachActions.retry(latestFailedTurn.messageId);
  };

  return (
    <>
      <div
        ref={containerRef}
        data-calendar-pending-changes=""
        className="relative"
      >
        {latestFailedTurn ? (
          <div
            role="alert"
            data-stale-draft-warning=""
            className="mb-2 flex items-center justify-between gap-2 rounded-control bg-warning-soft px-3 py-2 text-xs text-warning ring-1 ring-warning/25"
          >
            <div className="flex min-w-0 items-center gap-2">
              <HugeIcon
                icon={Alert02Icon}
                aria-hidden="true"
                className="size-3.5 shrink-0 text-warning"
              />
              <span className="leading-5">{t("staleFollowupWarning")}</span>
            </div>
            {latestFailedTurn.canRetry && coachActions ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 px-2 text-caption"
                disabled={pending || running}
                onClick={handleRetryLatestTurn}
              >
                {t("retryLastRequest")}
              </Button>
            ) : null}
          </div>
        ) : null}
        <div
          data-coach-pending-anchor=""
          className="flex min-h-9 items-center justify-between gap-2 rounded-card bg-surface px-2 py-2 text-foreground ring-1 ring-divider dark:bg-surface-strong"
        >
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={expanded}
            aria-controls={panelId}
            onClick={() => setExpanded((previous) => !previous)}
            className="h-8 min-w-0 gap-1 px-2 text-caption tabular-nums"
          >
            {blocked ? (
              <HugeIcon
                icon={AlertCircleIcon}
                aria-hidden="true"
                className="size-3.5 shrink-0 text-destructive"
              />
            ) : checking || waitingForCoach ? (
              <HugeIcon
                icon={Loading03Icon}
                aria-hidden="true"
                className="size-3.5 shrink-0 animate-spin text-muted-foreground"
              />
            ) : (
              <HugeIcon
                icon={ArrowUp01Icon}
                aria-hidden="true"
                className={cn(
                  "size-3.5 shrink-0 transition-transform",
                  expanded && "rotate-180",
                )}
              />
            )}
            <span
              className={cn(
                "truncate font-medium",
                blocked ? "text-destructive" : "text-foreground",
              )}
            >
              {summaryLabel}
            </span>
            {!blocked && !checking && !waitingForCoach && allConflicts.length > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-caption font-medium tabular-nums text-warning">
                <span aria-hidden="true">·</span>
                <span>
                  {t("summaryConflictCount", { count: allConflicts.length })}
                </span>
              </span>
            ) : null}
          </Button>
          {expanded ? (
            <div
              ref={popoverRef}
              id={panelId}
              role="region"
              aria-label={summaryLabel}
              data-coach-pending-popover=""
              data-placement={popoverPlacement}
              style={
                popoverMaxHeight !== null
                  ? { maxHeight: `${popoverMaxHeight}px` }
                  : undefined
              }
              className={cn(
                "absolute inset-x-0 z-30 flex flex-col overflow-hidden rounded-popover bg-popover py-2 text-popover-foreground shadow-popover ring-1 ring-divider",
                popoverPlacement === "top"
                  ? "bottom-full mb-2"
                  : "top-full mt-2",
                popoverMaxHeight === null &&
                  (placementVariant === "start"
                    ? "max-h-[min(42dvh,360px)]"
                    : "max-h-[min(52dvh,440px)]"),
              )}
            >
              <div
                ref={scrollRef}
                data-coach-change-scroll=""
                className={cn(
                  "min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-1",
                  styles.scroll,
                )}
              >
                <div className="space-y-3 pb-1">
                  {groups.map((group) => (
                    <section
                      key={group.id}
                      data-pending-group={group.id}
                      className="space-y-2"
                    >
                      {showGroupHeaders ? (
                        <h3 className="px-1 text-caption font-medium tabular-nums text-muted-foreground">
                          {group.label} ({group.count})
                        </h3>
                      ) : null}
                      {group.content}
                    </section>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 px-3 text-caption text-muted-foreground hover:text-foreground"
              disabled={pending || running || demoReadOnly}
              onClick={() => {
                if (demoReadOnly) return;
                command.mutate({ action: "discard", selection });
              }}
            >
              {t("discardShort")}
            </Button>
            {autoReviewFailed ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-pending-action="retry-review"
                className="h-8 px-3 text-caption"
                disabled={pending || running || demoReadOnly}
                onClick={handleRetryAutoReview}
              >
                {t("retry")}
              </Button>
            ) : null}
            {blocked && coachActions ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-pending-action="ask-coach-fix"
                className="h-8 px-3 text-caption"
                disabled={pending || running || demoReadOnly}
                onClick={handleAskCoachFix}
              >
                {t("reassess")}
              </Button>
            ) : null}
            <Button
              variant="default"
              size="sm"
              className="h-8 px-3 text-caption"
              disabled={
                busy ||
                blocked ||
                autoReviewFailed ||
                running ||
                (demoReadOnly &&
                  allConflicts.length === 0 &&
                  destructiveProposals.length === 0) ||
                working.some((draft) => !canConfirmCalendarWorkingDraft(draft))
              }
              onClick={handleConfirmClick}
            >
              {command.isPending ? (
                <HugeIcon
                  icon={Loading03Icon}
                  aria-hidden="true"
                  className="size-3.5 animate-spin"
                />
              ) : null}
              {t("confirmChanges")}
            </Button>
          </div>
        </div>
      </div>
      <AlertDialog
        open={Boolean(staleConfirmReview)}
        onOpenChange={(open) => {
          if (!open) setStaleConfirmReview(null);
        }}
      >
        <AlertDialogContent data-stale-draft-confirm-dialog="">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("staleFollowupConfirmTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("staleFollowupConfirmDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("continue")}</AlertDialogCancel>
            {latestFailedTurn?.canRetry && coachActions ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending || running}
                onClick={handleRetryLatestTurn}
              >
                {t("retryLastRequest")}
              </Button>
            ) : null}
            <AlertDialogAction
              disabled={busy || running || demoReadOnly}
              onClick={() => {
                if (demoReadOnly) return;
                const pendingReview = staleConfirmReview;
                setStaleConfirmReview(null);
                if (pendingReview) {
                  proceedWithConfirm(pendingReview);
                }
              }}
            >
              {t("confirmExistingChangesAnyway")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={Boolean(destructiveReview)}
        onOpenChange={(open) => {
          if (!open) setDestructiveReview(null);
        }}
      >
        <AlertDialogContent data-destructive-review-dialog="">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t.has("destructiveReviewTitle")
                ? t("destructiveReviewTitle")
                : t("confirmChanges")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t.has("destructiveReviewDescription")
                ? t("destructiveReviewDescription")
                : t("proposalDeleteWarning")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="space-y-2 text-sm">
            {destructiveReview?.items.map((item) => {
              const meta = formatActivityDeleteMeta(item.payload);
              return (
                <li
                  key={item.id}
                  className="rounded-control bg-destructive-soft px-3 py-2 text-destructive"
                >
                  <p className="font-medium">
                    {localizeDeleteProposalActivityTitle(
                      item.payload,
                      tActivityTitle,
                      item.summary,
                    )}
                  </p>
                  {meta ? (
                    <p className="mt-1 text-caption tabular-nums">{meta}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("continue")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy || running || demoReadOnly}
              onClick={() => {
                if (demoReadOnly) return;
                const pendingReview = destructiveReview;
                setDestructiveReview(null);
                if (pendingReview) {
                  openConflictOrConfirm(pendingReview.selection);
                }
              }}
            >
              {t.has("confirmDestructive")
                ? t("confirmDestructive")
                : t("confirmChanges")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={Boolean(conflictReview)}
        onOpenChange={(open) => {
          if (!open) setConflictReview(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("conflictTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("conflictDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="space-y-2 text-sm">
            {conflictReview?.context.conflicts.map((conflict, index) => (
              <li key={index}>
                <time dateTime={conflict.date}>{conflict.date}</time> ·{" "}
                {schedule(conflict.kind)}
                {conflict.title ? ` · ${conflict.title}` : ""}
              </li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("continue")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy || running || demoReadOnly}
              onClick={() => {
                if (demoReadOnly) return;
                const pendingReview = conflictReview;
                setConflictReview(null);
                if (pendingReview)
                  command.mutate({
                    action: "confirm",
                    selection: pendingReview.selection,
                  });
              }}
            >
              {t("confirmDespiteConflicts")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

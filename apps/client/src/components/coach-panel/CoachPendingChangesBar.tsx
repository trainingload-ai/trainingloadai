"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { ChevronUp, Loader2 } from "lucide-react";
import {
  useIsMutating,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { writeCalendarWorkingDraft } from "@/api/calendar-working-draft";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  CoachPlanChangeComparison,
  CoachPlanChangeComparisonHeader,
} from "@/app/[locale]/(main)/ai-coach/cards/coach-plan-change-comparison";
import {
  calendarWorkingDraftKey,
  calendarWorkingDraftQueryOptions,
  calendarWorkingDraftListQueryOptions,
} from "@/app/[locale]/(main)/calendar/components/use-calendar-working-draft";
import {
  calendarWorkingChangeRows,
  canConfirmCalendarWorkingDraft,
} from "@/app/[locale]/(main)/calendar/components/calendar-working-draft-model";
import { cn } from "@/lib/utils";
import type {
  CalendarDateContext,
  CalendarWorkingDraft,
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
  confirmAndApplyCoachDecision,
  fetchPendingCourseChanges,
  rejectCoachDecision,
  type PendingCoachDecision,
} from "@/api/ai-coach";
import { CoachDecisionDraftCard } from "@/app/[locale]/(main)/ai-coach/cards/CoachDecisionCard";
import {
  courseDecisionChangeCount,
  isCourseChangeDecision,
  pendingAdditionComparisonRows,
} from "./coach-course-changes";
import { queryKeys } from "@/lib/query-keys";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";
import { toast } from "sonner";
import { ApiFetchError } from "@/lib/api";
import {
  confirmCalendarAdjustment,
  fetchIndependentWorkoutDraft,
  type IndependentWorkoutDraft,
} from "@/api/plans";
import { useIndependentCalendarDrafts } from "@/app/[locale]/(main)/calendar/components/use-independent-calendar-drafts";
import { CoachCourseReviewContext } from "@/app/[locale]/(main)/ai-coach/coach-course-review-context";
import styles from "./CoachPendingChangesBar.module.css";

type ChangeSelection = {
  drafts: CalendarWorkingDraft[];
  decisions: PendingCoachDecision[];
  independent: IndependentWorkoutDraft[];
};
type ConflictReview = {
  context: CalendarDateContext;
  selection: ChangeSelection;
};

export function CoachPendingChangesBar({
  enabled = true,
  running = false,
}: {
  enabled?: boolean;
  running?: boolean;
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
    data: pendingDecisions = [],
    isError: decisionsError,
    refetch: retryDecisions,
  } = useQuery({
    queryKey: ["coach-pending-course-changes"],
    queryFn: fetchPendingCourseChanges,
    enabled,
    retry: false,
    staleTime: 30_000,
  });
  const queryClient = useQueryClient();
  const courseReview = useContext(CoachCourseReviewContext);
  const {
    data: independent = [],
    isError: independentError,
    refetch: retryIndependent,
  } = useIndependentCalendarDrafts(enabled);
  const t = useTranslations("CalendarMove.workingDraft");
  const move = useTranslations("CalendarMove");
  const schedule = useTranslations("CalendarSchedule.types");
  const [expanded, setExpanded] = useState(false);
  const [conflictReview, setConflictReview] = useState<ConflictReview | null>(
    null,
  );
  const calendarPending = useIsMutating({
    mutationKey: ["calendar-working-command"],
  });
  const decisions =
    pendingDecisions.filter(
      (decision) =>
        isCourseChangeDecision(decision.decisionType) &&
        !working.some(
          (draft) => decision.payload.calendarAdjustmentId === draft.id,
        ),
    ) ?? [];
  const count =
    working.reduce((sum, draft) => sum + draft.edits.length, 0) +
    independent.length +
    decisions.reduce(
      (sum, decision) => sum + courseDecisionChangeCount(decision),
      0,
    );
  const loadFailed =
    draftsError ||
    decisionsError ||
    independentError ||
    draftQueries.some((query) => query.isError);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport || !expanded) return;
    const update = () => {
      viewport.dataset.overflow = String(
        viewport.scrollHeight > viewport.clientHeight + 1,
      );
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    if (viewport.firstElementChild)
      observer.observe(viewport.firstElementChild);
    return () => observer.disconnect();
  }, [expanded, count, loadFailed]);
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
      try {
        for (const draft of selection.drafts) {
          await queryClient.cancelQueries({
            queryKey: calendarWorkingDraftKey(draft.planId),
          });
          const next = await writeCalendarWorkingDraft(
            draft,
            action,
            undefined,
            undefined,
            draft.calendarContext?.confirmationToken,
          );
          queryClient.setQueryData(
            calendarWorkingDraftKey(draft.planId),
            ["APPLIED", "DISCARDED"].includes(next.stage) ? null : next,
          );
          completedChanges += draft.edits.length;
          if (action === "confirm")
            await invalidateAfterPlanMutation(queryClient, {
              planId: draft.planId,
            });
        }
        for (const decision of selection.decisions) {
          if (action === "discard")
            await rejectCoachDecision(
              decision.id,
              "user_cancelled_course_changes",
            );
          else if (
            decision.decisionType === "PLAN_SCHEDULE" &&
            typeof decision.payload.calendarAdjustmentId === "string" &&
            typeof decision.payload.previewId === "string"
          )
            await confirmCalendarAdjustment(
              decision.planId,
              decision.payload.calendarAdjustmentId,
              decision.payload.previewId,
              decision.calendarContext?.confirmationToken,
            );
          else
            await confirmAndApplyCoachDecision(
              decision.id,
              decision.calendarContext?.confirmationToken,
            );
          completedChanges += courseDecisionChangeCount(decision);
        }
        for (const draft of selection.independent) {
          await fetchIndependentWorkoutDraft(draft.id, {
            action: action === "confirm" ? "CONFIRM" : "DISCARD",
            expectedRevision: draft.revision,
            conflictAcknowledgement: draft.calendarContext?.confirmationToken,
          });
          completedChanges += 1;
          void queryClient.invalidateQueries({
            queryKey: ["independent-workout-draft", draft.id],
          });
        }
        if (
          action === "confirm" &&
          (selection.decisions.length || selection.independent.length)
        )
          await invalidateAfterPlanMutation(queryClient);
      } catch (error) {
        throw Object.assign(
          error instanceof Error ? error : new Error(String(error)),
          { completedChanges },
        );
      }
    },
    onError: (error, { action }) => {
      const completed =
        (error as Error & { completedChanges?: number }).completedChanges ?? 0;
      toast.error(
        completed
          ? t(
              action === "confirm" ? "partiallyApplied" : "partiallyCancelled",
              { count: completed },
            )
          : error instanceof ApiFetchError && error.status === 409
            ? t("changed")
            : t("failed"),
      );
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.ai.pendingDecisions(),
        }),
        queryClient.invalidateQueries({
          queryKey: ["coach-pending-course-changes"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["independent-workout-drafts"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["calendar-working-drafts"],
        }),
        queryClient.invalidateQueries({ queryKey: ["calendar-working-draft"] }),
        queryClient.invalidateQueries({ queryKey: ["ai-coach", "messages"] }),
      ]);
    },
  });
  const reanalysis = useMutation({
    mutationFn: async (decision: PendingCoachDecision) => {
      if (!courseReview) throw new Error("Course review is unavailable");
      await courseReview.reanalyze(decision);
    },
    onError: () => toast.error(t("failed")),
  });
  const pending = command.isPending || reanalysis.isPending;
  const busy =
    pending ||
    calendarPending > 0 ||
    working.some((draft) => ["ARRANGING", "CHECKING"].includes(draft.stage));
  if (!enabled) return null;
  if (loadFailed)
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-2 border-b border-border/50 px-2 py-1 text-xs"
      >
        <span>{t("loadFailed")}</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            void Promise.all([
              retryDrafts(),
              retryDecisions(),
              retryIndependent(),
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
    decisions,
    independent,
  };
  const hasComparison =
    independent.length > 0 ||
    working.length > 0 ||
    decisions.some(({ payload }) => {
      const rows = (payload.presentation as { rows?: unknown } | undefined)
        ?.rows;
      return (
        (Array.isArray(rows) && rows.length > 0) ||
        (Array.isArray(payload.verifiedChanges) &&
          payload.verifiedChanges.length > 0)
      );
    });

  return (
    <>
      <Collapsible
        open={expanded}
        onOpenChange={setExpanded}
        data-calendar-pending-changes
        className="overflow-hidden border-b border-border/50"
      >
        <CollapsibleContent className="@container flex max-h-[45dvh] flex-col">
          {hasComparison ? (
            <CoachPlanChangeComparisonHeader className="shrink-0 px-2.5 pb-1.5 pt-2.5" />
          ) : null}
          <div
            ref={scrollRef}
            data-coach-change-scroll
            className={styles.scroll}
          >
            <div className="[&_[data-plan-change-header]]:hidden">
              <CoachPlanChangeComparison rows={pendingAdditionComparisonRows(independent)} mode="SCHEDULE" />
              {working.map((draft) => (
                <CoachPlanChangeComparison
                  key={draft.id}
                  rows={calendarWorkingChangeRows(draft)}
                  mode="SCHEDULE"
                />
              ))}
              {decisions.map((decision) => (
                <div key={decision.id} className="space-y-2">
                  <CoachDecisionDraftCard
                    key={decision.id}
                    result={{
                      ...decision,
                      kind: "coach_decision_draft",
                      decisionId: decision.id,
                      state: "PROPOSED",
                    }}
                    showConfirmControls={false}
                    inlinePreview
                    pendingCalendarWorkouts={decision.calendarWorkouts}
                    pendingCalendarVersions={decision.calendarCourseVersions}
                  />
                  {decision.needsRebase ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{t("needsReassessment")}</span>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy || running || !courseReview}
                        onClick={() => reanalysis.mutate(decision)}
                      >
                        {t("reassess")}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
              {working.map((draft) => (
                <div key={draft.id}>
                  {draft.stage !== "READY" ? (
                    <p
                      role="status"
                      className="mt-2 text-xs text-muted-foreground"
                    >
                      {t(`stages.${draft.stage}`, {
                        count: draft.edits.length,
                        completed: draft.progress.completed,
                        total: draft.progress.total,
                      })}
                    </p>
                  ) : null}
                  {draft.issues?.length ? (
                    <div
                      role="alert"
                      className="mt-2 space-y-1 text-xs text-destructive"
                    >
                      {draft.issues.map((issue, index) => (
                        <p key={index}>
                          {issue.date ? `${issue.date} · ` : ""}
                          {t.has(`issues.${issue.code}`)
                            ? t(`issues.${issue.code}`)
                            : t("issueFallback")}
                        </p>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </CollapsibleContent>
        <div className="flex min-h-10 items-center justify-between gap-1 px-2 py-1">
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="min-w-0 gap-1 px-1 text-xs"
            >
              <ChevronUp
                aria-hidden
                className={cn("size-3.5 shrink-0", expanded && "rotate-180")}
              />
              <span className="truncate">{t("pendingSummary", { count })}</span>
            </Button>
          </CollapsibleTrigger>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="px-2"
              disabled={pending || running}
              onClick={() => command.mutate({ action: "discard", selection })}
            >
              {move("cancel")}
            </Button>
            <Button
              size="sm"
              className="px-2"
              disabled={
                busy ||
                running ||
                decisions.some((decision) => decision.needsRebase) ||
                working.some((draft) => !canConfirmCalendarWorkingDraft(draft))
              }
              onClick={() => {
                const contexts = [
                  ...working.map((draft) => draft.calendarContext),
                  ...decisions.map((decision) => decision.calendarContext),
                  ...independent.map((draft) => draft.calendarContext),
                ];
                const conflicts = [
                  ...new Map(
                    contexts
                      .flatMap((context) => context?.conflicts ?? [])
                      .map((conflict) => [
                        `${conflict.date}:${conflict.kind}:${conflict.title ?? ""}`,
                        conflict,
                      ]),
                  ).values(),
                ];
                if (conflicts.length)
                  setConflictReview({
                    selection,
                    context: { markers: [], competitions: [], conflicts },
                  });
                else command.mutate({ action: "confirm", selection });
              }}
            >
              {pending ? (
                <Loader2 aria-hidden className="size-3.5 animate-spin" />
              ) : null}
              {t("confirmChanges")}
            </Button>
          </div>
        </div>
      </Collapsible>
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
              disabled={busy || running}
              onClick={() => {
                if (conflictReview)
                  command.mutate({
                    action: "confirm",
                    selection: conflictReview.selection,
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

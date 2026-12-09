"use client";

import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, ChevronUp, Loader2 } from "lucide-react";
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
  type CalendarDateConflict,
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
  COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY,
  confirmAndApplyCoachDecision,
  confirmPendingEntityProposals,
  discardPendingEntityProposals,
  fetchPendingCourseChanges,
  fetchPendingEntityProposals,
  rejectCoachDecision,
  withdrawPendingEntityProposal,
  type PendingCoachDecision,
} from "@/api/ai-coach";
import type {
  CoachPendingEntityProposal,
  PendingProposalCategory,
} from "@shared/coach-pending-proposal";
import { CALENDAR_MARKER_QUERY_KEY } from "@/api/calendar-markers";
import { CoachPendingProposalList } from "./CoachPendingProposalItems";
import { CoachDecisionDraftCard } from "@/app/[locale]/(main)/ai-coach/cards/CoachDecisionCard";
import {
  courseDecisionChangeCount,
  isCourseChangeDecision,
  pendingAdditionComparisonRows,
} from "./coach-course-changes";
import { queryKeys } from "@/lib/query-keys";
import {
  invalidateActivityDerivedCaches,
  invalidateAfterPlanMutation,
} from "@/lib/query-invalidation";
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
  proposals: CoachPendingEntityProposal[];
};
type ConflictReview = {
  context: CalendarDateContext;
  selection: ChangeSelection;
};

/**
 * Extensible category registry for the unified confirmation bar.
 * P0 renders the schedule group; P1 plugs dayMarkers, metrics, competitions,
 * memory, and activities into the same ordered list.
 */
export type PendingChangeCategoryId =
  | "schedule"
  | "dayMarkers"
  | "metrics"
  | "competitions"
  | "memory"
  | "activities";

type PendingChangeCategoryGroup = {
  id: PendingChangeCategoryId;
  label: string;
  count: number;
  content: ReactNode;
};

function groupConflictsByDate(
  conflicts: CalendarDateConflict[],
): Record<string, CalendarDateConflict[]> {
  const byDate: Record<string, CalendarDateConflict[]> = {};
  for (const conflict of conflicts) {
    (byDate[conflict.date] ??= []).push(conflict);
  }
  return byDate;
}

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
  const {
    data: pendingProposals = [],
    isError: proposalsError,
    refetch: retryProposals,
  } = useQuery({
    queryKey: COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY,
    queryFn: fetchPendingEntityProposals,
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
  const scheduleCount =
    working.reduce((sum, draft) => sum + draft.edits.length, 0) +
    independent.length +
    decisions.reduce(
      (sum, decision) => sum + courseDecisionChangeCount(decision),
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
    decisionsError ||
    independentError ||
    proposalsError ||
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

  const invalidatePendingQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.ai.pendingDecisions(),
      }),
      queryClient.invalidateQueries({
        queryKey: ["coach-pending-course-changes"],
      }),
      queryClient.invalidateQueries({
        queryKey: COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY,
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
  };

  const invalidateAppliedProposalDomains = async (
    applied: CoachPendingEntityProposal[],
  ) => {
    const categories = new Set(applied.map((item) => item.category));
    const tasks: Promise<unknown>[] = [];
    if (categories.has("dayMarkers")) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: CALENDAR_MARKER_QUERY_KEY }),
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
    }
    if (tasks.length) {
      await Promise.all(tasks);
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
        if (selection.proposals.length > 0) {
          const proposalIds = selection.proposals.map((item) => item.id);
          if (action === "discard") {
            const res = await discardPendingEntityProposals(proposalIds);
            completedChanges += res.discardedCount;
          } else {
            const res = await confirmPendingEntityProposals(proposalIds);
            const appliedSet = new Set(res.appliedIds);
            const appliedProposals = selection.proposals.filter((item) =>
              appliedSet.has(item.id),
            );
            completedChanges += res.appliedIds.length;
            if (appliedProposals.length > 0) {
              await invalidateAppliedProposalDomains(appliedProposals);
            }
            if (res.failed.length > 0) {
              throw new Error(res.failed[0]?.message || t("failed"));
            }
          }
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
    onSettled: invalidatePendingQueries,
  });

  const withdraw = useMutation({
    mutationKey: ["coach-pending-course-changes", "withdraw"],
    scope: { id: "coach-pending-course-changes" },
    mutationFn: async (
      target:
        | { kind: "working"; draft: CalendarWorkingDraft; itemId: string }
        | { kind: "independent"; draft: IndependentWorkoutDraft }
        | { kind: "proposal"; proposalId: string },
    ) => {
      if (target.kind === "proposal") {
        await withdrawPendingEntityProposal(target.proposalId);
        return;
      }
      if (target.kind === "working") {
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
        return;
      }
      await fetchIndependentWorkoutDraft(target.draft.id, {
        action: "DISCARD",
        expectedRevision: target.draft.revision,
      });
      void queryClient.invalidateQueries({
        queryKey: ["independent-workout-draft", target.draft.id],
      });
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiFetchError && error.status === 409
          ? t("changed")
          : t("failed"),
      );
    },
    onSettled: invalidatePendingQueries,
  });

  const reanalysis = useMutation({
    mutationFn: async (decision: PendingCoachDecision) => {
      if (!courseReview) throw new Error("Course review is unavailable");
      await courseReview.reanalyze(decision);
    },
    onError: () => toast.error(t("failed")),
  });

  const pending =
    command.isPending || withdraw.isPending || reanalysis.isPending;
  const checking = working.some(
    (draft) =>
      ["ARRANGING", "CHECKING", "EDITING"].includes(draft.stage) ||
      (draft.stage === "READY" && !canConfirmCalendarWorkingDraft(draft)),
  );
  const blocked = working.some((draft) => draft.stage === "NEEDS_ATTENTION");
  const busy = pending || calendarPending > 0 || checking;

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
    decisions,
    independent,
    proposals: pendingProposals,
  };

  const contexts = [
    ...working.map((draft) => draft.calendarContext),
    ...decisions.map((decision) => decision.calendarContext),
    ...independent.map((draft) => draft.calendarContext),
  ];
  const allConflicts = [
    ...new Map(
      contexts
        .flatMap((context) => context?.conflicts ?? [])
        .map((conflict) => [
          `${conflict.date}:${conflict.kind}:${conflict.title ?? ""}`,
          conflict,
        ]),
    ).values(),
  ];

  const independentByKey = new Map(
    independent.map((item) => [
      item.calendarWorkout?.id ?? `independent-draft:${item.id}`,
      item,
    ]),
  );

  const blockingIssues = working.flatMap((draft) =>
    (draft.issues ?? []).map((issue, idx) => ({
      key: `${draft.id}:${idx}`,
      date: issue.date,
      code: issue.code,
    })),
  );

  const scheduleContent = (
    <div className="space-y-1.5">
      {blockingIssues.length > 0 ? (
        <div
          role="alert"
          className="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive"
        >
          {blockingIssues.map((issue) => (
            <p key={issue.key}>
              {issue.date ? `${issue.date} · ` : ""}
              {t.has(`issues.${issue.code}`)
                ? t(`issues.${issue.code}`)
                : t("issueFallback")}
            </p>
          ))}
        </div>
      ) : null}
      {independent.length > 0 ? (
        <CoachPlanChangeComparison
          rows={pendingAdditionComparisonRows(independent)}
          mode="SCHEDULE"
          layout="compact"
          conflictsByDate={groupConflictsByDate(
            independent.flatMap((d) => d.calendarContext?.conflicts ?? []),
          )}
          withdrawDisabled={pending || running}
          onWithdrawItem={(itemId) => {
            const target = independentByKey.get(itemId);
            if (target) withdraw.mutate({ kind: "independent", draft: target });
          }}
        />
      ) : null}
      {working.map((draft) => (
        <CoachPlanChangeComparison
          key={draft.id}
          rows={calendarWorkingChangeRows(draft)}
          mode="SCHEDULE"
          layout="compact"
          conflictsByDate={groupConflictsByDate(
            draft.calendarContext?.conflicts ?? [],
          )}
          withdrawDisabled={pending || running}
          onWithdrawItem={(itemId) =>
            withdraw.mutate({ kind: "working", draft, itemId })
          }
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
    </div>
  );

  const entityCategoryMeta: Array<{
    id: PendingProposalCategory;
    labelKey:
      | "groupDayMarkers"
      | "groupMetrics"
      | "groupCompetitions"
      | "groupMemory"
      | "groupActivities";
  }> = [
    { id: "dayMarkers", labelKey: "groupDayMarkers" },
    { id: "metrics", labelKey: "groupMetrics" },
    { id: "competitions", labelKey: "groupCompetitions" },
    { id: "memory", labelKey: "groupMemory" },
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
              withdrawDisabled={pending || running}
              onWithdraw={(proposalId) =>
                withdraw.mutate({ kind: "proposal", proposalId })
              }
            />
          ),
        },
      ];
    }),
  ];
  const showGroupHeaders = groups.length > 1;

  return (
    <>
      <Collapsible
        open={expanded}
        onOpenChange={setExpanded}
        data-calendar-pending-changes
        className="overflow-hidden border-b border-border/50"
      >
        <CollapsibleContent className="flex max-h-[45dvh] flex-col">
          <div
            ref={scrollRef}
            data-coach-change-scroll
            className={styles.scroll}
          >
            <div className="space-y-3">
              {groups.map((group) => (
                <section
                  key={group.id}
                  data-pending-group={group.id}
                  className="space-y-1.5"
                >
                  {showGroupHeaders ? (
                    <h3 className="px-0.5 text-[11px] font-semibold text-muted-foreground">
                      {group.label} ({group.count})
                    </h3>
                  ) : null}
                  {group.content}
                </section>
              ))}
            </div>
          </div>
        </CollapsibleContent>
        <div className="flex min-h-10 items-center justify-between gap-1 px-2 py-1">
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="min-w-0 gap-1.5 px-1.5 text-xs"
            >
              {blocked ? (
                <AlertCircle
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-destructive"
                />
              ) : checking ? (
                <Loader2
                  aria-hidden="true"
                  className="size-3.5 shrink-0 animate-spin text-muted-foreground"
                />
              ) : (
                <ChevronUp
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 shrink-0 transition-transform",
                    expanded && "rotate-180",
                  )}
                />
              )}
              <span
                className={cn("truncate", blocked && "text-destructive")}
              >
                {blocked
                  ? t("summaryBlocked")
                  : checking
                    ? t("summaryChecking", { count })
                    : t("summaryReady", { count })}
              </span>
              {!blocked && !checking && allConflicts.length > 0 ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-palette-amber-700 dark:text-palette-amber-400">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-palette-amber-500"
                  />
                  <span>
                    {t("summaryConflictCount", { count: allConflicts.length })}
                  </span>
                </span>
              ) : null}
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
              {t("discardShort")}
            </Button>
            <Button
              size="sm"
              className="px-2"
              disabled={
                busy ||
                blocked ||
                running ||
                decisions.some((decision) => decision.needsRebase) ||
                working.some((draft) => !canConfirmCalendarWorkingDraft(draft))
              }
              onClick={() => {
                if (allConflicts.length)
                  setConflictReview({
                    selection,
                    context: {
                      markers: [],
                      competitions: [],
                      conflicts: allConflicts,
                    },
                  });
                else command.mutate({ action: "confirm", selection });
              }}
            >
              {command.isPending ? (
                <Loader2
                  aria-hidden="true"
                  className="size-3.5 animate-spin"
                />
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

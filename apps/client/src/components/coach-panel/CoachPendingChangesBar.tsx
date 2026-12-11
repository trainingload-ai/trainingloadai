"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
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
  CalendarDraftLoadGuardrailWarning,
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
  confirmPendingEntityProposals,
  discardPendingEntityProposals,
  fetchPendingEntityProposals,
  withdrawPendingEntityProposal,
} from "@/api/ai-coach";
import type {
  CoachPendingEntityProposal,
  PendingProposalCategory,
} from "@shared/coach-pending-proposal";
import { CALENDAR_MARKER_QUERY_KEY } from "@/api/calendar-markers";
import { CoachPendingProposalList } from "./CoachPendingProposalItems";
import { queryKeys } from "@/lib/query-keys";
import {
  invalidateActivityDerivedCaches,
  invalidateAfterPlanMutation,
} from "@/lib/query-invalidation";
import { toast } from "sonner";
import { ApiFetchError } from "@/lib/api";
import styles from "./CoachPendingChangesBar.module.css";

type ChangeSelection = {
  drafts: CalendarWorkingDraft[];
  proposals: CoachPendingEntityProposal[];
};
type ConflictReview = {
  context: CalendarDateContext;
  selection: ChangeSelection;
};

/**
 * Ordered category registry for the unified confirmation bar.
 * Consumes solely PlanCalendarDraft (schedule) and CoachPendingEntityProposal
 * (dayMarkers, metrics, competitions, memory, activities).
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
  const t = useTranslations("CalendarMove.workingDraft");
  const schedule = useTranslations("CalendarSchedule.types");
  const [expanded, setExpanded] = useState(false);
  const [conflictReview, setConflictReview] = useState<ConflictReview | null>(
    null,
  );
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
        queryKey: COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY,
      }),
      queryClient.invalidateQueries({
        queryKey: ["calendar-working-drafts"],
      }),
      queryClient.invalidateQueries({ queryKey: ["calendar-working-draft"] }),
      queryClient.invalidateQueries({ queryKey: ["ai-coach-messages"] }),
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
        | { kind: "proposal"; proposalId: string },
    ) => {
      if (target.kind === "proposal") {
        await withdrawPendingEntityProposal(target.proposalId);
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
    onError: (error) => {
      toast.error(
        error instanceof ApiFetchError && error.status === 409
          ? t("changed")
          : t("failed"),
      );
    },
    onSettled: invalidatePendingQueries,
  });

  const pending = command.isPending || withdraw.isPending;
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

  const allConflicts = [
    ...new Map(
      working
        .flatMap((draft) => draft.calendarContext?.conflicts ?? [])
        .map((conflict) => [
          `${conflict.date}:${conflict.kind}:${conflict.title ?? ""}`,
          conflict,
        ]),
    ).values(),
  ];

  const blockingIssues = working.flatMap((draft) =>
    (draft.issues ?? []).map((issue, idx) => ({
      key: `${draft.id}:${idx}`,
      date: issue.date,
      code: issue.code,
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
                : t("issueFallback")}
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
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control bg-card/80 px-3 py-2 text-xs tabular-nums text-muted-foreground">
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
            draft.calendarContext?.conflicts ?? [],
          )}
          withdrawDisabled={pending || running}
          onWithdrawItem={(itemId) =>
            withdraw.mutate({ kind: "working", draft, itemId })
          }
        />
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
        className="overflow-hidden rounded-card bg-muted/70 p-2 dark:bg-surface-strong/60"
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
        </CollapsibleContent>
        <div
          className={cn(
            "flex min-h-9 items-center justify-between gap-2 px-1",
            expanded && "pt-2",
          )}
        >
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 min-w-0 gap-1 px-2 text-caption tabular-nums"
            >
              {blocked ? (
                <HugeIcon
                  icon={AlertCircleIcon}
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-destructive"
                />
              ) : checking ? (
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
                {blocked
                  ? t("summaryBlocked")
                  : checking
                    ? t("summaryChecking", { count })
                    : t("summaryReady", { count })}
              </span>
              {!blocked && !checking && allConflicts.length > 0 ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-caption font-medium tabular-nums text-warning">
                  <span aria-hidden="true">·</span>
                  <span>
                    {t("summaryConflictCount", { count: allConflicts.length })}
                  </span>
                </span>
              ) : null}
            </Button>
          </CollapsibleTrigger>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 px-3 text-caption text-muted-foreground hover:text-foreground"
              disabled={pending || running}
              onClick={() => command.mutate({ action: "discard", selection })}
            >
              {t("discardShort")}
            </Button>
            <Button
              variant="default"
              size="sm"
              className="h-8 px-3 text-caption"
              disabled={
                busy ||
                blocked ||
                running ||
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

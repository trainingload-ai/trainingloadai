"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Layers3 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { addCalendarDays } from "@shared/plan-calendar";
import {
  COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY,
  fetchPendingEntityProposals,
} from "@/api/ai-coach";
import { fetchAthleteMemoryDocument } from "@/api/athlete-memory";
import { useCalendarDayMarkers } from "@/api/calendar-markers";
import {
  getCompetitionEvents,
  getCurrentCompetitionImpact,
} from "@/api/competition-events";
import { getScheduledWorkouts, type PlanWorkout } from "@/api/plans";
import { usePlanHistory } from "@/api/use-plan-history";
import { useActivePlan } from "@/api/usePlans";
import {
  calendarWorkingDraftListQueryOptions,
  calendarWorkingDraftQueryOptions,
} from "@/app/[locale]/(main)/calendar/components/use-calendar-working-draft";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { MainScrollPageShell } from "@/components/layout/MainScrollPageShell";
import { Button } from "@/components/ui/button";
import { useLinkedWorkoutMetrics } from "@/hooks/use-linked-workout-metrics";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { useUserProfile } from "@/hooks/useUserProfile";
import {
  getNaturalWeekDateKeys,
  resolveLocalTodayDateKey,
} from "@/lib/linked-workout-metrics";
import { queryKeys } from "@/lib/query-keys";
import { resolveUserDisplayTimezone } from "@/lib/user-timezone";
import { PlanEmptyState } from "./plan-empty-state";
import {
  formatShortMonthDay,
  PlanWeekExecutionCard,
  PlanWhyTrainCard,
} from "./plan-overview-cards";
import {
  buildPastWeeksSummaries,
  buildTwoWeekPlanModel,
  extractAthleteMemorySummary,
  selectPrimaryUpcomingCompetition,
} from "./plan-overview-model";
import { PlanPageSkeleton } from "./plan-page-skeleton";
import {
  PlanPastWeeksSection,
  PlanReviewsSection,
} from "./plan-secondary-sections";
import { PlanTemplateLibraryDialog } from "./plan-template-library-dialog";
import { PlanTwoWeeksSection } from "./plan-two-weeks-section";

function PlanWorkspaceToolbar({
  onOpenTemplates,
}: {
  onOpenTemplates: () => void;
}) {
  const t = useTranslations("V2PlanPage.overview");
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const findSlot = () =>
      setSlotEl(document.getElementById("workspace-toolbar-slot"));
    findSlot();
    const timer = window.setTimeout(findSlot, 50);
    return () => window.clearTimeout(timer);
  }, []);

  const toolbarControl = (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onOpenTemplates}
        className="h-8 gap-2 rounded-control px-2 text-caption text-muted-foreground hover:text-foreground"
      >
        <Layers3 className="size-3.5" aria-hidden="true" />
        <span>{t("templatesAction")}</span>
      </Button>
    </div>
  );

  if (slotEl) {
    return createPortal(toolbarControl, slotEl);
  }

  return (
    <div className="flex items-center justify-end gap-2 pc:hidden">
      {toolbarControl}
    </div>
  );
}

export default function V2PlanPage() {
  const t = useTranslations("V2PlanPage.overview");
  const locale = useLocale();
  const coachPanel = useCoachPanel();
  const [templatesOpen, setTemplatesOpen] = useState(false);

  useSetPageTitle(t("pageTitle"));

  const { data: profile } = useUserProfile();
  const userTimeZone = resolveUserDisplayTimezone(profile?.timezone);
  const todayKey = useMemo(
    () => resolveLocalTodayDateKey(userTimeZone),
    [userTimeZone],
  );
  const thisWeekDateKeys = useMemo(
    () => getNaturalWeekDateKeys(todayKey),
    [todayKey],
  );
  const thisWeekStart = thisWeekDateKeys[0] ?? todayKey;
  const nextWeekEnd = useMemo(
    () => addCalendarDays(thisWeekStart, 13),
    [thisWeekStart],
  );
  const competitionRangeEnd = useMemo(
    () => addCalendarDays(todayKey, 365),
    [todayKey],
  );

  const { active, isLoading: activePlanLoading } = useActivePlan(true);
  const primaryPlan = active?.plan ?? null;
  const history = usePlanHistory(primaryPlan, todayKey);
  const planWithHistory = history.plan;

  const twoWeekScheduledQuery = useQuery({
    queryKey: queryKeys.plans.scheduled(thisWeekStart, nextWeekEnd),
    queryFn: () => getScheduledWorkouts(thisWeekStart, nextWeekEnd),
    staleTime: 30_000,
  });

  const mergedWorkouts = useMemo<PlanWorkout[]>(() => {
    const byId = new Map<string, PlanWorkout>();
    for (const workout of planWithHistory?.workouts ?? []) {
      byId.set(workout.id, workout);
    }
    for (const workout of twoWeekScheduledQuery.data?.inPlan ?? []) {
      byId.set(workout.id, workout);
    }
    for (const workout of twoWeekScheduledQuery.data?.independent ?? []) {
      byId.set(workout.id, workout);
    }
    return [...byId.values()];
  }, [planWithHistory?.workouts, twoWeekScheduledQuery.data]);

  const competitionsQuery = useQuery({
    queryKey: queryKeys.competitionEvents.range(
      todayKey,
      competitionRangeEnd,
      "PLANNED",
    ),
    queryFn: () =>
      getCompetitionEvents(todayKey, competitionRangeEnd, "PLANNED"),
    staleTime: 60_000,
    retry: false,
  });

  const primaryCompetition = useMemo(
    () => selectPrimaryUpcomingCompetition(competitionsQuery.data, todayKey),
    [competitionsQuery.data, todayKey],
  );

  const competitionImpactQuery = useQuery({
    queryKey: queryKeys.competitionImpact.current(
      "PLAN_EXECUTION",
      thisWeekStart,
      nextWeekEnd,
      todayKey,
      locale,
    ),
    queryFn: () =>
      getCurrentCompetitionImpact({
        scopeType: "PLAN_EXECUTION",
        scopeStartDate: thisWeekStart,
        scopeEndDate: nextWeekEnd,
        anchorDate: todayKey,
        locale,
      }),
    enabled: Boolean(primaryCompetition),
    staleTime: 60_000,
    retry: false,
  });

  const impactSummary = useMemo(() => {
    const response = competitionImpactQuery.data;
    if (!response || response.status === "FAILED") return null;
    const strategy = response.result?.combinedImpact?.strategySummary?.trim();
    if (strategy) return strategy;
    const matched = primaryCompetition
      ? response.result?.eventAssessments?.find(
          (a) => a.eventId === primaryCompetition.event.id && a.relevant,
        )
      : null;
    return matched?.reasoningSummary?.trim() || null;
  }, [competitionImpactQuery.data, primaryCompetition]);

  const athleteMemoryQuery = useQuery({
    queryKey: ["athlete-memory", "document"],
    queryFn: fetchAthleteMemoryDocument,
    staleTime: 60_000,
    retry: false,
  });

  const memoryItems = useMemo(
    () => extractAthleteMemorySummary(athleteMemoryQuery.data?.markdown, 3),
    [athleteMemoryQuery.data?.markdown],
  );

  const historyRangeStart = useMemo(
    () => addCalendarDays(thisWeekStart, -56),
    [thisWeekStart],
  );
  const markersQuery = useCalendarDayMarkers(
    historyRangeStart,
    nextWeekEnd,
    true,
  );

  const pendingDraftListQuery = useQuery(
    calendarWorkingDraftListQueryOptions(true),
  );
  const pendingDraftQueries = useQueries({
    queries: (pendingDraftListQuery.data ?? []).map((draft) =>
      calendarWorkingDraftQueryOptions(draft.planId, true),
    ),
  });
  const activePendingDrafts = useMemo(
    () =>
      pendingDraftQueries.flatMap((query) =>
        query.data &&
        query.data.edits.length > 0 &&
        !["APPLIED", "DISCARDED"].includes(query.data.stage)
          ? [query.data]
          : [],
      ),
    [pendingDraftQueries],
  );

  const pendingProposalsQuery = useQuery({
    queryKey: COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY,
    queryFn: fetchPendingEntityProposals,
    retry: false,
    staleTime: 30_000,
  });

  const { metrics: thisWeekMetrics } = useLinkedWorkoutMetrics({
    workouts: mergedWorkouts,
    dateKeys: thisWeekDateKeys,
    todayKey,
    planStartDate: primaryPlan?.startDate,
    timeZone: userTimeZone,
  });

  const twoWeekModel = useMemo(
    () =>
      buildTwoWeekPlanModel({
        workouts: mergedWorkouts,
        todayKey,
        planStartDate: primaryPlan?.startDate,
        timeZone: userTimeZone,
        markers: markersQuery.data,
        pendingDrafts: activePendingDrafts,
        pendingEntityProposalCount: pendingProposalsQuery.data?.length ?? 0,
      }),
    [
      mergedWorkouts,
      todayKey,
      primaryPlan?.startDate,
      userTimeZone,
      markersQuery.data,
      activePendingDrafts,
      pendingProposalsQuery.data?.length,
    ],
  );

  const pastWeeks = useMemo(
    () =>
      buildPastWeeksSummaries({
        workouts: mergedWorkouts,
        thisWeekStart,
        planStartDate: primaryPlan?.startDate,
        timeZone: userTimeZone,
        markers: markersQuery.data,
      }),
    [
      mergedWorkouts,
      thisWeekStart,
      primaryPlan?.startDate,
      userTimeZone,
      markersQuery.data,
    ],
  );

  const activeWorkoutCount = useMemo(
    () =>
      mergedWorkouts.filter(
        (workout) =>
          workout.status !== "MOVED" && !workout.id.startsWith("original:"),
      ).length,
    [mergedWorkouts],
  );

  const isEmpty =
    activeWorkoutCount === 0 && twoWeekModel.pending.totalChanges === 0;

  if (activePlanLoading) {
    return <PlanPageSkeleton />;
  }

  const handleOpenCoachForScheduleGap = (gapDateKeys: string[]) => {
    const first = gapDateKeys[0];
    const last = gapDateKeys[gapDateKeys.length - 1];
    const range =
      first && last && first !== last
        ? `${formatShortMonthDay(locale, first)} – ${formatShortMonthDay(locale, last)}`
        : first
          ? formatShortMonthDay(locale, first)
          : "";
    coachPanel.openWithPrompt({
      prompt: t("schedule.prefillScheduleGap", { range }),
      intent: "plan-schedule-gap",
      openReason: "plan_overview_gap",
    });
  };

  const handleAskCoachForDay = (dateKey: string) => {
    coachPanel.openWithPrompt({
      prompt: t("schedule.prefillSingleDay", {
        date: formatShortMonthDay(locale, dateKey),
      }),
      intent: "plan-schedule-day",
      openReason: "plan_overview_empty_day",
    });
  };

  const handleOpenCoachForEmpty = () => {
    coachPanel.openWithPrompt({
      prompt: t("empty.coachPrefill"),
      intent: "plan-onboarding",
      openReason: "plan_empty_state",
    });
  };

  const handleOpenCoachForGoals = () => {
    coachPanel.openWithPrompt({
      prompt: t("why.memoryCoachPrefill"),
      intent: "plan-goals",
      openReason: "plan_why_goals",
    });
  };

  return (
    <MainScrollPageShell className="flex flex-col gap-6 pb-6">
      <h1 className="sr-only">{t("pageTitle")}</h1>
      <PlanWorkspaceToolbar onOpenTemplates={() => setTemplatesOpen(true)} />

      {isEmpty ? (
        <PlanEmptyState
          onChatWithCoach={handleOpenCoachForEmpty}
          onOpenTemplates={() => setTemplatesOpen(true)}
        />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 items-start gap-4 pc:grid-cols-[minmax(0,1.32fr)_minmax(340px,1fr)]">
            <PlanWhyTrainCard
              primaryCompetition={primaryCompetition}
              impactSummary={impactSummary}
              memoryItems={memoryItems}
              markers={twoWeekModel.upcomingMarkers}
              todayKey={todayKey}
              onTellCoachGoals={handleOpenCoachForGoals}
            />
            <PlanWeekExecutionCard
              metrics={thisWeekMetrics}
              todayKey={todayKey}
            />
          </div>

          <PlanTwoWeeksSection
            model={twoWeekModel}
            onOpenCoachForPending={() => coachPanel.setOpen(true)}
            onOpenCoachForAdjust={() => coachPanel.setOpen(true)}
            onAskCoachForDay={handleAskCoachForDay}
            onOpenCoachForScheduleGap={handleOpenCoachForScheduleGap}
          />

          <PlanReviewsSection />

          <PlanPastWeeksSection
            weeks={pastWeeks}
            hasEarlier={history.hasEarlier}
            loadingEarlier={history.loadingEarlier}
            onLoadEarlier={history.loadEarlier}
          />
        </div>
      )}

      <PlanTemplateLibraryDialog
        open={templatesOpen}
        onOpenChange={setTemplatesOpen}
      />
    </MainScrollPageShell>
  );
}

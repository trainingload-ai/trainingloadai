"use client";

import { calendarWorkoutClassName } from "./calendar-colors";
import { isReadOnlyWorkoutOrigin } from "./calendar-move-model";

import { SectionHeader, sectionStackClassName } from "@/components/ui/section-header";

import React from "react";
import type { Dayjs } from "dayjs";
import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { formatValue, getUnit } from "@/hooks/useFormatterBySettings";
import { useStore } from "@/lib/store";
import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import { MobilePlanWorkoutRow } from "@/components/plan/mobile-plan-workout-row";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { attachWorkoutToPlan } from "@/api/plans";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { queryKeys } from "@/lib/query-keys";
import { invalidateActivePlanAndPlanDetails } from "@/lib/query-invalidation";
import { cn } from "@/lib/utils";
import {
  Add01Icon,
  ArrowLeft02Icon,
  ArrowRight02Icon,
  Calendar03Icon,
  PencilEdit02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { getSportDisplayName, useSportCatalog } from "@/api/sports";
import type { CompetitionEvent } from "@/api/competition-events";
import {
  CompetitionEventDetails,
  CompetitionEventDialog,
} from "@/components/competition/competition-event-dialog";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { disambiguateDuplicateActivityTitles } from "@shared/activity-title";
import { activitySupportsDistance } from "@/lib/activity-presentation";
import { groupCalendarDaySessions } from "./calendar-workout-session";
import { CalendarWorkoutDialog } from "./calendar-workout-dialog";

type WeekStats = {
  count: number;
  distance: number;
  duration: number;
  tss: number;
};

type SummaryScope = {
  key: "plan" | "month";
  title: string;
  description: string;
  comparisonLabel: string;
  stats: WeekStats;
  comparisonStats: WeekStats;
};

export function CalendarDaySheet({
  selectedDate,
  tss,
  activities,
  planWorkouts = [],
  competitionEvents = [],
  locale,
  activePlanId,
  selectedPlanWorkout = null,
  onSelectPlanWorkout,
  onMovePlanWorkout,
  onCreateWorkout,
  focusedCompetitionEvent = null,
  onFocusCompetitionEvent,
  summaryScopes,
  className,
}: {
  selectedDate: Dayjs;
  tss: number;
  activities: Activity[];
  planWorkouts?: Array<PlanWorkout & { scope?: "inPlan" | "independent" }>;
  competitionEvents?: CompetitionEvent[];
  locale: string;
  activePlanId?: string | null;
  selectedPlanWorkout?: PlanWorkout | null;
  onSelectPlanWorkout?: (workout: PlanWorkout | null) => void;
  onMovePlanWorkout?: (workout: PlanWorkout) => void;
  onCreateWorkout: () => void;
  focusedCompetitionEvent?: CompetitionEvent | null;
  onFocusCompetitionEvent?: (event: CompetitionEvent | null) => void;
  summaryScopes: {
    defaultKey: "plan" | "month";
    plan: SummaryScope | null;
    month: SummaryScope;
  };
  className?: string;
}) {
  const t = useTranslations("CalendarExperience");
  const tCompetition = useTranslations("CompetitionEvents");
  const tDay = useTranslations("DayCell");
  const tActivityTitle = useTranslations("ActivityTitle");
  const tWeek = useTranslations("WeekSummaryCell");
  const tSports = useTranslations("SportCatalog");
  const { systemUnit } = useStore();
  const { data: sportCatalog = [] } = useSportCatalog();
  const [mobileTab, setMobileTab] = React.useState<"training" | "activity">(
    "training",
  );
  const [summaryScopeKey, setSummaryScopeKey] = React.useState<
    "plan" | "month"
  >(summaryScopes.defaultKey);
  const [competitionDialogOpen, setCompetitionDialogOpen] =
    React.useState(false);
  const [competitionDialogInitialMode, setCompetitionDialogInitialMode] =
    React.useState<"view" | "edit">("view");
  const [selectedCompetitionEvent, setSelectedCompetitionEvent] =
    React.useState<CompetitionEvent | null>(null);
  const queryClient = useQueryClient();

  const setSelectedPlanWorkout = React.useCallback(
    (workout: PlanWorkout | null) => {
      onSelectPlanWorkout?.(workout);
    },
    [onSelectPlanWorkout],
  );

  const attachMutation = useMutation({
    mutationFn: async (workoutId: string) => {
      if (!activePlanId) {
        throw new Error(t("createWorkout.missingActivePlan"));
      }
      return attachWorkoutToPlan(activePlanId, workoutId);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.plans.active() }),
        queryClient.invalidateQueries({ queryKey: ["scheduled-workouts"] }),
        invalidateActivePlanAndPlanDetails(queryClient),
      ]);
      toast.success(t("attachSuccess"));
      setSelectedPlanWorkout(null);
    },
    onError: () => {
      toast.error(t("attachFailed"));
    },
  });

  React.useEffect(() => {
    setMobileTab("training");
  }, [selectedDate, planWorkouts]);

  React.useEffect(() => {
    setSummaryScopeKey(summaryScopes.defaultKey);
  }, [summaryScopes.defaultKey]);

  const activeSummaryScope =
    summaryScopeKey === "plan" && summaryScopes.plan
      ? summaryScopes.plan
      : summaryScopes.month;

  const summaryItems = [
    {
      key: "count",
      label: tWeek("count"),
      value: String(activeSummaryScope.stats.count),
      delta:
        activeSummaryScope.stats.count -
        (activeSummaryScope.comparisonStats.count || 0),
    },
    {
      key: "tss",
      label: tWeek("tss"),
      value: String(Math.round(activeSummaryScope.stats.tss)),
      delta: Math.round(
        activeSummaryScope.stats.tss -
          (activeSummaryScope.comparisonStats.tss || 0),
      ),
    },
    {
      key: "distance",
      label: tWeek("distance"),
      value: `${formatValue(activeSummaryScope.stats.distance, "distance", systemUnit)} ${getUnit("distance", systemUnit)}`,
      delta:
        activeSummaryScope.stats.distance -
        (activeSummaryScope.comparisonStats.distance || 0),
    },
    {
      key: "duration",
      label: tWeek("duration"),
      value: formatValue(
        activeSummaryScope.stats.duration,
        "duration",
        systemUnit,
      ),
      delta:
        activeSummaryScope.stats.duration -
        (activeSummaryScope.comparisonStats.duration || 0),
    },
  ];

  const standaloneDisambiguationByKey = React.useMemo(() => {
    const { standaloneActivities } = groupCalendarDaySessions(
      planWorkouts,
      activities,
    );
    const disambiguated = disambiguateDuplicateActivityTitles(
      standaloneActivities.map((activity) => ({
        key: activity.hashId ?? String(activity.id ?? ""),
        displayTitle: getLocalizedActivityTitle(
          activity,
          tActivityTitle,
          tDay("activity"),
        ),
        startTime: activity.startTime,
        timezone: activity.timezone,
      })),
    );
    return new Map(
      disambiguated.map((entry) => [entry.key, entry.disambiguationTime]),
    );
  }, [activities, planWorkouts, tActivityTitle, tDay]);

  const openCompetitionEvent = React.useCallback(
    (event: CompetitionEvent) => {
      if (onFocusCompetitionEvent) {
        onFocusCompetitionEvent(event);
        return;
      }
      setSelectedCompetitionEvent(event);
      setCompetitionDialogInitialMode("view");
      setCompetitionDialogOpen(true);
    },
    [onFocusCompetitionEvent],
  );

  if (focusedCompetitionEvent) {
    return (
      <section
        className={cn(
          "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md",
          className,
        )}
      >
        <div className="flex items-center justify-between gap-3 px-4 pb-3 pt-3">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="-ml-2"
            onClick={() => onFocusCompetitionEvent?.(null)}
          >
            <HugeIcon icon={ArrowLeft02Icon} aria-hidden="true" className="mr-2 h-4 w-4" />
            {tCompetition("actions.close")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setSelectedCompetitionEvent(focusedCompetitionEvent);
              setCompetitionDialogInitialMode("edit");
              setCompetitionDialogOpen(true);
            }}
          >
            <HugeIcon icon={PencilEdit02Icon} aria-hidden="true" className="mr-2 h-4 w-4" />
            {tCompetition("actions.edit")}
          </Button>
        </div>
        <div className="min-h-0 overflow-y-auto px-4 pb-5">
          <CompetitionEventDetails event={focusedCompetitionEvent} />
        </div>
        <CompetitionEventDialog
          open={competitionDialogOpen}
          onOpenChange={setCompetitionDialogOpen}
          event={selectedCompetitionEvent}
          initialMode={competitionDialogInitialMode}
          defaultDate={focusedCompetitionEvent.startDate}
        />
      </section>
    );
  }

  return (
    <section
      className={cn("flex gap-3 min-h-0 min-w-0 flex-col overflow-hidden rounded-md", className, sectionStackClassName)}
    >
      <div className="shrink-0">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="hidden items-center gap-2 text-mobile-caption pc:text-xs text-muted-foreground md:flex">
                <HugeIcon icon={Calendar03Icon} className="h-3.5 w-3.5" />
                <span>{t("selectedDateLabel")}</span>
              </div>
              <div className="flex min-w-0 items-baseline gap-2 md:mt-1">
                <div className="text-display tracking-tight">
                  {selectedDate.format("MM/DD")}
                </div>
                <div className="truncate text-sm text-muted-foreground">
                  {new Intl.DateTimeFormat(locale, { weekday: "long" }).format(selectedDate.toDate())}
                </div>
              </div>
            </div>
            <Button asChild size="sm" variant="ghost">
              <Link href={`/day/${selectedDate.format("YYYY-MM-DD")}`}>
                {t("viewDay")}
                <HugeIcon icon={ArrowRight02Icon} aria-hidden="true" className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-md bg-muted px-3 py-2">
              <div className="text-caption uppercase tracking-[0.10em] text-muted-foreground">
                {t("loadLabel")}
              </div>
              <div className="mt-1 text-body font-semibold tabular-nums text-load">{Math.round(tss)}</div>
            </div>
            <div className="rounded-md bg-muted px-3 py-2">
              <div className="text-caption uppercase tracking-[0.10em] text-muted-foreground">
                {t("activityTab")}
              </div>
              <div className="mt-1 text-body font-semibold tabular-nums">{activities.length}</div>
            </div>
            {planWorkouts.length > 0 ? (
              <div className="col-span-2 rounded-md bg-muted/55 px-3 py-2">
                <div className="text-caption uppercase tracking-[0.10em] text-muted-foreground">
                  {t("planCycleLabel")}
                </div>
                <div className="mt-1 truncate text-body font-semibold">
                  {t("planWorkoutCount", { count: planWorkouts.length })}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-3 flex w-full rounded-control bg-surface p-1">
          <button
            type="button"
            onClick={() => setMobileTab("training")}
            className={cn(
              "flex-1 rounded-control px-3 py-2 text-caption font-medium transition-colors",
              mobileTab === "training" ? "bg-background text-foreground" : "text-muted-foreground",
            )}
          >
            {t("trainingTab")}
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("activity")}
            className={cn(
              "flex-1 rounded-control px-3 py-2 text-caption font-medium transition-colors",
              mobileTab === "activity" ? "bg-background text-foreground" : "text-muted-foreground",
            )}
          >
            {t("activityTab")}
          </button>
        </div>
      </div>

      <div className={cn("min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden overscroll-contain", mobileTab === "activity" && "pc:pt-3", sectionStackClassName)}>
        {mobileTab === "training" && (
          <section className="min-w-0">
            <SectionHeader
              title={t("trainingTab")}
              action={
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t("createWorkoutButton")}
                      onClick={onCreateWorkout}
                    >
                      <HugeIcon icon={Add01Icon} aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={6}>
                    {t("createWorkoutButton")}
                  </TooltipContent>
                </Tooltip>
              }
            />
            <div className="min-w-0 rounded-md p-2 pc:p-0">
              {planWorkouts.length > 0 ? (
                <div className="min-w-0 space-y-2">
                  {planWorkouts.map((planWorkout) => (
                    <MobilePlanWorkoutRow
                      key={planWorkout.id}
                      workout={planWorkout}
                      className={cn(calendarWorkoutClassName(planWorkout))}
                      showDateBlock={false}
                      emptyTitle=""
                      emptyDetail=""
                      onClick={setSelectedPlanWorkout}
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-md bg-background/70 px-3 py-4 text-sm text-muted-foreground">
                  {t("noPlannedTraining")}
                </div>
              )}
            </div>
          </section>
        )}

        {mobileTab === "activity" && (
          <div className="rounded-md bg-neutral-100 dark:bg-muted/45 p-2">
            {activities.length === 0 ? (
              <div className="rounded-md bg-background/70 px-3 py-4 text-sm text-muted-foreground">
                {t("noActivities")}
              </div>
            ) : (
              <div className="space-y-2">
                {activities.map((activity) => {
                  const showDistance = activitySupportsDistance(sportCatalog, activity);
                  const activityKey = activity.hashId ?? String(activity.id ?? "");
                  const disambiguationTime =
                    standaloneDisambiguationByKey.get(activityKey) ?? null;
                  const displayTitle = getLocalizedActivityTitle(
                    activity,
                    tActivityTitle,
                    tDay("activity"),
                  );
                  return (
                    <Link
                      key={activity.hashId}
                      href={`/activities/${activity.hashId}`}
                      className="block rounded-card bg-card p-3 shadow-card transition-colors hover:bg-muted/60"
                    >
                      <div className="flex min-w-0 items-baseline gap-2">
                        {disambiguationTime ? (
                          <span
                            data-calendar-activity-disambiguation-time=""
                            className="shrink-0 text-caption tabular-nums text-muted-foreground"
                          >
                            {disambiguationTime}
                          </span>
                        ) : null}
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                          {displayTitle}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-mobile-caption pc:text-xs opacity-80">
                        {showDistance ? (
                          <span>
                            {formatValue(activity.distance || 0, "distance", systemUnit)}{" "}
                            {getUnit("distance", systemUnit)}
                          </span>
                        ) : null}
                        <span>{formatValue(activity.duration || 0, "duration", systemUnit)}</span>
                        {activity.sportType ? (
                          <span>{getSportDisplayName(sportCatalog, activity, tSports)}</span>
                        ) : null}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <section className="">
          <SectionHeader
            title={tCompetition("calendar.title")}
            action={
              <Button asChild size="sm" variant="ghost">
                <Link href="/competitions">
                  {tCompetition("calendar.viewAll")}
                  <HugeIcon icon={ArrowRight02Icon} aria-hidden="true" className="ml-1 h-3.5 w-3.5" />
                </Link>
              </Button>
            }
          />
          <div className="rounded-md bg-neutral-100 p-2 dark:bg-muted/45">
            {competitionEvents.length > 0 ? (
              <div className="space-y-2">
                {planWorkouts.length > 0 &&
                competitionEvents.some((event) => event.status === "PLANNED") ? (
                  <div className="rounded-control bg-warning-soft px-3 py-2 text-caption text-warning">
                    {tCompetition("calendar.conflict")}
                  </div>
                ) : null}
                {competitionEvents.map((event) => (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => openCompetitionEvent(event)}
                    className="block w-full rounded-control bg-info-soft px-3 py-3 text-left transition-colors hover:bg-info/15"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{event.title}</span>
                      <span className="mt-1 block text-mobile-caption pc:text-xs text-muted-foreground">
                        {tCompetition(`status.${event.status}`)} ·{" "}
                        {tCompetition(`importance.${event.importance}.label`)} ·{" "}
                        {tCompetition(`sports.${event.sportType}`)}
                        {event.distanceMeters
                          ? ` · ${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(event.distanceMeters / 1000)} km`
                          : ""}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-md bg-background/70 px-3 py-3 text-mobile-caption pc:text-xs text-muted-foreground">
                {tCompetition("calendar.empty")}
              </div>
            )}
          </div>
        </section>

        <div className="rounded-md bg-neutral-100 p-2 dark:bg-muted/45">
          <div className="flex items-start justify-between gap-3 px-1 pb-2">
            <div className="min-w-0">
              <div className="text-sm font-semibold">{activeSummaryScope.title}</div>
            </div>
            {summaryScopes.plan ? (
              <div className="flex shrink-0 rounded-control bg-surface p-1">
                <button
                  type="button"
                  onClick={() => setSummaryScopeKey("plan")}
                  className={cn(
                    "rounded-control px-2 py-1 text-caption font-medium transition-colors",
                    summaryScopeKey === "plan"
                      ? "bg-neutral-100 text-foreground dark:bg-muted/60"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("summaryScope.plan")}
                </button>
                <button
                  type="button"
                  onClick={() => setSummaryScopeKey("month")}
                  className={cn(
                    "rounded-control px-2 py-1 text-caption font-medium transition-colors",
                    summaryScopeKey === "month"
                      ? "bg-neutral-100 text-foreground dark:bg-muted/60"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("summaryScope.month")}
                </button>
              </div>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {summaryItems.map((item) => (
              <div key={item.key} className="rounded-card bg-card px-3 py-3 shadow-card">
                <div className="text-caption uppercase tracking-[0.12em] text-muted-foreground">
                  {item.label}
                </div>
                <div className={cn("mt-1 text-sm font-semibold", item.key === "tss" && "text-load")}>
                  {item.value}
                </div>
                <div
                  className={cn(
                    "mt-1 text-caption",
                    item.delta > 0
                      ? "text-[hsl(var(--emerald-600))] dark:text-[hsl(var(--emerald-400))]"
                      : item.delta < 0
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-muted-foreground",
                  )}
                >
                  {activeSummaryScope.comparisonLabel}{" "}
                  {item.delta === 0
                    ? t("delta.flat")
                    : item.delta > 0
                      ? t("delta.up")
                      : t("delta.down")}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {selectedPlanWorkout ? (
        <>
          <CalendarWorkoutDialog
            workout={selectedPlanWorkout}
            onOpenChange={(open) => {
              if (!open) setSelectedPlanWorkout(null);
            }}
            onMoveWorkout={onMovePlanWorkout}
          />
          {selectedPlanWorkout.planId == null &&
          activePlanId &&
          !isReadOnlyWorkoutOrigin(selectedPlanWorkout) ? (
            <div className="fixed bottom-6 left-1/2 z-[70] -translate-x-1/2">
              <Button
                type="button"
                disabled={attachMutation.isPending}
                onClick={() => attachMutation.mutate(selectedPlanWorkout.id)}
              >
                {t("attachToPlan")}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      <CompetitionEventDialog
        open={competitionDialogOpen}
        onOpenChange={setCompetitionDialogOpen}
        event={selectedCompetitionEvent}
        initialMode={competitionDialogInitialMode}
        defaultDate={selectedDate.format("YYYY-MM-DD")}
      />
    </section>
  );
}

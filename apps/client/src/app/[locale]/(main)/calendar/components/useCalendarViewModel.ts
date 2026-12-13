"use client";

import React from "react";
import dayjs, { type Dayjs } from "dayjs";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import {
  getScheduledWorkouts,
  type ActivePlanResponse,
  type PlanWorkout,
  type TrainingPlanDetail,
} from "@/api/plans";
import { usePMCData } from "@/api/usePMC";
import { useMonthlyActivities } from "@/hooks/useActivities";
import { apiFetch } from "@/lib/api";
import { isRollingPlan } from "@/lib/rolling-plan";
import { queryKeys } from "@/lib/query-keys";
import { useCalendarWeekStartsOn } from "@/lib/calendar-week-start";
import { generateCalendarWeeks, startOfCalendarWeek } from "./utils";
import { calendarMonthDayLabel, calendarMonthYearLabel } from "./calendar-weekday-labels";
import { compareCalendarWorkoutStatus } from "./calendar-workout-session";
import {
  getCompetitionEvents,
  type CompetitionEvent,
} from "@/api/competition-events";
import {
  CALENDAR_ACTIVE_PLAN_META_KEY,
  CALENDAR_ACTIVE_PLAN_META_PATH,
} from "./calendar-query-keys";

export { CALENDAR_ACTIVE_PLAN_META_KEY };

const PLANS_META_STALE_TIME_MS = 5 * 60_000;
const PLANS_META_GC_TIME_MS = 15 * 60_000;

export async function getCalendarActivePlanMeta(): Promise<ActivePlanResponse> {
  const data = (await apiFetch(CALENDAR_ACTIVE_PLAN_META_PATH, {
    method: "GET",
  })) as { plan: TrainingPlanDetail | null } | undefined;

  if (!data?.plan) return null;

  return {
    plan: data.plan,
    currentWeekIndex: data.plan.currentWeekIndex,
    currentDayIndex: data.plan.currentDayIndex,
    status: data.plan.status,
    startDate: data.plan.startDate,
    endDate: data.plan.endDate,
  };
}

type CalendarWorkout = PlanWorkout & { scope: "inPlan" | "independent" };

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

function emptyWeekStats(): WeekStats {
  return {
    count: 0,
    distance: 0,
    duration: 0,
    tss: 0,
  };
}

function buildWeekStats(args: {
  activitiesByDate: Record<string, Activity[]>;
  start: Dayjs;
  tssByDate: Record<string, number>;
}): WeekStats {
  const { start, activitiesByDate, tssByDate } = args;
  const result = emptyWeekStats();

  for (let i = 0; i < 7; i += 1) {
    const key = start.add(i, "day").format("YYYY-MM-DD");
    const acts = activitiesByDate[key] || [];
    result.count += acts.length;
    result.tss += tssByDate[key] || 0;
    for (const activity of acts) {
      result.distance += activity.distance || 0;
      result.duration += activity.duration || 0;
    }
  }

  return result;
}

function buildRangeStats(args: {
  activitiesByDate: Record<string, Activity[]>;
  start: Dayjs;
  end: Dayjs;
  tssByDate: Record<string, number>;
}): WeekStats {
  const { start, end, activitiesByDate, tssByDate } = args;
  const result = emptyWeekStats();
  const totalDays = Math.max(
    end.startOf("day").diff(start.startOf("day"), "day"),
    0,
  );

  for (let i = 0; i <= totalDays; i += 1) {
    const key = start.add(i, "day").format("YYYY-MM-DD");
    const acts = activitiesByDate[key] || [];
    result.count += acts.length;
    result.tss += tssByDate[key] || 0;
    for (const activity of acts) {
      result.distance += activity.distance || 0;
      result.duration += activity.duration || 0;
    }
  }

  return result;
}

export function useCalendarSchedule(
  currentMonth: Dayjs,
  requestedRange?: { start: Dayjs; end: Dayjs } | null,
  meta?: { errorSurface: "inline" },
  enabled = true,
) {
  const locale = useLocale();
  const weekStartsOn = useCalendarWeekStartsOn();
  const weeks = React.useMemo(
    () => generateCalendarWeeks(currentMonth, locale, weekStartsOn),
    [currentMonth, locale, weekStartsOn],
  );

  const queryClient = useQueryClient();
  const visibleFetchStart = weeks[0]?.[0];
  const visibleFetchEnd = weeks[weeks.length - 1]?.[6];
  const fetchStartDate = requestedRange?.start
    ? visibleFetchStart && visibleFetchStart.isBefore(requestedRange.start, "day")
      ? visibleFetchStart
      : requestedRange.start
    : visibleFetchStart?.subtract(7, "day");
  const fetchEndDate = requestedRange?.end
    ? visibleFetchEnd && visibleFetchEnd.isAfter(requestedRange.end, "day")
      ? visibleFetchEnd
      : requestedRange.end
    : visibleFetchEnd?.add(7, "day");
  const fetchStart = fetchStartDate?.format("YYYY-MM-DD");
  const fetchEnd = fetchEndDate?.format("YYYY-MM-DD");

  const cachedFullActivePlan = queryClient.getQueryData<ActivePlanResponse>(
    queryKeys.plans.active(),
  );
  const activePlanMetaQuery = useQuery<ActivePlanResponse>({
    queryKey: CALENDAR_ACTIVE_PLAN_META_KEY,
    queryFn: getCalendarActivePlanMeta,
    enabled,
    staleTime: PLANS_META_STALE_TIME_MS,
    gcTime: PLANS_META_GC_TIME_MS,
    initialData:
      queryClient.getQueryData(CALENDAR_ACTIVE_PLAN_META_KEY) !== undefined
        ? undefined
        : cachedFullActivePlan,
    initialDataUpdatedAt:
      queryClient.getQueryData(CALENDAR_ACTIVE_PLAN_META_KEY) !== undefined
        ? undefined
        : queryClient.getQueryState(queryKeys.plans.active())?.dataUpdatedAt,
  });
  const active = activePlanMetaQuery.data;
  const activePlanId = active?.plan?.id ?? null;
  const scheduleQuery = useQuery({
    queryKey: queryKeys.plans.scheduled(fetchStart, fetchEnd),
    queryFn: () => getScheduledWorkouts(fetchStart!, fetchEnd!),
    enabled: enabled && Boolean(fetchStart && fetchEnd),
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    placeholderData: keepPreviousData,
    meta,
  });
  const scheduledWorkouts = scheduleQuery.data;
  const range = React.useMemo(() => {
    const startDate = active?.startDate
      ? dayjs(active.startDate).startOf("day")
      : null;
    if (!startDate) return null;
    const periodWeeks = active?.plan?.periodWeeks ?? null;
    const rolling = isRollingPlan(active?.plan);
    if (!rolling && periodWeeks) {
      return {
        startOfWeek: startDate.startOf("day"),
        end: startDate.add(periodWeeks * 7 - 1, "day").endOf("day"),
      };
    }
    if (rolling) {
      const candidates: string[] = [startDate.format("YYYY-MM-DD")];
      const generatedThrough = active?.plan?.generatedThrough ?? null;
      if (generatedThrough) candidates.push(generatedThrough.slice(0, 10));
      for (const workout of scheduledWorkouts?.inPlan ?? []) {
        if (workout.scheduledDate) {
          candidates.push(workout.scheduledDate.slice(0, 10));
        }
      }
      const maxDate = candidates.sort().at(-1)!;
      return {
        startOfWeek: startDate.startOf("day"),
        end: dayjs(maxDate).endOf("day"),
      };
    }
    return null;
  }, [active, scheduledWorkouts?.inPlan]);

  const { workoutsByDate, independentWorkoutsByDate } = React.useMemo(() => {
    const all: Record<string, CalendarWorkout[]> = {};
    const independent: Record<string, PlanWorkout[]> = {};

    const push = (
      dateKey: string | null | undefined,
      workout: PlanWorkout,
      scope: CalendarWorkout["scope"],
    ) => {
      if (!dateKey) return;
      const item: CalendarWorkout = { ...workout, scope };
      if (!all[dateKey]) all[dateKey] = [];
      all[dateKey].push(item);
      if (scope === "independent") {
        if (!independent[dateKey]) independent[dateKey] = [];
        independent[dateKey].push(workout);
      }
    };

    for (const workout of scheduledWorkouts?.inPlan ?? []) {
      push(workout.scheduledDate, workout, "inPlan");
    }
    for (const workout of scheduledWorkouts?.independent ?? []) {
      push(workout.scheduledDate, workout, "independent");
    }

    const compareWorkouts = (a: PlanWorkout, b: PlanWorkout) =>
      compareCalendarWorkoutStatus(a, b) ||
      (a.sessionIndex ?? 1) - (b.sessionIndex ?? 1);
    for (const [dateKey, items] of Object.entries(all)) {
      all[dateKey] = items.toSorted(compareWorkouts);
    }
    for (const [dateKey, items] of Object.entries(independent)) {
      independent[dateKey] = items.toSorted(compareWorkouts);
    }

    return {
      workoutsByDate: all,
      independentWorkoutsByDate: independent,
    };
  }, [scheduledWorkouts]);

  return {
    weeks,
    weekStartsOn,
    fetchStart,
    fetchEnd,
    scheduleQuery,
    active,
    activePlanId,
    range,
    workoutsByDate,
    independentWorkoutsByDate,
  };
}

export function useCalendarViewModel(
  currentMonth: Dayjs,
  requestedRange?: { start: Dayjs; end: Dayjs } | null,
  summaryMonth = currentMonth,
  selectBufferedDates = false,
  initialSelectedDate?: Dayjs,
  enabled = true,
) {
  const t = useTranslations("CalendarExperience");
  const locale = useLocale();
  const {
    weeks,
    weekStartsOn,
    fetchStart,
    fetchEnd,
    active,
    activePlanId,
    range,
    workoutsByDate,
    independentWorkoutsByDate,
  } = useCalendarSchedule(currentMonth, requestedRange, undefined, enabled);

  const [selectedDate, setSelectedDate] = React.useState<Dayjs>(
    () => initialSelectedDate ?? dayjs(),
  );

  React.useEffect(() => {
    const inVisibleRange =
      selectBufferedDates && requestedRange
        ? !selectedDate.isBefore(requestedRange.start, "day") &&
          !selectedDate.isAfter(requestedRange.end, "day")
        : weeks.some((week) =>
            week.some((date) => date.isSame(selectedDate, "day")),
          );
    if (inVisibleRange) return;

    const fallback = currentMonth.isSame(dayjs(), "month")
      ? dayjs()
      : currentMonth.startOf("month");
    setSelectedDate(fallback);
  }, [currentMonth, requestedRange, selectBufferedDates, selectedDate, weeks]);

  const { data: competitionEvents = [] } = useQuery({
    queryKey: queryKeys.competitionEvents.range(
      fetchStart,
      fetchEnd,
      "ALL_WITH_CANCELLED",
    ),
    queryFn: () =>
      getCompetitionEvents(fetchStart!, fetchEnd!, undefined, {
        includeCancelled: true,
      }),
    enabled: enabled && Boolean(fetchStart && fetchEnd),
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    placeholderData: keepPreviousData,
  });
  const competitionEventsByDate = React.useMemo(() => {
    const map: Record<string, CompetitionEvent[]> = {};
    for (const event of competitionEvents) {
      const start = dayjs(event.startDate);
      const end = event.endDate ? dayjs(event.endDate) : start;
      const durationDays = Math.min(Math.max(end.diff(start, "day"), 0), 31);
      for (let offset = 0; offset <= durationDays; offset += 1) {
        const key = start.add(offset, "day").format("YYYY-MM-DD");
        if (!map[key]) map[key] = [];
        map[key].push(event);
      }
    }
    return map;
  }, [competitionEvents]);

  const { data: pmcData = [] } = usePMCData(
    {
      startDate: fetchStart!,
      endDate: fetchEnd!,
    },
    { enabled: enabled && Boolean(fetchStart && fetchEnd) },
  );

  const { data: monthlyData } = useMonthlyActivities(fetchStart, fetchEnd, {
    orderBy: "startTime",
    orderDirection: "asc",
    enabled: enabled && Boolean(fetchStart && fetchEnd),
    keepPrevious: true,
  });

  const activitiesByDate: Record<string, Activity[]> = React.useMemo(() => {
    const map: Record<string, Activity[]> = {};
    const list = monthlyData?.activities || [];
    for (const act of list) {
      if (!act.startTime) continue;
      const key = dayjs(act.startTime).format("YYYY-MM-DD");
      if (!map[key]) map[key] = [];
      map[key].push(act);
    }
    return map;
  }, [monthlyData]);

  const tssByDate = React.useMemo(() => {
    const list = Array.isArray(pmcData)
      ? (pmcData as Array<{ date: string | Date; value: number }>)
      : [];
    const map: Record<string, number> = {};
    for (const point of list) {
      if (!point?.date) continue;
      map[dayjs(point.date).format("YYYY-MM-DD")] = point.value ?? 0;
    }
    return map;
  }, [pmcData]);

  const selectedDateKey = selectedDate.format("YYYY-MM-DD");
  const effectiveWorkoutsByDate = workoutsByDate;
  const effectiveRange = range;
  const hasPlanScope =
    Boolean(effectiveRange) &&
    Object.values(effectiveWorkoutsByDate).some((items) =>
      items.some((item) => item.scope === "inPlan"),
    );

  const selectedActivities = activitiesByDate[selectedDateKey] || [];
  const selectedPlanWorkouts = effectiveWorkoutsByDate[selectedDateKey] || [];
  const selectedCompetitionEvents =
    competitionEventsByDate[selectedDateKey] || [];
  const selectedTss = tssByDate[selectedDateKey] || 0;

  const selectedWeekStart = React.useMemo(
    () => startOfCalendarWeek(selectedDate, weekStartsOn),
    [selectedDate, weekStartsOn],
  );
  const selectedWeek = React.useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) =>
        selectedWeekStart.add(index, "day"),
      ),
    [selectedWeekStart],
  );
  const selectedWeekStats = React.useMemo(
    () =>
      buildWeekStats({
        start: selectedWeekStart,
        activitiesByDate,
        tssByDate,
      }),
    [activitiesByDate, selectedWeekStart, tssByDate],
  );

  const previousWeekStats = React.useMemo(
    () =>
      buildWeekStats({
        start: selectedWeekStart.subtract(7, "day"),
        activitiesByDate,
        tssByDate,
      }),
    [activitiesByDate, selectedWeekStart, tssByDate],
  );

  const planSummaryScope = React.useMemo<SummaryScope | null>(() => {
    if (!effectiveRange || !hasPlanScope) return null;

    const today = dayjs().endOf("day");
    const progressEnd = today.isBefore(effectiveRange.startOfWeek)
      ? effectiveRange.startOfWeek
      : today.isAfter(effectiveRange.end)
        ? effectiveRange.end
        : today;
    const progressDays = Math.max(
      progressEnd
        .startOf("day")
        .diff(effectiveRange.startOfWeek.startOf("day"), "day"),
      0,
    );
    const previousStart = effectiveRange.startOfWeek.subtract(
      progressDays + 1,
      "day",
    );
    const previousEnd = effectiveRange.startOfWeek.subtract(1, "day");

    return {
      key: "plan",
      title: t("planProgressTitle"),
      description: t("planProgressDescription", {
        start: calendarMonthDayLabel(effectiveRange.startOfWeek.format("YYYY-MM-DD"), locale),
        end: calendarMonthDayLabel(effectiveRange.end.format("YYYY-MM-DD"), locale),
      }),
      comparisonLabel: t("comparisonLabelPlan"),
      stats: buildRangeStats({
        start: effectiveRange.startOfWeek,
        end: progressEnd,
        activitiesByDate,
        tssByDate,
      }),
      comparisonStats: buildRangeStats({
        start: previousStart,
        end: previousEnd,
        activitiesByDate,
        tssByDate,
      }),
    };
  }, [activitiesByDate, effectiveRange, hasPlanScope, locale, t, tssByDate]);

  const monthSummaryScope = React.useMemo<SummaryScope>(() => {
    const monthStart = summaryMonth.startOf("month");
    const monthEnd = summaryMonth.endOf("month");
    const previousMonthStart = summaryMonth
      .subtract(1, "month")
      .startOf("month");
    const previousMonthEnd = summaryMonth.subtract(1, "month").endOf("month");

    return {
      key: "month",
      title: t("monthOverview"),
      description: t("monthOverviewDescription", {
        month: calendarMonthYearLabel(summaryMonth.format("YYYY-MM-DD"), locale),
      }),
      comparisonLabel: t("comparisonLabelMonth"),
      stats: buildRangeStats({
        start: monthStart,
        end: monthEnd,
        activitiesByDate,
        tssByDate,
      }),
      comparisonStats: buildRangeStats({
        start: previousMonthStart,
        end: previousMonthEnd,
        activitiesByDate,
        tssByDate,
      }),
    };
  }, [activitiesByDate, locale, summaryMonth, t, tssByDate]);

  return {
    currentMonth,
    weeks,
    range: effectiveRange,
    selectedDate,
    setSelectedDate,
    selectedDateKey,
    selectedWeek,
    selectedWeekStart,
    selectedWeekStats,
    previousWeekStats,
    summaryScopes: {
      defaultKey: (planSummaryScope ? "plan" : "month") as "plan" | "month",
      plan: planSummaryScope,
      month: monthSummaryScope,
    },
    selectedActivities,
    selectedPlanWorkouts,
    selectedCompetitionEvents,
    selectedIndependentWorkouts:
      independentWorkoutsByDate[selectedDateKey] || [],
    activePlanId,
    activePlan: active?.plan ?? null,
    selectedTss,
    activitiesByDate,
    workoutsByDate: effectiveWorkoutsByDate,
    competitionEventsByDate,
    tssByDate,
  };
}

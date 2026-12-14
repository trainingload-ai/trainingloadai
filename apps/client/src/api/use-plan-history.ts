"use client";

import { useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { getScheduledWorkouts, type TrainingPlanDetail } from "./plans";
import { isRollingPlan, naturalWeekStart } from "@/lib/rolling-plan";

export function usePlanHistory(
  plan: TrainingPlanDetail | null,
  todayKey: string,
) {
  const start = plan?.startDate?.slice(0, 10) ?? todayKey;
  const firstFrom = dayjs(naturalWeekStart(todayKey))
    .subtract(8, "week")
    .format("YYYY-MM-DD");
  const query = useInfiniteQuery({
    queryKey: ["scheduled-workouts", "plan-history", plan?.id, todayKey, start],
    initialPageParam: {
      from: firstFrom > start ? firstFrom : start,
      through: dayjs(todayKey).subtract(1, "day").format("YYYY-MM-DD"),
    },
    queryFn: async ({ pageParam }) => ({
      ...(await getScheduledWorkouts(pageParam.from, pageParam.through)),
      window: pageParam,
    }),
    getNextPageParam: (last) => {
      if (last.window.from <= start) return undefined;
      const from = dayjs(last.window.from)
        .subtract(4, "week")
        .format("YYYY-MM-DD");
      return {
        from: from > start ? from : start,
        through: dayjs(last.window.from)
          .subtract(1, "day")
          .format("YYYY-MM-DD"),
      };
    },
    enabled: Boolean(plan && isRollingPlan(plan) && start < todayKey),
  });
  const withHistory = useMemo(() => {
    if (!plan || !query.data) return plan;
    const workouts = new Map(
      query.data.pages
        .flatMap((page) => page.inPlan)
        .filter((workout) => workout.planId === plan.id)
        .map((workout) => [workout.id, workout]),
    );
    for (const workout of plan.workouts) workouts.set(workout.id, workout);
    return { ...plan, workouts: [...workouts.values()] };
  }, [plan, query.data]);
  return {
    plan: withHistory,
    loadEarlier: () => {
      if (query.isError) void query.refetch();
      else if (query.hasNextPage && !query.isFetching)
        void query.fetchNextPage();
    },
    hasEarlier: query.hasNextPage || query.isError,
    loadingEarlier: query.isFetching,
  };
}

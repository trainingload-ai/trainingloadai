"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import { fetchActivityReadiness } from "@/api/activity";
import type { PlanWorkout } from "@/api/plans";
import { useGetActivity } from "@/hooks/useActivities";
import { queryKeys } from "@/lib/query-keys";
import {
  invalidateActivityDerivedCaches,
  invalidateAfterPlanMutation,
} from "@/lib/query-invalidation";
import { Button } from "@/components/ui/button";
import { LogStrengthActivityDialog } from "@/components/activities/LogStrengthActivityDialog";
import { strengthLogCourse } from "@/components/activities/use-strength-log-course-association";
import { PlanWorkoutActivityLinkControl } from "@/components/plan/plan-workout-activity-link-control";
import { usePcViewport } from "@/hooks/use-mobile";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { MobileActivityDetailSheetContent } from "./MobileActivityDetailSheetContent";
import {
  isPrimaryWorkoutActivity,
  primaryWorkoutActivity,
} from "./calendar-workout-session";

export function useCalendarWorkoutActivity(
  workout: PlanWorkout,
  preview?: Activity,
) {
  const link = primaryWorkoutActivity(workout);
  const id = link?.activity?.hashId ?? (link ? String(link.activityId) : "");
  const queryClient = useQueryClient();
  const refreshed = useRef("");
  const matchingPreview =
    preview && isPrimaryWorkoutActivity(workout, preview) ? preview : undefined;
  const needsReadiness = Boolean(link?.activity?.hashId && !matchingPreview);
  const readiness = useQuery({
    queryKey: queryKeys.activity.readiness(id),
    queryFn: () => fetchActivityReadiness(id),
    enabled: needsReadiness,
    refetchInterval: (query) =>
      query.state.status === "error" ||
      query.state.data?.ready ||
      query.state.data?.failed
        ? false
        : 1000,
    refetchOnWindowFocus: false,
  });
  const query = useGetActivity(
    id && (!needsReadiness || readiness.data?.ready) ? id : "",
    { errorSurface: "inline" },
  );
  useEffect(() => {
    if (!needsReadiness || !readiness.data?.ready || refreshed.current === id)
      return;
    refreshed.current = id;
    void invalidateActivityDerivedCaches(queryClient);
  }, [id, needsReadiness, queryClient, readiness.data?.ready]);
  return {
    ...query,
    activity: link ? (query.data ?? matchingPreview) : undefined,
    link,
    activityId: id,
    processing:
      needsReadiness &&
      !readiness.data?.ready &&
      !readiness.data?.failed &&
      !readiness.isError,
    isError:
      query.isError ||
      (needsReadiness &&
        (readiness.isError || Boolean(readiness.data?.failed))),
    refetch: () =>
      needsReadiness && !readiness.data?.ready
        ? readiness.refetch()
        : query.refetch(),
  };
}

export function CalendarWorkoutActivity({
  workout,
  activityQuery,
  onNestedOpenChange,
  readOnly = false,
}: {
  workout: PlanWorkout;
  activityQuery: ReturnType<typeof useCalendarWorkoutActivity>;
  onNestedOpenChange?: (open: boolean) => void;
  readOnly?: boolean;
}) {
  const desktop = usePcViewport() === true;
  const t = useTranslations("CalendarWorkoutSession");
  const queryClient = useQueryClient();
  const [logging, setLogging] = useState(false);
  const [linking, setLinking] = useState(false);
  const nestedOpenRef = useRef(onNestedOpenChange);
  nestedOpenRef.current = onNestedOpenChange;
  useEffect(() => () => nestedOpenRef.current?.(false), []);

  const { activity, link } = activityQuery;
  const isStrength = workout.structure?.kind === "STRENGTH";
  const plannedSource = useMemo(() => strengthLogCourse(workout), [workout]);
  const setLogOpen = (next: boolean) => {
    setLogging(next);
    onNestedOpenChange?.(next);
  };

  const changeLinking = (next: boolean) => {
    setLinking(next);
    if (desktop) onNestedOpenChange?.(next);
  };
  const picker = (
    <PlanWorkoutActivityLinkControl
      workoutId={workout.id}
      sportType={isStrength ? "STRENGTH" : workout.sportType}
      scheduledDateKey={workout.scheduledDate?.slice(0, 10) ?? null}
      status={workout.status}
      revision={workout.revision}
      links={workout.links}
      presentation={desktop ? "panel" : "page"}
      onPageBack={() => changeLinking(false)}
      onPageClose={() => changeLinking(false)}
    />
  );
  if (linking && !desktop) return picker;
  const linkButton = (
    <Button
      variant="secondary"
      size="sm"
      disabled={activityQuery.processing}
      onClick={() => !desktop && changeLinking(true)}
    >
      {t(link ? "manageLink" : "linkExisting")}
    </Button>
  );
  const linkTrigger = desktop ? (
    <PopoverTrigger asChild>{linkButton}</PopoverTrigger>
  ) : (
    linkButton
  );
  return (
    <Popover open={desktop && linking} onOpenChange={changeLinking}>
      <PopoverAnchor asChild>
        <div className="space-y-3">
          {link ? (
            <>
              {activity ? (
                <div className="-mx-4">
                  <MobileActivityDetailSheetContent
                    previewActivity={activity}
                    embeddedInPopover
                  />
                </div>
              ) : (
                <>
                  <h3 className="text-sm font-semibold">
                    {link.activity?.title || t("activityFallback")}
                  </h3>
                  {activityQuery.processing || activityQuery.isLoading ? (
                    <p role="status" className="text-xs text-muted-foreground">
                      {t(activityQuery.processing ? "processing" : "loading")}
                    </p>
                  ) : null}
                  {activityQuery.isError ? (
                    <div role="alert" className="space-y-2 text-xs">
                      <p>{t("loadFailed")}</p>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void activityQuery.refetch()}
                      >
                        {t("retry")}
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
              {!readOnly ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {linkTrigger}
                </div>
              ) : null}
            </>
          ) : (
            <div className="space-y-4 py-3">
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">{t("noActivity")}</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t(isStrength ? "strengthEmptyHint" : "emptyHint")}
                </p>
              </div>
              {!readOnly ? (
                <div className="flex flex-col items-start gap-2">
                  {isStrength ? (
                    <Button size="sm" onClick={() => setLogOpen(true)}>
                      {t("logStrength")}
                    </Button>
                  ) : null}
                  {linkTrigger}
                </div>
              ) : null}
            </div>
          )}
          {logging ? (
            <LogStrengthActivityDialog
              open={logging}
              onOpenChange={setLogOpen}
              plannedWorkout={plannedSource}
              onLogged={() => {
                setLogOpen(false);
                void Promise.all([
                  invalidateAfterPlanMutation(queryClient, {
                    planId: workout.planId ?? undefined,
                  }),
                  invalidateActivityDerivedCaches(queryClient),
                ]);
              }}
            />
          ) : null}
        </div>
      </PopoverAnchor>
      {desktop ? (
        <PopoverContent
          data-calendar-activity-picker
          side="left"
          align="start"
          sideOffset={28}
          collisionPadding={16}
          aria-label={t("linkExisting")}
          className="flex max-h-[min(26rem,var(--radix-popover-content-available-height))] w-[320px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden p-0"
          onClick={(event) => event.stopPropagation()}
        >
          {picker}
        </PopoverContent>
      ) : null}
    </Popover>
  );
}

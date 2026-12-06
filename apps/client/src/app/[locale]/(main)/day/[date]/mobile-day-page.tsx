"use client";

import { SectionHeader } from "@/components/ui/section-header";

import { useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import dynamic from "next/dynamic";
import { Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/i18n/navigation";
import type { Activity, SportType } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import {
  getCompetitionEvents,
  type CompetitionEvent,
} from "@/api/competition-events";
import { useMonthlyActivities } from "@/hooks/useActivities";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { useMobileNavigation } from "@/components/mobile-app/components/MobileNavigationProvider";
import { MobileTopBarAction } from "@/components/mobile-app/components/MobileTopBar";
import { MobileSheet } from "@/components/mobile-app/components/MobileSheet";
import { CompetitionEventDetails } from "@/components/competition/competition-event-dialog";
import { LoadErrorState } from "@/components/ui/load-error-state";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { queryKeys } from "@/lib/query-keys";
import { useCalendarSchedule } from "../../calendar/components/useCalendarViewModel";
import { MobileCalendarDayContent } from "../../calendar/components/MobileCalendarSessionCards";
import { MobileActivityDetailSheetContent } from "../../calendar/components/MobileActivityDetailSheetContent";
import {
  CalendarEditingDialogs,
  useCalendarEditing,
} from "../../calendar/components/calendar-editing";
import { canMoveCalendarWorkout } from "../../calendar/components/calendar-move-model";

const ViewWorkoutDialog = dynamic(
  () =>
    import("@/components/plan/view-workout-dialog").then(
      (module) => module.ViewWorkoutDialog,
    ),
  { ssr: false },
);

export function MobileDayPage({ dateKey }: { dateKey: string }) {
  const locale = useLocale();
  const t = useTranslations("MobileCalendarTimeline");
  const calendar = useTranslations("CalendarExperience");
  const detail = useTranslations("ActivityDetail");
  const publicDemo = usePublicDemo();
  const search = useSearchParams();
  const router = useRouter();
  const openedWorkoutId = search.get("workout");
  const date = useMemo(() => {
    const parsed = dayjs(dateKey);
    return parsed.isValid() ? parsed : dayjs();
  }, [dateKey]);
  const key = date.format("YYYY-MM-DD");
  const range = useMemo(() => ({ start: date, end: date }), [date]);
  const { workoutsByDate, activePlanId, scheduleQuery } = useCalendarSchedule(
    date,
    range,
    { errorSurface: "inline" },
  );
  const activities = useMonthlyActivities(key, key);
  const events = useQuery({
    queryKey: queryKeys.competitionEvents.range(key, key),
    queryFn: () => getCompetitionEvents(key, key),
    meta: { errorSurface: "inline" },
  });
  const cancelledEvents = useQuery({
    queryKey: queryKeys.competitionEvents.range(key, key, "CANCELLED"),
    queryFn: () => getCompetitionEvents(key, key, "CANCELLED"),
    meta: { errorSurface: "inline" },
  });
  const workouts = workoutsByDate[key] ?? [];
  const competitionEvents = [
    ...(events.data ?? []),
    ...(cancelledEvents.data ?? []),
  ];
  const editing = useCalendarEditing();
  const [workoutId, setWorkoutId] = useState<string | null>(openedWorkoutId);
  useEffect(() => setWorkoutId(openedWorkoutId), [openedWorkoutId]);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [event, setEvent] = useState<CompetitionEvent | null>(null);
  const workout = workouts.find((item) => item.id === workoutId);
  const dateLabel = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date.toDate());
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long" }).format(
    date.toDate(),
  );
  useSetPageTitle(dateLabel);
  useMobileNavigation({
    title: (
      <span className="flex flex-col items-center">
        <span className="text-[11px] font-normal text-muted-foreground">
          {weekday}
        </span>
        <span className="text-lg font-semibold">{dateLabel}</span>
      </span>
    ),
    backHref: "/",
    trailing: (
      <MobileTopBarAction
        aria-label={calendar("createWorkoutButton")}
        disabled={publicDemo.active}
        onClick={() => editing.createOnDate("workout", date)}
      >
        <Plus aria-hidden="true" />
      </MobileTopBarAction>
    ),
  });
  const loading =
    scheduleQuery.isPending ||
    activities.isPending ||
    events.isPending ||
    cancelledEvents.isPending;
  const failed =
    scheduleQuery.isError ||
    activities.isError ||
    events.isError ||
    cancelledEvents.isError;
  const empty =
    !workouts.length &&
    !activities.data?.activities.length &&
    !competitionEvents.length;
  const openWorkout = (item: PlanWorkout) => setWorkoutId(item.id);

  return (
    <>
      <div className="min-w-0 pb-safe-or-4" aria-busy={loading}>
        {failed ? (
          <LoadErrorState
            compact
            onRetry={() => {
              void scheduleQuery.refetch();
              void activities.refetch();
              void events.refetch();
              void cancelledEvents.refetch();
            }}
          />
        ) : null}
        {loading && empty ? (
          <div role="status" className="space-y-3">
            <span className="sr-only">{detail("loading")}</span>
            <div className="h-24 animate-pulse rounded-surface bg-muted/50" />
            <div className="h-24 animate-pulse rounded-surface bg-muted/50" />
          </div>
        ) : null}
        {!loading && !failed && empty ? (
          <section className="rounded-surface bg-muted/40 p-6 text-center">
            <h2 className="text-sm font-medium">{t("noSchedule")}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{t("restHint")}</p>
          </section>
        ) : null}
        {competitionEvents.length ? (
          <section>
            <SectionHeader title={t("competition")} />
            <MobileCalendarDayContent
              activities={[]}
              workouts={[]}
              events={competitionEvents}
              variant="sheet"
              onActivityPress={setActivity}
              onEventPress={setEvent}
              onWorkoutPress={openWorkout}
            />
          </section>
        ) : null}
        {workouts.length ? (
          <section>
            <SectionHeader title={t("plannedWorkout")} />
            <MobileCalendarDayContent
              activities={[]}
              events={[]}
              workouts={workouts}
              variant="sheet"
              onActivityPress={setActivity}
              onEventPress={setEvent}
              onWorkoutPress={openWorkout}
            />
          </section>
        ) : null}
        {activities.data?.activities.length ? (
          <section>
            <SectionHeader title={t("activity")} />
            <MobileCalendarDayContent
              activities={activities.data.activities}
              events={[]}
              workouts={[]}
              variant="sheet"
              onActivityPress={setActivity}
              onEventPress={setEvent}
              onWorkoutPress={openWorkout}
            />
          </section>
        ) : null}
      </div>
      {workoutId ? (
        <ViewWorkoutDialog
          open
          mobile
          onOpenChange={(open) => {
            if (!open) {
              setWorkoutId(null);
              if (openedWorkoutId)
                router.replace(`/day/${key}`, { scroll: false });
            }
          }}
          planId={workout?.planId ?? search.get("planId") ?? undefined}
          workoutId={workoutId}
          weekIndex={Math.max(0, (workout?.weekIndex ?? 1) - 1)}
          dayIndex={Math.max(0, (workout?.dayIndex ?? 1) - 1)}
          notes={workout?.notes}
          text={workout?.text}
          sportType={workout?.sportType as SportType}
          workout={workout}
          onMoveWorkout={
            workout && canMoveCalendarWorkout(workout)
              ? (item) => editing.requestMove?.(item)
              : undefined
          }
        />
      ) : null}
      <MobileSheet
        open={Boolean(activity)}
        onOpenChange={(open) => {
          if (!open) setActivity(null);
        }}
        title={t("activityDetail")}
        fullScreen
        viewportScope="below-pc"
        contentClassName="p-0"
      >
        {activity ? (
          <MobileActivityDetailSheetContent previewActivity={activity} />
        ) : null}
      </MobileSheet>
      <MobileSheet
        open={Boolean(event)}
        onOpenChange={(open) => {
          if (!open) setEvent(null);
        }}
        title={t("competitionDetail")}
        fullScreen
        viewportScope="below-pc"
      >
        {event ? (
          <CompetitionEventDetails event={event} impactEnabled={false} />
        ) : null}
      </MobileSheet>
      <CalendarEditingDialogs editing={editing} planId={activePlanId} />
    </>
  );
}

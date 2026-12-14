"use client";

import type { CalendarProposalMark } from "./calendar-move-model";

import type { Dayjs } from "dayjs";
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import React from "react";
import type { Activity } from "@/api/activities";
import type { CompetitionEvent } from "@/api/competition-events";
import type { PlanWorkout } from "@/api/plans";
import { CompetitionEventDetails } from "@/components/competition/competition-event-dialog";
import { MobileSheet } from "@/components/mobile-app/components/MobileSheet";
import { MobileTopBarAction } from "@/components/mobile-app/components/MobileTopBar";
import {
  buildWorkoutListTitle,
  formatSportTypeLabel,
} from "@/components/plan/detail/plan-detail-utils";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import { MobileActivityDetailSheetContent } from "./MobileActivityDetailSheetContent";
import { MobileCalendarDayContent } from "./MobileCalendarSessionCards";
import { isPrimaryWorkoutActivity } from "./calendar-workout-session";
import { canMoveCalendarWorkout } from "./calendar-move-model";
import { CalendarWorkoutPreviewDetails } from "./CalendarWorkoutPreviewDetails";

export type MobileCalendarSheetPage =
  | { kind: "day" }
  | { kind: "activity"; activity: Activity }
  | { kind: "workout"; workout: PlanWorkout }
  | { kind: "competition"; event: CompetitionEvent };

const CalendarWorkoutInspector = dynamic(
  () =>
    import("./CalendarWorkoutInspector").then(
      (module) => module.CalendarWorkoutInspector,
    ),
  { ssr: false },
);

export function MobileCalendarDaySheet({
  activities,
  date,
  events,
  onOpenChange,
  onPageChange,
  onMoveWorkout,
  open,
  page,
  workouts,
  proposalMarks,
}: {
  activities: Activity[];
  date: Dayjs;
  events: CompetitionEvent[];
  onOpenChange: (open: boolean) => void;
  onPageChange: (page: MobileCalendarSheetPage) => void;
  onMoveWorkout?: (workout: PlanWorkout) => void;
  open: boolean;
  page: MobileCalendarSheetPage;
  workouts: PlanWorkout[];
  proposalMarks?: ReadonlyMap<string, CalendarProposalMark>;
}) {
  const locale = useLocale();
  const t = useTranslations("MobileCalendarTimeline");
  const detailT = useTranslations("V2PlanDetailPage");
  const isDetail = page.kind !== "day";
  const dayLabel = React.useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "long",
        weekday: "short",
      }).format(date.toDate()),
    [date, locale],
  );
  const dayTitle = React.useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(date.toDate()),
    [date, locale],
  );
  const weekdayLabel = React.useMemo(
    () =>
      new Intl.DateTimeFormat(locale, { weekday: "long" }).format(
        date.toDate(),
      ),
    [date, locale],
  );
  const workoutHeader =
    page.kind === "workout"
      ? {
          title: buildWorkoutListTitle(detailT, page.workout),
          subtitle: [
            formatSportTypeLabel(detailT, page.workout.sportType),
            formatWorkoutDuration(page.workout.summary.durationSeconds),
          ]
            .filter((value) => value && value !== "--")
            .join(" · "),
        }
      : null;
  const title =
    page.kind === "activity"
      ? t("activityDetail")
      : page.kind === "workout"
        ? workoutHeader?.title
        : page.kind === "competition"
          ? t("competitionDetail")
          : dayTitle;
  const description =
    page.kind === "day"
      ? weekdayLabel
      : page.kind === "workout"
        ? workoutHeader?.subtitle
        : dayLabel;

  return (
    <MobileSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      fullScreen
      viewportScope="below-pc"
      backgroundVariant="grouped"
      contentPadding={page.kind === "day" ? "default" : "none"}
      contentClassName={
        page.kind === "workout" ? "flex flex-col overflow-hidden" : undefined
      }
      leading={
        isDetail ? (
          <MobileTopBarAction
            data-vaul-no-drag
            onClick={() => onPageChange({ kind: "day" })}
            aria-label={t("backToDay")}
          >
            <HugeIcon icon={ArrowLeft01Icon} className="size-5" aria-hidden="true" />
          </MobileTopBarAction>
        ) : null
      }
    >
      {page.kind === "day" ? (
        <div className="space-y-2">
          <MobileCalendarDayContent
            activities={activities}
            events={events}
            workouts={workouts}
            proposalMarks={proposalMarks}
            variant="sheet"
            onActivityPress={(activity) =>
              onPageChange({ kind: "activity", activity })
            }
            onEventPress={(event) =>
              onPageChange({ kind: "competition", event })
            }
            onWorkoutPress={(workout) =>
              onPageChange({ kind: "workout", workout })
            }
          />
        </div>
      ) : page.kind === "activity" ? (
        <MobileActivityDetailSheetContent previewActivity={page.activity} />
      ) : page.kind === "workout" ? (
        proposalMarks?.has(page.workout.id) ? (
          <CalendarWorkoutPreviewDetails
            workout={page.workout}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <CalendarWorkoutInspector
            workout={page.workout}
            activity={activities.find((activity) =>
              isPrimaryWorkoutActivity(page.workout, activity),
            )}
            showHeader={false}
            onClose={() => onOpenChange(false)}
            onDeleted={() => onPageChange({ kind: "day" })}
            onMoveWorkout={
              canMoveCalendarWorkout(page.workout) && onMoveWorkout
                ? () => onMoveWorkout(page.workout)
                : undefined
            }
          />
        )
      ) : (
        <div className="px-4 pb-safe-or-8 pt-4">
          <CompetitionEventDetails event={page.event} impactEnabled={false} />
        </div>
      )}
    </MobileSheet>
  );
}

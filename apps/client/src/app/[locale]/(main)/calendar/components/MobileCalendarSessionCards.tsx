"use client";

import { calendarChangeLabel } from "./calendar-change-label";
import { calendarProposalStyle } from "./calendar-proposal-appearance";
import type { CalendarProposalMark } from "./calendar-move-model";

import React from "react";
import {
  Activity01Icon,
  ArrowRight01Icon,
  Bicycle01Icon,
  Dumbbell01Icon,
  HelpCircleIcon,
  MountainIcon,
  Orbit01Icon,
  RunningShoesIcon,
  ShipWheelIcon,
  StretchHorizontalIcon,
  SwimmingIcon,
  WorkoutStretchingIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import type { CompetitionEvent } from "@/api/competition-events";
import type { PlanWorkout } from "@/api/plans";
import { MapThumbnail } from "@/components/activities/map-thumbnail";
import { MobilePlanWorkoutRow } from "@/components/plan/mobile-plan-workout-row";
import { cn } from "@/lib/utils";
import {
  getActivitySportVisual,
  type ActivitySportVisual,
} from "@shared/activity-visual";
import {
  getLocalizedActivityTitle,
} from "@/lib/activity-title";
import { disambiguateDuplicateActivityTitles } from "@shared/activity-title";
import { isGenericActivityClassification } from "@/lib/activity-presentation";

import {
  calendarActivityClassName,
  calendarCompetitionClassName,
  calendarWorkoutClassName,
} from "./calendar-colors";

import {
  groupCalendarDaySessions,
  primaryWorkoutActivity,
} from "./calendar-workout-session";
import { CalendarWorkoutComparison } from "./CalendarWorkoutComparison";
import {
  getThirdPartyProviderDisplayName,
  isThirdPartyProviderLogo,
  ThirdPartyProviderLogo,
} from "@/components/icons/third-party-provider-logo";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

function CalendarActivityProviderIcon({ provider }: { provider: string }) {
  const label = getThirdPartyProviderDisplayName(provider) ?? provider;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label={label}
          title={label}
          className="inline-flex shrink-0 items-center justify-center rounded-xs"
        >
          <ThirdPartyProviderLogo provider={provider} size="sm" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        <span translate="no">{label}</span>
      </TooltipContent>
    </Tooltip>
  );
}

type Translate = (key: string) => string;

function sportLabel(t: Translate, sportType?: string | null) {
  if (sportType === "RUN") return t("CalendarExperience.sportLabels.run");
  if (sportType === "CYCLING")
    return t("CalendarExperience.sportLabels.cycling");
  if (sportType === "SWIM") return t("CalendarExperience.sportLabels.swim");
  return t("CalendarExperience.sportLabels.other");
}

function formatCompactDuration(seconds?: number | null) {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0)
    return null;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

function activityDetail(activity: Activity, t: Translate) {
  const distance =
    !isGenericActivityClassification(activity) &&
    typeof activity.distance === "number" &&
    activity.distance > 0
      ? `${(activity.distance / 1000).toFixed(1)} km`
      : null;
  return [
    sportLabel(t, activity.sportType),
    distance,
    formatCompactDuration(activity.duration),
  ]
    .filter(Boolean)
    .join(" - ");
}

function SportIcon({ visual }: { visual: ActivitySportVisual }) {
  const className = "size-5";
  return (
    <span aria-hidden="true">
      {visual === "cycling" ? <HugeIcon icon={Bicycle01Icon} className={className} /> : null}
      {visual === "swim" ? <HugeIcon icon={SwimmingIcon} className={className} /> : null}
      {visual === "walking" || visual === "run" ? (
        <HugeIcon icon={RunningShoesIcon} className={className} />
      ) : null}
      {visual === "hiking" ? <HugeIcon icon={MountainIcon} className={className} /> : null}
      {visual === "strength" ? <HugeIcon icon={Dumbbell01Icon} className={className} /> : null}
      {visual === "stretching" ? (
        <HugeIcon icon={StretchHorizontalIcon} className={className} />
      ) : null}
      {visual === "hiit" || visual === "other" ? (
        <HugeIcon icon={Activity01Icon} className={className} />
      ) : null}
      {visual === "yoga" ? <HugeIcon icon={WorkoutStretchingIcon} className={className} /> : null}
      {visual === "rowing" ? <HugeIcon icon={ShipWheelIcon} className={className} /> : null}
      {visual === "elliptical" ? <HugeIcon icon={Orbit01Icon} className={className} /> : null}
      {visual === "unknown" ? <HugeIcon icon={HelpCircleIcon} className={className} /> : null}
    </span>
  );
}

function ActivityThumbnail({ activity }: { activity: Activity }) {
  const definition = activity.subSportType ?? activity.sportDefinitionCode;
  const visual = getActivitySportVisual(activity.sportType, definition);
  return (
    <MapThumbnail
      lightUrl={
        isGenericActivityClassification(activity)
          ? null
          : activity.mapThumbnailUrl
      }
      darkUrl={
        isGenericActivityClassification(activity)
          ? null
          : activity.mapThumbnailDarkUrl
      }
      sizes="64px"
      className="h-14 w-16 rounded-lg"
      fallback={
        <span
          className={cn(
            "relative flex h-full w-full items-center justify-center overflow-hidden bg-surface",
            "text-palette-indigo-700 dark:text-palette-indigo-200",
          )}
        >
          <span className="absolute -right-5 -top-5 size-16 rounded-full bg-muted/60" />
          <span className="absolute -bottom-7 -left-7 size-16 rounded-full bg-muted/40" />
          <span className="relative flex size-10 items-center justify-center rounded-full bg-card shadow-card">
            <SportIcon visual={visual} />
          </span>
        </span>
      }
    />
  );
}

const CompetitionCard = React.memo(function CompetitionCard({
  event,
  onPress,
  t,
}: {
  event: CompetitionEvent;
  onPress: (event: CompetitionEvent) => void;
  t: Translate;
}) {
  const meta = [
    t(`CompetitionEvents.importance.${event.importance}.label`),
    sportLabel(t, event.sportType),
    typeof event.distanceMeters === "number" && event.distanceMeters > 0
      ? `${(event.distanceMeters / 1000).toFixed(1)} km`
      : null,
    formatCompactDuration(event.targetTimeSeconds),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <button
      type="button"
      aria-label={event.title}
      onClick={() => onPress(event)}
      className={cn(
        "tap-feedback w-full rounded-surface px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        calendarCompetitionClassName,
      )}
    >
      <span
        className={cn(
          "block text-sm font-semibold",
          event.status === "CANCELLED" && "line-through opacity-60",
        )}
      >
        ⚑ {event.title}
      </span>
      <span className="mt-1 block text-xs opacity-80">{meta}</span>
    </button>
  );
});

const SelectedActivityCard = React.memo(function SelectedActivityCard({
  activity,
  displayTitle,
  disambiguationTime,
  onPress,
  t,
}: {
  activity: Activity;
  displayTitle: string;
  disambiguationTime: string | null;
  onPress: (activity: Activity) => void;
  t: Translate;
}) {
  const ariaLabel = disambiguationTime
    ? `${disambiguationTime} ${displayTitle}`
    : displayTitle;
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={() => onPress(activity)}
      className={cn(
        "tap-feedback w-full rounded-surface p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        calendarActivityClassName,
      )}
    >
      <div className="flex items-center gap-3">
        <ActivityThumbnail activity={activity} />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            {disambiguationTime ? (
              <span
                data-calendar-activity-disambiguation-time=""
                className="shrink-0 text-xs tabular-nums text-muted-foreground"
              >
                {disambiguationTime}
              </span>
            ) : null}
            <span className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">
              {displayTitle}
            </span>
            <HugeIcon icon={ArrowRight01Icon}
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </div>
          <span className="block line-clamp-2 text-sm leading-5 text-muted-foreground">
            {activityDetail(activity, t)}
          </span>
          {isThirdPartyProviderLogo(activity.thirdPartyProvider) ? (
            <span className="flex min-w-0 items-center">
              <CalendarActivityProviderIcon
                provider={activity.thirdPartyProvider!}
              />
            </span>
          ) : null}
        </div>
      </div>
    </button>
  );
});

const SheetActivityCard = React.memo(function SheetActivityCard({
  activity,
  displayTitle,
  disambiguationTime,
  onPress,
  t,
}: {
  activity: Activity;
  displayTitle: string;
  disambiguationTime: string | null;
  onPress: (activity: Activity) => void;
  t: Translate;
}) {
  const ariaLabel = disambiguationTime
    ? `${disambiguationTime} ${displayTitle}`
    : displayTitle;
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={() => onPress(activity)}
      className={cn(
        "tap-feedback w-full rounded-surface p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        calendarActivityClassName,
      )}
    >
      <span className="block text-caption font-medium tabular-nums text-muted-foreground">
        {disambiguationTime
          ? `${t("MobileCalendarTimeline.completed")} · ${disambiguationTime}`
          : t("MobileCalendarTimeline.completed")}
      </span>
      <span className="mt-1 block line-clamp-2 text-sm font-semibold text-foreground">
        {displayTitle}
      </span>
      <span className="mt-1 block truncate text-xs text-muted-foreground">
        {activityDetail(activity, t)}
      </span>
      {isThirdPartyProviderLogo(activity.thirdPartyProvider) ? (
        <span className="mt-1 flex min-w-0 items-center">
          <CalendarActivityProviderIcon
            provider={activity.thirdPartyProvider!}
          />
        </span>
      ) : null}
    </button>
  );
});

export const MobileCalendarDayContent = React.memo(
  function MobileCalendarDayContent({
    activities,
    events,
    onActivityPress,
    onEventPress,
    onWorkoutPress,
    variant = "selected",
    workoutContent,
    workouts,
    proposalMarks,
  }: {
    activities: Activity[];
    events: CompetitionEvent[];
    onActivityPress: (activity: Activity) => void;
    onEventPress: (event: CompetitionEvent) => void;
    onWorkoutPress: (workout: PlanWorkout) => void;
    variant?: "selected" | "sheet";
    workoutContent?: React.ReactNode;
    workouts: PlanWorkout[];
    proposalMarks?: ReadonlyMap<string, CalendarProposalMark>;
  }) {
    const t = useTranslations();
    const tMove = useTranslations("CalendarMove");
    const tActivityTitle = useTranslations("ActivityTitle");
    const { sessions, standaloneActivities } = groupCalendarDaySessions(
      workouts,
      activities,
    );
    const standaloneEntries = disambiguateDuplicateActivityTitles(
      standaloneActivities.map((activity) => ({
        activity,
        displayTitle: getLocalizedActivityTitle(
          activity,
          tActivityTitle,
          sportLabel(t, activity.sportType),
        ),
        startTime: activity.startTime,
        timezone: activity.timezone,
      })),
    );
    const hasContent =
      activities.length > 0 || workouts.length > 0 || events.length > 0;
    const ActivityCard =
      variant === "sheet" ? SheetActivityCard : SelectedActivityCard;

    if (!hasContent) {
      return (
        <p className="text-sm text-zinc-400 dark:text-zinc-500">
          {t(
            variant === "sheet"
              ? "MobileCalendarTimeline.restHint"
              : "MobileCalendarTimeline.selectDateHint",
          )}
        </p>
      );
    }

    return (
      <div className="space-y-2">
        {events.map((event) => (
          <CompetitionCard
            key={event.id}
            event={event}
            onPress={onEventPress}
            t={t}
          />
        ))}
        {workoutContent ??
          sessions.map(({ workout, activity }) => (
            <MobilePlanWorkoutRow
              key={workout.id}
              workout={workout}
              className={cn(calendarWorkoutClassName(workout))}
              style={
                proposalMarks?.has(workout.id)
                  ? calendarProposalStyle(
                      proposalMarks.get(workout.id)!,
                      "card",
                    )
                  : undefined
              }
              emptyTitle={t("MobileCalendarTimeline.plannedWorkout")}
              emptyDetail={t("MobileCalendarTimeline.restHint")}
              onClick={onWorkoutPress}
              showDateBlock={false}
              statusLabelOverride={
                proposalMarks?.has(workout.id)
                  ? calendarChangeLabel(proposalMarks!.get(workout.id)!, tMove)
                  : undefined
              }
              showMetrics={!primaryWorkoutActivity(workout)}
              footerLeading={
                primaryWorkoutActivity(workout) ? (
                  <CalendarWorkoutComparison
                    workout={workout}
                    activity={activity}
                    compact
                  />
                ) : undefined
              }
            />
          ))}
        {standaloneEntries.map(({ activity, displayTitle, disambiguationTime }) => (
          <ActivityCard
            key={`${activity.id}-${activity.hashId ?? ""}`}
            activity={activity}
            displayTitle={displayTitle}
            disambiguationTime={disambiguationTime}
            onPress={onActivityPress}
            t={t}
          />
        ))}
      </div>
    );
  },
);

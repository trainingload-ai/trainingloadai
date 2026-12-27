"use client";

import { cn } from "@/lib/utils";

import React, { Suspense } from "react";
import dynamic from "next/dynamic";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loading03Icon, StarIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import type { Activity } from "@/api/activities";
import { getSportDisplayName, useSportCatalog } from "@/api/sports";
import { updateActivitySessionRpe } from "@/api/activity";
import { Button } from "@/components/ui/button";
import { formatValue, getUnit } from "@/hooks/useFormatterBySettings";
import { useGetActivity } from "@/hooks/useActivities";
import { ActivityDetailIdContext } from "@/hooks/useActivityId";
import { useUserProfile } from "@/hooks/useUserProfile";
import { formatSwimPace } from "@/lib/swim-metrics";
import {
  getActivityDetailPolicy,
  type ActivityDetailSection,
} from "@/lib/activity-detail-policy";
import { GenericActivityDataNotice } from "@/components/activities/generic-activity-data-notice";
import { getOtherActivitySummaryCapabilities } from "@/lib/activity-presentation";
import { invalidateActivityDerivedCaches } from "@/lib/query-invalidation";
import { queryKeys } from "@/lib/query-keys";
import { useStore } from "@/lib/store";
import { resolveActivityDisplayTimezone } from "@/lib/user-timezone";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { resolveLinkedActivityTitleDisplay } from "@shared/activity-title";
import { ActivityTitleInlineEditor, useTitleEditTrigger } from "@/components/activities/ActivityTitleInlineEditor";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { MobileActivitySkeleton } from "./MobileActivitySkeleton";
import { MobileActivityMapHero } from "./MobileActivityMapHero";
import { getActivityDetailState } from "@shared/activity-detail";
import { getThirdPartyProviderName } from "@deployment/provider-presentation";
import { isThirdPartyProviderLogo } from "@/components/icons/third-party-provider-logo";
import { normalizeSessionRpe } from "../../activities/[activityId]/components/ActivitySessionRpeControl";

const ActivityDetailAnalysis = dynamic(
  () =>
    import("../../activities/[activityId]/components/common-activity").then(
      (module) => module.ActivityDetailContent,
    ),
  {
    loading: () => <MobileActivitySkeleton />,
  },
);
const RPE_STARS = [2, 4, 6, 8, 10] as const;

type RpeStarState = "full" | "half" | "empty";

function resolveRpeStarState(
  rpe: number | null,
  starValue: number,
): RpeStarState {
  if (rpe === null) return "empty";
  if (rpe >= starValue) return "full";
  if (rpe >= starValue - 1) return "half";
  return "empty";
}
function StatCell({
  label,
  unit,
  value,
  compact = false,
}: {
  label: string;
  unit?: string;
  value: string;
  index: number;
  total: number;
  compact?: boolean;
}) {
  const resolvedUnit = value === "—" ? undefined : unit;
  const separateUnit = Boolean(resolvedUnit && resolvedUnit.length >= 4);
  return (
    <div className="flex min-h-[72px] min-w-0 flex-col justify-center rounded-control bg-surface p-3">
      <div className="w-full truncate text-caption font-medium text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 flex min-w-0 items-baseline gap-1">
        <span
          className={cn(
            "whitespace-nowrap font-semibold tabular-nums text-foreground",
            compact ? "text-subheading" : "text-lg leading-tight",
          )}
        >
          {value}
        </span>
        {resolvedUnit && !separateUnit ? (
          <span className="shrink-0 text-caption font-medium text-muted-foreground">
            {resolvedUnit}
          </span>
        ) : null}
      </div>
      {separateUnit ? (
        <span className="mt-1 text-caption leading-none text-muted-foreground">
          {resolvedUnit}
        </span>
      ) : null}
    </div>
  );
}

function valueOrDash(
  value: number | null | undefined,
  metric: string,
  unitSystem: "metric" | "imperial",
) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return formatValue(value, metric, unitSystem);
}

export function MobileActivityRpeSection({ activity }: { activity: Activity }) {
  const t = useTranslations("ActivityDetail.sessionRpe");
  const queryClient = useQueryClient();
  const activityId = activity.hashId ?? "";
  const currentRpe = normalizeSessionRpe(activity.sessionRpe);
  const [hoveredRpe, setHoveredRpe] = React.useState<number | null>(null);
  const displayRpe = hoveredRpe ?? currentRpe;
  const selectedStarIndex =
    currentRpe === null ? -1 : Math.ceil(currentRpe / 2) - 1;
  const mutation = useMutation({
    mutationFn: (sessionRpe: number | null) =>
      updateActivitySessionRpe(activityId, sessionRpe),
    onSuccess: (result) => {
      toast.success(result?.sessionRpe == null ? t("cleared") : t("saved"));
      queryClient.setQueryData<Activity | undefined>(
        queryKeys.activity.detail(activityId),
        (prev) =>
          prev
            ? {
                ...prev,
                sessionRpe: result?.sessionRpe ?? null,
                processingStatus: "ANALYZING",
              }
            : prev,
      );
      void Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.activity.detail(activityId),
        }),
        invalidateActivityDerivedCaches(queryClient),
      ]);
    },
    onError: (error: Error) => {
      toast.error(error.message?.trim() || t("failed"));
    },
  });

  if (!activityId) return null;

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-xs font-medium text-muted-foreground">
          {t("label")}
        </span>
        <div className="flex items-center gap-2">
          {mutation.isPending ? (
            <HugeIcon
              icon={Loading03Icon}
              className="size-3.5 shrink-0 animate-spin text-muted-foreground"
              aria-hidden="true"
            />
          ) : null}
          {displayRpe !== null ? (
            <span className="text-xs font-semibold tabular-nums text-foreground">
              {displayRpe}/10
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              {t("notSet")}
            </span>
          )}
          {currentRpe !== null ? (
            <button
              type="button"
              disabled={mutation.isPending}
              onClick={() => {
                setHoveredRpe(null);
                mutation.mutate(null);
              }}
              className="min-h-11 min-w-11 rounded-control px-3 text-mobile-control font-medium text-muted-foreground transition-colors hover:text-foreground active:bg-muted disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("clear")}
            </button>
          ) : null}
        </div>
      </div>

      <div
        role="radiogroup"
        aria-label={t("label")}
        onPointerLeave={() => setHoveredRpe(null)}
        className="grid grid-cols-5 gap-1 rounded-control bg-surface p-2"
      >
        {RPE_STARS.map((value, index) => {
          const starState = resolveRpeStarState(displayRpe, value);
          const checked = selectedStarIndex === index;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={checked}
              data-rpe-star-value={value}
              data-rpe-star-state={starState}
              disabled={mutation.isPending}
              onPointerEnter={(event) => {
                if (event.pointerType === "touch" || mutation.isPending) return;
                setHoveredRpe(value);
              }}
              onBlur={() => setHoveredRpe(null)}
              onClick={() => {
                setHoveredRpe(null);
                if (currentRpe === value) return;
                mutation.mutate(value);
              }}
              aria-label={`${t("label")} ${value}/10`}
              className="grid min-h-11 place-items-center rounded-md transition-colors hover:bg-muted/70 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="relative inline-flex size-6 items-center justify-center">
                {starState === "full" ? (
                  <HugeIcon
                    icon={StarIcon}
                    fill="currentColor"
                    className="size-6 text-amber-500 dark:text-amber-400"
                    aria-hidden="true"
                  />
                ) : starState === "half" ? (
                  <>
                    <HugeIcon
                      icon={StarIcon}
                      fill="none"
                      className="size-6 text-muted-foreground/35 dark:text-muted-foreground/45"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute inset-y-0 start-0 w-1/2 overflow-hidden"
                      aria-hidden="true"
                    >
                      <HugeIcon
                        icon={StarIcon}
                        fill="currentColor"
                        className="size-6 text-amber-500 dark:text-amber-400"
                        aria-hidden="true"
                      />
                    </span>
                  </>
                ) : (
                  <HugeIcon
                    icon={StarIcon}
                    fill="none"
                    className="size-6 text-muted-foreground/35 dark:text-muted-foreground/45"
                    aria-hidden="true"
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function MobileActivityDetailSheetContent({
  previewActivity,
  showAnalysis = true,
  embeddedInPopover = false,
  allowTitleEdit = false,
  initialSection,
}: {
  previewActivity: Activity;
  showAnalysis?: boolean;
  embeddedInPopover?: boolean;
  allowTitleEdit?: boolean;
  initialSection?: ActivityDetailSection;
}) {
  const locale = useLocale();
  const t = useTranslations();
  const tCalendar = useTranslations("CalendarExperience");
  const tDetail = useTranslations("ActivityDetail");
  const tActivityTitle = useTranslations("ActivityTitle");
  const tRename = useTranslations("ActivityTitle.rename");
  const tOverview = useTranslations("Overview.stats");
  const tSports = useTranslations("SportCatalog");
  const publicDemo = usePublicDemo();
  const { systemUnit } = useStore();
  const { data: sportCatalog = [] } = useSportCatalog();
  const activityId = previewActivity.hashId ?? String(previewActivity.id ?? "");
  const detailQuery = useGetActivity(activityId);
  const activity = detailQuery.data ?? previewActivity;
  const { data: profile } = useUserProfile();
  const [isRenamingTitle, setIsRenamingTitle] = React.useState(false);
  const editTitleButtonRef = useTitleEditTrigger(isRenamingTitle);
  React.useEffect(() => {
    setIsRenamingTitle(false);
  }, [activityId]);
  const localizedActivityTitle = getLocalizedActivityTitle(
    activity,
    tActivityTitle,
    tDetail("untitledActivity"),
  );
  const titleDisplay = resolveLinkedActivityTitleDisplay({
    localizedActivityTitle,
    activityName: activity.activityName,
    titleSource: activity.titleSource,
    linkedWorkoutName: activity.linkedPlanWorkout?.name,
  });
  const title = titleDisplay.primaryTitle;
  const canEditTitle =
    allowTitleEdit && !publicDemo.loading && !publicDemo.active && Boolean(activity.hashId);
  const startLabel = activity.startTime
    ? new Intl.DateTimeFormat(locale, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: resolveActivityDisplayTimezone(activity, profile),
      }).format(new Date(activity.startTime))
    : null;
  const sportType = String(activity.sportType ?? "").toUpperCase();
  const detailPolicy = getActivityDetailPolicy(activity);
  const isOther = detailPolicy.group === "OTHER";
  const otherCapabilities = getOtherActivitySummaryCapabilities(
    sportCatalog,
    activity,
  );
  const otherStats = [
    {
      label: t("activities.duration"),
      value: valueOrDash(
        activity.movingTime ?? activity.elapsedTime ?? activity.duration,
        "duration",
        systemUnit,
      ),
    },
    {
      label: tOverview("avgHeartRate"),
      value: valueOrDash(activity.avgHeartRate, "heartRate", systemUnit),
      unit: getUnit("heartRate", systemUnit),
    },
    {
      label: t("HeartRatePage.tooltip.maxHeartRate"),
      value: valueOrDash(activity.maxHeartRate, "heartRate", systemUnit),
      unit: getUnit("heartRate", systemUnit),
    },
    {
      label: t("HeartRatePage.tooltip.minHeartRate"),
      value: valueOrDash(activity.minHeartRate, "heartRate", systemUnit),
      unit: getUnit("heartRate", systemUnit),
    },
    {
      label: t("dashboard.calories"),
      value: valueOrDash(activity.calories, "count", systemUnit),
      unit: "kcal",
    },
    {
      label: tCalendar("loadLabel"),
      value: valueOrDash(activity.load, "count", systemUnit),
    },
  ];
  const primaryStats =
    sportType === "CYCLING"
      ? [
          {
            label: t("activities.distance"),
            value: valueOrDash(activity.distance, "distance", systemUnit),
            unit: getUnit("distance", systemUnit),
          },
          {
            label: t("activities.duration"),
            value: valueOrDash(
              activity.movingTime ?? activity.elapsedTime ?? activity.duration,
              "duration",
              systemUnit,
            ),
          },
          {
            label: t("activityDetails.avgSpeed"),
            value: valueOrDash(activity.averageSpeed, "speed", systemUnit),
            unit: getUnit("speed", systemUnit),
          },
        ]
      : [
            {
              label: t("activities.distance"),
              value: valueOrDash(activity.distance, "distance", systemUnit),
              unit: getUnit("distance", systemUnit),
            },
            {
              label: t("activities.duration"),
              value: valueOrDash(
                activity.movingTime ??
                  activity.elapsedTime ??
                  activity.duration,
                "duration",
                systemUnit,
              ),
            },
            {
              label: tOverview("avgPace"),
              value: valueOrDash(activity.averageSpeed, "pace", systemUnit),
              unit: getUnit("pace", systemUnit),
            },
          ];
  if (sportType === "SWIM") {
    primaryStats[0] = {
      label: t("activities.distance"),
      value: valueOrDash(activity.distance, "count", systemUnit),
      unit: "m",
    };
    primaryStats[2] = {
      label: tOverview("avgPace"),
      value: formatSwimPace(activity.averageSpeed) ?? "—",
      unit: "min/100m",
    };
  }
  const stats = isOther
    ? [
        otherStats[0],
        ...(otherCapabilities.showDistance
          ? [
              {
                label: t("activities.distance"),
                value: valueOrDash(activity.distance, "distance", systemUnit),
                unit: getUnit("distance", systemUnit),
              },
            ]
          : []),
        ...(otherCapabilities.showSpeed
          ? [
              {
                label: t("activityDetails.avgSpeed"),
                value: valueOrDash(activity.averageSpeed, "speed", systemUnit),
                unit: getUnit("speed", systemUnit),
              },
            ]
          : []),
        ...otherStats.slice(1),
      ]
    : [
        ...primaryStats,
        {
          label: tOverview("avgHeartRate"),
          value: valueOrDash(activity.avgHeartRate, "heartRate", systemUnit),
          unit: getUnit("heartRate", systemUnit),
        },
        {
          label: t("HeartRatePage.tooltip.maxHeartRate"),
          value: valueOrDash(activity.maxHeartRate, "heartRate", systemUnit),
          unit: getUnit("heartRate", systemUnit),
        },
        {
          label: tCalendar("loadLabel"),
          value: valueOrDash(activity.load, "count", systemUnit),
        },
      ];
  if (sportType === "RUN" || sportType === "CYCLING") {
    stats.splice(3, 3,
      { label: tCalendar("loadLabel"), value: valueOrDash(activity.load, "count", systemUnit) },
      { label: tOverview("avgHeartRate"), value: valueOrDash(activity.avgHeartRate, "heartRate", systemUnit), unit: "bpm" },
      sportType === "RUN"
        ? { label: t("ActivityLaps.columns.avgRunCadence"), value: valueOrDash(activity.averageCadence, "count", systemUnit), unit: "spm" }
        : { label: tOverview("avgPower"), value: valueOrDash(activity.avgPower ?? activity.averageWatts, "power", systemUnit), unit: "W" },
    );
  }
  const sportLabel = getSportDisplayName(sportCatalog, activity, tSports);
  const provider = activity.thirdPartyProvider?.trim();
  const normalizedProvider =
    provider?.toLowerCase().replace(/[\s.-]+/g, "_") ?? null;
  const isNativeRecording =
    activity.recordingSource === "mobile_app" ||
    activity.recordingSource === "watch_app";
  const hasFileSource =
    Array.isArray(activity.activitySources) &&
    activity.activitySources.some(
      (item) => String(item?.sourceKind ?? "").toUpperCase() === "FILE",
    );
  const formattedProvider =
    !normalizedProvider ||
    normalizedProvider === "upload" ||
    normalizedProvider === "manual"
      ? null
      : (getThirdPartyProviderName(normalizedProvider) ?? provider);
  const fallbackSource = isNativeRecording
    ? activity.deviceName || "Trainingload.ai"
    : normalizedProvider === "upload" || hasFileSource
      ? activity.deviceName || tDetail("sourceUpload")
      : activity.deviceName || tDetail("sourceManual");
  const source = !formattedProvider
    ? fallbackSource
    : [formattedProvider, activity.deviceName].filter(Boolean).join(" · ");
  const heroMetadata = {
    date: startLabel ?? "—",
    source: `${tDetail("source")} · ${source}`,
    sourceProvider:
      provider && isThirdPartyProviderLogo(provider) ? provider : undefined,
  };
  const distanceLabel = typeof activity.distance === "number" && activity.distance > 0
    ? `${valueOrDash(activity.distance, "distance", systemUnit)} ${getUnit("distance", systemUnit)}`
    : undefined;

  return (
    <ActivityDetailIdContext.Provider value={activityId}>
    <div
      className={cn(
        "min-h-full",
        embeddedInPopover ? "bg-transparent pb-3" : "bg-muted/20 pb-safe-or-8",
      )}
    >
      <MobileActivityMapHero
        activity={activity}
        activityId={activityId}
        metadata={heroMetadata}
        sportLabel={sportLabel}
        distanceLabel={distanceLabel}
        showMap={showAnalysis && detailPolicy.showMap}
        title={title}
        subtitle={titleDisplay.secondaryTitle}
        compact={embeddedInPopover}
        onEditTitle={
          canEditTitle && !isRenamingTitle
            ? () => setIsRenamingTitle(true)
            : undefined
        }
        editTitleLabel={tRename("editButton")}
        editTitleButtonRef={editTitleButtonRef}
      />

      {canEditTitle && isRenamingTitle && activity.hashId ? (
        <div
          className={cn(
            "px-3 pt-3",
            !embeddedInPopover && "bg-card",
          )}
        >
          <ActivityTitleInlineEditor
            hashId={activity.hashId}
            currentActivityName={activity.activityName}
            currentTitleSource={activity.titleSource}
            localizedActivityTitle={localizedActivityTitle}
            usesLinkedWorkoutTitle={titleDisplay.usesLinkedWorkoutTitle}
            surfaceVariant="card"
            onClose={() => setIsRenamingTitle(false)}
          />
        </div>
      ) : null}

      <div
        className={cn(
          "relative z-10 px-3 pt-3",
          !embeddedInPopover && "bg-card pb-3",
        )}
      >
        <div className="grid grid-cols-3 gap-2">
          {stats.map((stat, index) => (
            <StatCell
              key={`${stat.label}-${index}`}
              index={index}
              total={stats.length}
              compact={embeddedInPopover}
              {...stat}
            />
          ))}
        </div>
      </div>

      <div className="space-y-4 px-3 pt-3">
        <GenericActivityDataNotice activity={activity} />

        {showAnalysis && getActivityDetailState(activity).canShowEnhancedDetail ? (
          <Suspense fallback={<MobileActivitySkeleton />}>
            <ActivityDetailAnalysis
              key={activityId}
              activity={activity}
              activityId={activityId}
              initialSection={initialSection}
              presentation="embedded"
              showPlanned={false}
            />
          </Suspense>
        ) : null}

        <MobileActivityRpeSection activity={activity} />
      </div>
    </div>
    </ActivityDetailIdContext.Provider>
  );
}

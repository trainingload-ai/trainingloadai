"use client";

import { useGuestAccessText } from "@deployment/managed-ui";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CalendarClockIcon,
  Database01Icon,
  Loading03Icon,
  PencilEdit02Icon,
  PenLineIcon,
  Upload01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { ActivitySportIcon } from "@/components/icons/sport-icon";
import { Activity, SportType, setActivitiesSportType } from "@/api/activities";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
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
import { ActivitySessionRpeControl } from "./ActivitySessionRpeControl";
import { ActivityStrengthFusionBadge } from "./ActivityStrengthFusionBadge";
import { useUserProfile } from "@/hooks/useUserProfile";
import { resolveActivityDisplayTimezone } from "@/lib/user-timezone";
import { getThirdPartyProviderName } from "@deployment/provider-presentation";
import {
  isThirdPartyProviderLogo,
  ThirdPartyProviderLogo,
} from "@/components/icons/third-party-provider-logo";
import { clockIntlOptions } from "@/lib/time-format";
import { useLocale } from "next-intl";
import { queryKeys } from "@/lib/query-keys";
import {
  getLocalizedSportDefinitionName,
  getSportDisplayName,
  useSportCatalog,
  type SportDefinition,
} from "@/api/sports";
import { getActivityDetailPolicy } from "@/lib/activity-detail-policy";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { resolveLinkedActivityTitleDisplay } from "@shared/activity-title";
import { ActivityTitleInlineEditor, useTitleEditTrigger } from "@/components/activities/ActivityTitleInlineEditor";
import { cn } from "@/lib/utils";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

interface ActivityHeaderProps {
  activity: Activity;
  readOnly?: boolean;
}

const SPORT_TYPE_CHIP_CLASS =
  "inline-flex h-8 shrink-0 items-center gap-2 rounded-control bg-muted px-3 text-mobile-caption font-medium text-foreground shadow-none pc:text-caption";

function ActivitySportTypeIcon({
  sportType,
  sportDefinitionCode,
  className,
}: {
  sportType: SportType | string;
  sportDefinitionCode?: string | null;
  className?: string;
}) {
  return (
    <ActivitySportIcon
      sportType={sportType}
      subSportType={sportDefinitionCode}
      className={cn("h-3.5 w-3.5 text-muted-foreground", className)}
    />
  );
}

function formatThirdPartyProvider(
  provider: string,
  uploadLabel: string,
  manualLabel: string,
) {
  const normalized = provider
    .trim()
    .toLowerCase()
    .replace(/[\s.-]+/g, "_");
  if (normalized === "upload") {
    return uploadLabel;
  }
  if (normalized === "manual") {
    return manualLabel;
  }
  return getThirdPartyProviderName(normalized) ?? provider;
}

export function ActivityHeader({ activity, readOnly = false }: ActivityHeaderProps) {
  const t = useTranslations();
  const tDetail = useTranslations("ActivityDetail");
  const tActivityTitle = useTranslations("ActivityTitle");
  const tRename = useTranslations("ActivityTitle.rename");
  const tSports = useTranslations("SportCatalog");
  const demoText = useGuestAccessText();
  const publicDemo = usePublicDemo();
  const locale = useLocale();
  const { data: profile } = useUserProfile();
  const [isEditing, setIsEditing] = useState(false);
  const [isRenamingTitle, setIsRenamingTitle] = useState(false);
  const editTitleTriggerRef = useTitleEditTrigger(isRenamingTitle);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingSport, setPendingSport] = useState<SportDefinition | null>(
    null,
  );
  const [selectedSportCode, setSelectedSportCode] = useState(
    activity.subSportType ?? activity.sportDefinitionCode ?? "OTHER",
  );
  const queryClient = useQueryClient();
  const { timeFormat } = useStore();
  const { data: sportCatalog = [] } = useSportCatalog();
  const currentSportType = (activity.sportType as SportType) || "UNKNOWN";
  const detailPolicy = getActivityDetailPolicy(activity);
  const canEditSportType = !readOnly && detailPolicy.canEditSportType;
  const currentSportDefinition =
    sportCatalog.find(
      (sport) =>
        sport.code === (activity.subSportType ?? activity.sportDefinitionCode),
    ) ??
    sportCatalog.find(
      (sport) => sport.family === currentSportType && sport.isDefaultForFamily,
    );
  const currentSportLabel = getSportDisplayName(
    sportCatalog,
    activity,
    tSports,
  );

  // 设置运动类型的 mutation
  const setSportTypeMutation = useMutation({
    mutationFn: (sport: SportDefinition) =>
      setActivitiesSportType({
        activities: [
          {
            hashId: activity.hashId!,
            sportType: sport.family as SportType,
            subSportType: sport.code,
          },
        ],
        enableSmartInfer: false,
      }),
    onSuccess: () => {
      toast.success(t("sportType.confirmed"));
      queryClient.invalidateQueries({
        queryKey: queryKeys.activity.detail(activity.hashId ?? ""),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.root.activities,
      });
      setPendingSport(null);
      setConfirmOpen(false);
      setIsEditing(false);
    },
    onError: (error: Error) => {
      toast.error(t("sportType.confirmationFailed") + ": " + error.message);
      setPendingSport(null);
      setConfirmOpen(false);
      setSelectedSportCode(currentSportDefinition?.code ?? "OTHER");
    },
  });

  useEffect(() => {
    setSelectedSportCode(currentSportDefinition?.code ?? "OTHER");
  }, [
    activity.subSportType,
    activity.sportDefinitionCode,
    currentSportDefinition?.code,
  ]);

  const handleSportTypeChange = (nextSportCode: string) => {
    if (publicDemo.active || setSportTypeMutation.isPending) return;
    if (nextSportCode === currentSportDefinition?.code) return;
    const definition = sportCatalog.find(
      (sport) => sport.code === nextSportCode,
    );
    if (!definition) return;
    setSelectedSportCode(nextSportCode);
    setPendingSport(definition);
    setConfirmOpen(true);
  };

  const handleConfirmSportTypeChange = () => {
    if (publicDemo.active || !pendingSport) return;
    setSportTypeMutation.mutate(pendingSport);
  };

  const handleCancelSportTypeChange = () => {
    setConfirmOpen(false);
    setPendingSport(null);
    setSelectedSportCode(currentSportDefinition?.code ?? "OTHER");
  };

  const handleEditClick = () => {
    if (publicDemo.active) return;
    setIsEditing(true);
  };

  const displayTz = resolveActivityDisplayTimezone(
    { timezone: activity.timezone },
    profile ?? undefined,
  );
  const startDate = activity.startTime
    ? new Date(activity.startTime).toLocaleString(locale, {
        timeZone: displayTz,
        dateStyle: "medium",
        timeStyle: "short",
        ...clockIntlOptions(timeFormat),
      })
    : "-";
  const isNativeRecording =
    activity.recordingSource === "mobile_app" ||
    activity.recordingSource === "watch_app";
  const activitySources = Array.isArray(activity.activitySources)
    ? activity.activitySources
    : [];
  const primarySource =
    activitySources.find((item) => Boolean(item?.isPrimary)) ??
    activitySources[0];
  const normalizeSourceProvider = (value: string | null | undefined) =>
    value
      ? value
          .trim()
          .toLowerCase()
          .replace(/[\s.-]+/g, "_")
      : null;
  const normalizedProvider = normalizeSourceProvider(
    activity.thirdPartyProvider,
  );
  const primarySourceProvider = primarySource
    ? String(primarySource.sourceKind ?? "").toUpperCase() === "FILE"
      ? "upload"
      : normalizeSourceProvider(primarySource.provider)
    : null;
  const isKnownThirdPartyProvider = (value: string | null) =>
    Boolean(
      value &&
        value !== "upload" &&
        value !== "manual" &&
        value !== "file" &&
        value !== "unknown",
    );
  const effectiveProvider = isKnownThirdPartyProvider(primarySourceProvider)
    ? primarySourceProvider
    : isKnownThirdPartyProvider(normalizedProvider)
      ? normalizedProvider
      : (primarySourceProvider ?? normalizedProvider);
  const isFileUpload =
    !isNativeRecording &&
    (effectiveProvider === "upload" || effectiveProvider === "file");
  const isManualLog =
    !isNativeRecording &&
    !isFileUpload &&
    (effectiveProvider === "manual" ||
      effectiveProvider === "unknown" ||
      !effectiveProvider);
  const source = isNativeRecording
    ? activity.deviceName?.trim() || "Trainingload.ai"
    : isFileUpload
      ? tDetail("sourceUpload")
      : isManualLog
        ? tDetail("sourceManual")
        : formatThirdPartyProvider(
            effectiveProvider!,
            tDetail("sourceUpload"),
            tDetail("sourceManual"),
          );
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
  const canEditTitle =
    !readOnly && !publicDemo.active && Boolean(activity.hashId);

  return (
    <div className="@container/activity-header flex w-full min-w-0 flex-1 flex-col gap-4">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-40">
          {canEditTitle && isRenamingTitle && activity.hashId ? (
            <ActivityTitleInlineEditor
              hashId={activity.hashId}
              currentActivityName={activity.activityName}
              currentTitleSource={activity.titleSource}
              localizedActivityTitle={localizedActivityTitle}
              usesLinkedWorkoutTitle={titleDisplay.usesLinkedWorkoutTitle}
              surfaceVariant="card"
              onClose={() => setIsRenamingTitle(false)}
              className="max-w-xl"
            />
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="min-w-0 wrap-anywhere text-2xl font-semibold tracking-tight text-foreground @min-[42rem]/activity-header:text-3xl">
                  {titleDisplay.primaryTitle}
                </h1>
                {canEditTitle ? (
                  <button
                    ref={editTitleTriggerRef}
                    type="button"
                    aria-label={tRename("editButton")}
                    onClick={() => setIsRenamingTitle(true)}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <HugeIcon
                      icon={PencilEdit02Icon}
                      aria-hidden="true"
                      className="size-3.5"
                    />
                  </button>
                ) : null}
              </div>
              {titleDisplay.secondaryTitle ? (
                <p className="mt-1 truncate text-mobile-caption text-muted-foreground pc:text-caption">
                  {titleDisplay.secondaryTitle}
                </p>
              ) : null}
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {canEditSportType && isEditing ? (
            <div className="flex shrink-0 items-center gap-2">
              <Select
                value={selectedSportCode}
                onValueChange={handleSportTypeChange}
                disabled={setSportTypeMutation.isPending}
              >
                <SelectTrigger
                  aria-label={t("activityDetails.editSportType")}
                  className={cn(
                    SPORT_TYPE_CHIP_CLASS,
                    "w-auto min-w-32 max-w-56 justify-between hover:bg-muted focus-visible:ring-1 [&_svg]:size-3.5",
                  )}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sportCatalog.map((sport) => (
                    <SelectItem key={sport.code} value={sport.code}>
                      <div className="flex min-w-0 items-center gap-2 text-mobile-caption pc:text-caption">
                        <ActivitySportTypeIcon
                          sportType={sport.family as SportType}
                          sportDefinitionCode={sport.code}
                          className="h-3 w-3"
                        />
                        <span className="truncate">
                          {getLocalizedSportDefinitionName(sport, tSports)}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {setSportTypeMutation.isPending && (
                <HugeIcon icon={Loading03Icon} className="w-4 h-4 animate-spin text-muted-foreground" />
              )}
            </div>
          ) : canEditSportType ? (
            <button
              type="button"
              aria-label={`${t("activityDetails.editSportType")}: ${currentSportLabel}`}
              className={cn(
                SPORT_TYPE_CHIP_CLASS,
                "transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              )}
              onClick={handleEditClick}
              disabled={publicDemo.active}
              title={publicDemo.active ? demoText("readOnlyAction") : undefined}
            >
              <ActivitySportTypeIcon
                sportType={currentSportType}
                sportDefinitionCode={
                  activity.subSportType ?? activity.sportDefinitionCode
                }
              />
              <span className="max-w-[10rem] truncate">
                {currentSportLabel}
              </span>
              <HugeIcon icon={PencilEdit02Icon} aria-hidden className="h-3 w-3 text-muted-foreground" />
            </button>
          ) : (
            <span className={SPORT_TYPE_CHIP_CLASS}>
              <ActivitySportTypeIcon
                sportType={currentSportType}
                sportDefinitionCode={
                  activity.subSportType ?? activity.sportDefinitionCode
                }
              />
              <span className="max-w-[10rem] truncate">
                {currentSportLabel}
              </span>
            </span>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-mobile-caption text-muted-foreground pc:text-caption">
          {activity.strengthFusion ? (
            <ActivityStrengthFusionBadge
              activity={activity}
              readOnly={readOnly}
            />
          ) : (
            <span className="inline-flex min-w-0 items-center gap-2">
              {!isNativeRecording &&
              !isFileUpload &&
              !isManualLog &&
              isThirdPartyProviderLogo(effectiveProvider) ? (
                <ThirdPartyProviderLogo
                  provider={effectiveProvider!}
                  size="sm"
                />
              ) : isManualLog ? (
                <HugeIcon
                  icon={PenLineIcon}
                  data-activity-source-icon="manual"
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden
                />
              ) : isFileUpload ? (
                <HugeIcon
                  icon={Upload01Icon}
                  data-activity-source-icon="upload"
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden
                />
              ) : (
                <HugeIcon icon={Database01Icon} className="h-3.5 w-3.5 shrink-0" aria-hidden />
              )}
              <span className="sr-only">{tDetail("source")}：</span>
              <span className="truncate">{source}</span>
            </span>
          )}
          <span aria-hidden className="text-muted-foreground/50">
            ·
          </span>
          <span className="inline-flex min-w-0 items-center gap-2 tabular-nums">
            <HugeIcon icon={CalendarClockIcon} className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="sr-only">{t("activities.startTime")}：</span>
            <span className="truncate">{startDate}</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ActivitySessionRpeControl activity={activity} readOnly={readOnly} />
        </div>
      </div>

      <AlertDialog
        open={canEditSportType && confirmOpen}
        onOpenChange={(open) => {
          if (setSportTypeMutation.isPending) return;
          if (!open) {
            handleCancelSportTypeChange();
            return;
          }
          setConfirmOpen(true);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tDetail("sportTypeRecalculateConfirmTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tDetail("sportTypeRecalculateConfirmDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={setSportTypeMutation.isPending}
              onClick={handleCancelSportTypeChange}
            >
              {tDetail("sportTypeRecalculateConfirmCancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmSportTypeChange}
              disabled={setSportTypeMutation.isPending}
            >
              {setSportTypeMutation.isPending ? (
                <span className="inline-flex items-center gap-2">
                  <HugeIcon icon={Loading03Icon} className="h-3.5 w-3.5 animate-spin" />
                  {t("sportType.setting")}
                </span>
              ) : (
                tDetail("sportTypeRecalculateConfirmContinue")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

"use client";

import { useGuestAccessText } from "@deployment/managed-ui";

import * as React from "react";
import {
  Activity01Icon,
  ArrowLeft01Icon,
  Cancel01Icon,
  Link02Icon,
  Loading03Icon,
  Tick02Icon,
  Unlink02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { getSportDisplayName, useSportCatalog } from "@/api/sports";
import { useUserProfile } from "@/hooks/useUserProfile";
import { formatValue, getUnit } from "@/hooks/useFormatterBySettings";
import { useStore } from "@/lib/store";
import { resolveActivityDisplayTimezone } from "@/lib/user-timezone";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { PlanSportType, PlanWorkoutLink } from "@/api/plans";
import {
  removeActivityPlanLink,
  replaceActivityPlanLink,
} from "@/api/activity-plan-link";
import {
  getV2ActivitiesFeed,
  type V2ActivityListItem,
} from "@/api/v2-activities";
import { Button } from "@/components/ui/button";
import { MobileSheetNavigationContext } from "@/components/mobile-app/components/mobile-sheet-navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/ui/confirmDialog";
import { cn } from "@/lib/utils";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

function feedSportFilter(
  sportType: PlanSportType | string | undefined,
): "RUN" | "CYCLING" | "SWIM" | "FITNESS" | "ALL" {
  const s = String(sportType ?? "").toUpperCase();
  if (s === "STRENGTH" || s === "STRETCHING") return "FITNESS";
  if (s === "RUN" || s === "CYCLING" || s === "SWIM") {
    return s as "RUN" | "CYCLING" | "SWIM";
  }
  return "ALL";
}

export function isWorkoutActivityCandidate(
  activity: V2ActivityListItem,
  sportType: string,
) {
  if (activity.linkedPlanWorkout) return false;
  const sport = String(sportType ?? "").trim().toUpperCase();
  if (!sport || sport === "UNKNOWN") return true;
  if (sport === "STRENGTH") {
    return (
      activity.subSportType === "STRENGTH_TRAINING" ||
      String(activity.sportType) === "STRENGTH"
    );
  }
  if (sport === "STRETCHING") {
    return activity.subSportType === "STRETCHING";
  }
  return activity.sportType === sport || activity.sportType === "UNKNOWN";
}

function primaryLink(workoutLinks: PlanWorkoutLink[] | undefined) {
  return workoutLinks?.find((l) => l.role === "PRIMARY" && !l.unlinkedAt);
}

export type WorkoutActivityLinkSource = {
  workoutId: string;
  sportType: PlanSportType | string;
  scheduledDateKey: string | null;
  status?: string | null;
  revision?: number | null;
  links?: PlanWorkoutLink[];
};

export function PlanWorkoutActivityLinkControl({
  workoutId,
  sportType,
  scheduledDateKey,
  status,
  revision,
  links,
  compact,
  buttonSize,
  mobileAction,
  capsule = false,
  presentation = "menu",
  onPageBack,
  onPageClose,
}: WorkoutActivityLinkSource & {
  /** 今日卡片略紧凑 */
  compact?: boolean;
  buttonSize?: "xs" | "compact" | "sm";
  /** 移动端训练详情底部的整行操作 */
  mobileAction?: boolean;
  capsule?: boolean;
  presentation?: "menu" | "page" | "panel";
  onPageBack?: () => void;
  onPageClose?: () => void;
}) {
  const t = useTranslations("PlanWorkoutActivityLink");
  const tSports = useTranslations("SportCatalog");
  const tCalendar = useTranslations("CalendarExperience");
  const locale = useLocale();
  const { data: sportCatalog = [] } = useSportCatalog();
  const { data: profile } = useUserProfile();
  const { systemUnit } = useStore();
  const mobileT = useTranslations("ViewWorkoutDialog.mobile");
  const navigationT = useTranslations("LogStrengthActivityDialog");
  const sharedT = useTranslations("SharedUI");
  const tActivityTitle = useTranslations("ActivityTitle");
  const demoText = useGuestAccessText();
  const publicDemo = usePublicDemo();
  const queryClient = useQueryClient();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [items, setItems] = React.useState<V2ActivityListItem[] | null>(null);
  const [loading, setLoading] = React.useState(
    presentation !== "menu" && Boolean(scheduledDateKey),
  );
  const [pending, setPending] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [pendingActivity, setPendingActivity] =
    React.useState<V2ActivityListItem | null>(null);
  const sheetNavigation = React.useContext(MobileSheetNavigationContext);
  const [loadError, setLoadError] = React.useState(false);
  const [loadVersion, setLoadVersion] = React.useState(0);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const useMobilePage =
    (mobileAction || capsule) && sheetNavigation && presentation === "menu";

  React.useEffect(() => {
    if (presentation === "page")
      headingRef.current?.focus({ preventScroll: true });
  }, [presentation]);

  const primary = primaryLink(links);
  const linkedActivity = primary?.activity ?? null;
  const isRecordedLocked = primary?.source === "AUTO";

  React.useEffect(() => {
    if ((!menuOpen && presentation === "menu") || !scheduledDateKey) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    setItems(null);
    void getV2ActivitiesFeed(
      {
        startDate: scheduledDateKey,
        endDate: scheduledDateKey,
        sportType: feedSportFilter(sportType),
        perPage: 100,
        orderBy: "startTime",
        orderDirection: "desc",
      },
      { forceRefresh: true },
    )
      .then((res) => {
        if (cancelled) return;
        setItems((res?.items ?? []).filter((activity) => isWorkoutActivityCandidate(activity, String(sportType)) && activity.hashId !== linkedActivity?.hashId));
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [menuOpen, presentation, scheduledDateKey, sportType, loadVersion, linkedActivity?.hashId]);

  const invalidatePlans = (nextHashId?: string) =>
    invalidateAfterPlanMutation(queryClient, {
      activityHashIds: [linkedActivity?.hashId, nextHashId].filter(
        (id): id is string => Boolean(id),
      ),
    });

  const runReplace = async (
    activity: V2ActivityListItem,
    skipOccupiedConfirm?: boolean,
  ) => {
    if (isRecordedLocked) return;
    const other = activity.linkedPlanWorkout;
    if (other?.source === "AUTO" && other.workoutId !== workoutId) {
      toast.error(t("toast.linkFailed"));
      return;
    }
    if (other && other.workoutId !== workoutId && !skipOccupiedConfirm) {
      setPendingActivity(activity);
      setConfirmOpen(true);
      return;
    }
    try {
      setPending(true);
      await replaceActivityPlanLink(activity.hashId, workoutId, {
        ...(scheduledDateKey ? { expectedScheduledDate: scheduledDateKey } : {}),
        ...(status ? { expectedWorkoutStatus: status } : {}),
        ...(typeof revision === "number" ? { expectedWorkoutRevision: revision } : {}),
        expectedCurrentWorkoutId: other?.workoutId ?? null,
        expectedTargetActivityHashId: linkedActivity?.hashId ?? null,
      });
      await invalidatePlans(activity.hashId);
      toast.success(t("toast.linkSuccess"));
      setMenuOpen(false);
      onPageBack?.();
    } catch {
      await invalidatePlans(activity.hashId).catch(() => undefined);
      setLoadVersion((value) => value + 1);
      toast.error(t("toast.linkFailed"));
    } finally {
      setPending(false);
      setConfirmOpen(false);
      setPendingActivity(null);
    }
  };

  const handleConfirmReplace = () => {
    if (pendingActivity) void runReplace(pendingActivity, true);
  };

  const handleRemove = async () => {
    if (!linkedActivity?.hashId || isRecordedLocked) return;
    try {
      setPending(true);
      await removeActivityPlanLink(linkedActivity.hashId);
      await invalidatePlans();
      toast.success(t("toast.unlinkSuccess"));
      setMenuOpen(false);
      onPageBack?.();
    } catch {
      toast.error(t("toast.unlinkFailed"));
    } finally {
      setPending(false);
    }
  };

  const displayActivityTitle = (a: V2ActivityListItem) =>
    getLocalizedActivityTitle(
      a,
      tActivityTitle,
      t("dropdown.activityFallback"),
    );

  const candidateDetails = (activity: V2ActivityListItem) => {
    const startedAt = activity.startTime ? new Date(activity.startTime) : null;
    const date = startedAt && Number.isFinite(startedAt.getTime())
      ? new Intl.DateTimeFormat(locale, {
          month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
          timeZone: resolveActivityDisplayTimezone(activity, profile),
        }).format(startedAt)
      : "—";
    const metrics = [
      activity.distance != null && activity.distance > 0
        ? activity.sportType === "SWIM" ? `${Math.round(activity.distance)} m` : `${formatValue(activity.distance, "distance", systemUnit)} ${getUnit("distance", systemUnit)}` : null,
      activity.duration != null ? formatValue(activity.duration, "duration", systemUnit) : null,
      activity.load != null ? `${tCalendar("loadLabel")} ${Math.round(activity.load)}` : null,
    ].filter(Boolean);
    return <span className="mt-1 flex flex-col gap-1 text-xs leading-4 text-muted-foreground">
      <span>{getSportDisplayName(sportCatalog, activity, tSports)} · {date}</span>
      {metrics.length ? <span className="tabular-nums">{metrics.join(" · ")}</span> : null}
    </span>;
  };

  const triggerButton = (
    <Button
      data-sheet-page-trigger={`workout-link-${workoutId}`}
      type="button"
      variant="ghost"
      size={
        capsule
          ? "sm"
          : mobileAction
            ? "touch"
            : (buttonSize ?? (compact ? "xs" : "compact"))
      }
      disabled={pending || !scheduledDateKey || publicDemo.active}
      onClick={
        useMobilePage
          ? () =>
              sheetNavigation?.openPage({
                title: t("page.title"),
                returnFocusKey: `workout-link-${workoutId}`,
                content: (
                  <PlanWorkoutActivityLinkControl
                    workoutId={workoutId}
                    sportType={sportType}
                    scheduledDateKey={scheduledDateKey}
                    links={links}
                    presentation="page"
                    onPageBack={sheetNavigation.back}
                    onPageClose={sheetNavigation.close}
                  />
                ),
              })
          : undefined
      }
      className={cn(
        capsule
          ? "min-h-9 h-auto rounded-full bg-transparent px-2 text-caption font-medium text-muted-foreground shadow-none hover:bg-muted"
          : mobileAction
            ? "h-11 w-full max-w-none rounded-control bg-surface px-4 font-semibold text-foreground shadow-none hover:bg-muted"
            : buttonSize === "sm"
              ? "min-w-0 max-w-full font-medium shadow-none"
              : compact
                ? "min-w-0 max-w-full font-normal shadow-none pc:text-caption"
                : "min-w-0 max-w-[min(100%,14rem)] font-normal shadow-none",
        "[&_svg]:size-3.5 data-[state=open]:bg-muted/80",
        !capsule && linkedActivity
          ? "bg-muted/60 text-foreground hover:bg-muted/80 hover:text-foreground"
          : !capsule
            ? "bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground"
            : undefined,
      )}
      title={
        publicDemo.active
          ? demoText("readOnlyAction")
          : !scheduledDateKey
            ? t("dropdown.noScheduledDate")
            : undefined
      }
    >
      <span
        className={cn(
          "flex min-w-0 items-center gap-2",
          mobileAction ? "justify-center" : "flex-1",
        )}
      >
        {pending ? (
          <HugeIcon icon={Loading03Icon} className="shrink-0 animate-spin text-muted-foreground" />
        ) : linkedActivity || capsule ? (
          <HugeIcon icon={Link02Icon} className="shrink-0 text-primary" />
        ) : (
          <HugeIcon icon={Unlink02Icon} className="shrink-0 opacity-80" />
        )}
        <span
          className={cn(
            "min-w-0 truncate",
            mobileAction ? "text-center" : "flex-1 text-left",
          )}
        >
          {capsule
            ? mobileT("linkShort")
            : linkedActivity
              ? mobileAction
                ? mobileT("linkedActivityAction")
                : getLocalizedActivityTitle(
                    linkedActivity,
                    tActivityTitle,
                    t("label.linkedFallback"),
                  )
              : mobileAction
                ? mobileT("linkActivityAction")
                : t("label.unlinked")}
        </span>
      </span>
    </Button>
  );

  return (
    <>
      {presentation !== "menu" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {presentation === "panel" ? (
            <div className="flex h-10 shrink-0 items-center justify-end px-2">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={sharedT("close")}
                disabled={pending}
                onClick={onPageClose}
              >
                <HugeIcon icon={Cancel01Icon} className="size-4" aria-hidden="true" />
              </Button>
            </div>
          ) : (
            <div className="relative flex h-14 shrink-0 items-center justify-center px-14">
              <button
                type="button"
                aria-label={navigationT("back")}
                disabled={pending}
                onClick={onPageBack}
                className="absolute left-2 top-1 grid size-11 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              >
                <HugeIcon icon={ArrowLeft01Icon} className="size-5" />
              </button>
              <h2
                ref={headingRef}
                tabIndex={-1}
                className="text-center text-base font-semibold"
              >
                {t("page.title")}
              </h2>
              <button
                type="button"
                aria-label={sharedT("close")}
                disabled={pending}
                onClick={onPageClose}
                className="absolute right-2 top-1 grid size-11 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              >
                <HugeIcon icon={Cancel01Icon} className="size-[18px]" />
              </button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-safe-or-4 pt-2">
            {loading ? (
              <div
                role="status"
                className="flex justify-center gap-2 py-10 text-sm text-muted-foreground"
              >
                <HugeIcon icon={Loading03Icon} className="size-4 animate-spin" />
                {t("dropdown.loading")}
              </div>
            ) : loadError ? (
              <div
                role="alert"
                className="flex flex-col items-center gap-3 rounded-surface bg-secondary p-6 text-center"
              >
                <p className="text-sm">{t("page.loadFailed")}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="touch-sm"
                  onClick={() => setLoadVersion((value) => value + 1)}
                >
                  {t("page.retry")}
                </Button>
              </div>
            ) : !items?.length ? (
              <div
                className={cn(
                  "flex flex-col gap-2",
                  presentation === "panel"
                    ? "px-2 py-4 text-left"
                    : "min-h-36 items-center justify-center rounded-surface bg-secondary px-6 py-8 text-center",
                )}
              >
                {presentation !== "panel" ? (
                  <HugeIcon icon={Activity01Icon}
                    className="mb-1 size-7 text-muted-foreground"
                    aria-hidden="true"
                  />
                ) : null}
                <p className="text-sm font-medium">
                  {scheduledDateKey
                    ? t("page.emptyTitle")
                    : t("dropdown.noScheduledDate")}
                </p>
                {scheduledDateKey ? (
                  <p className="text-xs text-muted-foreground">
                    {t("page.emptyHint")}
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {items.map((activity) => {
                  const current =
                    linkedActivity?.hashId === activity.hashId ||
                    activity.linkedPlanWorkout?.workoutId === workoutId;
                  return (
                    <button
                      key={activity.hashId}
                      type="button"
                      disabled={pending || current || isRecordedLocked}
                      onClick={() => void runReplace(activity)}
                      className="flex min-h-14 w-full items-center gap-3 rounded-surface bg-secondary px-3 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block line-clamp-2 break-words text-sm font-medium">
                          {displayActivityTitle(activity)}
                        </span>
                        {candidateDetails(activity)}
                      </span>
                      {current ? (
                        <HugeIcon icon={Tick02Icon} className="size-4 shrink-0" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
            {linkedActivity ? (
              <div className="mt-4 space-y-2">
                {isRecordedLocked ? (
                  <p className="text-xs text-muted-foreground">
                    {t.has("dropdown.recordedLocked")
                      ? t("dropdown.recordedLocked")
                      : t("dropdown.removeLink")}
                  </p>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="touch-sm"
                  className="w-full"
                  disabled={pending || isRecordedLocked}
                  onClick={() => void handleRemove()}
                >
                  {t("dropdown.removeLink")}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : useMobilePage ? (
        <div onClick={(event) => event.stopPropagation()}>{triggerButton}</div>
      ) : (
        <div onClick={(e) => e.stopPropagation()}>
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>{triggerButton}</DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="flex w-72 max-h-[min(22rem,var(--radix-dropdown-menu-content-available-height))] flex-col overflow-hidden p-0"
              onClick={(e) => e.stopPropagation()}
            >
              <DropdownMenuLabel className="shrink-0 px-2 py-2 text-mobile-caption pc:text-xs font-normal text-muted-foreground">
                {t("dropdown.heading")}
              </DropdownMenuLabel>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1">
                {!scheduledDateKey ? (
                  <div className="px-2 py-3 text-mobile-caption pc:text-xs text-muted-foreground">
                    {t("dropdown.noScheduledDate")}
                  </div>
                ) : loading ? (
                  <div className="flex items-center gap-2 px-2 py-3 text-mobile-caption pc:text-xs text-muted-foreground">
                    <HugeIcon icon={Loading03Icon} className="h-4 w-4 animate-spin" />
                    {t("dropdown.loading")}
                  </div>
                ) : loadError ? (
                  <div
                    role="alert"
                    className="px-2 py-3 text-xs text-muted-foreground"
                  >
                    {t("page.loadFailed")}
                  </div>
                ) : !items?.length ? (
                  <div className="px-2 py-3 text-mobile-caption pc:text-xs text-muted-foreground">
                    {t("dropdown.empty")}
                  </div>
                ) : (
                  items.map((a) => {
                    const isCurrent =
                      linkedActivity?.hashId &&
                      a.hashId === linkedActivity.hashId;
                    const lp = a.linkedPlanWorkout;
                    const linkedHere = lp && lp.workoutId === workoutId;
                    return (
                      <DropdownMenuItem
                        key={a.hashId}
                        disabled={Boolean(isCurrent || pending || linkedHere || isRecordedLocked)}
                        className="flex cursor-pointer flex-col items-start gap-1 py-2"
                        onSelect={(e) => {
                          e.preventDefault();
                          if (isCurrent || pending || linkedHere || isRecordedLocked) return;
                          void runReplace(a);
                        }}
                      >
                        <div className="flex w-full items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm">
                            {displayActivityTitle(a)}
                          </span>
                          {linkedHere || isCurrent ? (
                            <HugeIcon icon={Tick02Icon} className="h-4 w-4 shrink-0 text-primary" />
                          ) : null}
                        </div>
                        {candidateDetails(a)}
                      </DropdownMenuItem>
                    );
                  })
                )}
              </div>
              {linkedActivity ? (
                <>
                  <DropdownMenuSeparator className="shrink-0" />
                  <div className="shrink-0 p-1 pt-0">
                    <DropdownMenuItem
                      disabled={pending || isRecordedLocked}
                      className="cursor-pointer text-destructive focus:text-destructive data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
                      onSelect={(e) => {
                        e.preventDefault();
                        if (isRecordedLocked) return;
                        void handleRemove();
                      }}
                    >
                      {t("dropdown.removeLink")}
                    </DropdownMenuItem>
                  </div>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t("confirm.replaceTitle")}
        description={
          pendingActivity
            ? t("confirm.replaceDescription", {
                activity: displayActivityTitle(pendingActivity),
                workout:
                  pendingActivity.linkedPlanWorkout?.name?.trim() ||
                  t("dropdown.sessionFallback"),
              })
            : t("confirm.replaceTitle")
        }
        confirmText={t("confirm.confirm")}
        cancelText={t("confirm.cancel")}
        onConfirm={handleConfirmReplace}
      />
    </>
  );
}

"use client";

import { useGuestAccessText } from "@deployment/managed-ui";

import * as React from "react";
import {
  Link02Icon,
  Loading03Icon,
  Tick02Icon,
  Unlink02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Activity } from "@/api/activities";
import type { V2ActivityListItem } from "@/api/v2-activities";
import {
  getActivityPlanCandidates,
  getActivityPlanLink,
  replaceActivityPlanLink,
  removeActivityPlanLink,
  type ActivityPlanCandidate,
} from "@/api/activity-plan-link";
import { Button } from "@/components/ui/button";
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
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";
import { queryKeys } from "@/lib/query-keys";

export function ActivityPlanLinkControl({
  activity,
  onLinkedPlanWorkoutChange,
  readOnly = false,
}: {
  activity: Pick<V2ActivityListItem, "hashId" | "linkedPlanWorkout">;
  readOnly?: boolean;
  onLinkedPlanWorkoutChange?: (
    linked: V2ActivityListItem["linkedPlanWorkout"],
  ) => void;
}) {
  const t = useTranslations("ActivityPlanLink");
  const tActivityTitle = useTranslations("ActivityTitle");
  const demoText = useGuestAccessText();
  const publicDemo = usePublicDemo();
  const queryClient = useQueryClient();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [candidates, setCandidates] = React.useState<
    ActivityPlanCandidate[] | null
  >(null);
  const [loading, setLoading] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [pendingCandidate, setPendingCandidate] =
    React.useState<ActivityPlanCandidate | null>(null);

  const linked = activity.linkedPlanWorkout ?? null;
  const linkedName = linked?.name?.trim() || t("dropdown.linkedFallback");

  React.useEffect(() => {
    if (readOnly || !menuOpen || !activity.hashId) return;
    let cancelled = false;
    setLoading(true);
    setCandidates(null);
    void getActivityPlanCandidates(activity.hashId).then((res) => {
      if (cancelled) return;
      setCandidates(res?.candidates ?? []);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [menuOpen, activity.hashId, readOnly]);

  const displayWorkoutName = React.useCallback(
    (c: ActivityPlanCandidate) =>
      c.name?.trim() ||
      t("dropdown.sessionFallback", { index: c.sessionIndex }),
    [t],
  );

  const handleReplace = async (
    c: ActivityPlanCandidate,
    skipOccupiedConfirm?: boolean,
  ) => {
    if (!activity.hashId) return;
    if (c.occupiedBy && !skipOccupiedConfirm) {
      setPendingCandidate(c);
      setConfirmOpen(true);
      return;
    }
    try {
      setPending(true);
      const res = await replaceActivityPlanLink(activity.hashId, c.workoutId);
      const next = res?.linkedPlanWorkout;
      await invalidateAfterPlanMutation(queryClient, {
        activityHashIds: [activity.hashId, ...(c.occupiedBy ? [c.occupiedBy.hashId] : [])],
      });
      if (next) {
        onLinkedPlanWorkoutChange?.(next);
        toast.success(t("toast.linkSuccess"));
      }
      setMenuOpen(false);
    } catch {
      toast.error(t("toast.linkFailed"));
    } finally {
      setPending(false);
      setConfirmOpen(false);
      setPendingCandidate(null);
    }
  };

  const handleConfirmReplace = () => {
    if (pendingCandidate) void handleReplace(pendingCandidate, true);
  };

  const handleRemove = async () => {
    if (!activity.hashId) return;
    try {
      setPending(true);
      await removeActivityPlanLink(activity.hashId);
      await invalidateAfterPlanMutation(queryClient, { activityHashIds: [activity.hashId] });
      onLinkedPlanWorkoutChange?.(null);
      toast.success(t("toast.unlinkSuccess"));
      setMenuOpen(false);
    } catch {
      toast.error(t("toast.unlinkFailed"));
    } finally {
      setPending(false);
    }
  };

  if (readOnly) {
    return linked ? (
      <span className="inline-flex min-w-0 items-center gap-2 rounded-control bg-muted px-2 py-1 text-caption text-muted-foreground">
        <HugeIcon icon={Link02Icon} aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 break-words">{linkedName}</span>
      </span>
    ) : null;
  }

  return (
    <>
      <div onClick={(e) => e.stopPropagation()}>
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="compact"
              disabled={pending || publicDemo.active}
              title={publicDemo.active ? demoText("readOnlyAction") : undefined}
              className={cn(
                "min-w-0 max-w-[min(100%,12rem)] font-normal shadow-none transition-colors",
                "[&_svg]:size-3.5 data-[state=open]:bg-muted/80",
                linked
                  ? "bg-muted text-foreground hover:bg-muted/90 hover:text-foreground"
                  : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                {pending ? (
                  <HugeIcon icon={Loading03Icon} className="shrink-0 animate-spin text-muted-foreground" />
                ) : linked ? (
                  <HugeIcon icon={Link02Icon} className="shrink-0 text-primary" />
                ) : (
                  <HugeIcon icon={Unlink02Icon} className="shrink-0 opacity-80" />
                )}
                <span
                  className="min-w-0 flex-1 truncate text-left"
                  title={linked?.name?.trim() ? linked.name.trim() : undefined}
                >
                  {linked
                    ? linkedName
                    : t("label.unlinked")}
                </span>
                {linked?.source === "AUTO" ? (
                  <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-caption font-medium leading-none text-muted-foreground">
                    {t("label.auto")}
                  </span>
                ) : null}
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="flex w-72 max-h-[min(22rem,var(--radix-dropdown-menu-content-available-height))] flex-col overflow-hidden p-0"
            onClick={(e) => e.stopPropagation()}
          >
            <DropdownMenuLabel className="shrink-0 px-2 py-2 text-mobile-caption pc:text-xs font-normal text-muted-foreground">
              {t("dropdown.heading")}
            </DropdownMenuLabel>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1">
              {loading ? (
                <div className="flex items-center gap-2 px-2 py-3 text-mobile-caption pc:text-xs text-muted-foreground">
                  <HugeIcon icon={Loading03Icon} className="h-4 w-4 animate-spin" />
                  {t("dropdown.loading")}
                </div>
              ) : !candidates?.length ? (
                <div className="px-2 py-3 text-mobile-caption pc:text-xs text-muted-foreground">
                  {t("dropdown.empty")}
                </div>
              ) : (
                // 过滤掉已占用的 workout
                candidates.map((c) => {
                  const isCurrent = linked?.workoutId === c.workoutId;
                  return (
                    <DropdownMenuItem
                      key={c.workoutId}
                      className="flex cursor-pointer flex-col items-start gap-1 py-2"
                      onSelect={(e) => {
                        e.preventDefault();
                        if (isCurrent || pending) return;
                        void handleReplace(c);
                      }}
                    >
                      <div className="flex w-full items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-body">
                          {displayWorkoutName(c)}
                        </span>
                        {isCurrent ? (
                          <HugeIcon icon={Tick02Icon} className="h-4 w-4 shrink-0 text-primary" />
                        ) : null}
                      </div>
                      <span className="text-caption text-muted-foreground">
                        {c.planTitle ? `${c.planTitle} · ` : ""}
                        {c.expectedDurationSec != null
                          ? t("dropdown.expectedDuration", {
                              minutes: Math.max(
                                1,
                                Math.round(c.expectedDurationSec / 60),
                              ),
                            })
                          : "—"}
                        {c.occupiedBy
                          ? ` · ${t("dropdown.occupiedBy", {
                              title: getLocalizedActivityTitle(
                                c.occupiedBy,
                                tActivityTitle,
                              ),
                            })}`
                          : ""}
                      </span>
                    </DropdownMenuItem>
                  );
                })
              )}
            </div>
            {linked ? (
              <>
                <DropdownMenuSeparator className="shrink-0" />
                <div className="shrink-0 p-1 pt-0">
                  <DropdownMenuItem
                    className="cursor-pointer text-destructive focus:text-destructive"
                    onSelect={(e) => {
                      e.preventDefault();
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

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t("confirm.replaceTitle")}
        description={
          pendingCandidate?.occupiedBy
            ? t("confirm.replaceDescription", {
                workout: displayWorkoutName(pendingCandidate),
                other: getLocalizedActivityTitle(
                  pendingCandidate.occupiedBy,
                  tActivityTitle,
                ),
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

/** Share the existing editor and link cache across desktop and mobile detail views. */
export function ActivityDetailPlanLinkControl({
  hashId,
  readOnly = false,
}: { hashId: string; readOnly?: boolean }) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.activity.planLink(hashId);
  const link = useQuery({
    queryKey,
    queryFn: () => getActivityPlanLink(hashId),
  });
  if (!link.data) return null;

  return (
    <ActivityPlanLinkControl
      readOnly={readOnly}
      activity={{
        hashId,
        linkedPlanWorkout: link.data.linkedPlanWorkout,
      }}
      onLinkedPlanWorkoutChange={(linkedPlanWorkout) => {
        queryClient.setQueryData(queryKey, { linkedPlanWorkout });
        queryClient.setQueryData<Activity | undefined>(
          queryKeys.activity.detail(hashId),
          (prev) =>
            prev
              ? {
                  ...prev,
                  linkedPlanWorkout: linkedPlanWorkout
                    ? {
                        planId: linkedPlanWorkout.planId ?? "",
                        workoutId: linkedPlanWorkout.workoutId,
                        name: linkedPlanWorkout.name,
                        sportType: linkedPlanWorkout.sportType,
                        source: linkedPlanWorkout.source,
                      }
                    : null,
                }
              : prev,
        );
      }}
    />
  );
}

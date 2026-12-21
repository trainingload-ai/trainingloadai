"use client";

import { useContext, useEffect, useRef, useState } from "react";
import dayjs from "dayjs";
import {
  ArrowUpRight01Icon,
  BubbleChatIcon,
  Delete02Icon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { type Activity } from "@/api/activities";
import { deleteActivity } from "@/api/activity";
import { Button } from "@/components/ui/button";
import { WorkoutActionConfirm } from "@/components/plan/workout-action-confirm";
import {
  invalidateActivityDerivedCaches,
  invalidateAfterPlanMutation,
} from "@/lib/query-invalidation";
import { removeActivityAnalysisCaches } from "@/lib/activity-analysis-cache";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { isMobileCoachViewport } from "@/components/coach-panel/coach-viewport";
import {
  CoachInlineAskContext,
  useCoachDetailHost,
} from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { useGetActivity } from "@/hooks/useActivities";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { cn } from "@/lib/utils";
import { MobileActivityDetailSheetContent } from "./MobileActivityDetailSheetContent";

export function CalendarActivityInspector({
  activity,
  onDeleted,
  onClose,
  onDetailOpenChange,
  onAskCoach,
}: {
  activity: Activity;
  onDeleted?: () => void;
  onClose?: () => void;
  onDetailOpenChange?: (open: boolean) => void;
  onAskCoach?: (prompt: string) => void;
}) {
  const locale = useLocale();
  const tActivities = useTranslations("activities");
  const tActivityTitle = useTranslations("ActivityTitle");
  const tCalendar = useTranslations("CalendarExperience");
  const tMobile = useTranslations("MobileCalendarTimeline");
  const zh = locale.startsWith("zh");
  const queryClient = useQueryClient();
  const publicDemo = usePublicDemo();
  const coachPanel = useCoachPanel();
  const detailHost = useCoachDetailHost();
  const inlineAskCoach = useContext(CoachInlineAskContext);
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const syncScrollEdge = (element: HTMLDivElement | null) => {
    if (!element) {
      setCanScrollDown(false);
      return;
    }
    const nextBottom =
      element.scrollTop + element.clientHeight < element.scrollHeight - 2;
    setCanScrollDown((prev) => (prev === nextBottom ? prev : nextBottom));
  };

  useEffect(() => {
    const element = scrollRef.current;
    syncScrollEdge(element);
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => syncScrollEdge(element));
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [activity.hashId, activity.id]);
  const changeDeleteOpen = (next: boolean) => {
    setDeleteOpen(next);
    onDetailOpenChange?.(next);
  };

  const activityId = activity.hashId ?? String(activity.id ?? "");
  const detailQuery = useGetActivity(activityId);
  const resolvedActivity = detailQuery.data ?? activity;
  const title = getLocalizedActivityTitle(
    resolvedActivity,
    tActivityTitle,
    zh ? "活动" : "Activity",
  );
  const handleAskCoach = () => {
    const dateStr = activity.startTime
      ? dayjs(activity.startTime).format("YYYY-MM-DD")
      : "";
    const prompt = zh
      ? `请帮我分析 ${dateStr} 完成的活动「${title}」的训练表现、配速/心率表现和恢复建议。`
      : `Please analyze my completed activity "${title}" on ${dateStr}.`;
    if (onAskCoach) onAskCoach(prompt);
    else if (inlineAskCoach) inlineAskCoach(prompt);
    else {
      if (isMobileCoachViewport()) onClose?.();
      coachPanel.openWithPrompt({ prompt });
    }
  };

  const handleDelete = async () => {
    if (!activityId || deleting) return false;
    setDeleting(true);
    try {
      const deleted = await deleteActivity(activityId);
      if (!deleted) {
        toast.error(tCalendar("interactions.activityDeleteFailed"));
        return false;
      }
      await removeActivityAnalysisCaches(queryClient, activityId);
      await Promise.all([
        invalidateActivityDerivedCaches(queryClient),
        invalidateAfterPlanMutation(queryClient),
      ]);
      toast.success(tCalendar("interactions.activityDeleted"));
      onDeleted?.();
      return true;
    } catch {
      toast.error(tCalendar("interactions.activityDeleteFailed"));
      return false;
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-transparent text-popover-foreground">
      <div
        ref={scrollRef}
        onScroll={(event) => syncScrollEdge(event.currentTarget)}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
      >
        <MobileActivityDetailSheetContent
          previewActivity={activity}
          embeddedInPopover
          allowTitleEdit={!publicDemo.active}
        />
      </div>

      {/* Bottom Sticky Action Bar */}
      <div
        className={cn(
          "relative z-10 flex shrink-0 items-center justify-between gap-2 bg-popover px-3 py-2 transition-shadow duration-150",
          canScrollDown
            ? "shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.14)] dark:shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.42)]"
            : "shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.08)] dark:shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.32)]",
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          ref={deleteTrigger}
          disabled={deleting || !activityId}
          onClick={() => changeDeleteOpen(true)}
          className="h-8 gap-1 px-2 text-caption text-destructive hover:bg-destructive-soft hover:text-destructive"
        >
          {deleting ? (
            <HugeIcon icon={Loading03Icon} className="size-3 animate-spin" />
          ) : (
            <HugeIcon icon={Delete02Icon} className="size-3" />
          )}
          <span>{zh ? "删除" : "Delete"}</span>
        </Button>

        <div className="flex items-center gap-2">
          {detailHost.showAskCoach ? (
            <Button
              type="button"
              size="sm"
              onClick={handleAskCoach}
              className="h-8 gap-1 px-3 text-caption"
            >
              <HugeIcon icon={BubbleChatIcon} className="size-3" />
              <span>{zh ? "问 Trainingload AI" : "Ask AI"}</span>
            </Button>
          ) : activity.hashId && detailHost.openActivity ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onClose?.();
                detailHost.openActivity?.(activity.hashId!, title);
              }}
              className="h-8 gap-1 px-3 text-caption"
            >
              <HugeIcon
                icon={ArrowUpRight01Icon}
                className="size-3"
                aria-hidden="true"
              />
              <span>{tMobile("viewFullActivity")}</span>
            </Button>
          ) : null}
        </div>
      </div>
      <WorkoutActionConfirm
        open={deleteOpen}
        onOpenChange={changeDeleteOpen}
        title={tActivities("confirmDeleteTitle")}
        description={tActivities("confirmDeleteDescription")}
        cancelLabel={tActivities("cancel")}
        confirmLabel={tActivities("deleteActivity")}
        pending={deleting}
        destructive
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          deleteTrigger.current?.focus({ preventScroll: true });
        }}
        onConfirm={async () => {
          if (await handleDelete()) changeDeleteOpen(false);
        }}
      />
    </div>
  );
}

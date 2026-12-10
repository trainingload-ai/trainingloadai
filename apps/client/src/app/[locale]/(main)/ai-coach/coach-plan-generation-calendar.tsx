"use client";

import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslations } from "next-intl";
import type { CoachPlanGeneration } from "@shared/coach-plan-generation";
import type { CoachRunStatus } from "@shared/ai-coach-run-contract";
import { ArrowRight01Icon, Calendar03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { CoachPlanGenerationPreviewContext } from "./coach-preview-panel";
import { CoachPlanDraftCalendarPreview } from "./coach-plan-draft-calendar-preview";
import { useCoachWorkoutPreviews } from "./use-coach-workout-previews";

function generationStatus(
  generation: CoachPlanGeneration,
  status: CoachRunStatus,
) {
  return {
    key:
      generation.completedThroughWeek === generation.periodWeeks
        ? ("ready" as const)
        : status === "running"
          ? ("planning" as const)
          : ("paused" as const),
    week: Math.min(generation.periodWeeks, generation.completedThroughWeek + 1),
  };
}

export const CoachPlanGenerationCalendar = memo(
  function CoachPlanGenerationCalendar({
    generation,
    status,
  }: {
    generation: CoachPlanGeneration;
    status: CoachRunStatus;
  }) {
    const t = useTranslations("AiCoachPage.planGeneration");
    const draft = useMemo(
      () => ({
        ...generation.draft,
        periodWeeks: Math.min(
          generation.periodWeeks,
          generation.completedThroughWeek + 1,
        ),
      }),
      [generation],
    );
    const previewDraft = useCoachWorkoutPreviews(draft);
    const scroller = useRef<HTMLDivElement>(null);
    const content = useRef<HTMLDivElement>(null);
    const following = useRef(true);
    const [isFollowing, setIsFollowing] = useState(true);
    const touchY = useRef<number | null>(null);
    const previousScrollTop = useRef(0);
    const followLatest = useCallback((smooth = true) => {
      const element = scroller.current;
      if (!element || !following.current) return;
      const reduce = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      element.scrollTo({
        top: element.scrollHeight,
        behavior: smooth && !reduce ? "smooth" : "instant",
      });
    }, []);
    const stopFollowing = useCallback(() => {
      following.current = false;
      setIsFollowing(false);
      const element = scroller.current;
      if (element)
        element.scrollTo({ top: element.scrollTop, behavior: "instant" });
    }, []);
    useEffect(() => {
      followLatest(false);
      if (typeof ResizeObserver === "undefined") return;
      let frame = 0;
      const observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => followLatest());
      });
      if (content.current) observer.observe(content.current);
      return () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
      };
    }, [followLatest]);
    useEffect(() => {
      followLatest();
    }, [generation.completedThroughWeek, followLatest]);
    const state = generationStatus(generation, status);
    return (
      <section
        className="flex h-full min-h-0 min-w-0 flex-col gap-2"
        aria-label={t("title")}
      >
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-medium">
            {t("scheduled", {
              completed: generation.completedThroughWeek,
              total: generation.periodWeeks,
            })}
          </p>
          <p role="status" className="text-xs text-muted-foreground">
            {t(state.key, { week: state.week })}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">{t("draftOnly")}</p>
        <div
          ref={scroller}
          onWheel={(event) => {
            if (event.deltaY < 0) stopFollowing();
          }}
          onKeyDown={(event) => {
            if (["ArrowUp", "PageUp", "Home"].includes(event.key))
              stopFollowing();
          }}
          onTouchStart={(event) => {
            touchY.current = event.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(event) => {
            const y = event.touches[0]?.clientY;
            if (touchY.current != null && y != null && y > touchY.current + 6)
              stopFollowing();
          }}
          onScroll={(event) => {
            const element = event.currentTarget;
            const movedUp = element.scrollTop < previousScrollTop.current - 1;
            previousScrollTop.current = element.scrollTop;
            if (movedUp) {
              stopFollowing();
              return;
            }
            if (
              element.scrollHeight - element.clientHeight - element.scrollTop <=
              32
            ) {
              following.current = true;
              setIsFollowing(true);
            }
          }}
          className="min-h-0 max-h-full flex-1 overflow-y-auto overscroll-contain"
          tabIndex={0}
          aria-label={t("title")}
        >
          <div ref={content} className="pb-2">
            <CoachPlanDraftCalendarPreview
              draft={previewDraft}
              startDate={generation.startDate}
              calendarTimeZone={generation.calendarTimeZone}
              completedThroughWeek={generation.completedThroughWeek}
              generationPresentation={{
                running: status === "running",
                motionPaused: false,
                following: isFollowing,
                onBrowse: stopFollowing,
              }}
              responsiveToContainer
              allowRemoteWorkoutDetails={false}
            />
          </div>
        </div>
      </section>
    );
  },
);

export function CoachPlanGenerationCard({
  generation,
  status,
  runId,
}: {
  generation: CoachPlanGeneration;
  status: CoachRunStatus;
  runId: string;
}) {
  const t = useTranslations("AiCoachPage.planGeneration");
  const open = useContext(CoachPlanGenerationPreviewContext);
  const state = generationStatus(generation, status);
  return (
    <Button
      type="button"
      variant="ghost"
      className="h-auto w-full min-w-0 justify-start gap-3 bg-muted/60 px-3 py-3 text-start"
      aria-label={t("title")}
      disabled={!open}
      onClick={() => open?.(runId)}
    >
      <HugeIcon icon={Calendar03Icon} className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">
          {t("scheduled", {
            completed: generation.completedThroughWeek,
            total: generation.periodWeeks,
          })}
        </span>
        <span
          className="block text-xs font-normal text-muted-foreground"
          role="status"
        >
          {t(state.key, { week: state.week })}
        </span>
      </span>
      <HugeIcon icon={ArrowRight01Icon} className="size-4 shrink-0" aria-hidden />
    </Button>
  );
}

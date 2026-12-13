"use client";

import dynamic from "next/dynamic";
import {
  createContext,
  useCallback,
  useContext,
  useState,
  useId,
  type MouseEvent,
  type ReactNode,
  type CSSProperties,
} from "react";
import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { ArrowUpRight01Icon, Calendar03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { isCalendarDate } from "@shared/plan-calendar";
import { Link } from "@/i18n/navigation";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import {
  getActivePlan,
  getPlanWorkoutDetail,
  fetchIndependentWorkoutDraft,
  type PlanWorkout,
} from "@/api/plans";
import { fetchPendingCourseChanges } from "@/api/ai-coach";
import { queryKeys } from "@/lib/query-keys";
import { usePcViewport } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { LoadErrorState } from "@/components/ui/load-error-state";
import type {
  CalendarWorkoutInspectorTab,
  CalendarWorkoutLinkedActivityMeta,
} from "@/app/[locale]/(main)/calendar/components/CalendarWorkoutInspector";
import { primaryWorkoutActivity } from "@/app/[locale]/(main)/calendar/components/calendar-workout-session";
import { calendarWorkingDraftQueryOptions } from "@/app/[locale]/(main)/calendar/components/use-calendar-working-draft";
import { coachWorkspaceBridge } from "./coach-workspace-bridge";
import { useCoachPanel } from "./CoachPanelProvider";
import {
  CoachSchedulePreviewContext,
  CoachSidePanelDismissContext,
  useCoachDetailHost,
} from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";

const CalendarWorkoutInspectorLoading = () => (
  <div
    role="status"
    className="m-4 h-24 animate-pulse rounded-card bg-surface"
  />
);

const CalendarWorkoutInspector = dynamic(
  () =>
    import(
      "@/app/[locale]/(main)/calendar/components/CalendarWorkoutInspector"
    ).then((mod) => mod.CalendarWorkoutInspector),
  { ssr: false, loading: CalendarWorkoutInspectorLoading },
);

const CalendarWorkoutPreviewDetails = dynamic(
  () =>
    import(
      "@/app/[locale]/(main)/calendar/components/CalendarWorkoutPreviewDetails"
    ).then((mod) => mod.CalendarWorkoutPreviewDetails),
  { ssr: false, loading: CalendarWorkoutInspectorLoading },
);

export type CoachCourseDialogTarget = {
  id: string;
  date?: string;
  side: "before" | "after";
};

type CourseTarget = CoachCourseDialogTarget;
const CourseDetailContext = createContext<
  ((target: CourseTarget) => void) | null
>(null);
/** Always available in both /ai-coach and CoachSidePanel for opening the shared workout dialog. */
export const CoachCourseDialogContext = createContext<
  ((target: CoachCourseDialogTarget) => void) | null
>(null);

function isModifierClick(event: MouseEvent<HTMLElement>): boolean {
  return (
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  );
}

/** Resolve the current shared version, never a stale conversation tool snapshot. */
export async function resolveCoachCourseDetail(
  client: QueryClient,
  target: CourseTarget,
) {
  if (target.id.startsWith("independent-draft:")) {
    const draft = await client.fetchQuery({
      queryKey: [
        "independent-workout-draft",
        target.id.slice("independent-draft:".length),
      ],
      queryFn: () =>
        fetchIndependentWorkoutDraft(
          target.id.slice("independent-draft:".length),
        ),
    });
    if (draft.calendarWorkout)
      return { workout: draft.calendarWorkout, readOnly: true };
    throw new Error("Course preview is unavailable");
  }
  const active = await client.ensureQueryData({
    queryKey: queryKeys.plans.active(),
    queryFn: getActivePlan,
  });
  const planId = active?.plan?.id;
  if (!planId) throw new Error("The current plan is unavailable");
  const draft = await client.fetchQuery(
    calendarWorkingDraftQueryOptions(planId),
  );
  const before = draft?.workouts[target.id] as PlanWorkout | undefined;
  const after = draft?.afterWorkouts?.[target.id] as PlanWorkout | undefined;
  if (before || after) {
    const workout =
      target.side === "before" ? (before ?? after!) : (after ?? before!);
    return {
      workout: target.date
        ? { ...workout, scheduledDate: target.date }
        : workout,
      readOnly: true,
    };
  }
  const decisions = await client.fetchQuery({
    queryKey: ["coach-pending-course-changes"],
    queryFn: fetchPendingCourseChanges,
  });
  const version = decisions
    .map((decision) => decision.calendarCourseVersions?.[target.id])
    .find(Boolean);
  if (version) {
    const workout =
      target.side === "before"
        ? (version.before ?? version.after)
        : (version.after ?? version.before);
    if (!workout) throw new Error("Course preview is unavailable");
    return { workout, readOnly: true };
  }
  const addition = decisions
    .flatMap((decision) => decision.calendarWorkouts ?? [])
    .find((workout) => workout.id === target.id);
  if (addition) return { workout: addition, readOnly: true };
  if (
    target.id.startsWith("coach-decision:") ||
    decisions.some((decision) => {
      const presentation = decision.payload.presentation as
        | { rows?: Array<{ candidateKey?: string }> }
        | undefined;
      return presentation?.rows?.some((row) => row.candidateKey === target.id);
    })
  )
    throw new Error("Course preview is unavailable");
  const workout = await getPlanWorkoutDetail(planId, target.id, {
    suppressErrorToast: true,
  });
  if (!workout) throw new Error("Course details are unavailable");
  return { workout, readOnly: false };
}

export function CoachCourseDetailProvider({
  mode,
  children,
  onAskCoach,
}: {
  mode: "page" | "embedded";
  children: ReactNode;
  onAskCoach?: (prompt: string) => void;
}) {
  const [target, setTarget] = useState<CourseTarget | null>(null);
  const [activeTab, setActiveTab] =
    useState<CalendarWorkoutInspectorTab>("general");
  const [linkedActivity, setLinkedActivity] =
    useState<CalendarWorkoutLinkedActivityMeta | null>(null);
  const openTarget = useCallback((next: CourseTarget | null) => {
    setTarget(next);
    setActiveTab("general");
    setLinkedActivity(null);
  }, []);
  const client = useQueryClient();
  const detailHost = useCoachDetailHost();
  const schedulePreview = useContext(CoachSchedulePreviewContext);
  const dismissSidePanel = useContext(CoachSidePanelDismissContext);
  const t = useTranslations("CalendarExperience");
  const tWorkspace = useTranslations("AiCoachPage.workspace");
  const tMobile = useTranslations("MobileCalendarTimeline");

  const query = useQuery({
    queryKey: ["coach-course-detail", target?.id, target?.side, target?.date],
    queryFn: () => resolveCoachCourseDetail(client, target!),
    enabled: Boolean(target),
    retry: false,
    meta: { errorSurface: "inline" },
  });

  const rawDate =
    target?.date?.trim().slice(0, 10) ||
    query.data?.workout.scheduledDate?.trim().slice(0, 10) ||
    undefined;
  const effectiveDate = isCalendarDate(rawDate) ? rawDate : undefined;
  const calendarHref = effectiveDate
    ? buildCalendarDateHref(effectiveDate)
    : null;
  const primaryLink = query.data?.workout
    ? primaryWorkoutActivity(query.data.workout)
    : undefined;
  const effectiveActivity: CalendarWorkoutLinkedActivityMeta | null =
    linkedActivity ??
    (primaryLink?.activity?.hashId
      ? {
          hashId: primaryLink.activity.hashId,
          title: primaryLink.activity.title ?? undefined,
        }
      : null);
  const showActivityFooter =
    activeTab === "activity" && Boolean(effectiveActivity?.hashId);
  const openCalendarInSplit =
    detailHost.host === "coach-page" &&
    Boolean(detailHost.openCalendar || schedulePreview?.openPublishedCalendar);
  const openActivityInSplit =
    detailHost.host === "coach-page" && Boolean(detailHost.openActivity);
  const courseRef = target?.id
    ? { id: target.id, side: target.side }
    : undefined;
  const targetKey = target
    ? `${target.id}:${target.side}:${target.date ?? ""}`
    : "none";

  return (
    <CoachCourseDialogContext.Provider value={openTarget}>
    <CourseDetailContext.Provider value={mode === "page" ? openTarget : null}>
      {children}
      <Dialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open) openTarget(null);
        }}
      >
        <DialogContent
          desktopLayout="workspace"
          showFallbackTitle={false}
          showCloseButton={!query.data?.readOnly}
          aria-describedby={undefined}
          className="@container/workout-inspector flex h-[46rem] max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-t-popover bg-popover p-0 pb-safe shadow-popover pc:w-[400px] pc:max-w-[calc(100vw-2rem)] pc:rounded-overlay pc:p-0 pc:pb-0"
        >
          <div
            aria-hidden="true"
            className="mx-auto mb-1 mt-3 h-1 w-9 shrink-0 rounded-full bg-muted-foreground/25 pc:hidden"
          />
          <DialogTitle className="sr-only">
            {query.data?.workout.name || t("workoutDetails")}
          </DialogTitle>
          {target && query.data ? (
            <>
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {query.data.readOnly ? (
                  <CalendarWorkoutPreviewDetails
                    key={targetKey}
                    workout={query.data.workout}
                    hasExternalFooter
                    onTabChange={setActiveTab}
                    onLinkedActivityChange={setLinkedActivity}
                    onAskCoach={onAskCoach}
                    onClose={() => openTarget(null)}
                  />
                ) : (
                  <CalendarWorkoutInspector
                    key={targetKey}
                    workout={query.data.workout}
                    reserveCloseSpace
                    hasExternalFooter
                    onTabChange={setActiveTab}
                    onLinkedActivityChange={setLinkedActivity}
                    onAskCoach={onAskCoach}
                    onClose={() => openTarget(null)}
                    onDeleted={() => openTarget(null)}
                  />
                )}
              </div>
              {showActivityFooter && effectiveActivity ? (
                <div
                  data-coach-course-detail-footer=""
                  data-coach-course-detail-footer-action="activity"
                  className="flex shrink-0 items-center justify-end bg-popover px-4 py-3 shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.08)] dark:shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.32)]"
                >
                  {openActivityInSplit ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="w-full gap-2 font-medium"
                      onClick={() => {
                        openTarget(null);
                        detailHost.openActivity?.(
                          effectiveActivity.hashId,
                          effectiveActivity.title,
                        );
                      }}
                    >
                      <HugeIcon
                        icon={ArrowUpRight01Icon}
                        aria-hidden="true"
                        className="size-4"
                      />
                      <span>{tMobile("viewFullActivity")}</span>
                    </Button>
                  ) : (
                    <Button
                      asChild
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="w-full gap-2 font-medium"
                    >
                      <Link
                        href={`/activities/${encodeURIComponent(effectiveActivity.hashId)}`}
                        onClick={(event) => {
                          openTarget(null);
                          if (
                            detailHost.openActivity &&
                            !isModifierClick(event)
                          ) {
                            event.preventDefault();
                            detailHost.openActivity(
                              effectiveActivity.hashId,
                              effectiveActivity.title,
                            );
                            return;
                          }
                          if (detailHost.host === "coach-side-panel") {
                            dismissSidePanel?.();
                          }
                        }}
                      >
                        <HugeIcon
                          icon={ArrowUpRight01Icon}
                          aria-hidden="true"
                          className="size-4"
                        />
                        <span>{tMobile("viewFullActivity")}</span>
                      </Link>
                    </Button>
                  )}
                </div>
              ) : calendarHref && effectiveDate ? (
                <div
                  data-coach-course-detail-footer=""
                  data-coach-course-detail-footer-action="calendar"
                  className="flex shrink-0 items-center justify-end bg-popover px-4 py-3 shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.08)] dark:shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.32)]"
                >
                  {openCalendarInSplit ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="w-full gap-2 font-medium"
                      onClick={() => {
                        openTarget(null);
                        if (detailHost.openCalendar) {
                          detailHost.openCalendar(effectiveDate, courseRef);
                        } else {
                          schedulePreview?.openPublishedCalendar?.(
                            "",
                            effectiveDate,
                          );
                        }
                      }}
                    >
                      <HugeIcon
                        icon={Calendar03Icon}
                        aria-hidden="true"
                        className="size-4"
                      />
                      <span>{tWorkspace("openCalendar")}</span>
                    </Button>
                  ) : (
                    <Button
                      asChild
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="w-full gap-2 font-medium"
                    >
                      <Link
                        href={calendarHref}
                        onClick={(event) => {
                          openTarget(null);
                          if (
                            detailHost.openCalendar &&
                            !isModifierClick(event)
                          ) {
                            event.preventDefault();
                            detailHost.openCalendar(effectiveDate, courseRef);
                            return;
                          }
                          coachWorkspaceBridge.setFocusDate(
                            effectiveDate,
                            courseRef,
                          );
                          if (detailHost.host === "coach-side-panel") {
                            dismissSidePanel?.();
                          }
                        }}
                      >
                        <HugeIcon
                          icon={Calendar03Icon}
                          aria-hidden="true"
                          className="size-4"
                        />
                        <span>{tWorkspace("openCalendar")}</span>
                      </Link>
                    </Button>
                  )}
                </div>
              ) : null}
            </>
          ) : query.isError ? (
            <div className="p-4">
              <LoadErrorState
                compact
                retrying={query.isFetching}
                onRetry={() => void query.refetch()}
              />
            </div>
          ) : (
            <div
              role="status"
              className="m-4 h-24 animate-pulse rounded-card bg-surface"
            />
          )}
        </DialogContent>
      </Dialog>
    </CourseDetailContext.Provider>
    </CoachCourseDialogContext.Provider>
  );
}

export function CoachCourseChangeTarget({
  workoutId,
  date,
  side = "after",
  children,
  ...appearance
}: {
  workoutId?: string;
  date?: string | null;
  side?: "before" | "after";
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  "aria-label"?: string;
}) {
  const open = useContext(CourseDetailContext);
  const schedulePreview = useContext(CoachSchedulePreviewContext);
  const panel = useCoachPanel();
  const desktop = usePcViewport();
  const contentId = useId();
  const control = {
    "data-tap-feedback": "false" as const,
    className:
      "absolute inset-0 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    "aria-label": appearance["aria-label"],
    "aria-labelledby": appearance["aria-label"] ? undefined : contentId,
  };
  const interactive =
    isCalendarDate(date) &&
    Boolean(
      (open && (workoutId || schedulePreview?.openPublishedCalendar)) || !open,
    );
  return (
    <article
      className={`relative ${interactive ? "tap-feedback " : ""}${appearance.className ?? ""}`}
      style={appearance.style}
    >
      <div id={contentId}>{children}</div>
      {isCalendarDate(date) ? (
        open && workoutId ? (
          <button
            {...control}
            type="button"
            onClick={() => open({ id: workoutId, date, side })}
          />
        ) : open && schedulePreview?.openPublishedCalendar ? (
          <button
            {...control}
            type="button"
            onClick={() => schedulePreview.openPublishedCalendar?.("", date)}
          />
        ) : open ? null : (
          <Link
            {...control}
            href={buildCalendarDateHref(date)}
            onClick={(event) => {
              coachWorkspaceBridge.setFocusDate(
                date,
                workoutId ? { id: workoutId, side } : undefined,
              );
              if (desktop === false) panel.setOpen(false);
              if (
                window.location.pathname
                  .replace(/\/$/, "")
                  .endsWith("/calendar")
              )
                event.preventDefault();
            }}
          />
        )
      ) : null}
    </article>
  );
}

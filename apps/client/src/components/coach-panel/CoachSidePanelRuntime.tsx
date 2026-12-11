"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@/i18n/navigation";
import {
  aiCoachMessagesQueryKey,
  fetchCoachSessionMessages,
} from "@/api/ai-coach";
import { markCoachMessagesStale } from "@/app/[locale]/(main)/ai-coach/coach-message-cache";
import { coachRowsToUiMessages } from "@/app/[locale]/(main)/ai-coach/coach-rows-to-ui-messages";
import { CoachRuntimeProvider } from "@/app/[locale]/(main)/ai-coach/coach-runtime-provider";
import { CoachMarkdownSessionIdContext } from "@/app/[locale]/(main)/ai-coach/coach-markdown";
import {
  CoachActivityPreviewContext,
  CoachChartPreviewContext,
  CoachLocalPreviewContext,
  CoachPlanDraftPreviewContext,
  CoachPlanGenerationPreviewContext,
  CoachSchedulePreviewContext,
  type CoachChartView,
  type CoachLocalPreviewTarget,
} from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import type {
  CoachActivityView,
  CoachEntityView,
} from "@shared/ai-coach-schema";
import type { CoachMetricCardDeepLink } from "@shared/coach-metric-card";
import type { CoachRuntimeEntry } from "@/app/[locale]/(main)/ai-coach/coach-runtime-entry";
import { isCalendarDate } from "@shared/plan-calendar";
import { usePcViewport } from "@/hooks/use-mobile";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import { useCoachPanel } from "./CoachPanelProvider";
import { coachWorkspaceBridge } from "./coach-workspace-bridge";

export function resolveSidePanelEntityHref(
  view: CoachActivityView | CoachEntityView,
): string {
  if (
    view.kind === "activity_detail" &&
    typeof view.hashId === "string" &&
    view.hashId.trim()
  ) {
    const base = `/activities/${encodeURIComponent(view.hashId)}`;
    return view.section && view.section !== "overview"
      ? `${base}?section=${encodeURIComponent(view.section)}`
      : base;
  }
  if (view.kind === "plan_detail") {
    return buildCalendarDateHref();
  }
  if (view.kind === "athlete_overview") {
    return "/dashboard";
  }
  return "/";
}

export function resolveSidePanelChartHref(view: {
  measure?: string;
  date?: string;
  source?: string;
}): string {
  const source = String(view.source ?? "")
    .trim()
    .toUpperCase();
  if (source === "HEALTH") {
    return view.date
      ? `/health?date=${encodeURIComponent(view.date)}`
      : "/health";
  }
  const measure = String(view.measure ?? "")
    .trim()
    .toUpperCase();
  if (
    source === "PMC" ||
    ["PMC", "CTL", "ATL", "TSB", "LOAD", "TRAINING_LOAD", "TSS"].includes(
      measure,
    )
  ) {
    return "/metrics/pmc";
  }
  if (["PACE", "CS", "TP", "SPEED", "GAP", "THRESHOLD_PACE"].includes(measure)) {
    return "/metrics/pace";
  }
  if (
    ["POWER", "FTP", "CP", "NP", "IF", "WATTS", "AVG_POWER", "MAX_POWER"].includes(
      measure,
    )
  ) {
    return "/metrics/power";
  }
  if (
    ["HR", "LTHR", "HEART_RATE", "AVG_HR", "MAX_HR", "TRIMP", "HR_ZONES"].includes(
      measure,
    )
  ) {
    return "/metrics/hr";
  }
  return "/analysis";
}

export function resolveSidePanelMetricCardHref(
  deepLink: CoachMetricCardDeepLink,
): { href: string; focusDate?: string } {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(deepLink.params ?? {})) {
    if (typeof value === "string" && value.trim()) {
      params.set(key, value.trim());
    }
  }
  const suffix = params.size > 0 ? `?${params.toString()}` : "";

  switch (deepLink.target) {
    case "pmc":
      return { href: `/metrics/pmc${suffix}` };
    case "pace":
      return { href: `/metrics/pace${suffix}` };
    case "power":
      return { href: `/metrics/power${suffix}` };
    case "hr":
      return { href: `/metrics/hr${suffix}` };
    case "best_distance":
      return { href: `/metrics/pace/best-distance${suffix}` };
    case "activities_stats":
      return { href: `/activities/stats${suffix}` };
    case "health":
      return { href: `/health${suffix}` };
    case "fitness_metric":
      return { href: `/dashboard/fitness-metric${suffix}` };
    case "analysis":
      return { href: `/analysis${suffix}` };
    case "competitions":
      return { href: `/competitions${suffix}` };
    case "activity": {
      const hashId = deepLink.params?.hashId;
      if (hashId) {
        const rest = new URLSearchParams(params);
        rest.delete("hashId");
        const actSuffix = rest.size > 0 ? `?${rest.toString()}` : "";
        return { href: `/activities/${encodeURIComponent(hashId)}${actSuffix}` };
      }
      return { href: `/activities${suffix}` };
    }
    case "calendar": {
      const date = deepLink.params?.date;
      return {
        href: buildCalendarDateHref(date),
        focusDate: isCalendarDate(date) ? date : undefined,
      };
    }
  }
}

export function resolveSidePanelLocalHref(
  target?: CoachLocalPreviewTarget,
): { href: string; focusDate?: string } {
  if (!target) {
    return { href: "/analysis" };
  }
  switch (target.kind) {
    case "metric_card":
      return resolveSidePanelMetricCardHref(target.deepLink);
    case "chart":
      return {
        href: resolveSidePanelChartHref({
          measure: target.measure,
          date: target.date,
          source: target.source,
        }),
      };
    case "health":
      return {
        href: target.date
          ? `/health?date=${encodeURIComponent(target.date)}`
          : "/health",
      };
    case "fitness_metrics":
      return { href: "/dashboard/fitness-metric" };
    case "competitions":
      return { href: "/competitions" };
    case "athlete_memory":
      return { href: "/account/athlete-memory" };
    case "day_markers":
      return {
        href: buildCalendarDateHref(target.date),
        focusDate: target.date,
      };
  }
}

export default function CoachSidePanelRuntime({
  sid,
  entry,
  visible = true,
  onPersistSid,
}: {
  sid: string;
  entry?: CoachRuntimeEntry;
  visible?: boolean;
  onPersistSid: (nextSid: string) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const panel = useCoachPanel();
  const desktop = usePcViewport();
  const sessionReady = panel.sessionReady !== false;
  const messagesQuery = useQuery({
    queryKey: aiCoachMessagesQueryKey(sid),
    queryFn: ({ signal }) => fetchCoachSessionMessages(sid, signal),
    enabled: visible && sessionReady && Boolean(sid),
    staleTime: 30_000,
    retry: false,
  });
  const wasVisibleRef = useRef(visible);
  useEffect(() => {
    if (wasVisibleRef.current && !visible && sid) {
      void markCoachMessagesStale(queryClient, sid);
    }
    wasVisibleRef.current = visible;
  }, [queryClient, sid, visible]);
  const initialMessages = useMemo(
    () => coachRowsToUiMessages(messagesQuery.data ?? []),
    [messagesQuery.data],
  );
  const waitingForFreshMessages =
    messagesQuery.isFetching &&
    (messagesQuery.data === undefined || messagesQuery.isStale);
  const loadedForSid =
    !visible || !sessionReady
      ? false
      : !waitingForFreshMessages &&
        (messagesQuery.isFetched ||
          messagesQuery.data !== undefined ||
          messagesQuery.isError);

  const closePanelIfNarrow = useCallback(() => {
    if (desktop === false) {
      panel.setOpen(false);
    }
  }, [desktop, panel]);

  const openCalendarPage = useCallback(
    (date?: string) => {
      const validDate = isCalendarDate(date) ? date : undefined;
      if (validDate) {
        coachWorkspaceBridge.setFocusDate(validDate);
      }
      closePanelIfNarrow();
      const onCalendar =
        typeof window !== "undefined" &&
        window.location.pathname.replace(/\/$/, "").endsWith("/calendar");
      if (!onCalendar) {
        router.push(buildCalendarDateHref(validDate));
      }
    },
    [closePanelIfNarrow, router],
  );

  const openPlanPage = useCallback(() => {
    closePanelIfNarrow();
    router.push(buildCalendarDateHref());
  }, [closePanelIfNarrow, router]);

  const schedulePreviewValue = useMemo(
    () => ({
      open: (_id: string, date?: string) => openCalendarPage(date),
      openAdjustment: (_id: string, date?: string) => openCalendarPage(date),
      openPublishedCalendar: (_id: string, date?: string) =>
        openCalendarPage(date),
      cancelledDecisionId: null,
      initialMove: undefined,
      confirmInPreview: false,
    }),
    [openCalendarPage],
  );

  const openEntityPage = useCallback(
    (view: CoachActivityView | CoachEntityView) => {
      closePanelIfNarrow();
      router.push(resolveSidePanelEntityHref(view));
    },
    [closePanelIfNarrow, router],
  );

  const openChartPage = useCallback(
    (view: CoachChartView) => {
      closePanelIfNarrow();
      router.push(resolveSidePanelChartHref(view));
    },
    [closePanelIfNarrow, router],
  );

  const openLocalPage = useCallback(
    (
      _id: string,
      _title: string,
      _content: unknown,
      target?: CoachLocalPreviewTarget,
    ) => {
      const resolved = resolveSidePanelLocalHref(target);
      if (resolved.focusDate) {
        coachWorkspaceBridge.setFocusDate(resolved.focusDate);
      }
      closePanelIfNarrow();
      const onCalendar =
        Boolean(resolved.focusDate) &&
        typeof window !== "undefined" &&
        window.location.pathname.replace(/\/$/, "").endsWith("/calendar");
      if (!onCalendar) {
        router.push(resolved.href);
      }
    },
    [closePanelIfNarrow, router],
  );

  const openDraftCalendarPage = useCallback(
    () => openCalendarPage(),
    [openCalendarPage],
  );

  const handlePlanApplied = useCallback(() => {
    void invalidateAfterPlanMutation(queryClient);
  }, [queryClient]);

  if (!visible) {
    return null;
  }

  if (!loadedForSid) {
    return (
      <div className="flex flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
        ...
      </div>
    );
  }

  return (
    <CoachMarkdownSessionIdContext.Provider value={sid}>
      <CoachSchedulePreviewContext.Provider value={schedulePreviewValue}>
        <CoachPlanDraftPreviewContext.Provider value={openDraftCalendarPage}>
          <CoachPlanGenerationPreviewContext.Provider value={openPlanPage}>
            <CoachActivityPreviewContext.Provider value={openEntityPage}>
              <CoachChartPreviewContext.Provider value={openChartPage}>
                <CoachLocalPreviewContext.Provider value={openLocalPage}>
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    <CoachRuntimeProvider
                      key={`${sid}:${panel.runtimeRevision ?? 0}`}
                      sid={sid}
                      initialMessages={initialMessages}
                      variant="embedded"
                      containerSurface="sidebar"
                      enableUrlSeed={false}
                      pendingChangesEnabled={visible}
                      persistSid={onPersistSid}
                      entry={entry}
                      onConsumeEntry={panel.clearEntry}
                      onPlanApplied={handlePlanApplied}
                    />
                  </div>
                </CoachLocalPreviewContext.Provider>
              </CoachChartPreviewContext.Provider>
            </CoachActivityPreviewContext.Provider>
          </CoachPlanGenerationPreviewContext.Provider>
        </CoachPlanDraftPreviewContext.Provider>
      </CoachSchedulePreviewContext.Provider>
    </CoachMarkdownSessionIdContext.Provider>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@/i18n/navigation";
import {
  aiCoachMessagesQueryKey,
  fetchCoachSessionMessages,
} from "@/api/ai-coach";
import { useAiDataConsent } from "@/api/ai-data-consent";
import {
  isSelfHostRuntime,
  runtimeCapabilityAvailable,
  useIsAiDataConsentRequired,
  useRuntimeCapabilities,
} from "@/api/runtime-capabilities";
import { DesktopCoachCapabilityState } from "@/app/[locale]/(main)/ai-coach/desktop-coach-capability-state";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { markCoachMessagesStale } from "@/app/[locale]/(main)/ai-coach/coach-message-cache";
import { coachRowsToUiMessages } from "@/app/[locale]/(main)/ai-coach/coach-rows-to-ui-messages";
import { CoachRuntimeProvider } from "@/app/[locale]/(main)/ai-coach/coach-runtime-provider";
import { CoachMarkdownSessionIdContext } from "@/app/[locale]/(main)/ai-coach/coach-markdown";
import {
  CoachActivityPreviewContext,
  CoachChartPreviewContext,
  CoachDetailHostContext,
  CoachInternalLinkContext,
  CoachLocalPreviewContext,
  CoachPlanDraftPreviewContext,
  CoachPlanGenerationPreviewContext,
  CoachSchedulePreviewContext,
  CoachSidePanelDismissContext,
  type CoachChartView,
  type CoachDetailHostContextValue,
  type CoachLocalPreviewTarget,
} from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import { calendarToday } from "@/app/[locale]/(main)/calendar/components/calendar-move-model";
import type {
  CoachActivityView,
  CoachEntityView,
} from "@shared/ai-coach-schema";
import type { CoachActivityPreviewView } from "@/app/[locale]/(main)/ai-coach/coach-activity-preview";
import type { CoachMetricCardDeepLink } from "@shared/coach-metric-card";
import type { CoachRuntimeEntry } from "@/app/[locale]/(main)/ai-coach/coach-runtime-entry";
import { isCalendarDate } from "@shared/plan-calendar";
import { usePcViewport } from "@/hooks/use-mobile";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import { useCoachPanel } from "./CoachPanelProvider";
import { coachWorkspaceBridge } from "./coach-workspace-bridge";

export function resolveSidePanelEntityHref(
  view: CoachActivityView | CoachActivityPreviewView | CoachEntityView,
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
    return buildCalendarDateHref(view.startDate ?? undefined);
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
    return buildHomeSectionHref("health", { date: view.date, metric: view.measure });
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
  return "/dashboard";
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
      return { href: buildHomeSectionHref("health", deepLink.params) };
    case "fitness_metric": {
      const zoneTab = deepLink.params?.zoneTab ?? (deepLink.params?.tab === "zones" ? "pace" : undefined);
      if (zoneTab) {
        const zoneParams = new URLSearchParams();
        zoneParams.set("zoneTab", zoneTab);
        if (deepLink.params?.sport) zoneParams.set("sport", deepLink.params.sport);
        return { href: `/account?${zoneParams.toString()}#zones` };
      }
      return { href: buildHomeSectionHref("fitness-metric", deepLink.params) };
    }
    case "analysis":
      return { href: `/dashboard${suffix}` };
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
    return { href: "/dashboard" };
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
      return { href: buildHomeSectionHref("health", { date: target.date }) };
    case "fitness_metrics":
      return { href: buildHomeSectionHref("fitness-metric") };
    case "training_zones": {
      const params = new URLSearchParams();
      if (target.tab) params.set("zoneTab", target.tab);
      if (target.sport?.trim()) params.set("sport", target.sport.trim().toUpperCase());
      const query = params.size > 0 ? `?${params.toString()}` : "";
      return { href: `/account${query}#zones` };
    }
    case "competitions": {
      const params = new URLSearchParams();
      if (target.eventId?.trim()) params.set("eventId", target.eventId.trim());
      if (target.year?.trim()) params.set("year", target.year.trim());
      const query = params.size > 0 ? `?${params.toString()}` : "";
      return { href: `/competitions${query}` };
    }
    case "athlete_memory":
      return { href: "/account/athlete-memory" };
    case "day_markers":
      return {
        href: buildCalendarDateHref(target.date),
        focusDate: isCalendarDate(target.date) ? target.date : undefined,
      };
    case "activities": {
      const hashId = target.hashId?.trim();
      return {
        href: hashId ? `/activities/${encodeURIComponent(hashId)}` : "/activities",
      };
    }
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
  const publicDemo = usePublicDemo();
  const consentRequired = useIsAiDataConsentRequired();
  const runtime = useRuntimeCapabilities();
  const isSelfHost = isSelfHostRuntime(runtime.data);
  const aiCapability = runtime.data?.capabilities.ai;
  const selfHostAiUnavailable =
    isSelfHost &&
    !runtime.isPending &&
    !runtimeCapabilityAvailable(aiCapability);
  const aiConsent = useAiDataConsent({
    enabled: visible && consentRequired && !publicDemo.active,
  });
  const sessionReady = panel.sessionReady !== false;
  const messagesQuery = useQuery({
    queryKey: aiCoachMessagesQueryKey(sid),
    queryFn: ({ signal }) => fetchCoachSessionMessages(sid, signal),
    enabled: visible && sessionReady && Boolean(sid) && !selfHostAiUnavailable,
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
    (date?: string, course?: { id: string; side?: "before" | "after" }) => {
      const normalized =
        typeof date === "string" ? date.trim().slice(0, 10) : undefined;
      const validDate = isCalendarDate(normalized) ? normalized : undefined;
      const onCalendar =
        typeof window !== "undefined" &&
        window.location.pathname.replace(/\/$/, "").endsWith("/calendar");
      if (validDate) {
        coachWorkspaceBridge.setFocusDate(
          validDate,
          course ? { id: course.id, side: course.side ?? "after" } : undefined,
        );
      } else if (onCalendar) {
        coachWorkspaceBridge.setFocusDate(calendarToday());
      }
      closePanelIfNarrow();
      if (!onCalendar) {
        router.push(buildCalendarDateHref(validDate));
      }
    },
    [closePanelIfNarrow, router],
  );

  const openActivityPage = useCallback(
    (hashId: string) => {
      const normalized = hashId.trim();
      if (!normalized) return;
      closePanelIfNarrow();
      router.push(`/activities/${encodeURIComponent(normalized)}`);
    },
    [closePanelIfNarrow, router],
  );

  const detailHostValue = useMemo<CoachDetailHostContextValue>(
    () => ({
      host: "coach-side-panel",
      showAskCoach: false,
      openCalendar: (date, course) => openCalendarPage(date, course),
      openActivity: (hashId) => openActivityPage(hashId),
    }),
    [openActivityPage, openCalendarPage],
  );

  const openPlanPage = useCallback(() => {
    openCalendarPage();
  }, [openCalendarPage]);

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
    (view: CoachActivityView | CoachActivityPreviewView | CoachEntityView) => {
      if (view.kind === "plan_detail") {
        openCalendarPage(view.startDate ?? undefined);
        return;
      }
      closePanelIfNarrow();
      router.push(resolveSidePanelEntityHref(view));
    },
    [closePanelIfNarrow, openCalendarPage, router],
  );

  const navigateInternal = useCallback(
    (href: string) => {
      try {
        const parsed = new URL(href, "http://localhost");
        if (parsed.pathname.replace(/\/$/, "") === "/calendar") {
          openCalendarPage(parsed.searchParams.get("date") ?? undefined);
          return;
        }
      } catch {
        // Fall through to client router push.
      }
      closePanelIfNarrow();
      router.push(href);
    },
    [closePanelIfNarrow, openCalendarPage, router],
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

  useEffect(() => {
    if (!visible) {
      panel.setRunning?.(false);
    }
    return () => {
      panel.setRunning?.(false);
    };
  }, [panel, visible]);

  if (!visible) {
    return null;
  }

  if (selfHostAiUnavailable) {
    return (
      <DesktopCoachCapabilityState
        capability={aiCapability}
        loading={false}
        onRetry={() => void runtime.refetch()}
      />
    );
  }

  if (!loadedForSid) {
    return (
      <div className="flex flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
        ...
      </div>
    );
  }

  return (
    <CoachDetailHostContext.Provider value={detailHostValue}>
    <CoachMarkdownSessionIdContext.Provider value={sid}>
      <CoachSidePanelDismissContext.Provider value={closePanelIfNarrow}>
      <CoachInternalLinkContext.Provider value={navigateInternal}>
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
                        aiConsentGranted={
                          publicDemo.active || !consentRequired
                            ? true
                            : aiConsent.data?.granted
                        }
                        persistSid={onPersistSid}
                        entry={entry}
                        onConsumeEntry={panel.clearEntry}
                        onPlanApplied={handlePlanApplied}
                        onRunningChange={panel.setRunning}
                      />
                    </div>
                  </CoachLocalPreviewContext.Provider>
                </CoachChartPreviewContext.Provider>
              </CoachActivityPreviewContext.Provider>
            </CoachPlanGenerationPreviewContext.Provider>
          </CoachPlanDraftPreviewContext.Provider>
        </CoachSchedulePreviewContext.Provider>
      </CoachInternalLinkContext.Provider>
      </CoachSidePanelDismissContext.Provider>
    </CoachMarkdownSessionIdContext.Provider>
    </CoachDetailHostContext.Provider>
  );
}

function buildHomeSectionHref(
  section: "health" | "fitness-metric",
  extraParams?: Record<string, string | undefined>,
): string {
  const params = new URLSearchParams();
  params.set("section", section);
  if (extraParams) {
    for (const [key, value] of Object.entries(extraParams)) {
      if (key === "section") continue;
      if (typeof value === "string" && value.trim()) {
        params.set(key, value.trim());
      }
    }
  }
  return `/?${params.toString()}`;
}

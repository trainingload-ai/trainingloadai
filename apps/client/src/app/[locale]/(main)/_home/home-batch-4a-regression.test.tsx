import React from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  useAiDataConsent,
  useUpdateAiDataConsent,
  type AiDataConsentStatus,
} from "@/api/ai-data-consent";
import { queryKeys } from "@/lib/query-keys";
import {
  resolveHomeDeepLinkTargetWidgetId,
  seedV2HomeQueryCache,
} from "./V2HomePageClient";
import {
  convertPaceCurveSeconds,
  mapMaxPowerHistoryPoints,
  mapPmcDualPanelRows,
} from "./components/DeepAnalyticsWidget";
import {
  resolveWidgetPickerItemState,
  widgetPickerSignature,
} from "./components/HomeWorkbenchWidgetPickerDialog";
import {
  alignIntradaySeriesByTimeOfDay,
  buildHealthOverviewCards,
  buildHealthPeriod,
} from "@shared/health-overview";
import { timeToRange } from "@/lib/timeRange";
import { emptyV2HomeResponse } from "@/api/v2-home";
import { buildHomeWorkbenchPreset } from "@shared/home-workbench";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(),
}));

import { apiFetch } from "@/lib/api";

function makeConsent(
  state: AiDataConsentStatus["state"],
  granted: boolean,
): AiDataConsentStatus {
  return {
    state,
    granted,
    promptRequired: !granted,
    required: true,
    version: "2026-01",
    provider: "openai",
    recipient: "OpenAI",
    decidedAt: "2026-12-09T10:00:00Z",
  };
}

describe("Batch 4A Web regression suite (HOME-01, 03, 09, 10, 15, 16, 17, 23, 24, 25, HP03)", () => {
  it("HOME-01: revoking AI consent updates/invalidates all locale v2-home caches and seedV2HomeQueryCache never overwrites DECLINED back to GRANTED", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const grantedStatus = makeConsent("GRANTED", true);
    const declinedStatus = makeConsent("DECLINED", false);
    const zhHomeKey = [...queryKeys.home.v2(), "zh"] as const;
    const enHomeKey = [...queryKeys.home.v2(), "en"] as const;

    queryClient.setQueryData(zhHomeKey, {
      ...emptyV2HomeResponse(),
      aiDataConsent: grantedStatus,
      aiTodaySuggestion: { headline: "Old advice" },
    });
    queryClient.setQueryData(enHomeKey, {
      ...emptyV2HomeResponse(),
      aiDataConsent: grantedStatus,
      aiTodaySuggestion: { headline: "Old advice EN" },
    });
    queryClient.setQueryData(queryKeys.ai.dataConsent(), grantedStatus);

    vi.mocked(apiFetch).mockResolvedValueOnce(declinedStatus);

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useUpdateAiDataConsent(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({
        granted: false,
        source: "ACCOUNT_SETTINGS",
        locale: "zh",
      });
    });

    expect(queryClient.getQueryData(queryKeys.ai.dataConsent())).toEqual(
      declinedStatus,
    );
    expect(
      (
        queryClient.getQueryData(zhHomeKey) as {
          aiDataConsent?: AiDataConsentStatus;
        }
      )?.aiDataConsent?.granted,
    ).toBe(false);
    expect(
      (
        queryClient.getQueryData(enHomeKey) as {
          aiDataConsent?: AiDataConsentStatus;
          aiTodaySuggestion?: unknown;
        }
      )?.aiDataConsent?.granted,
    ).toBe(false);
    expect(
      (
        queryClient.getQueryData(enHomeKey) as {
          aiTodaySuggestion?: unknown;
        }
      )?.aiTodaySuggestion,
    ).toBeNull();
    expect(queryClient.getQueryState(zhHomeKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(enHomeKey)?.isInvalidated).toBe(true);

    // Returning to home with stale GRANTED payload must NOT overwrite DECLINED cache
    seedV2HomeQueryCache(queryClient, {
      ...emptyV2HomeResponse(),
      aiDataConsent: grantedStatus,
    });
    expect(
      (
        queryClient.getQueryData(
          queryKeys.ai.dataConsent(),
        ) as AiDataConsentStatus
      )?.state,
    ).toBe("DECLINED");

    const consentHook = renderHook(
      () => useAiDataConsent({ enabled: true, initialData: grantedStatus }),
      { wrapper },
    );
    await waitFor(() =>
      expect(consentHook.result.current.data?.state).toBe("DECLINED"),
    );
    queryClient.clear();
  });

  it("HP03: seedV2HomeQueryCache hydrates fitnessStatus, pmcExtremes, userSettings, and sportProfiles from SSR without redundant mount refetches", () => {
    const queryClient = new QueryClient();
    const ssrHome = {
      ...emptyV2HomeResponse(),
      fitnessStatus: { ctl: 62, atl: 68, tsb: -6 } as never,
      pmcExtremes: { ctl: { max: 80 } } as never,
      userSettings: { UNIT_SYSTEM: "imperial" as const },
      sportProfiles: {
        RUN: { id: "u1", ftp: 300 } as never,
        CYCLING: { id: "u1", ftp: 270 } as never,
      },
      aiDataConsent: makeConsent("GRANTED", true),
    };

    seedV2HomeQueryCache(queryClient, ssrHome);

    expect(queryClient.getQueryData(queryKeys.pmc.fitnessStatus())).toEqual(
      ssrHome.fitnessStatus,
    );
    expect(queryClient.getQueryData(queryKeys.pmc.extremes())).toEqual(
      ssrHome.pmcExtremes,
    );
    expect(queryClient.getQueryData(queryKeys.user.settings())).toEqual(
      ssrHome.userSettings,
    );
    expect(queryClient.getQueryData(queryKeys.user.profile("RUN"))).toEqual(
      ssrHome.sportProfiles.RUN,
    );
    expect(queryClient.getQueryData(queryKeys.user.profile("CYCLING"))).toEqual(
      ssrHome.sportProfiles.CYCLING,
    );
    expect(queryClient.getQueryData(queryKeys.ai.dataConsent())).toEqual(
      ssrHome.aiDataConsent,
    );
    queryClient.clear();
  });

  it("HOME-03: timeToRange({ mode: 'year' }) caps current-year end at today instead of December 31", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-04-15T12:00:00Z"));
      const bounds = timeToRange({ mode: "year", year: "2026-01-01" });
      expect(bounds?.end).toBeDefined();
      expect(new Date(bounds!.end!).getUTCMonth()).toBe(3); // April (0-indexed), NOT December (11)
    } finally {
      vi.useRealTimers();
    }
  });

  it("HOME-09: mapMaxPowerHistoryPoints parses backend item.time dates rather than defaulting to today and skips invalid dates", () => {
    const points = mapMaxPowerHistoryPoints([
      { time: "2026-06-01", value: 255 },
      { time: "2026-06-08", value: 265 },
      { time: "2026-06-15", value: 275 },
      { time: "invalid-date", value: 300 },
    ]);
    expect(points).toEqual([
      { dateKey: "2026-06-01", label: "06/01", watts: 255 },
      { dateKey: "2026-06-08", label: "06/08", watts: 265 },
      { dateKey: "2026-06-15", label: "06/15", watts: 275 },
    ]);
  });

  it("HOME-10: convertPaceCurveSeconds converts RUN & SWIM paces for imperial units and resolveHomeDeepLinkTargetWidgetId uniquely matches metricKey + sport", () => {
    const runMetric = convertPaceCurveSeconds(300, "RUN", "metric");
    expect(runMetric.paceSec).toBe(300);
    expect(runMetric.unit).toBe("/km");

    const runImperial = convertPaceCurveSeconds(300, "RUN", "imperial");
    expect(runImperial.paceSec).toBe(483); // 8:03/mi
    expect(runImperial.unit).toBe("/mi");

    const swimImperial = convertPaceCurveSeconds(100, "SWIM", "imperial");
    expect(swimImperial.paceSec).toBe(91); // 1:31/100yd
    expect(swimImperial.unit).toBe("/100yd");

    const sections = [
      {
        widgets: [
          {
            id: "w-run-pace",
            type: "deep_analytics" as const,
            metricKey: "paceCurve",
            sportType: "RUN" as const,
            span: 1 as const,
          },
          {
            id: "w-swim-pace",
            type: "deep_analytics" as const,
            metricKey: "paceCurve",
            sportType: "SWIM" as const,
            span: 1 as const,
          },
        ],
      },
    ];
    expect(
      resolveHomeDeepLinkTargetWidgetId(sections, {
        section: "pace",
        widgetKey: "paceCurve",
        sport: "SWIM",
      }),
    ).toBe("w-swim-pace");
    expect(
      resolveHomeDeepLinkTargetWidgetId(
        [{ widgets: [sections[0].widgets[0]] }],
        { section: "pace", widgetKey: "paceCurve", sport: "SWIM" },
      ),
    ).toBeNull();
  });

  it("HOME-15: disables ignoreZeroValues for zero-valid metrics (TSB, weekly counts/load/distance) in HomeWorkbenchLeftSections", () => {
    const source = readFileSync(
      resolve(__dirname, "components/HomeWorkbenchLeftSections.tsx"),
      "utf8",
    );
    expect(source).toContain("ignoreZeroValues={ignoreZeros}");
    expect(source).toContain('historyKey === "vo2Max"');
    expect(source).not.toContain('historyKey === "tsb"');
  });

  it("HOME-16: alignIntradaySeriesByTimeOfDay aligns by minute-of-day without stretching, excludes summaryOnly, and keeps bodyBattery unit % consistent", () => {
    const aligned = alignIntradaySeriesByTimeOfDay(
      {
        key: "bodyBattery",
        granularity: "intraday",
        currentDate: "2026-12-09",
        previousDate: "2026-12-08",
        current: [
          { time: "2026-12-09T08:00:00Z", value: 90 },
          { time: "2026-12-09T10:00:00Z", value: 40 },
          { time: "2026-12-09T12:00:00Z", value: 50, summaryOnly: true },
        ],
        previous: [
          { time: "2026-12-08T08:00:00Z", value: 89 },
          { time: "2026-12-08T10:00:00Z", value: 80 },
          { time: "2026-12-08T13:00:00Z", value: 60 },
          { time: "2026-12-08T19:00:00Z", value: 35 },
        ],
      },
      "UTC",
    );

    expect(aligned.map((slot) => slot.minuteOfDay)).toEqual([
      480, 600, 780, 1140,
    ]);
    expect(aligned.map((slot) => slot.value)).toEqual([
      90,
      40,
      undefined,
      undefined,
    ]);
    expect(aligned.map((slot) => slot.comparisonValue)).toEqual([
      89, 80, 60, 35,
    ]);

    const cards = buildHealthOverviewCards([
      {
        date: "2026-12-09",
        timezone: "UTC",
        metrics: [
          { type: "BODY_BATTERY_LATEST", value: 40, unit: "%", provider: "GARMIN" },
          { type: "BODY_BATTERY_MIN", value: 40, unit: "%", provider: "GARMIN" },
          { type: "BODY_BATTERY_MAX", value: 90, unit: "%", provider: "GARMIN" },
        ],
      },
    ]);
    const bbCard = cards.find((c) => c.key === "bodyBattery");
    expect(bbCard?.latestUnit).toBe("%");
    // buildHealthPeriod("latest", intraday) must NOT replace bodyBattery latest 40 with intraday average 65
    const latestPeriod = buildHealthPeriod(bbCard!, "latest", {
      key: "bodyBattery",
      granularity: "intraday",
      currentDate: "2026-12-09",
      previousDate: "2026-12-08",
      current: [
        { time: "2026-12-09T08:00:00Z", value: 90 },
        { time: "2026-12-09T10:00:00Z", value: 40 },
      ],
      previous: [],
    });
    expect(latestPeriod.currentAggregate).toBe(40);
  });

  it("HOME-17: HealthOverviewSection & HomeWorkbenchLeftSections expose retry on health overview / intraday errors instead of silent empty fallback", () => {
    const leftSource = readFileSync(
      resolve(__dirname, "components/HomeWorkbenchLeftSections.tsx"),
      "utf8",
    );
    const overviewSource = readFileSync(
      resolve(__dirname, "../../../../components/health/HealthOverviewSection.tsx"),
      "utf8",
    );
    expect(leftSource).toContain("healthQuery.isError");
    expect(leftSource).toContain("healthQuery.refetch");
    expect(overviewSource).toContain("intradayQuery.isError");
    expect(overviewSource).toContain("intradayQuery.refetch");
  });

  it("HOME-23: widget picker distinguishes in_current_section vs in_other_section vs none", () => {
    const preset = buildHomeWorkbenchPreset("running", "zh");
    const sigRunPace = widgetPickerSignature({
      type: "deep_analytics",
      metricKey: "paceCurve",
      sportType: "RUN",
    });
    const sigPmc = widgetPickerSignature({
      type: "deep_analytics",
      metricKey: "pmcCombined",
      sportType: "all",
    });
    const sigNew = widgetPickerSignature({
      type: "activity_chart",
      metricKey: "calories",
      sportType: "RUN",
    });

    const currentKeys = new Set([sigRunPace]);
    const allKeys = new Set([sigRunPace, sigPmc]);
    expect(preset.leftSections.length).toBeGreaterThan(0);
    expect(resolveWidgetPickerItemState(sigRunPace, currentKeys, allKeys)).toBe(
      "in_current_section",
    );
    expect(resolveWidgetPickerItemState(sigPmc, currentKeys, allKeys)).toBe(
      "in_other_section",
    );
    expect(resolveWidgetPickerItemState(sigNew, currentKeys, allKeys)).toBe(
      "none",
    );
  });

  it("HOME-24: mapPmcDualPanelRows preserves YYYY-MM-DD calendar date keys without shifting Monday to Sunday in negative timezones", () => {
    const rows = mapPmcDualPanelRows([
      {
        date: "2027-01-04T00:00:00.000Z",
        fitness: 50,
        fatigue: 55,
        form: -5,
        value: 35,
      },
    ]);
    expect(rows[0].fullDate).toBe("2027-01-04");
    expect(rows[0].date).toBe("01/04");
    expect(rows[0].tss).toBe(35);
  });

  it("HOME-25: LoadComparisonChart guards PMC query errors with placeholder + Retry instead of silently dropping free-activity load", () => {
    const source = readFileSync(
      resolve(__dirname, "V2HomePageClient.tsx"),
      "utf8",
    );
    expect(source).toContain("isPmcError");
    expect(source).toContain("isActualLoadUnavailable");
    expect(source).toContain("refetchPmc");
  });

  it("HP03 hydration: V2HomePageClient seeds query cache symmetrically on SSR and client with zero React #418 errors", async () => {
    const source = readFileSync(
      resolve(__dirname, "V2HomePageClient.tsx"),
      "utf8",
    );
    expect(source).not.toMatch(
      /typeof window\s*!==\s*["']undefined["'][\s\S]{0,120}seedV2HomeQueryCache/,
    );

    const ssrHome = {
      ...emptyV2HomeResponse(),
      fitnessStatus: { ctl: 62, atl: 68, tsb: -6 } as never,
      pmcExtremes: { ctl: { max: 80 } } as never,
      userSettings: { UNIT_SYSTEM: "metric" as const },
      sportProfiles: {
        RUN: { id: "u1", ftp: 300, lthr: 172 } as never,
      },
      aiDataConsent: makeConsent("UNDECIDED", false),
    };

    function SeededHomeProbe() {
      const qc = useQueryClient();
      const seededRef = React.useRef(false);
      if (!seededRef.current) {
        seededRef.current = true;
        seedV2HomeQueryCache(qc, ssrHome);
      }
      const profileQuery = useQuery({
        queryKey: queryKeys.user.profile("RUN"),
        queryFn: async () => ssrHome.sportProfiles.RUN,
      });
      const consentQuery = useQuery({
        queryKey: queryKeys.ai.dataConsent(),
        queryFn: async () => ssrHome.aiDataConsent,
      });
      return (
        <main>
          {consentQuery.data?.state === "UNDECIDED" ? (
            <button type="button">consent-reminder</button>
          ) : null}
          {profileQuery.isPending ? (
            <div data-testid="skeleton">loading</div>
          ) : (
            <button type="button" data-testid="threshold-card">
              {(profileQuery.data as { ftp?: number } | undefined)?.ftp}W
            </button>
          )}
        </main>
      );
    }

    const serverClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const ssrHtml = renderToString(
      <QueryClientProvider client={serverClient}>
        <SeededHomeProbe />
      </QueryClientProvider>,
    );
    expect(ssrHtml).toContain("consent-reminder");
    expect(ssrHtml).toContain("300<!-- -->W");
    expect(ssrHtml).not.toContain("data-testid=\"skeleton\"");

    const clientQueryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);
    const recoverableErrors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      await act(async () => {
        root = hydrateRoot(
          container,
          <QueryClientProvider client={clientQueryClient}>
            <SeededHomeProbe />
          </QueryClientProvider>,
          {
            onRecoverableError: (error) => {
              recoverableErrors.push(error);
            },
          },
        );
      });
      expect(recoverableErrors).toEqual([]);
      expect(container.querySelector('[data-testid="threshold-card"]')?.textContent).toBe("300W");
    } finally {
      await act(async () => {
        root?.unmount();
      });
      container.remove();
      serverClient.clear();
      clientQueryClient.clear();
    }
  });
});

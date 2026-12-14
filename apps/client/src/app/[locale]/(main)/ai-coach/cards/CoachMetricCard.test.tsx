import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { CoachMetricCardPayload } from "@shared/coach-metric-card";
import enMessages from "../../../../../../../../packages/messages/client-core/en.json";
import { CoachMetricCard } from "./CoachMetricCard";
import {
  CoachConversationVariantContext,
  CoachLocalPreviewContext,
} from "../coach-preview-panel";
import { CoachReadToolCard } from "../coach-read-tool-cards";
import { resolveSidePanelMetricCardHref } from "@/components/coach-panel/CoachSidePanelRuntime";

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    prefetch: _prefetch,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const samplePmcCard: CoachMetricCardPayload = {
  kind: "coach_metric_card",
  schemaVersion: 1,
  archetype: "dual_panel_pmc",
  metricKey: "pmcCombined",
  title: "Fitness & Load (PMC)",
  requestedRange: { from: "2026-06-01", to: "2026-11-30", days: 183 },
  resolvedRange: { from: "2026-06-01", to: "2026-11-30", days: 183 },
  granularity: "WEEK",
  aggregationMethod: "END_OF_PERIOD_AND_SUM",
  downsampled: true,
  truncationNote: "183-day span automatically aggregated weekly.",
  unitSystem: "metric",
  observedAt: "2026-12-01T00:00:00Z",
  kpis: [
    { key: "ctl", label: "Fitness CTL", value: 64.2, displayValue: "64.2", colorToken: "fitness", priority: "primary" },
    { key: "atl", label: "Fatigue ATL", value: 71.0, displayValue: "71.0", colorToken: "fatigue", priority: "primary" },
    { key: "tsb", label: "Form TSB", value: -6.8, displayValue: "-6.8", colorToken: "form", priority: "secondary" },
    { key: "load", label: "Total Load", value: 9420, displayValue: "9420", unit: "TSS", colorToken: "actual", priority: "secondary" },
  ],
  deepLink: {
    target: "pmc",
    params: { from: "2026-06-01", to: "2026-11-30" },
  },
  provenance: {
    toolName: "pmc.range",
    source: "PMC",
    fingerprint: "fp-pmc-183",
  },
  body: {
    points: [
      { key: "2026-11-16", label: "11/16", ctl: 60.1, atl: 65.0, tsb: -4.9, load: 420 },
      { key: "2026-11-23", label: "11/23", ctl: 64.2, atl: 71.0, tsb: -6.8, load: 480 },
    ],
    optimalTsbBand: [-30, -10],
  },
};

function renderWithIntl(
  ui: React.ReactNode,
  variant: "page" | "embedded",
  openLocal: ReturnType<typeof vi.fn>,
) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <CoachConversationVariantContext.Provider value={variant}>
        <CoachLocalPreviewContext.Provider value={openLocal}>
          {ui}
        </CoachLocalPreviewContext.Provider>
      </CoachConversationVariantContext.Provider>
    </NextIntlClientProvider>,
  );
}

describe("CoachMetricCard", () => {
  it("renders full inline dual-panel chart with 4 KPIs in wide page mode without click-to-navigate action", () => {
    const openLocal = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderWithIntl(<CoachMetricCard payload={samplePmcCard} />, "page", openLocal);

    const article = screen.getByRole("article");
    expect(article.getAttribute("data-density")).toBe("page");
    expect(screen.getByText("Fitness & Load (PMC)")).toBeTruthy();
    expect(screen.getByText(/2026-06-01 – 2026-11-30 · Weekly/)).toBeTruthy();
    expect(screen.getByText("64.2")).toBeTruthy();
    expect(screen.getByText("71.0")).toBeTruthy();
    expect(screen.getByText("-6.8")).toBeTruthy();
    expect(screen.getByText("9420")).toBeTruthy();
    expect(screen.getByTestId("pmc-dual-top-panel")).toBeInTheDocument();
    expect(screen.getByTestId("pmc-dual-bottom-panel")).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: "Expand" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Full analysis" })).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(openLocal).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("renders compact inline chart in 420px embedded side panel mode with <= 3 KPIs and no Full analysis button", () => {
    const openLocal = vi.fn();
    renderWithIntl(<CoachMetricCard payload={samplePmcCard} />, "embedded", openLocal);

    const article = screen.getByRole("article");
    expect(article.getAttribute("data-density")).toBe("embedded");
    expect(screen.getByTestId("pmc-dual-top-panel")).toBeInTheDocument();
    expect(screen.getByTestId("pmc-dual-bottom-panel")).toBeInTheDocument();
    // 4th KPI ("9420") is folded in embedded compact mode
    expect(screen.getByText("64.2")).toBeTruthy();
    expect(screen.getByText("71.0")).toBeTruthy();
    expect(screen.getByText("-6.8")).toBeTruthy();
    expect(screen.queryByText("9420")).toBeNull();

    expect(screen.queryByRole("button", { name: "Full analysis" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Expand" })).toBeNull();
    expect(openLocal).not.toHaveBeenCalled();

    expect(resolveSidePanelMetricCardHref(samplePmcCard.deepLink)).toEqual({
      href: "/metrics/pmc?from=2026-06-01&to=2026-11-30",
    });
    expect(
      resolveSidePanelMetricCardHref({
        target: "health",
        params: { date: "2026-12-09" },
      }),
    ).toEqual({ href: "/?section=health&date=2026-12-09" });
    expect(
      resolveSidePanelMetricCardHref({
        target: "health",
        params: { metric: "sleep", from: "2026-12-01", to: "2026-12-09" },
      }),
    ).toEqual({
      href: "/?section=health&metric=sleep&from=2026-12-01&to=2026-12-09",
    });
    expect(
      resolveSidePanelMetricCardHref({
        target: "fitness_metric",
        params: { metric: "vo2Max" },
      }),
    ).toEqual({ href: "/?section=fitness-metric&metric=vo2Max" });
    expect(
      resolveSidePanelMetricCardHref({
        target: "fitness_metric",
        params: { metric: "ftp", sport: "CYCLING", from: "2026-11-01", to: "2026-12-09" },
      }),
    ).toEqual({
      href: "/?section=fitness-metric&metric=ftp&sport=CYCLING&from=2026-11-01&to=2026-12-09",
    });
    expect(
      resolveSidePanelMetricCardHref({
        target: "fitness_metric",
        params: { zoneTab: "pace", sport: "RUN" },
      }),
    ).toEqual({ href: "/account?zoneTab=pace&sport=RUN#zones" });
  });

  it("renders all remaining 5 archetypes cleanly with zero live fetches", async () => {
    const openLocal = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const cards: CoachMetricCardPayload[] = [
      {
        kind: "coach_metric_card",
        schemaVersion: 1,
        archetype: "time_series_metric",
        metricKey: "totalSets",
        title: "Strength Sets",
        granularity: "DAY",
        aggregationMethod: "SUM",
        downsampled: false,
        unitSystem: "metric",
        observedAt: "2026-12-10T00:00:00Z",
        kpis: [{ key: "sets", label: "Sets", value: 24, displayValue: "24", priority: "primary" }],
        deepLink: { target: "activities_stats", params: { sport: "STRENGTH" } },
        provenance: { toolName: "strength.summary", source: "STRENGTH", fingerprint: "fp-str" },
        body: {
          chartVariant: "stacked_bar",
          valueUnit: "sets",
          valueFormat: "number",
          zeroBaseline: true,
          series: [
            { key: "warmup", label: "Warmup", colorToken: "fitness", role: "stack" },
            { key: "working", label: "Working", colorToken: "fatigue", role: "stack" },
          ],
          buckets: [{ key: "2026-12-10", label: "12/10", values: { warmup: 6, working: 18 } }],
        },
      },
      {
        kind: "coach_metric_card",
        schemaVersion: 1,
        archetype: "curve_profile",
        metricKey: "paceCurve",
        title: "Best Pace Curve",
        granularity: "CATEGORY",
        aggregationMethod: "MIN",
        downsampled: false,
        unitSystem: "metric",
        observedAt: "2026-12-10T00:00:00Z",
        kpis: [{ key: "5k", label: "5k", value: 250, displayValue: "4:10", unit: "/km", priority: "primary" }],
        deepLink: { target: "best_distance", params: { sport: "RUN" } },
        provenance: { toolName: "bests.summary", source: "BESTS", fingerprint: "fp-bests" },
        body: {
          curveVariant: "area",
          yAxisReversed: true,
          valueUnit: "/km",
          valueFormat: "pace_sec",
          segments: [{ key: "5k", label: "5k", value: 250, displayValue: "4:10/km", colorToken: "speed" }],
        },
      },
      {
        kind: "coach_metric_card",
        schemaVersion: 1,
        archetype: "zone_distribution",
        metricKey: "hrZones",
        title: "HR Zones",
        granularity: "CATEGORY",
        aggregationMethod: "RECOMPUTED_RATIO",
        downsampled: false,
        unitSystem: "metric",
        observedAt: "2026-12-10T00:00:00Z",
        kpis: [],
        deepLink: { target: "hr" },
        provenance: { toolName: "profile.zone_ranges", source: "ZONES", fingerprint: "fp-z" },
        body: {
          mode: "ranges",
          zoneType: "HEART_RATE",
          segments: [{ order: 1, name: "Z1", rangeLabel: "110–130 bpm", colorToken: "zone1" }],
        },
      },
      {
        kind: "coach_metric_card",
        schemaVersion: 1,
        archetype: "period_comparison",
        metricKey: "ftp",
        title: "FTP Source Comparison",
        granularity: "CATEGORY",
        aggregationMethod: "NONE",
        downsampled: false,
        unitSystem: "metric",
        observedAt: "2026-12-10T00:00:00Z",
        kpis: [],
        deepLink: { target: "fitness_metric", params: { metric: "ftp" } },
        provenance: { toolName: "metric.compare", source: "METRICS", fingerprint: "fp-mc" },
        body: {
          comparisonVariant: "source_compare",
          periods: [
            { key: "MANUAL", label: "Manual" },
            { key: "AUTO", label: "Auto" },
            { key: "ESTIMATED", label: "Estimated" },
          ],
          rows: [
            {
              key: "ftp",
              label: "FTP",
              values: {
                MANUAL: { raw: 250, display: "250 W" },
                AUTO: { raw: 260, display: "260 W" },
                ESTIMATED: { raw: 265, display: "265 W" },
              },
              effectiveKey: "AUTO",
            },
          ],
        },
      },
      {
        kind: "coach_metric_card",
        schemaVersion: 1,
        archetype: "kpi_snapshot",
        metricKey: "acRatio",
        title: "Training Readiness",
        granularity: "SINGLE",
        aggregationMethod: "NONE",
        downsampled: false,
        unitSystem: "metric",
        observedAt: "2026-12-10T00:00:00Z",
        kpis: [{ key: "ctl", label: "CTL", value: 58, displayValue: "58", priority: "primary" }],
        deepLink: { target: "fitness_metric", params: { metricKey: "acRatio" } },
        provenance: { toolName: "training.readiness", source: "PMC", fingerprint: "fp-rd" },
        body: {
          snapshotVariant: "gauge",
          gauge: {
            value: 1.12,
            min: 0.4,
            max: 2.0,
            fillPercent: 45,
            statusLabel: "ACWR 1.12 · Sweet spot",
            statusTone: "optimal",
          },
        },
      },
    ];

    renderWithIntl(
      <div>
        {cards.map((card) => (
          <CoachReadToolCard
            key={card.provenance.fingerprint}
            name="CoachMetricCard"
            input={card}
          />
        ))}
        <CoachReadToolCard
          name="ActivityRecent"
          input={{
            kind: "activity_recent",
            items: [
              {
                hashId: "act-1",
                title: "Morning Run",
                sportType: "RUN",
                distanceKm: 10,
                durationMin: 50,
                load: 65,
              },
            ],
          }}
        />
        <CoachReadToolCard
          name="CoachDetailView"
          input={{
            kind: "plan_detail",
            planId: "plan-1",
            title: "Primary Plan",
            status: "ACTIVE",
            completedCount: 4,
            plannedCount: 10,
          }}
        />
      </div>,
      "page",
      openLocal,
    );

    expect(await screen.findByText("Strength Sets")).toBeTruthy();
    expect(await screen.findByText("Best Pace Curve")).toBeTruthy();
    expect(await screen.findByText("HR Zones")).toBeTruthy();
    expect(await screen.findByText("FTP Source Comparison")).toBeTruthy();
    expect(await screen.findByText("Training Readiness")).toBeTruthy();
    expect(screen.getByText(/Morning run/i)).toBeTruthy();
    expect(screen.getByText("Primary Plan")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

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

  it("renders shared upgraded inline curve annotations, power profile band+popover, and recorded zones in chat cards with zero fetches or navigation", () => {
    const openLocal = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const powerCurveCard: CoachMetricCardPayload = {
      kind: "coach_metric_card",
      schemaVersion: 1,
      archetype: "curve_profile",
      metricKey: "powerCurve",
      title: "Power Duration Curve",
      granularity: "CATEGORY",
      aggregationMethod: "MAX",
      downsampled: false,
      unitSystem: "metric",
      observedAt: "2026-12-10T00:00:00Z",
      kpis: [
        { key: "5s", label: "5s", value: 1068, displayValue: "1068", unit: "W", priority: "primary" },
        { key: "20m", label: "20m", value: 288, displayValue: "288", unit: "W", priority: "primary" },
      ],
      deepLink: { target: "power" },
      provenance: { toolName: "present_training_visualization", source: "POWER_DURATION", fingerprint: "fp-pc" },
      body: {
        curveVariant: "area",
        valueUnit: "W",
        valueFormat: "number",
        segments: [
          { key: "5s", label: "5s", value: 1068, displayValue: "1068 W", colorToken: "power" },
          { key: "1m", label: "1m", value: 524, displayValue: "524 W", colorToken: "power" },
          { key: "5m", label: "5m", value: 328, displayValue: "328 W", colorToken: "power" },
          { key: "20m", label: "20m", value: 288, displayValue: "288 W", colorToken: "power" },
          { key: "60m", label: "60m", value: 258, displayValue: "258 W", colorToken: "power" },
        ],
      },
    };

    const powerProfileCard: CoachMetricCardPayload = {
      kind: "coach_metric_card",
      schemaVersion: 1,
      archetype: "curve_profile",
      metricKey: "powerProfile",
      title: "Cycling Power Profile",
      granularity: "CATEGORY",
      aggregationMethod: "MAX",
      downsampled: false,
      unitSystem: "metric",
      observedAt: "2026-12-10T00:00:00Z",
      kpis: [],
      deepLink: { target: "power" },
      provenance: { toolName: "present_training_visualization", source: "POWER_PROFILE", fingerprint: "fp-pp" },
      body: {
        curveVariant: "profile_bars",
        valueUnit: "W/kg",
        valueFormat: "number",
        segments: [
          { key: "5s", label: "5s", value: 15.71, displayValue: "15.71 W/kg", accessoryText: "1068 W", colorToken: "power" },
          { key: "1m", label: "1m", value: 7.71, displayValue: "7.71 W/kg", accessoryText: "524 W", colorToken: "power" },
          { key: "5m", label: "5m", value: 4.82, displayValue: "4.82 W/kg", accessoryText: "328 W", colorToken: "power" },
          { key: "FTP", label: "FTP", value: 4.03, displayValue: "4.03 W/kg", accessoryText: "274 W", colorToken: "power" },
        ],
      },
    };

    const hrZonesCard: CoachMetricCardPayload = {
      kind: "coach_metric_card",
      schemaVersion: 1,
      archetype: "zone_distribution",
      metricKey: "hrZones",
      title: "HR Zone Distribution",
      granularity: "CATEGORY",
      aggregationMethod: "RECOMPUTED_RATIO",
      downsampled: false,
      unitSystem: "metric",
      observedAt: "2026-12-10T00:00:00Z",
      kpis: [],
      deepLink: { target: "hr" },
      provenance: { toolName: "zones.distribution", source: "ZONES", fingerprint: "fp-zd" },
      body: {
        mode: "distribution",
        zoneType: "HEART_RATE",
        segments: [
          { order: 1, name: "Z1", rangeLabel: "100–126 bpm", colorToken: "zone1", durationSec: 2400, percent: 24 },
          { order: 2, name: "Z2", rangeLabel: "126–146 bpm", colorToken: "zone2", durationSec: 5200, percent: 52 },
          { order: 3, name: "Z3", rangeLabel: "146–162 bpm", colorToken: "zone3", durationSec: 1300, percent: 13 },
          { order: 4, name: "Z4", rangeLabel: "162–175 bpm", colorToken: "zone4", durationSec: 800, percent: 8 },
          { order: 5, name: "Z5", rangeLabel: "175–192 bpm", colorToken: "zone5", durationSec: 300, percent: 3 },
        ],
      },
    };

    const { container } = renderWithIntl(
      <div>
        <CoachMetricCard payload={powerCurveCard} />
        <CoachMetricCard payload={powerProfileCard} />
        <CoachMetricCard payload={hrZonesCard} />
      </div>,
      "embedded",
      openLocal,
    );

    // 1. Curve card renders inline SVG annotations directly on the curve
    expect(container.querySelectorAll("[data-curve-annotation]")).toHaveLength(5);
    // 2. Power profile card renders shared band chart + bottom X-axis + clickable explanation popover + chart/table toggle
    expect(screen.getByTestId("coach-power-profile-view")).toBeInTheDocument();
    expect(screen.getByTestId("power-profile-band-chart")).toBeInTheDocument();
    expect(screen.getByTestId("power-profile-x-axis")).toBeInTheDocument();
    const badgeBtn = screen.getByTestId("power-profile-badge");
    fireEvent.click(badgeBtn);
    expect(screen.getByTestId("power-profile-badge-popover")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    const coachTable = screen.getByTestId("power-profile-reference-table");
    expect(coachTable).toBeInTheDocument();
    expect(screen.queryByTestId("power-profile-current-row")).toBeNull();
    expect(coachTable.querySelectorAll('[data-matched-cell="true"]')).toHaveLength(4);
    expect(
      coachTable.querySelector('[data-matched-key="1m"]')?.getAttribute("data-matched-tier"),
    ).toBe("good");
    expect(
      coachTable.querySelector('[data-matched-key="5m"]')?.getAttribute("data-matched-tier"),
    ).toBe("veryGood");
    // 3. A saved card has only zone totals, with no personal threshold evidence.
    expect(screen.getByText("126–146 bpm")).toBeInTheDocument();
    expect(screen.queryByTestId("zone-polarization-strip")).toBeNull();
    // 4. Strictly zero navigation links & zero live fetches
    expect(screen.queryByRole("link")).toBeNull();
    expect(openLocal).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

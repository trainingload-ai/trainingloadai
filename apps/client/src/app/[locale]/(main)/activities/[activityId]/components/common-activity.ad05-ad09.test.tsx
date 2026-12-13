import React from "react";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../../../packages/messages/client-core/en.json";
import type { Activity } from "@/api/activities";

const mockConfigState = {
  charts: {
    "RUN:heartRate": false,
    "RUN:cadence": true,
  } as Record<string, boolean>,
  availableMetrics: new Set<string>(["heartRate"]),
};

vi.mock("next/dynamic", () => ({
  default: () => {
    const Stub = () => <div data-testid="dynamic-stub" />;
    return Stub;
  },
}));
vi.mock("@/hooks/useActivityDataChartConfig", () => ({
  useActivityDataChartConfig: () => ({ charts: mockConfigState.charts }),
}));
vi.mock("@/api/useActivityMetric", () => ({
  useActivityMetricAvailability: () => ({
    availableMetrics: mockConfigState.availableMetrics,
    isLoading: false,
  }),
}));
vi.mock("./Overview", () => ({ default: () => <div data-testid="overview-card" /> }));
vi.mock("./ActivityMap", () => ({ default: () => <div data-testid="activity-map" /> }));
vi.mock("./heartRate/heartRatePage", () => ({ default: () => <div data-testid="hr-page" /> }));
vi.mock("./power/power", () => ({ default: () => <div data-testid="power-page" /> }));
vi.mock("./pace/PacePage", () => ({ default: () => <div data-testid="pace-page" /> }));
vi.mock("./ActivityHeader", () => ({ ActivityHeader: () => <div data-testid="activity-header" /> }));
vi.mock("./laps/ActivityLaps", () => ({ ActivityLaps: () => <div data-testid="activity-laps" /> }));
vi.mock("./ActivityDataChart", () => ({ ActivityDataChart: () => <div data-testid="data-chart" /> }));
vi.mock("./ActivityStrengthSection", () => ({ ActivityStrengthSection: () => null }));
vi.mock("./ActivityWeatherCard", () => ({ ActivityWeatherCard: () => null }));
vi.mock("./running-dynamics/RunningDynamicsPage", () => ({ default: () => null }));
vi.mock("./BestIntervals", () => ({ BestIntervals: () => null }));
vi.mock("@/components/activities/generic-activity-data-notice", () => ({
  GenericActivityDataNotice: () => null,
}));
vi.mock("./ActivityConfigDialog", () => ({
  ActivityConfigDialog: () => (
    <button type="button" data-testid="activity-config-trigger">
      Configure charts
    </button>
  ),
}));

import { ActivityDetailContent } from "./common-activity";

const baseRun: Activity = {
  id: 1,
  hashId: "run-b",
  sportType: "RUN",
  processingStatus: "READY",
  readyAt: "2026-12-10T08:00:00Z",
  avgHeartRate: 145,
  avgPower: 250,
  averageSpeed: 3.2,
  laps: [],
};

afterEach(() => {
  mockConfigState.availableMetrics = new Set<string>(["heartRate"]);
});

describe("ActivityDetailContent (AD05 & AD09)", () => {
  it("keeps the overview tab and chart configuration entry accessible when all available charts are hidden (AD05)", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <ActivityDetailContent activity={baseRun} activityId="run-b" />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute(
      "data-state",
      "active",
    );
    expect(screen.getAllByTestId("activity-config-trigger").length).toBeGreaterThan(0);
    expect(screen.getByTestId("overview-hidden-charts-recovery")).toBeInTheDocument();
  });

  it("honors initialSection='power' in embedded presentation for narrow-screen deep links (AD09)", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <ActivityDetailContent
            activity={baseRun}
            activityId="run-b"
            presentation="embedded"
            initialSection="power"
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByRole("tab", { name: "Power" })).toHaveAttribute(
      "data-state",
      "active",
    );
  });
});

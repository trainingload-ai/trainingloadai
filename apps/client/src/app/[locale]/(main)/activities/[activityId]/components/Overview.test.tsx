import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Overview from "./Overview";

const activityState = vi.hoisted(() => ({
  value: {
    sportType: "RUN",
    distance: 8560,
    movingTime: 3355,
    averageSpeed: 2.55,
    avgHeartRate: 150,
    maxHeartRate: 172,
    avgPower: 244,
  },
}));

const localeState = vi.hoisted(() => ({ locale: "en" }));

vi.mock("next-intl", () => ({
  useLocale: () => localeState.locale,
  useTranslations: (namespace?: string) => (key: string) =>
    namespace ? `${namespace}.${key}` : key,
}));

vi.mock("@/hooks/useActivityId", () => ({
  useActivityId: () => "run-one",
}));

vi.mock("@/hooks/useActivities", () => ({
  useGetActivity: () => ({
    data: activityState.value,
  }),
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({ systemUnit: "metric" }),
}));

vi.mock("@/hooks/useFormatterBySettings", () => ({
  formatValue: (value: number, metric: string) => `${metric}:${value}`,
  getUnit: (metric: string) => `unit:${metric}`,
}));

vi.mock("@/api/sports", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/sports")>();
  return {
    ...actual,
    useSportCatalog: () => ({ data: [] }),
  };
});

function renderOverview() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Overview />
    </QueryClientProvider>,
  );
}

describe("activity detail Overview", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    localeState.locale = "en";
    activityState.value = {
      sportType: "RUN",
      distance: 8560,
      movingTime: 3355,
      averageSpeed: 2.55,
      avgHeartRate: 150,
      maxHeartRate: 172,
      avgPower: 244,
    };
  });

  it("renders the six fixed mobile summary metrics without chart controls", () => {
    renderOverview();

    expect(screen.getAllByTestId("activity-summary-metric")).toHaveLength(6);
    expect(screen.getByText("activities.distance")).toBeVisible();
    expect(screen.getByText("activities.duration")).toBeVisible();
    expect(screen.getByText("Overview.stats.avgPace")).toBeVisible();
    expect(screen.getByText("Overview.stats.avgHeartRate")).toBeVisible();
    expect(
      screen.getByText("HeartRatePage.tooltip.maxHeartRate"),
    ).toBeVisible();
    expect(screen.getByText("Overview.stats.avgPower")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows only applicable recorded metrics for an OTHER activity", () => {
    activityState.value = {
      sportType: "UNKNOWN",
      sportDefinitionCode: "OTHER",
      distance: 0,
      movingTime: 1800,
      averageSpeed: 0,
      avgHeartRate: 112,
      maxHeartRate: 148,
      minHeartRate: 82,
      avgPower: 0,
      calories: 210,
      load: 18,
    } as typeof activityState.value;

    renderOverview();

    expect(screen.getAllByTestId("activity-summary-metric")).toHaveLength(6);
    expect(screen.getByText("activities.duration")).toBeVisible();
    expect(screen.getByText("Overview.stats.avgHeartRate")).toBeVisible();
    expect(
      screen.getByText("HeartRatePage.tooltip.minHeartRate"),
    ).toBeVisible();
    expect(screen.getByText("dashboard.calories")).toBeVisible();
    expect(screen.getByText("V2ActivitiesPage.common.load")).toBeVisible();
    expect(screen.getByText("TSS")).toBeVisible();
    expect(screen.queryByText("activities.distance")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Overview.stats.avgPace"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Overview.stats.avgPower"),
    ).not.toBeInTheDocument();

    cleanup();
    localeState.locale = "zh";
    renderOverview();
    expect(screen.getByText("负荷")).toBeVisible();
    expect(screen.queryByText("TSS")).not.toBeInTheDocument();
  });
});

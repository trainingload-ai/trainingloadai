import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PmcProjectionResult } from "@shared/pmc-projection";
import { PmcMetricHistoryPanel } from "./PmcMetricHistoryPanel";

const mockProjectionQuery = vi.hoisted(() => ({
  data: undefined as PmcProjectionResult | undefined,
  isPending: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
}));

vi.mock("@/api/pmc-projection", () => ({
  usePmcProjection: () => mockProjectionQuery,
}));

vi.mock("next/dynamic", () => ({
  default: () =>
    function MockChart({
      result,
      metric,
    }: {
      result: PmcProjectionResult;
      metric: string;
    }) {
      return (
        <div
          data-testid="mock-pmc-chart"
          data-metric={metric}
          data-history-count={result.history.length}
        />
      );
    },
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
  useFormatter: () => ({
    number: (value: number, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat("zh", options).format(value),
  }),
}));

vi.mock("@/components/charts/uplot/useElementSize", () => ({
  useThemeColor: () => () => "#000000",
}));

vi.mock("@/lib/store", () => ({
  useStore: (selector: (state: { dashboardFilters: { selectedSportType: string } }) => unknown) =>
    selector({ dashboardFilters: { selectedSportType: "ALL" } }),
}));

afterEach(() => {
  cleanup();
  mockProjectionQuery.data = undefined;
  mockProjectionQuery.isPending = false;
  mockProjectionQuery.isError = false;
});

function makeProjection(
  overrides: Partial<PmcProjectionResult> = {},
): PmcProjectionResult {
  return {
    projectionId: "test-proj",
    asOf: "2026-12-10T12:00:00Z",
    timezone: "Asia/Shanghai",
    today: "2026-12-10",
    targetDate: "2027-01-09",
    scope: "ALL",
    scenario: "AUTO",
    availability: "READY",
    basis: "HABIT",
    model: { version: "2.0:projection-v1", ctlTimeConstant: 42, atlTimeConstant: 7 },
    current: {
      date: "2026-12-10",
      load: 0,
      basis: "ACTUAL",
      plannedLoad: null,
      habitLoad: null,
      ctl: 33.72,
      atl: 81.58,
      tsb: -47.86,
    },
    todayProjection: null,
    history: [
      {
        date: "2026-12-09",
        load: 0,
        basis: "ACTUAL",
        plannedLoad: null,
        habitLoad: null,
        ctl: 34.54,
        atl: 94.11,
        tsb: -59.57,
      },
      {
        date: "2026-12-10",
        load: 0,
        basis: "ACTUAL",
        plannedLoad: null,
        habitLoad: null,
        ctl: 33.72,
        atl: 81.58,
        tsb: -47.86,
      },
    ],
    forecast: [],
    baseline: {
      date: "2026-12-09",
      ctl: 34.54,
      atl: 94.11,
      initializedFromZero: false,
    },
    coverage: {
      historyStart: "2026-08-28",
      historyDays: 104,
      planDays: 0,
      habitDays: 0,
      unknownDays: 0,
      projectedDays: 0,
      firstUnknownDate: null,
    },
    issues: [],
    loadSources: { actual: ["POWER"], planned: [] },
    ...overrides,
  };
}

describe("PmcMetricHistoryPanel", () => {
  it("renders the real current CTL/ATL/TSB value and chart when projection has valid history", () => {
    mockProjectionQuery.data = makeProjection();
    render(
      <PmcMetricHistoryPanel
        metricKey="ctl"
        title="体能 CTL"
        currentValue="33.7"
        unit=""
      />,
    );

    expect(screen.getByTestId("pmc-dialog-current")).toHaveTextContent("33.72");
    expect(screen.getByTestId("mock-pmc-chart")).toHaveAttribute(
      "data-metric",
      "ctl",
    );
  });

  it("renders graceful empty state instead of blank chart when no history points are plottable", () => {
    mockProjectionQuery.data = makeProjection({
      current: {
        date: "2026-12-10",
        load: null,
        basis: "ACTUAL",
        plannedLoad: null,
        habitLoad: null,
        ctl: null,
        atl: null,
        tsb: null,
      },
      history: [
        {
          date: "2026-12-10",
          load: null,
          basis: "ACTUAL",
          plannedLoad: null,
          habitLoad: null,
          ctl: null,
          atl: null,
          tsb: null,
        },
      ],
      forecast: [],
    });

    render(
      <PmcMetricHistoryPanel
        metricKey="ctl"
        title="体能 CTL"
        currentValue="—"
        unit=""
      />,
    );

    expect(screen.getByTestId("pmc-dialog-current")).toHaveTextContent("—");
    expect(screen.queryByTestId("mock-pmc-chart")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("empty");
  });
});

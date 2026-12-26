import React from "react";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../../../packages/messages/client-core/en.json";
import type { PmcProjectionResult } from "@shared/pmc-projection";

const usePmcProjectionMock = vi.fn();
let capturedChartResult: PmcProjectionResult | null = null;

vi.mock("next/dynamic", () => ({
  default: () => {
    return function MockPmcChart({ result }: { result: PmcProjectionResult }) {
      capturedChartResult = result;
      return (
        <div data-testid="pmc-chart">
          {result.history[0]?.date}..{result.history[result.history.length - 1]?.date}
        </div>
      );
    };
  },
}));
vi.mock("@/api/pmc-projection", () => ({
  usePmcProjection: (...args: unknown[]) => usePmcProjectionMock(...args),
}));
vi.mock("@/lib/store", () => ({
  useStore: (selector: (s: { dashboardFilters: { selectedSportType: string } }) => unknown) =>
    selector({ dashboardFilters: { selectedSportType: "CYCLING" } }),
}));
vi.mock("@/components/charts/uplot/useElementSize", () => ({
  useThemeColor: () => () => "#000",
}));

import { MetricHistoryPanel } from "./MetricHistoryDialog";

function makeProjectionHistory(): PmcProjectionResult {
  const history = [];
  for (let day = 1; day <= 30; day += 1) {
    const d = `2026-11-${String(day).padStart(2, "0")}`;
    history.push({ date: d, ctl: 40 + day * 0.2, atl: 45, tsb: -5, load: 50 });
  }
  for (let day = 1; day <= 13; day += 1) {
    const d = `2026-12-${String(day).padStart(2, "0")}`;
    history.push({ date: d, ctl: 48, atl: 50, tsb: -2, load: 55 });
  }
  return {
    scope: "RUN",
    scenario: "AUTO",
    basis: "HABIT",
    today: "2026-12-13",
    targetDate: "2027-01-12",
    current: { date: "2026-12-13", ctl: 48, atl: 50, tsb: -2, load: 55 },
    history,
    forecast: [
      { date: "2026-12-14", ctl: 48.2, atl: 49, tsb: -0.8, load: 40 },
    ],
  } as unknown as PmcProjectionResult;
}

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  capturedChartResult = null;
});

describe("PmcMetricHistoryPanel deep-link sport & absolute date range (AD06)", () => {
  it("queries the linked sport and slices history to the exact linked date range instead of global sport & 7d", () => {
    // Keep the request horizon aligned with the projected 'today', independent of CI time.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
    usePmcProjectionMock.mockReturnValue({
      data: makeProjectionHistory(),
      isPending: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <MetricHistoryPanel
            metricKey="ctl"
            title="CTL"
            currentValue="48"
            unit=""
            defaultRangeDays="30"
            sportTypeOverride="RUN"
            dateRange={{ from: "2026-11-01", to: "2026-11-30" }}
            showHeader={false}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(usePmcProjectionMock).toHaveBeenCalledWith(
      "RUN",
      "AUTO",
      60,
      true,
      30,
    );
    expect(screen.getByTestId("pmc-chart")).toHaveTextContent(
      "2026-11-01..2026-11-30",
    );
    expect(capturedChartResult?.history).toHaveLength(30);
    expect(capturedChartResult?.forecast).toEqual([]);
  });
});

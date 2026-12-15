import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../../packages/messages/client-core/en.json";
import jaMessages from "../../../../../../../../packages/messages/client-core/ja.json";
import zhMessages from "../../../../../../../../packages/messages/client-core/zh.json";
import zhHantMessages from "../../../../../../../../packages/messages/client-core/zh-hant.json";
import {
  buildPmcDateWindow,
  DeepAnalyticsWidget,
  inferPmcRangeFromDates,
  normalizePmcRange,
} from "./DeepAnalyticsWidget";
import { parseHomeMetricDeepLink } from "../home-metric-deeplink";

const dataMocks = vi.hoisted(() => ({
  usePMCData: vi.fn(),
  purePmcPoints: [] as unknown[],
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({ systemUnit: "metric" }),
}));

vi.mock("@/api/usePMC", () => ({
  usePMCData: (...args: unknown[]) => dataMocks.usePMCData(...args),
}));

vi.mock("@/api/use-power", () => ({
  usePowerDurationCurve: () => ({ data: null, isLoading: false, isFetching: false }),
  usePowerMmpHistory: () => ({ data: [], isLoading: false, isFetching: false }),
}));

vi.mock("@/api/use-pace", () => ({
  usePaceDistanceCurve: () => ({ data: null, isLoading: false, isFetching: false }),
}));

vi.mock("@/api/use-heart-rate", () => ({
  useHeartRateDurationCurve: () => ({
    data: null,
    isLoading: false,
    isFetching: false,
  }),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: { weight: 70 } }),
}));

vi.mock("@/hooks/useChartPalette", () => ({
  useChartPalette: () => ({
    colors: {
      fitness: "#0284c7",
      fatigue: "#7c3aed",
      form: "#16a34a",
      actual: "#64748b",
      recovery: "#10b981",
      danger: "#ef4444",
    },
    grid: "#ccc",
    axis: "#666",
    series: ["#000", "#111", "#222"],
    foreground: "#000",
    mutedForeground: "#666",
    brand: "#0af",
    positive: "#0a0",
    negative: "#a00",
    warning: "#fa0",
  }),
}));

vi.mock("@/components/metric-cards/PurePmcDualPanelChart", () => ({
  PurePmcDualPanelChart: ({ points }: { points: unknown[] }) => {
    dataMocks.purePmcPoints = points;
    return <div data-testid="pure-pmc-chart" data-point-count={points.length} />;
  },
}));

beforeEach(() => {
  dataMocks.usePMCData.mockReturnValue({
    data: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  });
  dataMocks.purePmcPoints = [];
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("DeepAnalyticsWidget i18n (Standards:S13)", () => {
  it("renders 7d/14d/30d range tabs for PMC and keeps 30d/90d/YTD for non-PMC curves in ja and zh-hant", () => {
    const { unmount } = render(
      <NextIntlClientProvider locale="ja" messages={jaMessages}>
        <DeepAnalyticsWidget
          metricKey="pmcCombined"
          title="PMC"
          onDismissFocus={vi.fn()}
        />
      </NextIntlClientProvider>,
    );

    const pmcRangeButtons = [
      screen.getByRole("button", {
        name: jaMessages.V2HomePage.deepAnalytics.range7d,
      }),
      screen.getByRole("button", {
        name: jaMessages.V2HomePage.deepAnalytics.range14d,
      }),
      screen.getByRole("button", {
        name: jaMessages.V2HomePage.deepAnalytics.range30d,
      }),
    ];
    expect(pmcRangeButtons).toHaveLength(3);
    expect(pmcRangeButtons[0]).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.queryByRole("button", {
        name: jaMessages.V2HomePage.deepAnalytics.range90d,
      }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: jaMessages.V2HomePage.deepAnalytics.rangeYtd,
      }),
    ).toBeNull();
    expect(
      screen.getByRole("button", {
        name: jaMessages.V2HomePage.deepAnalytics.closeFocusedView,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(jaMessages.V2HomePage.deepAnalytics.noDataInRange),
    ).toBeInTheDocument();

    unmount();

    render(
      <NextIntlClientProvider locale="zh-hant" messages={zhHantMessages}>
        <DeepAnalyticsWidget
          metricKey="paceCurve"
          title="配速曲線"
          onDismissFocus={vi.fn()}
        />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByRole("button", {
        name: zhHantMessages.V2HomePage.deepAnalytics.range30d,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: zhHantMessages.V2HomePage.deepAnalytics.range90d,
      }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("button", {
        name: zhHantMessages.V2HomePage.deepAnalytics.rangeYtd,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: zhHantMessages.V2HomePage.deepAnalytics.range7d,
      }),
    ).toBeNull();
    expect(
      screen.getByRole("button", {
        name: zhHantMessages.V2HomePage.deepAnalytics.closeFocusedView,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(zhHantMessages.V2HomePage.deepAnalytics.noDataInRange),
    ).toBeInTheDocument();
  });

  it("renders inset focus ring inside card bounds for all deep-link sections when highlighted", () => {
    const metricKeys = [
      "pmcCombined",
      "powerCurve",
      "paceCurve",
      "heartRateCurve",
    ] as const;

    for (const metricKey of metricKeys) {
      const { container, rerender, unmount } = render(
        <NextIntlClientProvider locale="zh-hant" messages={zhHantMessages}>
          <DeepAnalyticsWidget
            metricKey={metricKey}
            title={metricKey}
            highlighted
          />
        </NextIntlClientProvider>,
      );

      const focusedCard = container.querySelector('[data-deep-link-focused="true"]');
      expect(focusedCard).not.toBeNull();
      expect(focusedCard).toHaveClass("rounded-card", "ring-2", "ring-inset", "ring-ring");
      expect(focusedCard?.className).not.toMatch(/\bring-offset-/);

      rerender(
        <NextIntlClientProvider locale="zh-hant" messages={zhHantMessages}>
          <DeepAnalyticsWidget
            metricKey={metricKey}
            title={metricKey}
            highlighted={false}
          />
        </NextIntlClientProvider>,
      );

      expect(container.querySelector('[data-deep-link-focused="true"]')).toBeNull();
      const card = container.firstElementChild;
      expect(card).not.toHaveClass("ring-2", "ring-inset", "ring-ring");

      unmount();
    }
  });
});

describe("Item 283: PMC curve 7d / 14d / 30d time range alignment", () => {
  it("renders 7天 / 14天 / 30天 in fixed order, defaults to 7天, and queries exact windows on switch", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T08:00:00Z"));

    dataMocks.usePMCData.mockImplementation(
      ({ startDate, endDate }: { startDate: string; endDate: string }) => {
        if (startDate === "2026-12-09" && endDate === "2026-12-15") {
          return {
            data: [
              { date: "2026-12-09", fitness: 50, fatigue: 52, form: -2, value: 45 },
              { date: "2026-12-15", fitness: 54.2, fatigue: 60.5, form: -6.3, value: 82 },
            ],
            isLoading: false,
            isError: false,
            refetch: vi.fn(),
          };
        }
        if (startDate === "2026-12-02" && endDate === "2026-12-15") {
          return {
            data: [
              { date: "2026-12-02", fitness: 46, fatigue: 48, form: -2, value: 40 },
              { date: "2026-12-15", fitness: 53.1, fatigue: 58.4, form: -5.3, value: 74 },
            ],
            isLoading: false,
            isError: false,
            refetch: vi.fn(),
          };
        }
        return {
          data: [
            { date: "2026-11-16", fitness: 42, fatigue: 44, form: -2, value: 30 },
            { date: "2026-12-15", fitness: 51.8, fatigue: 56.2, form: -4.4, value: 65 },
          ],
          isLoading: false,
          isError: false,
          refetch: vi.fn(),
        };
      },
    );

    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <DeepAnalyticsWidget metricKey="pmcCombined" title="PMC 综合曲线" />
      </NextIntlClientProvider>,
    );

    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["7天", "14天", "30天"]);
    expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[1]).toHaveAttribute("aria-pressed", "false");
    expect(buttons[2]).toHaveAttribute("aria-pressed", "false");
    expect(dataMocks.usePMCData).toHaveBeenLastCalledWith({
      startDate: "2026-12-09",
      endDate: "2026-12-15",
    });
    expect(screen.getByText("54.2")).toBeInTheDocument();
    expect(screen.getByTestId("pure-pmc-chart")).toHaveAttribute(
      "data-point-count",
      "2",
    );

    fireEvent.click(buttons[1]);
    expect(buttons[1]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[0]).toHaveAttribute("aria-pressed", "false");
    expect(dataMocks.usePMCData).toHaveBeenLastCalledWith({
      startDate: "2026-12-02",
      endDate: "2026-12-15",
    });
    expect(screen.getByText("53.1")).toBeInTheDocument();

    fireEvent.click(buttons[2]);
    expect(buttons[2]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[1]).toHaveAttribute("aria-pressed", "false");
    expect(dataMocks.usePMCData).toHaveBeenLastCalledWith({
      startDate: "2026-11-16",
      endDate: "2026-12-15",
    });
    expect(screen.getByText("51.8")).toBeInTheDocument();

    fireEvent.click(buttons[0]);
    expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[2]).toHaveAttribute("aria-pressed", "false");
    expect(dataMocks.usePMCData).toHaveBeenLastCalledWith({
      startDate: "2026-12-09",
      endDate: "2026-12-15",
    });
    expect(screen.getByText("54.2")).toBeInTheDocument();
  });

  it("smoothly falls back legacy 90d/ytd/invalid range values to 7d without unselected state or crash", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T08:00:00Z"));

    expect(normalizePmcRange("7d")).toBe("7d");
    expect(normalizePmcRange("14d")).toBe("14d");
    expect(normalizePmcRange("30d")).toBe("30d");
    expect(normalizePmcRange("90d")).toBe("7d");
    expect(normalizePmcRange("ytd")).toBe("7d");
    expect(normalizePmcRange("invalid")).toBe("7d");
    expect(normalizePmcRange(undefined)).toBe("7d");

    expect(inferPmcRangeFromDates(undefined, undefined)).toBe("7d");
    expect(inferPmcRangeFromDates("2026-12-09", "2026-12-15")).toBe("7d");
    expect(inferPmcRangeFromDates("2026-12-02", "2026-12-15")).toBe("14d");
    expect(inferPmcRangeFromDates("2026-11-16", "2026-12-15")).toBe("30d");
    expect(inferPmcRangeFromDates("2026-01-01", "2026-12-15")).toBe("30d");

    expect(buildPmcDateWindow("7d", "2026-12-15")).toEqual({
      startDate: "2026-12-09",
      endDate: "2026-12-15",
    });
    expect(buildPmcDateWindow("14d", "2026-12-15")).toEqual({
      startDate: "2026-12-02",
      endDate: "2026-12-15",
    });
    expect(buildPmcDateWindow("30d", "2026-12-15")).toEqual({
      startDate: "2026-11-16",
      endDate: "2026-12-15",
    });

    expect(
      parseHomeMetricDeepLink(new URLSearchParams("section=pmc&range=90d")),
    ).toEqual({
      section: "pmc",
      widgetKey: "pmcCombined",
      from: undefined,
      to: undefined,
      range: "90d",
      sport: undefined,
    });

    for (const legacyRange of ["90d", "ytd", "unknown"]) {
      const { unmount } = render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <DeepAnalyticsWidget
            metricKey="pmcCombined"
            title="PMC"
            initialRange={legacyRange}
          />
        </NextIntlClientProvider>,
      );

      expect(screen.getByRole("button", { name: "7d" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(dataMocks.usePMCData).toHaveBeenLastCalledWith({
        startDate: "2026-12-09",
        endDate: "2026-12-15",
      });
      unmount();
    }

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <DeepAnalyticsWidget
          metricKey="pmcCombined"
          title="PMC"
          initialRange="30d"
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("button", { name: "30d" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(dataMocks.usePMCData).toHaveBeenLastCalledWith({
      startDate: "2026-11-16",
      endDate: "2026-12-15",
    });
  });

  it("keeps 30d/90d/YTD intact for power and heart-rate analytics widgets", () => {
    for (const metricKey of ["powerCurve", "heartRateCurve"] as const) {
      const { unmount } = render(
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <DeepAnalyticsWidget metricKey={metricKey} title={metricKey} />
        </NextIntlClientProvider>,
      );

      const buttons = screen.getAllByRole("button");
      expect(buttons.map((b) => b.textContent)).toEqual(["30天", "90天", "今年"]);
      expect(buttons[1]).toHaveAttribute("aria-pressed", "true");
      unmount();
    }
  });
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MetricHistoryDialog, MetricHistoryPanel } from "./MetricHistoryDialog";
import {
  ChartCardSkeleton,
  ChartSkeleton,
  MetricMiniCardSkeleton,
  TodayAdviceCardSkeleton,
  WeeklyLoadCardSkeleton,
} from "@/components/charts/ChartSkeleton";

const chartMock = vi.fn();

vi.mock("./MetricHistoryChart", () => ({
  MetricHistoryChartByKey: (props: Record<string, unknown>) => {
    chartMock(props);
    return (
      <div
        data-testid="mock-metric-history-chart"
        data-metric={String(props.metricKey)}
        data-appearance={String(props.appearance)}
        data-range={String(props.rangeDays)}
        data-hide-tabs={String(Boolean(props.hideRangeTabs))}
        data-sport={String(props.sportTypeOverride ?? "")}
      />
    );
  },
}));

vi.mock("./PmcMetricHistoryPanel", () => ({
  PmcMetricHistoryPanel: ({ metricKey }: { metricKey: string }) => (
    <div data-testid="mock-pmc-panel" data-metric={metricKey} />
  ),
}));

vi.mock("@/components/vdot-forecast-summary", () => ({
  VdotForecastSummary: () => <div data-testid="mock-vdot-summary" />,
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => {
    if (key === "restDays.unit") return "天";
    if (key === "rangeYear") return "1年";
    return key;
  },
}));

afterEach(() => {
  cleanup();
  chartMock.mockReset();
});

describe("MetricHistoryPanel Plan A alignment", () => {
  it("renders ACWR with Plan A hero value, 7/14/30/60 tabs, borderless canvas chart, and borderless description", () => {
    render(
      <MetricHistoryPanel
        metricKey="acRatio"
        title="急慢性负荷比 ACWR"
        currentValue="2.42"
        unit=""
        description="短期与长期负荷比率。最佳范围：0.8 - 1.3。"
        links={[{ label: "关于急慢性负荷比 ACWR", href: "https://example.com" }]}
        showMetricTitle={false}
      />,
    );

    expect(screen.getByTestId("metric-dialog-current")).toHaveTextContent("2.42");
    expect(screen.getByText("7天")).toBeInTheDocument();
    expect(screen.getByText("14天")).toBeInTheDocument();
    expect(screen.getByText("30天")).toBeInTheDocument();
    expect(screen.getByText("60天")).toBeInTheDocument();

    const chart = screen.getByTestId("mock-metric-history-chart");
    expect(chart).toHaveAttribute("data-metric", "acRatio");
    expect(chart).toHaveAttribute("data-appearance", "canvas");
    expect(chart).toHaveAttribute("data-range", "7");
    expect(chart).toHaveAttribute("data-hide-tabs", "true");

    expect(
      screen.getByText("短期与长期负荷比率。最佳范围：0.8 - 1.3。"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "关于急慢性负荷比 ACWR" }),
    ).toBeInTheDocument();
  });

  it("renders threshold and body weight dialogs with 30d/90d/180d/1y trend controls and accessory values", () => {
    const { rerender } = render(
      <MetricHistoryPanel
        metricKey="ftp"
        title="骑行 FTP"
        currentValue="189"
        unit="W"
        valueAccessory="2.81 W/kg"
        fallbackCurrentValue={189}
        sportTypeOverride="CYCLING"
        description="FTP 说明"
        showMetricTitle={false}
      />,
    );

    expect(screen.getByTestId("metric-dialog-current")).toHaveTextContent("189");
    expect(screen.getByText("W")).toBeInTheDocument();
    expect(screen.getByText("2.81 W/kg")).toBeInTheDocument();
    expect(screen.getByText("30天")).toBeInTheDocument();
    expect(screen.getByText("90天")).toBeInTheDocument();
    expect(screen.getByText("180天")).toBeInTheDocument();
    expect(screen.getByText("1年")).toBeInTheDocument();
    expect(screen.getByTestId("mock-metric-history-chart")).toHaveAttribute(
      "data-range",
      "90",
    );

    rerender(
      <MetricHistoryPanel
        metricKey="wPrime"
        title="骑行 W'"
        currentValue="4.9"
        unit="kJ"
        fallbackCurrentValue={4900}
        sportTypeOverride="CYCLING"
        showMetricTitle={false}
      />,
    );
    expect(screen.getByTestId("metric-dialog-current")).toHaveTextContent("4.9");
    expect(screen.getByTestId("mock-metric-history-chart")).toHaveAttribute(
      "data-metric",
      "wPrime",
    );

    rerender(
      <MetricHistoryPanel
        metricKey="weight"
        title="体重"
        currentValue="67.2"
        unit="kg"
        fallbackCurrentValue={67.2}
        showMetricTitle={false}
      />,
    );
    expect(screen.getByTestId("metric-dialog-current")).toHaveTextContent("67.2");
    expect(screen.getByTestId("mock-metric-history-chart")).toHaveAttribute(
      "data-metric",
      "weight",
    );
  });

  it("renders geometry-matched home skeleton primitives with aria-busy and unique gradient ids", () => {
    const { container } = render(
      <div>
        <ChartSkeleton variant="area" />
        <ChartSkeleton variant="area" />
        <MetricMiniCardSkeleton />
        <ChartCardSkeleton variant="zones" />
        <WeeklyLoadCardSkeleton />
        <TodayAdviceCardSkeleton />
      </div>,
    );

    const gradients = Array.from(container.querySelectorAll("linearGradient")).map(
      (el) => el.getAttribute("id"),
    );
    expect(gradients).toHaveLength(2);
    expect(new Set(gradients).size).toBe(2);
    expect(
      container.querySelectorAll('[aria-busy="true"]').length,
    ).toBeGreaterThanOrEqual(6);
  });

  it("renders a clean dialog header without an edit-in-settings link and provides sport switcher fallback for legacy weekSpeed", () => {
    render(
      <MetricHistoryDialog
        open
        onOpenChange={() => {}}
        metricKey="weight"
        title="体重"
        currentValue="67.2"
        unit="kg"
        description="体重说明"
      />,
    );

    expect(screen.queryByText(/前往设置修改/)).toBeNull();
    expect(screen.queryByRole("link", { name: /设置/ })).toBeNull();
    cleanup();

    render(
      <MetricHistoryPanel
        metricKey="weekSpeed"
        title="本周速度/配速"
        currentValue="4:30"
        unit="/km"
        sportTypeOverride="all"
        fallbackSportType="RUN"
        showMetricTitle={false}
      />,
    );

    expect(screen.getByTestId("mock-metric-history-chart")).toHaveAttribute(
      "data-sport",
      "RUN",
    );
    fireEvent.click(screen.getByRole("button", { name: "骑行" }));
    expect(screen.getByTestId("mock-metric-history-chart")).toHaveAttribute(
      "data-sport",
      "CYCLING",
    );
  });
});

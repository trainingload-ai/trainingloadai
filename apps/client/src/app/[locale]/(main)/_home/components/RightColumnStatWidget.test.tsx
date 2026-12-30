import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { getMetricProgressColors } from "@/lib/chart-data-utils";
import {
  RightColumnStatWidget,
  computeStrengthWeeklyPercent,
  formatRightColumnActivityMetric,
} from "./RightColumnStatWidget";

let mockSystemUnit: "metric" | "imperial" = "metric";
let mockScheme: "light" | "dark" = "light";
const mockWeeklyPair = vi.fn();
const mockStrengthSummary = vi.fn();
const mockSummaryChartProps = vi.fn();
const mockHealthCardProps = vi.fn();
const mockStrengthWidgetProps = vi.fn();

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => {
    const map: Record<string, string> = {
      sessions: "次",
      sets: "组",
      steps: "步",
    };
    return map[key] ?? key;
  },
}));

vi.mock("next/dynamic", () => ({
  default: () => (props: Record<string, unknown>) => {
    mockSummaryChartProps(props);
    return (
      <div
        data-testid="mock-summary-chart"
        data-appearance={String(props.appearance)}
        data-metric={String(props.metricKey)}
        data-sport={String(props.sportTypeOverride ?? "")}
        data-fallback-sport={String(props.fallbackSportType ?? "")}
      />
    );
  },
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({ systemUnit: mockSystemUnit }),
}));

vi.mock("@/hooks/useChartPalette", () => ({
  useChartPalette: () => ({
    scheme: mockScheme,
  }),
}));

vi.mock("@/api/charts", () => ({
  useDashboardRolling7dSummaryPair: (...args: unknown[]) =>
    mockWeeklyPair(...args),
  useDashboardWeeklySummaryPair: (...args: unknown[]) =>
    mockWeeklyPair(...args),
  useStrengthSummary: (...args: unknown[]) => mockStrengthSummary(...args),
}));

vi.mock("@/components/health/HealthOverviewSection", () => ({
  HealthMetricCard: (props: Record<string, unknown>) => {
    mockHealthCardProps(props);
    return (
      <div
        data-testid="mock-health-card"
        data-appearance={String(props.appearance)}
      />
    );
  },
  HealthMetricCardEmpty: (props: Record<string, unknown>) => {
    mockHealthCardProps(props);
    return (
      <div
        data-testid="mock-health-card-empty"
        data-appearance={String(props.appearance)}
      />
    );
  },
  useHealthOverviewCopy: () => ({
    sleep: "睡眠",
    latest: "最近",
    rangeDays: (days: number) => `${days}天`,
  }),
}));

vi.mock("./StrengthSummaryWidget", () => ({
  StrengthSummaryWidget: (props: Record<string, unknown>) => {
    mockStrengthWidgetProps(props);
    return (
      <div
        data-testid="mock-strength-widget"
        data-appearance={String(props.appearance)}
        data-metric={String(props.metricKey)}
      />
    );
  },
}));

beforeEach(() => {
  mockSystemUnit = "metric";
  mockScheme = "light";
  mockWeeklyPair.mockReturnValue({
    isPending: false,
    data: {
      weekDistance: { current: 15_000, previous: 20_000 },
      weekDuration: { current: 10_860, previous: 12_000 },
      weekCount: { current: 6, previous: 8 },
      weekSpeed: { current: 3.8, previous: 4.0 },
      weekPower: { current: 226, previous: 260 },
      weekHeartRate: { current: 143, previous: 150 },
      weekClimb: { current: 606, previous: 1200 },
      weekCalories: { current: 5802, previous: 7000 },
    },
  });
  mockStrengthSummary.mockImplementation((days: number) => {
    if (days === 30) {
      // Earlier 7-day peak had higher totals than current 7d
      const daily = Array.from({ length: 30 }, (_, idx) => ({
        date: `2026-11-${String(idx + 1).padStart(2, "0")}`,
        sessions: idx < 7 ? 2 : 0,
        totalSets: idx < 7 ? 20 : 0,
        totalReps: 0,
        totalVolumeKg: idx < 7 ? 6000 : 0,
        durationSeconds: 0,
      }));
      return { isPending: false, data: { days: 30, daily } };
    }
    return {
      isPending: false,
      data: {
        days: 7,
        current: {
          sessions: 7,
          totalSets: 90,
          totalReps: 800,
          totalVolumeKg: 21_273,
          durationSeconds: 18_000,
        },
        previous: {
          sessions: 4,
          totalSets: 60,
          totalReps: 500,
          totalVolumeKg: 15_000,
          durationSeconds: 12_000,
        },
        daily: [],
      },
    };
  });
});

const originalInnerWidth = window.innerWidth;

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: width,
  });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  setViewportWidth(originalInnerWidth);
});

afterAll(() => {
  setViewportWidth(originalInnerWidth);
});

describe("RightColumnStatWidget units, metric/imperial conversion, and semantic colors", () => {
  it("formats activity metrics with proper units across metric and imperial systems", () => {
    expect(
      formatRightColumnActivityMetric({
        metricKey: "distance",
        raw: 10_000,
        sportType: "RUN",
        systemUnit: "metric",
        sessionsUnit: "次",
      }),
    ).toEqual({ value: "10.0", unit: "km" });

    expect(
      formatRightColumnActivityMetric({
        metricKey: "distance",
        raw: 16_093.44,
        sportType: "RUN",
        systemUnit: "imperial",
        sessionsUnit: "sessions",
      }),
    ).toEqual({ value: "10.0", unit: "mi" });

    expect(
      formatRightColumnActivityMetric({
        metricKey: "distance",
        raw: 1000,
        sportType: "SWIM",
        systemUnit: "imperial",
        sessionsUnit: "sessions",
      }),
    ).toEqual({ value: "1,094", unit: "yd" });

    expect(
      formatRightColumnActivityMetric({
        metricKey: "speed",
        raw: 3.333333,
        sportType: "RUN",
        systemUnit: "metric",
        sessionsUnit: "次",
      }),
    ).toEqual({ value: "5:00", unit: "/km" });

    expect(
      formatRightColumnActivityMetric({
        metricKey: "speed",
        raw: 1,
        sportType: "SWIM",
        systemUnit: "imperial",
        sessionsUnit: "sessions",
      }),
    ).toEqual({ value: "1:31", unit: "/100yd" });

    expect(
      formatRightColumnActivityMetric({
        metricKey: "speed",
        raw: 10,
        sportType: "CYCLING",
        systemUnit: "imperial",
        sessionsUnit: "sessions",
      }),
    ).toEqual({ value: "22.4", unit: "mph" });

    expect(
      formatRightColumnActivityMetric({
        metricKey: "climb",
        raw: 1000,
        sportType: "CYCLING",
        systemUnit: "imperial",
        sessionsUnit: "sessions",
      }),
    ).toEqual({ value: "3,281", unit: "ft" });

    expect(
      formatRightColumnActivityMetric({
        metricKey: "calories",
        raw: 5802,
        sportType: "all",
        systemUnit: "metric",
        sessionsUnit: "次",
      }),
    ).toEqual({ value: "5,802", unit: "kcal" });

    expect(
      formatRightColumnActivityMetric({
        metricKey: "count",
        raw: 15,
        sportType: "all",
        systemUnit: "metric",
        sessionsUnit: "次",
      }),
    ).toEqual({ value: "15", unit: "次" });
  });

  it("applies distinct per-metric semantic colors to activity cards (calories orange, climb stone, HR rose, power violet)", () => {
    const metrics = [
      "calories",
      "climb",
      "heartRate",
      "power",
      "speed",
    ] as const;
    const seenFills = new Set<string>();

    for (const metricKey of metrics) {
      const { container, unmount } = render(
        <RightColumnStatWidget
          widget={{
            id: `w-${metricKey}`,
            type: "activity_chart",
            metricKey,
            span: 1,
          }}
          title={metricKey}
        />,
      );
      const fillEl = container.querySelector("[data-chart-title] svg[color]");
      const expected = getMetricProgressColors(metricKey, "light").fill;
      expect(fillEl?.getAttribute("color")).toBe(expected);
      seenFills.add(expected);
      unmount();
    }

    expect(seenFills.size).toBe(metrics.length);
  });

  it("renders health metrics with units (including steps) and distinct semantic icon colors instead of uniform green", () => {
    const healthKeys = [
      "sleep",
      "hrv",
      "restingHeartRate",
      "stress",
      "bodyBattery",
      "spo2",
      "steps",
    ] as const;
    const fills = new Set<string>();

    for (const key of healthKeys) {
      const { container, unmount } = render(
        <RightColumnStatWidget
          widget={{
            id: `h-${key}`,
            type: "health_metric",
            metricKey: key,
            span: 1,
          }}
          title={key}
          healthCard={{
            key,
            chartKind: key === "sleep" ? "sleep" : "line",
            latestValue: key === "sleep" ? 27360 : key === "steps" ? 11522 : 76,
            latestUnit: "",
            latestDate: "2026-12-07",
            provider: null,
            points: [{ date: "2026-12-07", value: 100 }],
          }}
        />,
      );
      if (key === "steps") {
        expect(screen.getByText("步")).toBeInTheDocument();
      }
      const fill = container
        .querySelector("[data-chart-title] svg[color]")
        ?.getAttribute("color");
      expect(fill).toBe(getMetricProgressColors(key, "light").fill);
      if (fill) fills.add(fill);
      unmount();
    }

    expect(fills.size).toBe(healthKeys.length);
  });

  it("converts strength volume between kg and lb, uses per-metric colors, and computes percentage against 30d rolling peak", () => {
    mockSystemUnit = "imperial";
    const { container, rerender } = render(
      <RightColumnStatWidget
        widget={{
          id: "s-vol",
          type: "strength_summary",
          metricKey: "totalVolumeKg",
          span: 1,
        }}
        title="力量总容量"
      />,
    );

    // 21273 kg * 2.20462 = 46899 lb
    expect(screen.getByText("46,899")).toBeInTheDocument();
    expect(screen.getByText("lb")).toBeInTheDocument();
    expect(screen.getByText("previousPeriod 33,069 lb")).toBeInTheDocument();
    fireEvent.contextMenu(screen.getByText("力量总容量"));
    fireEvent.click(screen.getByRole("switch"));
    expect(screen.getByText("strengthPeakShare")).toBeInTheDocument();
    // 21273 / (7 * 6000 = 42000) = 51% (not stuck at 100%)
    expect(screen.getByText("51%")).toBeInTheDocument();
    const volFill = container
      .querySelector("[data-chart-title] svg[color]")
      ?.getAttribute("color");
    expect(volFill).toBe(
      getMetricProgressColors("totalVolumeKg", "light").fill,
    );

    rerender(
      <RightColumnStatWidget
        widget={{
          id: "s-sess",
          type: "strength_summary",
          metricKey: "sessions",
          span: 1,
        }}
        title="力量次数"
      />,
    );
    const sessFill = container
      .querySelector("[data-chart-title] svg[color]")
      ?.getAttribute("color");
    expect(sessFill).toBe(getMetricProgressColors("sessions", "light").fill);
    expect(sessFill).not.toBe(volFill);

    rerender(
      <RightColumnStatWidget
        widget={{
          id: "s-sets",
          type: "strength_summary",
          metricKey: "totalSets",
          span: 1,
        }}
        title="力量总组数"
      />,
    );
    const setsFill = container
      .querySelector("[data-chart-title] svg[color]")
      ?.getAttribute("color");
    expect(setsFill).toBe(getMetricProgressColors("totalSets", "light").fill);
    expect(setsFill).not.toBe(volFill);
    expect(setsFill).not.toBe(sessFill);

    // Direct unit check on computeStrengthWeeklyPercent
    expect(
      computeStrengthWeeklyPercent({
        current: 100,
        previous: 50,
        daily30: Array.from({ length: 14 }, (_, idx) => ({
          date: `2026-12-${String(idx + 1).padStart(2, "0")}`,
          sessions: idx < 7 ? 30 : 10,
          totalSets: 0,
          totalReps: 0,
          totalVolumeKg: 0,
          durationSeconds: 0,
        })),
        field: "sessions",
      }),
    ).toBe(48); // 100 / 210
  });

  it("opens activity, health, and strength dialogs in Plan A canvas appearance without Z watermark", () => {
    const { unmount: unmountActivity } = render(
      <RightColumnStatWidget
        widget={{
          id: "w-distance",
          type: "activity_chart",
          metricKey: "distance",
          sportType: "RUN",
          span: 1,
        }}
        title="跑步 距离"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /跑步 距离/ }));
    expect(screen.getByTestId("mock-summary-chart")).toHaveAttribute(
      "data-appearance",
      "canvas",
    );
    expect(document.querySelector('img[src="/LOGO.png"]')).toBeNull();
    unmountActivity();

    const { unmount: unmountHealth } = render(
      <RightColumnStatWidget
        widget={{
          id: "w-sleep",
          type: "health_metric",
          metricKey: "sleep",
          span: 1,
        }}
        title="睡眠"
        healthCard={{
          key: "sleep",
          chartKind: "sleep",
          latestValue: 27360,
          latestUnit: "",
          latestDate: "2026-12-07",
          provider: null,
          points: [{ date: "2026-12-07", value: 27360 }],
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /睡眠/ }));
    expect(screen.getByTestId("mock-health-card")).toHaveAttribute(
      "data-appearance",
      "canvas",
    );
    unmountHealth();

    const { unmount: unmountStrength } = render(
      <RightColumnStatWidget
        widget={{
          id: "w-str-vol",
          type: "strength_summary",
          metricKey: "totalVolumeKg",
          span: 1,
        }}
        title="力量总容量"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /力量总容量/ }));
    expect(screen.getByTestId("mock-strength-widget")).toHaveAttribute(
      "data-appearance",
      "canvas",
    );
    unmountStrength();
  });

  it("falls back gracefully for legacy unscoped speed cards using preset fallbackSportType", () => {
    render(
      <RightColumnStatWidget
        widget={{
          id: "w-legacy-speed",
          type: "activity_chart",
          metricKey: "speed",
          sportType: "all",
          span: 1,
        }}
        title="配速/速度"
        fallbackSportType="RUN"
      />,
    );

    // Queries RUN weekly summary and formats pace in /km instead of mixed km/h
    expect(mockWeeklyPair).toHaveBeenCalledWith("RUN", true);
    expect(screen.getByText("/km")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /配速\/速度/ }));
    const chart = screen.getByTestId("mock-summary-chart");
    expect(chart).toHaveAttribute("data-appearance", "canvas");
    expect(chart).toHaveAttribute("data-fallback-sport", "RUN");
  });

  it("shows actual prior heart rate with a dark mode icon and suppresses comparison from chart settings", () => {
    mockScheme = "dark";
    const { container } = render(
      <RightColumnStatWidget
        widget={{
          id: "w-hr-dark",
          type: "activity_chart",
          metricKey: "heartRate",
          span: 1,
        }}
        title="心率"
      />,
    );

    const expected = getMetricProgressColors("heartRate", "dark");
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(
      container.querySelector("[data-chart-title] svg")?.getAttribute("color"),
    ).toBe(expected.fill);
    expect(screen.getByText(/previousPeriod 150 bpm/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "chartSettings" }));
    fireEvent.click(
      screen.getByRole("switch", { name: "comparePreviousPeriod" }),
    );
    expect(screen.queryByText(/previousPeriod 150 bpm/)).toBeNull();
  });

  it("opens activity, health, and strength mobile detail drawers as unified compact seamless bottom sheets with comfortable bottom padding", () => {
    setViewportWidth(390);

    render(
      <RightColumnStatWidget
        widget={{
          id: "w-distance-mobile",
          type: "activity_chart",
          metricKey: "distance",
          sportType: "CYCLING",
          span: 1,
        }}
        title="骑行 距离"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /骑行 距离/ }));

    const sheet = screen.getByRole("dialog");
    expect(sheet).toHaveAttribute("data-mobile-variant", "compact-sheet");
    expect(sheet).toHaveClass(
      "h-auto",
      "max-h-[85dvh]",
      "rounded-t-overlay",
      "bg-popover",
      "pb-safe",
    );
    expect(document.querySelector("[data-mobile-top-bar]")).toBeNull();
    expect(
      document.querySelector('[data-slot="metric-detail-sheet-header"]'),
    ).toHaveTextContent("骑行 距离");
    expect(
      document.querySelector('[data-slot="metric-detail-sheet-body"]'),
    ).toHaveClass("pb-6");
    expect(screen.getByTestId("mock-summary-chart")).toHaveAttribute(
      "data-appearance",
      "canvas",
    );
  });

  it("HOME-26(A): queries rolling 7-day summary pair for right-column activity cards (C52-C61)", () => {
    render(
      <RightColumnStatWidget
        widget={{
          id: "w-count-rolling",
          type: "activity_chart",
          metricKey: "count",
          sportType: "RUN",
          span: 1,
        }}
        title="跑步 次数"
      />,
    );
    expect(mockWeeklyPair).toHaveBeenCalledWith("RUN", true);
  });

  it("HOME-05: displays placeholder '-' instead of '0 W' or '0 bpm' when average sensor readings are null", () => {
    mockWeeklyPair.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        weekDistance: { current: 10_000, previous: 5_000 },
        weekDuration: { current: 3_600, previous: 1_800 },
        weekCount: { current: 2, previous: 1 },
        weekSpeed: { current: null, previous: null },
        weekPower: { current: null, previous: null },
        weekHeartRate: { current: null, previous: null },
        weekClimb: { current: 0, previous: 0 },
        weekCalories: { current: 0, previous: 0 },
      },
    });

    const { rerender } = render(
      <RightColumnStatWidget
        widget={{
          id: "w-power-null",
          type: "activity_chart",
          metricKey: "power",
          sportType: "CYCLING",
          span: 1,
        }}
        title="功率"
      />,
    );
    expect(screen.queryByText(/0\s*W/)).toBeNull();
    expect(screen.getByText("-")).toBeInTheDocument();

    rerender(
      <RightColumnStatWidget
        widget={{
          id: "w-hr-null",
          type: "activity_chart",
          metricKey: "heartRate",
          sportType: "RUN",
          span: 1,
        }}
        title="心率"
      />,
    );
    expect(screen.queryByText(/0\s*bpm/)).toBeNull();
    expect(screen.getByText("-")).toBeInTheDocument();
  });

  it("retries the failed 30-day strength reference independently of the current week", () => {
    const current = vi.fn();
    const peak = vi.fn();
    mockStrengthSummary.mockImplementation((days: number) => days === 30
      ? { isError: true, error: { status: 403 }, data: { daily: [] }, refetch: peak }
      : { data: { current: { sessions: 2 } }, refetch: current });
    render(
      <RightColumnStatWidget
        widget={{ id: "strength-peak", type: "strength_summary", metricKey: "sessions", span: 1 }}
        title="力量次数"
      />,
    );
    expect(screen.queryByRole("button", { name: /retry|重试/i })).toBeNull();
    fireEvent.contextMenu(screen.getByText("力量次数"));
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByRole("button", { name: /retry|重试/i }));
    expect(peak).toHaveBeenCalledOnce();
    expect(current).not.toHaveBeenCalled();
  });

  it("HOME-27: renders error + retry action instead of zero when right-column activity or strength initial query fails", () => {
    const refetchActivity = vi.fn();
    mockWeeklyPair.mockReturnValue({
      isPending: false,
      isError: true,
      data: undefined,
      refetch: refetchActivity,
    });
    const { rerender } = render(
      <RightColumnStatWidget
        widget={{
          id: "w-count-err",
          type: "activity_chart",
          metricKey: "count",
          sportType: "RUN",
          span: 1,
        }}
        title="跑步 次数"
      />,
    );
    const retryBtn = screen.getByRole("button", { name: /retry|重试/i });
    fireEvent.click(retryBtn);
    expect(refetchActivity).toHaveBeenCalledTimes(1);

    const refetchStrength = vi.fn();
    mockStrengthSummary.mockReturnValue({
      isPending: false,
      isError: true,
      data: undefined,
      refetch: refetchStrength,
    });
    rerender(
      <RightColumnStatWidget
        widget={{
          id: "w-strength-err",
          type: "strength_summary",
          metricKey: "sessions",
          span: 1,
        }}
        title="力量次数"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /retry|重试/i }));
    expect(refetchStrength).toHaveBeenCalled();
  });
});

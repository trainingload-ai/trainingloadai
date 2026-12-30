import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../../packages/messages/client-core/en.json";
import zhMessages from "../../../../../../../../packages/messages/client-core/zh.json";
import {
  BestDistanceWidget,
  computeBestDistanceTrend,
  formatPrDuration,
} from "./BestDistanceWidget";

const mocks = vi.hoisted(() => ({
  usePaceBestPerformance: vi.fn(),
  systemUnit: "metric" as "metric" | "imperial",
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({ systemUnit: mocks.systemUnit }),
}));

vi.mock("@/api/use-pace", () => ({
  usePaceBestPerformance: (...args: unknown[]) =>
    mocks.usePaceBestPerformance(...args),
}));

beforeEach(() => {
  mocks.systemUnit = "metric";
  mocks.usePaceBestPerformance.mockReturnValue({
    data: [
      {
        timeRange: {},
        values: {
          "1000": {
            timeSec: 218,
            paceSec: 218,
            activityId: "act-1k",
            activityTime: "2026-10-12T06:00:00.000Z",
          },
          "5000": {
            timeSec: 1185,
            paceSec: 237,
            activityId: "act-5k",
            activityTime: "2026-11-02T07:00:00.000Z",
          },
          "10000": {
            timeSec: 2490,
            paceSec: 249,
            activityId: "act-10k",
            activityTime: "2026-11-20T07:30:00.000Z",
          },
          "21097": {
            timeSec: 5412,
            paceSec: 256,
            activityId: "act-hm",
            activityTime: "2026-12-01T08:00:00.000Z",
          },
        },
        topValues: {
          "1000": [
            {
              timeSec: 218,
              paceSec: 218,
              activityId: "act-1k",
              activityTime: "2026-10-12T06:00:00.000Z",
            },
            {
              timeSec: 224,
              paceSec: 224,
              activityId: "act-1k-prev",
              activityTime: "2026-09-20T06:00:00.000Z",
            },
          ],
          "5000": [
            {
              timeSec: 1185,
              paceSec: 237,
              activityId: "act-5k",
              activityTime: "2026-09-01T07:00:00.000Z",
            },
            {
              timeSec: 1193,
              paceSec: 239,
              activityId: "act-5k-newer",
              activityTime: "2026-11-02T07:00:00.000Z",
            },
          ],
          "10000": [
            {
              timeSec: 2490,
              paceSec: 249,
              activityId: "act-10k",
              activityTime: "2026-11-20T07:30:00.000Z",
            },
          ],
        },
      },
    ],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("BestDistanceWidget", () => {
  it("formats durations accurately for minutes and hours", () => {
    expect(formatPrDuration(218)).toBe("3:38");
    expect(formatPrDuration(5412)).toBe("1:30:12");
    expect(formatPrDuration(0)).toBe("--:--");
    expect(formatPrDuration(null)).toBe("--:--");
  });

  it("computes improved/regressed delta only when >= 2 records exist", () => {
    expect(
      computeBestDistanceTrend([
        {
          timeSec: 1180,
          paceSec: 236,
          activityId: "a1",
          activityTime: "2026-11-01T00:00:00Z",
        },
      ]),
    ).toBeNull();

    // Faster PR than most recent earlier effort -> improved (green)
    expect(
      computeBestDistanceTrend([
        {
          timeSec: 1170,
          paceSec: 234,
          activityId: "a2",
          activityTime: "2026-11-10T00:00:00Z",
        },
        {
          timeSec: 1182,
          paceSec: 236,
          activityId: "a1",
          activityTime: "2026-10-15T00:00:00Z",
        },
      ]),
    ).toEqual({ direction: "improved", deltaSec: -12, formattedDelta: "12s" });

    // Newer effort slower than earlier PR -> regressed (red)
    expect(
      computeBestDistanceTrend([
        {
          timeSec: 1170,
          paceSec: 234,
          activityId: "a1",
          activityTime: "2026-09-10T00:00:00Z",
        },
        {
          timeSec: 1178,
          paceSec: 236,
          activityId: "a2",
          activityTime: "2026-11-15T00:00:00Z",
        },
      ]),
    ).toEqual({ direction: "regressed", deltaSec: 8, formattedDelta: "8s" });
  });

  it("renders span=1 2x2 RUN PR grid with green/red trend badges only where >= 2 records exist", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <BestDistanceWidget title="跑步最佳距离" sportType="RUN" span={1} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("best-distance-grid")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "跑步最佳距离" }));

    expect(mocks.usePaceBestPerformance).toHaveBeenCalledWith(
      [expect.objectContaining({ mode: "range" }), { mode: "all-time" }],
      "RUN",
      undefined,
      "distance",
      [400, 800, 1000, 3000, 5000, 10000, 21097, 42195],
      10,
    );
    expect(screen.getByRole("link", { name: "全部" })).toHaveAttribute(
      "href",
      "/pace/best-distance?sport=RUN",
    );
    expect(screen.getByTestId("best-distance-grid")).toHaveClass("grid-cols-2");
    expect(screen.getByTestId("best-distance-grid")).not.toHaveClass(
      "md:grid-cols-4",
    );

    // 1k improved by 6s -> green badge; 5k regressed by 8s -> red badge; 10k has only 1 record -> no badge
    const trend1k = screen.getByTestId("best-distance-trend-1000");
    expect(trend1k).toHaveAttribute("data-trend-direction", "improved");
    expect(trend1k).toHaveClass("bg-success-soft", "text-success");
    expect(trend1k).toHaveTextContent("↑ 快 6s");

    const trend5k = screen.getByTestId("best-distance-trend-5000");
    expect(trend5k).toHaveAttribute("data-trend-direction", "regressed");
    expect(trend5k).toHaveClass("bg-destructive-soft", "text-destructive");
    expect(trend5k).toHaveTextContent("↓ 慢 8s");

    expect(screen.queryByTestId("best-distance-trend-10000")).toBeNull();
    expect(screen.getByTestId("best-distance-tile-5000")).toHaveAttribute(
      "href",
      "/activities/act-5k",
    );
  });

  it("expands span=2 RUN PR grid to md:grid-cols-4 with 8 classic distances when >= 5 populated, and falls back to core 4 when < 4 populated", () => {
    mocks.usePaceBestPerformance.mockReturnValue({
      data: [
        {
          timeRange: {},
          values: {
            "400": {
              timeSec: 78,
              paceSec: 195,
              activityId: "a-400",
              activityTime: "2026-10-01T00:00:00Z",
            },
            "800": {
              timeSec: 165,
              paceSec: 206,
              activityId: "a-800",
              activityTime: "2026-10-02T00:00:00Z",
            },
            "1000": {
              timeSec: 212,
              paceSec: 212,
              activityId: "a-1k",
              activityTime: "2026-10-03T00:00:00Z",
            },
            "3000": {
              timeSec: 690,
              paceSec: 230,
              activityId: "a-3k",
              activityTime: "2026-10-04T00:00:00Z",
            },
            "5000": {
              timeSec: 1170,
              paceSec: 234,
              activityId: "a-5k",
              activityTime: "2026-10-05T00:00:00Z",
            },
            "10000": {
              timeSec: 2450,
              paceSec: 245,
              activityId: "a-10k",
              activityTime: "2026-10-06T00:00:00Z",
            },
            "21097": {
              timeSec: 5401,
              paceSec: 256,
              activityId: "a-hm",
              activityTime: "2026-10-07T00:00:00Z",
            },
            "42195": {
              timeSec: 11280,
              paceSec: 267,
              activityId: "a-fm",
              activityTime: "2026-10-08T00:00:00Z",
            },
          },
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    const { unmount } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <BestDistanceWidget title="跑步最佳距离" sportType="RUN" span={2} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("best-distance-grid")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "跑步最佳距离" }));

    expect(mocks.usePaceBestPerformance).toHaveBeenCalledWith(
      [expect.objectContaining({ mode: "range" }), { mode: "all-time" }],
      "RUN",
      undefined,
      "distance",
      [400, 800, 1000, 3000, 5000, 10000, 21097, 42195],
      10,
    );
    expect(screen.getByTestId("best-distance-grid")).toHaveClass(
      "grid-cols-2",
      "md:grid-cols-4",
    );
    expect(
      within(screen.getByTestId("best-distance-grid")).getByText("400m"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("best-distance-grid")).getByText("全马"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("best-distance-grid")).getByText("3:08:00"),
    ).toBeInTheDocument();
    unmount();

    // Fewer than 4 populated -> gracefully falls back to core 4 tiles in 4-col row
    mocks.usePaceBestPerformance.mockReturnValue({
      data: [
        {
          timeRange: {},
          values: {
            "1000": {
              timeSec: 215,
              paceSec: 215,
              activityId: "a-1k",
              activityTime: "2026-10-03T00:00:00Z",
            },
            "5000": {
              timeSec: 1180,
              paceSec: 236,
              activityId: "a-5k",
              activityTime: "2026-10-05T00:00:00Z",
            },
          },
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <BestDistanceWidget title="跑步最佳距离" sportType="RUN" span={2} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("best-distance-grid")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "跑步最佳距离" }));
    expect(
      within(screen.getByTestId("best-distance-grid")).queryByText("400m"),
    ).toBeNull();
    expect(
      within(screen.getByTestId("best-distance-grid")).getByText("1k"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("best-distance-grid")).getByText("半马"),
    ).toBeInTheDocument();
  });

  it("adapts RUN PR grid to imperial units (1mi and /mi pace)", () => {
    mocks.systemUnit = "imperial";
    mocks.usePaceBestPerformance.mockReturnValue({
      data: [
        {
          timeRange: {},
          values: {
            "1609": {
              timeSec: 360,
              paceSec: 224,
              activityId: "act-1mi",
              activityTime: "2026-10-05T07:00:00.000Z",
            },
          },
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <BestDistanceWidget
          title="Running Best Distance"
          sportType="RUN"
          span={1}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("best-distance-grid")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Running Best Distance" }),
    );

    expect(mocks.usePaceBestPerformance).toHaveBeenCalledWith(
      [expect.objectContaining({ mode: "range" }), { mode: "all-time" }],
      "RUN",
      undefined,
      "distance",
      [400, 800, 1609, 3000, 5000, 10000, 21097, 42195],
      10,
    );
    expect(
      within(screen.getByTestId("best-distance-grid")).getByText("1mi"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("best-distance-grid")).getByText("6:00"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("best-distance-grid")).getByText(/\/mi$/),
    ).toBeInTheDocument();
  });

  it("renders SWIM 6-distance span=2 grid and links View All to SWIM", () => {
    mocks.usePaceBestPerformance.mockReturnValue({
      data: [
        {
          timeRange: {},
          values: {
            "50": {
              timeSec: 40,
              paceSec: 80,
              activityId: "sw-50",
              activityTime: "2026-11-08T06:00:00.000Z",
            },
            "100": {
              timeSec: 88,
              paceSec: 88,
              activityId: "sw-100",
              activityTime: "2026-11-10T06:00:00.000Z",
            },
            "200": {
              timeSec: 185,
              paceSec: 93,
              activityId: "sw-200",
              activityTime: "2026-11-11T06:00:00.000Z",
            },
            "400": {
              timeSec: 390,
              paceSec: 98,
              activityId: "sw-400",
              activityTime: "2026-11-12T06:00:00.000Z",
            },
            "800": {
              timeSec: 820,
              paceSec: 103,
              activityId: "sw-800",
              activityTime: "2026-11-14T06:00:00.000Z",
            },
            "1500": {
              timeSec: 1620,
              paceSec: 108,
              activityId: "sw-1500",
              activityTime: "2026-11-16T06:00:00.000Z",
            },
          },
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <BestDistanceWidget title="游泳最佳距离" sportType="SWIM" span={2} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("best-distance-grid")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "游泳最佳距离" }));

    expect(mocks.usePaceBestPerformance).toHaveBeenCalledWith(
      [expect.objectContaining({ mode: "range" }), { mode: "all-time" }],
      "SWIM",
      undefined,
      "distance",
      [50, 100, 200, 400, 800, 1500],
      10,
    );
    expect(screen.getByRole("link", { name: "全部" })).toHaveAttribute(
      "href",
      "/pace/best-distance?sport=SWIM",
    );
    expect(screen.getByTestId("best-distance-grid")).toHaveClass(
      "grid-cols-2",
      "md:grid-cols-3",
    );
    expect(
      within(screen.getByTestId("best-distance-grid")).getByText("50m"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("best-distance-grid")).getByText("1500m"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("best-distance-grid")).getByText("27:00"),
    ).toBeInTheDocument();
  });
});

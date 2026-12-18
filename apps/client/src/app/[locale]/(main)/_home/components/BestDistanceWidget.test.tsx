import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../../packages/messages/client-core/en.json";
import zhMessages from "../../../../../../../../packages/messages/client-core/zh.json";
import { BestDistanceWidget, formatPrDuration } from "./BestDistanceWidget";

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

  it("renders 2x2 RUN PR grid in metric units with activity deep-links and View All link", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <BestDistanceWidget title="跑步最佳距离" sportType="RUN" />
      </NextIntlClientProvider>,
    );

    expect(mocks.usePaceBestPerformance).toHaveBeenCalledWith(
      [{ mode: "all-time" }],
      "RUN",
      undefined,
      "distance",
      [1000, 5000, 10000, 21097],
      1,
    );
    expect(screen.getByRole("link", { name: "全部" })).toHaveAttribute(
      "href",
      "/pace/best-distance?sport=RUN",
    );
    expect(screen.getByText("1k")).toBeInTheDocument();
    expect(screen.getByText("3:38")).toBeInTheDocument();
    expect(screen.getByText("19:45")).toBeInTheDocument();
    expect(screen.getByText("41:30")).toBeInTheDocument();
    expect(screen.getByText("半马")).toBeInTheDocument();
    expect(screen.getByText("1:30:12")).toBeInTheDocument();
    expect(screen.getByTestId("best-distance-tile-5000")).toHaveAttribute(
      "href",
      "/activities/act-5k",
    );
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
        <BestDistanceWidget title="Running Best Distance" sportType="RUN" />
      </NextIntlClientProvider>,
    );

    expect(mocks.usePaceBestPerformance).toHaveBeenCalledWith(
      [{ mode: "all-time" }],
      "RUN",
      undefined,
      "distance",
      [1609, 5000, 10000, 21097],
      1,
    );
    expect(screen.getByText("1mi")).toBeInTheDocument();
    expect(screen.getByText("6:00")).toBeInTheDocument();
    expect(screen.getByText(/\/mi$/)).toBeInTheDocument();
  });

  it("renders SWIM 100m / 400m / 800m / 1500m PR grid and links View All to SWIM", () => {
    mocks.usePaceBestPerformance.mockReturnValue({
      data: [
        {
          timeRange: {},
          values: {
            "100": { timeSec: 88, paceSec: 88, activityId: "sw-100", activityTime: "2026-11-10T06:00:00.000Z" },
            "400": { timeSec: 390, paceSec: 98, activityId: "sw-400", activityTime: "2026-11-12T06:00:00.000Z" },
            "800": { timeSec: 820, paceSec: 103, activityId: "sw-800", activityTime: "2026-11-14T06:00:00.000Z" },
            "1500": { timeSec: 1620, paceSec: 108, activityId: "sw-1500", activityTime: "2026-11-16T06:00:00.000Z" },
          },
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <BestDistanceWidget title="游泳最佳距离" sportType="SWIM" />
      </NextIntlClientProvider>,
    );

    expect(mocks.usePaceBestPerformance).toHaveBeenCalledWith(
      [{ mode: "all-time" }],
      "SWIM",
      undefined,
      "distance",
      [100, 400, 800, 1500],
      1,
    );
    expect(screen.getByRole("link", { name: "全部" })).toHaveAttribute(
      "href",
      "/pace/best-distance?sport=SWIM",
    );
    expect(screen.getByText("100m")).toBeInTheDocument();
    expect(screen.getByText("1:28")).toBeInTheDocument();
    expect(screen.getByText("1500m")).toBeInTheDocument();
    expect(screen.getByText("27:00")).toBeInTheDocument();
  });
});

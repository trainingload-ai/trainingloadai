import { SleepIntradayTimeline } from "./SleepTimelineChart";
import { afterEach, expect, it, vi, onTestFinished } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../packages/messages/client-core/en.json";
import { HealthMetricMiniChart } from "./HealthMetricMiniChart";
import type { HealthOverviewCard } from "./health-overview-model";

afterEach(cleanup);
it("shows the selected daily HRV as a number even when intraday samples exist", () => {
  const current = { date: "2026-12-03", value: 64, provider: "MANUAL" };
  const previous = { date: "2026-12-02", value: 60, provider: "MANUAL" };
  const card: HealthOverviewCard = {
    key: "hrv",
    chartKind: "line",
    latestDate: current.date,
    latestValue: 64,
    latestUnit: "ms",
    provider: "MANUAL",
    hrvType: "HRV_RMSSD_MS",
    points: [previous, current],
  };
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <HealthMetricMiniChart
        card={card}
        locale="en"
        rangeDays="latest"
        currentPoints={[current]}
        previousPoints={[previous]}
        intraday={{
          key: "hrv",
          hrvType: "HRV_RMSSD_MS",
          granularity: "intraday",
          currentDate: current.date,
          previousDate: previous.date,
          current: [
            { time: "2026-12-03T06:00Z", value: 65, provider: "MANUAL" },
          ],
          previous: [],
        }}
      />
    </NextIntlClientProvider>,
  );
  expect(screen.getByText("64", { exact: true })).toBeVisible();
  expect(screen.getByText("ms", { exact: true })).toBeVisible();
  expect(container.querySelector("[data-health-chart]")).toBeNull();
});

it("pairs HRV colors with a readable personal-reference state", () => {
  const points = Array.from({ length: 22 }, (_, index) => ({
    date: new Date(Date.parse("2026-12-03T00:00Z") - (21 - index) * 86_400_000)
      .toISOString()
      .slice(0, 10),
    value: index === 21 ? 64 : 50 + index,
  }));
  const card: HealthOverviewCard = {
    key: "hrv",
    chartKind: "line",
    latestDate: "2026-12-03",
    latestValue: 64,
    latestUnit: "ms",
    provider: "MANUAL",
    hrvType: "HRV_RMSSD_MS",
    points,
  };
  const show = (value: number) => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <HealthMetricMiniChart
        card={card}
        locale="en"
        rangeDays="latest"
        currentPoints={[{ date: card.latestDate, value }]}
        previousPoints={[]}
      />
    </NextIntlClientProvider>
  );
  const view = render(show(64));
  expect(screen.getByText(/Within baseline/)).toBeVisible();
  view.rerender(show(40));
  expect(screen.getByText(/Below baseline/)).toBeVisible();
  view.rerender(show(80));
  expect(screen.getByText(/Above baseline/)).toBeVisible();
});

it("renders personal baseline SVG chart with status-tagged points for multi-day HRV", () => {
  const points = [
    { date: "2026-12-01", value: 58 },
    { date: "2026-12-02", value: 64 },
    { date: "2026-12-03", value: 42 },
  ];
  const card: HealthOverviewCard = {
    key: "hrv",
    chartKind: "line",
    latestDate: "2026-12-03",
    latestValue: 42,
    latestUnit: "ms",
    provider: "MANUAL",
    hrvType: "HRV_RMSSD_MS",
    points,
  };
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <HealthMetricMiniChart
        card={card}
        locale="en"
        rangeDays="7"
        currentPoints={points}
        previousPoints={[]}
        baseline={{ center: 60, lower: 54, upper: 66, sampleSize: 21 }}
      />
    </NextIntlClientProvider>,
  );

  expect(container.querySelector('[data-health-chart="baseline"]')).not.toBeNull();
  expect(
    container.querySelectorAll("[data-health-point-date]").length,
  ).toBe(3);
  expect(
    container.querySelector('[data-health-point-date="2026-12-03"]')?.getAttribute(
      "data-health-point-status",
    ),
  ).toBe("below");
});

it("keeps sleep stages visible in a narrow card without main-sleep classification", ({ onTestFinished }) => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SleepIntradayTimeline
        locale="en"
        span={1}
        intraday={{
          key: "sleep",
          granularity: "intraday",
          currentDate: "2026-12-03",
          previousDate: "2026-12-02",
          previous: [],
          current: [{
            sessionId: "morning",
            time: "2026-12-03T05:00Z",
            endTime: "2026-12-03T10:00Z",
            stage: "core",
            value: 18000,
          }],
        }}
      />
    </NextIntlClientProvider>,
  );
  expect(container.querySelector('[data-sleep-view="timeline"]')).toBeVisible();
  expect(container.querySelector('[data-sleep-stage="core"]')).toBeVisible();
  const plot = container.querySelector('[data-sleep-view="timeline"] svg')!.parentElement!;
  expect(plot.querySelectorAll("[data-sleep-row-label]")).toHaveLength(4);
  expect(container.querySelectorAll("[data-sleep-time-label]")).toHaveLength(3);
});

it("rounds only the highest measured sleep stage even when awake time is missing", () => {
  const points = [
    { date: "2026-12-01", core: 14400, deep: 3600, value: 18000 },
    { date: "2026-12-02", core: 18000, awake: 0, value: 18000 },
  ];
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <HealthMetricMiniChart
        card={{
          key: "sleep",
          chartKind: "sleep",
          latestDate: points[1].date,
          latestValue: 18000,
          latestUnit: "s",
          provider: null,
          points,
        }}
        locale="en"
        rangeDays="3"
        sleepByDay
        currentPoints={points}
        previousPoints={[]}
      />
    </NextIntlClientProvider>,
  );
  const bars = container.querySelectorAll('[data-health-chart="sleep"] path[fill^="url"]');
  expect(bars).toHaveLength(3);
  expect(bars[0].getAttribute("d")).not.toContain("Q");
  expect(bars[1].getAttribute("d")).toContain("Q");
  expect(bars[2].getAttribute("d")).toContain("Q");
});

it("measures the sleep plot when switching from a single night to a weekly trend", ({ onTestFinished }) => {
  const points = Array.from({ length: 7 }, (_, index) => ({
    date: `2026-12-0${index + 1}`, core: 25200, value: 25200,
  }));
  vi.stubGlobal("ResizeObserver", class {
    constructor(private notify: ResizeObserverCallback) {}
    observe(target: Element) {
      if (target.matches('[data-health-chart="sleep"]')) {
        this.notify([{ target, contentRect: new DOMRect(0, 0, 720, 164) } as ResizeObserverEntry], this);
      }
    }
    unobserve() {}
    disconnect() {}
  });
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const chart = (rangeDays: "latest" | "7") => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <HealthMetricMiniChart
        card={{ key: "sleep", chartKind: "sleep", latestDate: points[6].date,
          latestValue: 25200, latestUnit: "s", provider: null, points }}
        locale="en"
        rangeDays={rangeDays}
        currentPoints={points}
        previousPoints={[]}
        intraday={rangeDays === "latest" ? {
          key: "sleep", granularity: "intraday", currentDate: points[6].date,
          previousDate: points[5].date, previous: [],
          current: [{ sessionId: "night", time: "2026-12-07T00:00Z",
            endTime: "2026-12-07T07:00Z", stage: "core", value: 25200 }],
        } : undefined}
      />
    </NextIntlClientProvider>
  );
  const { container, rerender } = render(chart("latest"));
  expect(container.querySelector("[data-sleep-view]")).toBeVisible();
  rerender(chart("7"));
  const svg = container.querySelector('[data-health-chart="sleep"] svg')!;
  expect(svg.getAttribute("viewBox")).toBe("0 0 720 164");
  const line = svg.querySelector("line")!;
  const tick = svg.querySelector("text")!;
  expect(Number(line.getAttribute("x2")) - Number(line.getAttribute("x1"))).toBeGreaterThan(650);
  expect(Number(tick.getAttribute("x"))).toBeGreaterThan(Number(line.getAttribute("x1")));
  expect(Number(tick.getAttribute("x"))).toBeLessThan(Number(line.getAttribute("x2")));
});

it.each(["hrv", "restingHeartRate"] as const)("measures %s after returning from the numeric summary", (key) => {
  vi.stubGlobal("ResizeObserver", class {
    constructor(private notify: ResizeObserverCallback) {}
    observe(target: Element) {
      this.notify([{ target, contentRect: new DOMRect(0, 0, 720, 164) } as ResizeObserverEntry], this);
    }
    unobserve() {}
    disconnect() {}
  });
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const points = [58, 64, 42].map((value, i) => ({ value, date: '2026-12-0' + (i + 1) }));
  const view = (rangeDays: "latest" | "3" | "7") => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <HealthMetricMiniChart card={{key,chartKind:"line",latestDate:points[2].date,latestValue:42,latestUnit:key==="hrv"?"ms":"bpm",provider:"MANUAL",points}}
        locale="en" rangeDays={rangeDays} currentPoints={points} previousPoints={[]} />
    </NextIntlClientProvider>
  );
  const {container,rerender} = render(view("latest"));
  rerender(view("latest"));
  rerender(view("3"));
  expect(container.querySelector('[data-health-chart] svg')?.getAttribute("viewBox")).toBe("0 0 720 164");
});

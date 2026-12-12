import { afterEach, expect, it } from "vitest";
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

import React from "react";
import dayjs from "dayjs";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildHomeHealthOverviewCards } from "@shared/health-overview";
import { HomeActivityTrend } from "./HomeActivityTrend";
import { HomeChartScope } from "./HomeChartControls";
import { HomeHealthTrend } from "./HomeHealthTrend";
import { HomeLoadTrend } from "./HomeLoadTrend";

function expectReading(
  scope: Pick<typeof screen, "getByTestId">,
  value: string,
  unit: string,
) {
  const number = scope.getByTestId("summary-metric-primary-value");
  expect(number).toBeVisible();
  expect(number.textContent).toBe(value);
  const suffix = scope.getByTestId("summary-metric-unit");
  expect(suffix).toBeVisible();
  expect(suffix.textContent).toBe(unit);
}

const rows = vi.fn();
const plan = vi.fn();
const intraday = vi.fn();
vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));
vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));
vi.mock("@/components/auth/ServerSessionProvider", () => ({
  useInitialSession: () => ({ user: { id: "test" } }),
}));
vi.mock("@/api/charts", () => ({
  getLocalIanaTimezone: () => "Asia/Shanghai",
  useChartSummaryRows: (...args: unknown[]) => rows(...args),
}));
vi.mock("@/api/health-data", () => ({ useHealthIntraday: () => intraday() }));
vi.mock("@/api/usePMC", () => ({
  usePMCData: () => ({ data: [{ date: "2026-12-09", value: 37 }] }),
}));
vi.mock("@/api/plans", () => ({ getActivePlanRange: () => null }));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQuery: (args: unknown) => plan(args),
}));

beforeEach(() => {
  rows.mockImplementation((key, { endDate, days } = {}) => ({
    data: endDate
      ? [
          { time: endDate, value: key === "heartRate" ? 140 : 10000 },
          ...(days === 14 || days === 28 || days === 60
            ? [
                {
                  time: dayjs(endDate)
                    .subtract(days / 2, "days")
                    .format("YYYY-MM-DD"),
                  value: 9000,
                },
              ]
            : []),
        ]
      : [],
  }));
  plan.mockReturnValue({ data: null });
  intraday.mockReturnValue({});
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

it("compares matching windows, also after opening a month or year, and keeps the setting per widget", () => {
  const view = (id: string) => (
    <HomeChartScope.Provider value={id}>
      <HomeActivityTrend
        appearance="soft"
        metricKey="distance"
        sportTypeOverride="RUN"
        title="Run"
      />
    </HomeChartScope.Provider>
  );
  const { unmount } = render(view("a"));
  expect(screen.queryByText("previousPeriod")).toBeNull();
  fireEvent.contextMenu(screen.getByText("Run"));
  fireEvent.click(screen.getByRole("switch"));
  expect(screen.getByText("previousPeriod")).toBeInTheDocument();
  unmount();
  const second = render(view("a"));
  expect(screen.getByText("previousPeriod")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "range14d" }));
  expect(rows.mock.calls.slice(-2)).toEqual([
    ["distance", expect.objectContaining({ days: 28, sportType: "RUN" })],
    ["distance", undefined],
  ]);
  fireEvent.click(screen.getByRole("button", { name: "range30d" }));
  expect(rows.mock.calls.at(-2)?.[1]).toMatchObject({ days: 60 });
  fireEvent.click(screen.getByRole("button", { name: "range14d" }));
  fireEvent.click(screen.getByText("Run"));
  const detail = within(screen.getByRole("dialog"));
  expect(detail.getByText("previousPeriod")).toBeInTheDocument();
  expect(detail.getByText("bucketMonth")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(detail.getByText("chartYear"));
  expect(rows).toHaveBeenLastCalledWith(
    "distance",
    expect.objectContaining({ mode: "month" }),
  );
  second.unmount();
  render(view("b"));
  expect(screen.queryByText("previousPeriod")).toBeNull();
});

it("allows scrolling over a chart and opens only settings after a long press", () => {
  vi.useFakeTimers();
  try {
    render(
      <HomeActivityTrend metricKey="distance" title="Run" appearance="soft" />,
    );
    const title = screen.getByRole("button", { name: "Run" });
    // jsdom has no PointerEvent constructor, so supply its inherited mouse fields.
    const pointer = (type: string, clientY: number) =>
      fireEvent(title, new MouseEvent(type, { bubbles: true, clientY }));
    pointer("pointerdown", 80);
    pointer("pointermove", 50);
    act(() => vi.advanceTimersByTime(600));
    expect(screen.queryByRole("dialog")).toBeNull();

    pointer("pointerdown", 80);
    act(() => vi.advanceTimersByTime(600));
    pointer("pointerup", 80);
    fireEvent.click(title);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("switch")).toBeVisible();
    expect(screen.queryByText("bucketWeek")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("recognizes a long press when pointerup arrives before the timer runs", () => {
  render(
    <HomeActivityTrend metricKey="distance" title="Run" appearance="soft" />,
  );
  const title = screen.getByRole("button", { name: "Run" });
  const pointer = (type: string, timeStamp: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientY: 80 });
    Object.defineProperty(event, "timeStamp", { value: timeStamp });
    fireEvent(title, event);
  };
  pointer("pointerdown", 100);
  pointer("pointerup", 875);
  fireEvent.click(title);
  expect(screen.getByRole("switch")).toBeVisible();
  expect(screen.queryByText("bucketWeek")).toBeNull();
});

it("opens the selected week from a 30 day view and hides placeholder rows", () => {
  const { container } = render(
    <HomeActivityTrend metricKey="count" title="Runs" appearance="soft" />,
  );
  fireEvent.click(screen.getByText("range30d"));
  const first = container.querySelector("[data-chart-point]")!;
  const date = first.getAttribute("aria-label")!.slice(0, 10);
  fireEvent.click(first);
  fireEvent.click(screen.getByText("Runs"));
  const detail = within(screen.getByRole("dialog"));
  expect(detail.getByText("bucketWeek")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const monday = dayjs(date).subtract((dayjs(date).day() + 6) % 7, "day");
  expect(
    detail.getByText(
      monday.format("YYYY-MM-DD") +
        " – " +
        monday.add(6, "day").format("YYYY-MM-DD"),
    ),
  ).toBeInTheDocument();
  expect(
    screen
      .getByRole("dialog")
      .querySelector("[data-chart-point][aria-pressed=true]"),
  ).toHaveAccessibleName(new RegExp(date));
  rows.mockReturnValue({
    data: [{ time: date, value: 121 }],
    isPlaceholderData: true,
  });
  fireEvent.click(detail.getByText("bucketMonth"));
  expect(
    screen.getByRole("dialog").querySelector('[aria-busy="true"]'),
  ).toBeInTheDocument();
  expect(detail.queryByTestId("summary-metric-primary-value")).toBeNull();
});

it("shows a training average over the observed days only", () => {
  rows.mockImplementation((key, { endDate } = {}) => ({
    data: [140, 0, 160, null].map((value) => ({ time: endDate, value })),
  }));
  render(<HomeActivityTrend metricKey="heartRate" appearance="soft" />);
  expectReading(screen, "150", "bpm");
  expect(screen.getByText(/healthAverage/)).toBeInTheDocument();
});
function health(
  key: string,
  metrics: Record<string, number>,
  referenceDate = "2026-12-11",
) {
  const cards = buildHomeHealthOverviewCards([
    {
      date: "2026-12-11",
      metrics: Object.entries(metrics).map(([type, value]) => ({
        type,
        value,
      })),
    },
  ] as Parameters<typeof buildHomeHealthOverviewCards>[0]);
  const card = cards.find((c) => c.key === key)!;
  const copy = {
    latest: "recent",
    sleepScoreShort: "score",
    noRecentData: "no recent data",
    rangeDays: (n: number) => String(n),
    [key]: key,
  } as React.ComponentProps<typeof HomeHealthTrend>["copy"];
  return render(
    <HomeHealthTrend
      card={card}
      span={1}
      referenceDate={referenceDate}
      locale="zh"
      copy={copy}
      appearance="soft"
      height="h-56"
    />,
  );
}
it("shows latest steps as a single reading and opens seven days on tap", () => {
  const { container } = health("steps", { STEP_COUNT: 7025 });
  expect(screen.getByText("7")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByText("recent"));
  expect(screen.getByText(/7,025/)).toBeInTheDocument();
  expect(container.querySelector("[data-chart-point]")).toBeNull();
  fireEvent.click(screen.getByText("steps"));
  expect(within(screen.getByRole("dialog")).getByText("7")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
it("scales SpO2 to the observed range with matching bar and average keys in both panels", () => {
  health("spo2", { SPO2_MIN_PERCENT: 95.3, SPO2_AVG_PERCENT: 98.1 });
  function verify(panel: HTMLElement) {
    const view = within(panel);
    expectReading(view, "98.1", "%");
    expect(view.getByText("95")).toBeVisible();
    expect(view.getByText("99")).toBeVisible();
    expect(view.queryByText("0")).toBeNull();
    const bar = panel.querySelector<SVGRectElement>("svg rect");
    const height = Number(bar?.ownerSVGElement?.getAttribute("viewBox")?.split(" ")[3]);
    expect(Number(bar?.getAttribute("height"))).toBeGreaterThan(height / 2);
    const dot = panel.querySelector<HTMLElement>("[data-chart-point] i")!;
    expect(dot.style.backgroundColor).toBeTruthy();
    expect(view.getByText("oxygenRange").querySelector("[aria-hidden]")).toHaveStyle({
      backgroundColor: dot.style.backgroundColor, opacity: "0.35",
    });
    expect(view.getByText("healthAverage").querySelector("[aria-hidden]")).toHaveStyle({
      backgroundColor: dot.style.backgroundColor,
    });
  }
  verify(screen.getByRole("article"));
  fireEvent.click(screen.getByRole("button", { name: "spo2" }));
  verify(screen.getByRole("dialog"));
});

it("keeps a narrow oxygen range visible at the 100% ceiling", () => {
  const { container } = health("spo2", { SPO2_MIN_PERCENT: 99.9, SPO2_AVG_PERCENT: 100 });
  expect(screen.getByText("99.9")).toBeVisible();
  expect(screen.queryByText("0")).toBeNull();
  expect(Number(container.querySelector("svg rect")?.getAttribute("height"))).toBeGreaterThan(10);
});

it("does not invent an average or range for a minimum-only oxygen reading", () => {
  const { container } = health("spo2", { SPO2_MIN_PERCENT: 96 });
  expectReading(screen, "96", "%");
  expect(screen.getByText(/readingLow/)).toBeVisible();
  expect(screen.queryByText(/healthAverage/)).toBeNull();
  expect(screen.queryByText("oxygenRange")).toBeNull();
  expect(container.querySelector("svg rect")).toBeNull();
  expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
});
it("distinguishes the battery's remaining charge from the daily extremes", () => {
  const { container } = health("bodyBattery", {
    BODY_BATTERY_LATEST: 45,
    BODY_BATTERY_MIN: 21,
    BODY_BATTERY_MAX: 87,
  });
  expect(screen.getByText(/batteryLatest/)).toBeInTheDocument();
  expectReading(screen, "45", "%");
  expect(
    container.querySelector("[data-chart-point]:last-child"),
  ).toHaveAccessibleName(/21%–87%/);
});
it("labels peak-only samples and uses a floating range for stress", () => {
  const peak = health("bodyBattery", { BODY_BATTERY_MAX: 73 });
  expect(screen.getByText(/readingPeak/)).toBeInTheDocument();
  expect(screen.queryByText(/batteryLatest/)).toBeNull();
  peak.unmount();
  const stress = health("stress", {
    STRESS_LEVEL_AVG: 25,
    STRESS_LEVEL_MAX: 59,
  });
  expect(
    stress.container.querySelector("[data-chart-point]:last-child"),
  ).toHaveAccessibleName(/25–59/);
  expect(stress.container.querySelector("svg rect")).toBeInTheDocument();
});
it("keeps the daily load summary in place without showing a prior value while loading or empty", () => {
  const week = [{ date: "2026-12-09", actual: 25, planned: 38, completed: 1 }];
  const { rerender } = render(
    <HomeLoadTrend today="2026-12-11" metric="load" week={week} />,
  );
  expectReading(screen, "25", "loadUnit");
  rerender(<HomeLoadTrend today="2026-12-11" metric="load" week={week} loading />);
  expect(screen.getByText("actual")).toBeVisible();
  expect(screen.getByTestId("summary-metric-primary-value")).toHaveTextContent("—");
  expect(screen.queryByText("25")).toBeNull();
  rerender(<HomeLoadTrend today="2026-12-11" metric="load" week={[]} />);
  expect(screen.getByText("noDataInRange")).toBeVisible();
  expect(screen.getByTestId("summary-metric-primary-value")).toHaveTextContent("—");
});

it("distinguishes a zero-filled week from a planned week without activity", () => {
  const day = { date: "2026-12-09", actual: 0, planned: 0, completed: 0 };
  const { rerender } = render(
    <HomeLoadTrend today="2026-12-11" metric="comparison" week={[day]} />,
  );
  expect(screen.getByText("noDataInRange")).toBeInTheDocument();
  expect(screen.queryByTestId("summary-metric-primary-value")).toBeNull();
  rerender(
    <HomeLoadTrend today="2026-12-11" metric="comparison" week={[{ ...day, planned: 38 }]} />,
  );
  expectReading(screen, "0", "loadUnit");
  expect(screen.getByText("38 loadUnit")).toBeInTheDocument();
});

it("keeps the sessions summary and clears the old count in an empty range", () => {
  const { rerender } = render(
    <HomeLoadTrend today="2026-12-11" metric="sessions"
      week={[{ date: "2026-12-09", actual: 25, planned: 38, completed: 2 }]} />,
  );
  expectReading(screen, "2", "sessions");
  rerender(<HomeLoadTrend today="2026-12-11" metric="sessions" week={[]} />);
  expect(screen.getByText("noDataInRange")).toBeVisible();
  expect(screen.getByText("completedLabel")).toBeVisible();
  expect(screen.queryByText("2")).toBeNull();
  expect(screen.getByTestId("summary-metric-primary-value")).toHaveTextContent("—");
});

it("keeps completed sessions on the weekly card's progress color", () => {
  const { container } = render(
    <HomeLoadTrend
      today="2026-12-11"
      metric="sessions"
      week={[{ date: "2026-12-09", actual: 25, planned: 38, completed: 2 }]}
    />,
  );
  expectReading(screen, "2", "sessions");
  expect(container.querySelector("svg linearGradient stop")).toHaveAttribute(
    "stop-color",
    expect.stringContaining("--progress-optimal-fill"),
  );
});

it("reads actual and planned load for the requested dates only when navigating away from this week", () => {
  render(
    <HomeLoadTrend
      today="2026-12-11"
      metric="comparison"
      week={[{ date: "2026-12-09", actual: 25, planned: 38, completed: 1 }]}
    />,
  );
  expectReading(screen, "25", "loadUnit");
  expect(screen.getByText("38 loadUnit")).toBeInTheDocument();
  expect(plan).toHaveBeenLastCalledWith(
    expect.objectContaining({ enabled: false }),
  );
  fireEvent.click(screen.getByText("rangeSixMonths"));
  expect(plan).toHaveBeenLastCalledWith(
    expect.objectContaining({
      enabled: true,
      queryKey: ["active-plan", "range", "2026-07-01", "2026-12-31"],
    }),
  );
  expectReading(screen, "37", "loadUnit");
});

it("keeps this period usable while the previous read waits or fails and retries only the failure", () => {
  const retry = vi.fn();
  const refresh = vi.fn();
  let failure = false;
  rows.mockImplementation((_key, params) => {
    if (!params) return {};
    if (params.endDate === dayjs().format("YYYY-MM-DD")) {
      return { data: [{ time: params.endDate, value: 154 }], refetch: refresh };
    }
    return { isLoading: !failure, isError: failure, refetch: retry };
  });
  render(
    <HomeActivityTrend metricKey="heartRate" title="Pulse" appearance="soft" />,
  );
  fireEvent.click(screen.getByText("Pulse"));
  const detail = within(screen.getByRole("dialog"));
  expectReading(detail, "154", "bpm");
  expect(detail.getByRole("status")).toHaveTextContent("loadingEllipsis");
  failure = true;
  fireEvent.click(detail.getByText("chartYear"));
  expectReading(detail, "154", "bpm");
  expect(detail.getByRole("status")).toHaveTextContent("loadFailed");
  fireEvent.click(detail.getByText("retry"));
  expect(retry).toHaveBeenCalledOnce();
  expect(refresh).not.toHaveBeenCalled();
});

it("distinguishes offline, empty and cached refresh failures", () => {
  const trend = (
    <HomeActivityTrend metricKey="count" title="Count" appearance="soft" />
  );
  rows.mockReturnValue({ isPaused: true, isPlaceholderData: true, data: [] });
  const view = render(trend);
  expect(screen.getByRole("alert")).toHaveTextContent("offline");
  expect(screen.queryByText("retry")).toBeNull();
  rows.mockReturnValue({ data: [] });
  view.rerender(React.cloneElement(trend));
  expect(screen.getByText("noDataInRange")).toBeVisible();
  rows.mockReturnValue({
    isError: true,
    data: [{ time: dayjs().format("YYYY-MM-DD"), value: 2 }],
  });
  view.rerender(React.cloneElement(trend));
  expectReading(screen, "2", "sessions");
  expect(screen.getByText("retry")).toBeVisible();
});

it("preserves the last battery reading when samples fail and retries the samples", () => {
  const refetch = vi.fn();
  intraday.mockReturnValue({ isError: true, refetch });
  health("bodyBattery", { BODY_BATTERY_LATEST: 42 });
  fireEvent.click(screen.getByText("recent"));
  expectReading(screen, "42", "%");
  fireEvent.click(screen.getByText(/retry/));
  expect(refetch).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "7" }));
  expect(screen.queryByText(/retry/)).toBeNull();
});

it("hides cached activity after the server denies access", () => {
  rows.mockReturnValue({
    isError: true,
    error: { status: 403 },
    data: [{ time: dayjs().format("YYYY-MM-DD"), value: 9 }],
  });
  render(
    <HomeActivityTrend metricKey="count" title="Count" appearance="soft" />,
  );
  expect(screen.queryByTestId("summary-metric-primary-value")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("loadFailed");
});

it("shows measured load without fabricating planned values when the plan API fails", () => {
  const refetch = vi.fn();
  plan.mockReturnValue({ isError: true, refetch });
  render(<HomeLoadTrend today="2026-12-11" metric="comparison" week={[]} />);
  fireEvent.click(screen.getByText("rangeSixMonths"));
  expectReading(screen, "37", "loadUnit");
  fireEvent.click(screen.getByText(/retry/));
  expect(refetch).toHaveBeenCalledOnce();
});

it("keeps a recent heart reading retryable after switching ranges by keyboard", () => {
  const refetch = vi.fn();
  intraday.mockReturnValue({ isError: true, refetch });
  health("restingHeartRate", { RESTING_HEART_RATE_BPM: 53 });
  const ranges = within(
    screen.getByRole("group", { name: /restingHeartRate/ }),
  );
  const week = ranges.getByText("7");
  fireEvent.keyDown(week, { key: "Home" });
  const latest = ranges.getByText("recent");
  expect(latest).toHaveFocus();
  expect(latest).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByText(/retry/));
  expect(refetch).toHaveBeenCalledOnce();
  fireEvent.keyDown(latest, { key: "ArrowRight" });
  expect(ranges.getByText("3")).toHaveFocus();
  expect(screen.queryByText(/retry/)).toBeNull();
});

it("aligns the count axis with integer grid marks even at seven sessions", () => {
  rows.mockReturnValue({
    data: [{ time: dayjs().format("YYYY-MM-DD"), value: 7 }],
  });
  const { container } = render(
    <HomeActivityTrend metricKey="count" appearance="soft" />,
  );
  const lines = Array.from(container.querySelectorAll("svg line[y1]"));
  expect(lines[0].closest("svg")!.parentElement!.querySelectorAll("[data-chart-y]")).toHaveLength(lines.length);
  const height = lines[0]
    .closest("svg")!
    .getAttribute("viewBox")!
    .split(" ")
    .map(Number)[3];
  expect(lines.map((line) => Number(line.getAttribute("y1")) / height)).toEqual(
    [1, 0.75, 0.5, 0.25, 0],
  );
  const gradient = container.querySelector("svg linearGradient")!;
  const bar = container.querySelector('svg path[fill^="url"]')!;
  expect(bar.getAttribute("fill")).toBe(`url(#${gradient.id})`);
  expect(
    Array.from(gradient.querySelectorAll("stop"), (stop) =>
      stop.getAttribute("stop-opacity"),
    ),
  ).toEqual(["0.9", "0.35"]);
  expect(container.querySelectorAll("[data-chart-point]")).toHaveLength(7);
});

it("keeps the sleep duration and stage timeline while intraday data is pending", () => {
  intraday.mockReturnValue({ isLoading: true, isFetching: true });
  const { container } = health("sleep", { SLEEP_ASLEEP_SECONDS: 25800, SLEEP_SCORE: 88 });
  function expectStages(root: HTMLElement) {
    expect(root.querySelector('[data-health-period-value="sleep"]')).toHaveTextContent("7");
    expect(root.querySelectorAll("[data-skeleton-stage]")).toHaveLength(5);
    expect(root.querySelector("[data-skeleton-bar]")).toBeNull();
  }
  expectStages(container);
  fireEvent.click(screen.getByText("sleep"));
  const dialog = screen.getByRole("dialog");
  expectStages(dialog);
  fireEvent.click(within(dialog).getByText("3"));
  expect(dialog.querySelector("[data-skeleton-stage]")).toBeNull();
});

it("does not show an expired sleep score next to a no-recent-data message", () => {
  health(
    "sleep",
    { SLEEP_ASLEEP_SECONDS: 25800, SLEEP_SCORE: 88 },
    "2026-12-16",
  );
  expect(screen.getByText("no recent data")).toBeVisible();
  expect(screen.queryByText(/score 88/)).toBeNull();
});

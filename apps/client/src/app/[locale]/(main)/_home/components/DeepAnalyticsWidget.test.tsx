import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
  usePowerDurationCurve: vi.fn(),
  useHeartRateDurationCurve: vi.fn(),
  usePaceDistanceCurve: vi.fn(),
  systemUnit: "metric" as "metric" | "imperial",
  purePmcPoints: [] as unknown[],
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({ systemUnit: dataMocks.systemUnit }),
}));

vi.mock("@/api/usePMC", () => ({
  usePMCData: (...args: unknown[]) => dataMocks.usePMCData(...args),
}));

vi.mock("@/api/use-power", () => ({
  usePowerDurationCurve: (...args: unknown[]) =>
    dataMocks.usePowerDurationCurve(...args),
  usePowerMmpHistory: () => ({ data: [], isLoading: false, isFetching: false }),
}));

vi.mock("@/api/use-pace", () => ({
  usePaceDistanceCurve: (...args: unknown[]) =>
    dataMocks.usePaceDistanceCurve(...args),
  usePaceBestPerformance: () => ({
    data: null,
    isLoading: false,
    isFetching: false,
  }),
}));

vi.mock("@/api/use-heart-rate", () => ({
  useHeartRateDurationCurve: (...args: unknown[]) =>
    dataMocks.useHeartRateDurationCurve(...args),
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
      power: "#7c3aed",
      heartRate: "#ef4444",
      speed: "#0284c7",
    },
    progressColors: {},
    plannedDashedStroke: "#9ca3af",
    getMetricColor: () => "#0284c7",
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
    return (
      <div data-testid="pure-pmc-chart" data-point-count={points.length} />
    );
  },
}));

beforeEach(() => {
  dataMocks.systemUnit = "metric";
  dataMocks.usePMCData.mockReturnValue({
    data: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  });
  dataMocks.usePowerDurationCurve.mockReturnValue({
    data: null,
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  });
  dataMocks.useHeartRateDurationCurve.mockReturnValue({
    data: null,
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  });
  dataMocks.usePaceDistanceCurve.mockReturnValue({
    data: null,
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

      const focusedCard = container.querySelector(
        '[data-deep-link-focused="true"]',
      );
      expect(focusedCard).not.toBeNull();
      expect(focusedCard).toHaveClass(
        "rounded-card",
        "ring-2",
        "ring-inset",
        "ring-ring",
      );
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

      expect(
        container.querySelector('[data-deep-link-focused="true"]'),
      ).toBeNull();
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
              {
                date: "2026-12-09",
                fitness: 50,
                fatigue: 52,
                form: -2,
                value: 45,
              },
              {
                date: "2026-12-15",
                fitness: 54.2,
                fatigue: 60.5,
                form: -6.3,
                value: 82,
              },
            ],
            isLoading: false,
            isError: false,
            refetch: vi.fn(),
          };
        }
        if (startDate === "2026-12-02" && endDate === "2026-12-15") {
          return {
            data: [
              {
                date: "2026-12-02",
                fitness: 46,
                fatigue: 48,
                form: -2,
                value: 40,
              },
              {
                date: "2026-12-15",
                fitness: 53.1,
                fatigue: 58.4,
                form: -5.3,
                value: 74,
              },
            ],
            isLoading: false,
            isError: false,
            refetch: vi.fn(),
          };
        }
        return {
          data: [
            {
              date: "2026-11-16",
              fitness: 42,
              fatigue: 44,
              form: -2,
              value: 30,
            },
            {
              date: "2026-12-15",
              fitness: 51.8,
              fatigue: 56.2,
              form: -4.4,
              value: 65,
            },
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

    const buttons = screen.getAllByRole("button", { name: /^\d+天$/ });
    expect(buttons.map((b) => b.textContent)).toEqual(["7天", "14天", "30天"]);
    expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[1]).toHaveAttribute("aria-pressed", "false");
    expect(buttons[2]).toHaveAttribute("aria-pressed", "false");
    expect(dataMocks.usePMCData).toHaveBeenLastCalledWith(
      { startDate: "2026-12-09", endDate: "2026-12-15" },
      { chartRead: true },
    );
    expect(screen.getByText("54.2")).toBeInTheDocument();
    expect(screen.getByTestId("pure-pmc-chart")).toHaveAttribute(
      "data-point-count",
      "2",
    );

    fireEvent.click(buttons[1]);
    expect(buttons[1]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[0]).toHaveAttribute("aria-pressed", "false");
    expect(dataMocks.usePMCData).toHaveBeenLastCalledWith(
      { startDate: "2026-12-02", endDate: "2026-12-15" },
      { chartRead: true },
    );
    expect(screen.getByText("53.1")).toBeInTheDocument();

    fireEvent.click(buttons[2]);
    expect(buttons[2]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[1]).toHaveAttribute("aria-pressed", "false");
    expect(dataMocks.usePMCData).toHaveBeenLastCalledWith(
      { startDate: "2026-11-16", endDate: "2026-12-15" },
      { chartRead: true },
    );
    expect(screen.getByText("51.8")).toBeInTheDocument();

    fireEvent.click(buttons[0]);
    expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[2]).toHaveAttribute("aria-pressed", "false");
    expect(dataMocks.usePMCData).toHaveBeenLastCalledWith(
      { startDate: "2026-12-09", endDate: "2026-12-15" },
      { chartRead: true },
    );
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
      expect(dataMocks.usePMCData).toHaveBeenLastCalledWith(
        { startDate: "2026-12-09", endDate: "2026-12-15" },
        { chartRead: true },
      );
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
    expect(dataMocks.usePMCData).toHaveBeenLastCalledWith(
      { startDate: "2026-11-16", endDate: "2026-12-15" },
      { chartRead: true },
    );
  });

  it.each([
    ["paceCurve", "SWIM", "游泳 配速曲线"],
    ["powerCurve", "CYCLING", "骑行 功率曲线"],
    ["paceCurve", "RUN", "跑步 配速曲线"],
    ["powerCurve", "RUN", "跑步 功率曲线"],
    ["heartRateCurve", "RUN", "跑步 心率曲线"],
  ] as const)(
    "keeps %s for %s free of unit suffixes and moves PB controls into details",
    (metricKey, sportType, title) => {
      render(
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <DeepAnalyticsWidget
            metricKey={metricKey}
            sportType={sportType}
            title={title}
          />
        </NextIntlClientProvider>,
      );

      expect(screen.getByRole("button", { name: "30天" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      expect(screen.getByRole("button", { name: "90天" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(screen.getByRole("button", { name: "今年" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      expect(screen.queryByTestId("compare-pb-toggle")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: title }));
      expect(screen.getByTestId("compare-pb-toggle")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    },
  );
});

describe("Mobile overview curve readouts", () => {
  beforeEach(() => vi.stubGlobal("innerWidth", 390));
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    {
      metric: "paceCurve",
      sport: "RUN",
      mock: dataMocks.usePaceDistanceCurve,
      row: { "400m": 0, "800m": 237, "1k": 218 },
      value: "3:57",
      unit: "/km",
      caption: "距离 800m",
    },
    {
      metric: "paceCurve",
      sport: "SWIM",
      mock: dataMocks.usePaceDistanceCurve,
      row: { "50m": 78, "100m": 88 },
      value: "1:11",
      unit: "/100yd",
      caption: "距离 50m",
    },
    {
      metric: "heartRateCurve",
      sport: "RUN",
      mock: dataMocks.useHeartRateDurationCurve,
      row: { "5s": NaN, "30s": -1, "1m": 177.7, "5m": 185 },
      value: "178",
      unit: "bpm",
      caption: "时长 1m",
    },
    {
      metric: "powerCurve",
      sport: "CYCLING",
      mock: dataMocks.usePowerDurationCurve,
      row: { "5s": Infinity, "30s": 0, "1m": 417.3, "5m": 370 },
      value: "417",
      unit: "W",
      caption: "时长 1m",
    },
  ] as const)(
    "uses the first valid current $sport $metric point",
    ({ metric, sport, mock, row, value, unit, caption }) => {
      if (sport === "SWIM") dataMocks.systemUnit = "imperial";
      mock.mockImplementation((ranges) => ({
        data: [
          ranges[0].mode === "all-time"
            ? { "400m": 180, "800m": 190, "50m": 60, "5s": 220, "1m": 200 }
            : row,
        ],
      }));
      render(
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <DeepAnalyticsWidget
            metricKey={metric}
            sportType={sport}
            title={metric}
          />
        </NextIntlClientProvider>,
      );
      expect(
        screen.getByTestId("summary-metric-primary-value").textContent,
      ).toBe(value);
      expect(screen.getByTestId("summary-metric-unit").textContent).toBe(unit);
      expect(screen.getByText(caption)).toBeInTheDocument();
      expect(screen.getByRole("slider")).toHaveStyle({ height: "218px" });
      expect(document.querySelector("[data-chart-tooltip]")).toBeNull();
    },
  );

  it("ignores synthetic mouse movement on scroll and selects only during a local press", () => {
    dataMocks.useHeartRateDurationCurve.mockReturnValue({
      data: [
        { "5s": 183, "30s": 179, "1m": 175, "5m": 171, "20m": 162, "60m": 156 },
      ],
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <DeepAnalyticsWidget metricKey="heartRateCurve" title="心率曲线" />
      </NextIntlClientProvider>,
    );
    const plot = screen.getByRole("slider");
    vi.spyOn(plot, "getBoundingClientRect").mockReturnValue(
      new DOMRect(20, 0, 340, 218),
    );
    const mouse = (type: string, clientX: number, buttons: number) =>
      fireEvent(
        plot,
        Object.assign(
          new MouseEvent(type, { bubbles: true, clientX, clientY: 74, buttons }),
          { isPrimary: true, pointerType: "mouse", pointerId: 1 },
        ),
      );

    expect(plot).toHaveAttribute("aria-valuetext", "5s · 183 bpm");
    mouse("pointermove", 251, 0);
    expect(plot).toHaveAttribute("aria-valuetext", "5s · 183 bpm");
    mouse("pointermove", 251, 1);
    expect(plot).toHaveAttribute("aria-valuetext", "5s · 183 bpm");
    mouse("pointerdown", 251, 1);
    expect(plot).toHaveAttribute("aria-valuetext", "20m · 162 bpm");
    mouse("pointermove", 330, 0);
    expect(plot).toHaveAttribute("aria-valuetext", "20m · 162 bpm");
    mouse("pointermove", 330, 1);
    mouse("pointerup", 330, 0);
    mouse("pointermove", 251, 0);
    expect(plot).toHaveAttribute("aria-valuetext", "60m · 156 bpm");
  });

  it("tracks presses, slides and keyboard selection, leaving vertical scroll and details available", () => {
    dataMocks.systemUnit = "imperial";
    dataMocks.usePaceDistanceCurve.mockReturnValue({
      data: [{ "400m": 200, "800m": 220, "1mi": 240 }],
    });
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <DeepAnalyticsWidget
          metricKey="paceCurve"
          sportType="RUN"
          title="Run pace"
        />
      </NextIntlClientProvider>,
    );
    const plot = screen.getByRole("slider");
    vi.spyOn(plot, "getBoundingClientRect").mockReturnValue(
      new DOMRect(20, 0, 340, 218),
    );
    const pointer = (type: string, clientX: number) =>
      fireEvent(
        plot,
        Object.assign(
          new MouseEvent(type, { bubbles: true, cancelable: true, clientX }),
          { isPrimary: true, pointerType: "touch" },
        ),
      );
    expect(plot).toHaveClass("touch-pan-y");
    expect(screen.getByTestId("summary-metric-unit")).toHaveTextContent("/mi");
    const hits = plot.querySelectorAll('rect[fill="transparent"]');
    fireEvent.click(hits[2]);
    expect(screen.getByText("Distance 1mi")).toBeInTheDocument();
    expect(pointer("pointerdown", 185)).toBe(true);
    expect(screen.getByText("Distance 800m")).toBeInTheDocument();
    expect(
      screen.getByTestId("summary-metric-primary-value"),
    ).toHaveTextContent("5:54");
    expect(pointer("pointermove", 330)).toBe(true);
    pointer("pointerup", 330);
    fireEvent.click(hits[1], { detail: 1 });
    expect(screen.getByText("Distance 1mi")).toBeInTheDocument();
    expect(
      screen.getByTestId("summary-metric-primary-value"),
    ).toHaveTextContent("6:26");
    pointer("pointerdown", 25);
    pointer("pointercancel", 25);
    expect(plot).toHaveAttribute("aria-valuetext", "1mi · 6:26 /mi");
    fireEvent.keyDown(plot, { key: "ArrowLeft" });
    expect(screen.getByText("Distance 800m")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Run pace" }));
    const detail = within(screen.getByRole("dialog"));
    expect(detail.queryByRole("slider")).toBeNull();
    expect(detail.queryByTestId("summary-metric-primary-value")).toBeNull();
    expect(detail.getByRole("img")).toHaveAttribute("height", "256");
    expect(detail.getByTestId("compare-pb-toggle")).toBeInTheDocument();
  });

  it("resets to the first duration on range and sport changes even when keys match", () => {
    dataMocks.useHeartRateDurationCurve.mockReturnValue({
      data: [{ "5s": 188, "1m": 179 }],
    });
    const view = (sport: "RUN" | "CYCLING") => (
      <NextIntlClientProvider locale="ja" messages={jaMessages}>
        <DeepAnalyticsWidget
          metricKey="heartRateCurve"
          sportType={sport}
          title="心拍"
        />
      </NextIntlClientProvider>
    );
    const { rerender } = render(view("RUN"));
    fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
    expect(screen.getByText("時間 1m")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "30日" }));
    expect(screen.getByText("時間 5s")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
    rerender(view("CYCLING"));
    expect(screen.getByText("時間 5s")).toBeInTheDocument();
  });

  it("never fills an empty or loading period with history or retained data", () => {
    let current = { data: [{ "5s": 440 }], isPlaceholderData: false };
    dataMocks.usePowerDurationCurve.mockImplementation((ranges) =>
      ranges[0].mode === "all-time" ? { data: [{ "5s": 900 }] } : current,
    );
    const view = () => (
      <NextIntlClientProvider locale="zh-Hant" messages={zhHantMessages}>
        <DeepAnalyticsWidget
          metricKey="powerCurve"
          sportType="RUN"
          title="功率"
        />
      </NextIntlClientProvider>
    );
    const { rerender } = render(view());
    expect(
      screen.getByTestId("summary-metric-primary-value"),
    ).toHaveTextContent("440");
    current = { ...current, isPlaceholderData: true };
    fireEvent.click(screen.getByRole("button", { name: "30天" }));
    expect(screen.queryByTestId("summary-metric-primary-value")).toBeNull();
    current = { data: [{ "5s": 0 }], isPlaceholderData: false };
    rerender(view());
    expect(screen.queryByTestId("summary-metric-primary-value")).toBeNull();
    expect(
      screen.getByText(zhHantMessages.V2HomePage.deepAnalytics.noDataInRange),
    ).toBeVisible();
  });
});

describe("Curve summary plots and expanded comparison grids", () => {
  it("compares power to all-time by default, shows delta on hover and the grid only in details", () => {
    dataMocks.usePowerDurationCurve.mockImplementation((ranges: unknown) => {
      if (ranges == null) {
        return {
          data: null,
          isLoading: false,
          isError: false,
          refetch: vi.fn(),
        };
      }
      const isAllTime =
        Array.isArray(ranges) &&
        (ranges[0] as { mode?: string })?.mode === "all-time";
      return {
        data: [
          isAllTime
            ? {
                "5s": 1200,
                "30s": 700,
                "1m": 560,
                "3m": 380,
                "5m": 340,
                "20m": 300,
                "60m": 270,
              }
            : {
                "5s": 1050,
                "30s": 640,
                "1m": 510,
                "3m": 350,
                "5m": 310,
                "20m": 285,
                "60m": 255,
              },
        ],
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      };
    });

    const { container } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <DeepAnalyticsWidget
          metricKey="powerCurve"
          sportType="CYCLING"
          title="骑行 功率曲线"
        />
      </NextIntlClientProvider>,
    );

    expect(container.querySelector("[data-curve-annotation]")).toBeNull();
    expect(screen.queryByTestId("summary-metric-primary-value")).toBeNull();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByText("本期")).toBeNull();
    expect(dataMocks.usePowerDurationCurve).toHaveBeenCalledWith(
      [{ mode: "all-time" }],
      "CYCLING",
    );
    const hitRects = container.querySelectorAll('rect[fill="transparent"]');
    // Index 5 corresponds to 20m (5s, 30s, 1m, 3m, 5m, 20m, 60m)
    fireEvent.mouseEnter(hitRects[5]!);
    expect(screen.getByText("285 W (4.07 W/kg)")).toBeInTheDocument();
    expect(screen.getByText("300 W")).toBeInTheDocument();
    expect(screen.getByText("-5.0%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /骑行 功率曲线/ }));
    const dialog = screen.getByRole("dialog");
    const table = within(dialog).getByRole("table");
    const cardGrid = within(dialog).getByTestId("curve-card-grid");
    expect(within(cardGrid).getAllByText("本期")).toHaveLength(7);
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["时长", "本期 (W)", "全部"]);
    const row5s = within(table).getByRole("row", { name: /5s/ });
    expect(within(row5s).getByText("1050")).toBeInTheDocument();
    expect(within(row5s).getByText("1200")).toBeInTheDocument();
  });

  it("shows the heart rate plot without an inline table and renders a 6-row table in details", () => {
    dataMocks.useHeartRateDurationCurve.mockImplementation(
      (ranges: unknown) => {
        if (ranges == null)
          return {
            data: null,
            isLoading: false,
            isError: false,
            refetch: vi.fn(),
          };
        const isAllTime =
          Array.isArray(ranges) &&
          (ranges[0] as { mode?: string })?.mode === "all-time";
        return {
          data: [
            isAllTime
              ? {
                  "5s": 195,
                  "30s": 192,
                  "1m": 188,
                  "5m": 182,
                  "20m": 176,
                  "60m": 168,
                }
              : {
                  "5s": 188,
                  "30s": 185,
                  "1m": 180,
                  "5m": 175,
                  "20m": 170,
                  "60m": 162,
                },
          ],
          isLoading: false,
          isError: false,
          refetch: vi.fn(),
        };
      },
    );

    const { container } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <DeepAnalyticsWidget
          metricKey="heartRateCurve"
          sportType="RUN"
          title="跑步 心率曲线"
        />
      </NextIntlClientProvider>,
    );

    expect(container.querySelector("[data-curve-annotation]")).toBeNull();
    expect(screen.queryByText("本期")).toBeNull();
    fireEvent.click(screen.getByText("跑步 心率曲线"));
    const dialog = screen.getByRole("dialog");
    const table = within(dialog).getByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["时长", "本期 (bpm)", "全部"]);
    expect(
      table.querySelectorAll("tbody th[scope='row']"),
    ).toHaveLength(6);
    expect(
      Array.from(table.querySelectorAll("tbody th[scope='row']")).map(
        (th) => th.textContent,
      ),
    ).toEqual(["5s", "30s", "1m", "5m", "20m", "60m"]);

    fireEvent.click(screen.getByTestId("compare-pb-toggle"));
    expect(dataMocks.useHeartRateDurationCurve).toHaveBeenLastCalledWith(
      null,
      "RUN",
    );
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["时长", "本期 (bpm)"]);
    fireEvent.click(screen.getByTestId("compare-pb-toggle"));
    expect(dataMocks.useHeartRateDurationCurve).toHaveBeenCalledWith(
      [{ mode: "all-time" }],
      "RUN",
    );
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["时长", "本期 (bpm)", "全部"]);
  });

  it("renders responsive semantic table on desktop and preserves card grid on mobile for RUN and SWIM pace curves", () => {
    dataMocks.usePaceDistanceCurve.mockImplementation(
      (ranges: unknown, sport: string) => {
        if (ranges == null)
          return {
            data: null,
            isLoading: false,
            isError: false,
            refetch: vi.fn(),
          };
        if (sport === "SWIM") {
          return {
            data: [
              {
                "50m": 78,
                "100m": 88,
                "200m": 94,
                "400m_swim": 98,
                "800m_swim": 103,
                "1500m_swim": 108,
              },
            ],
            isLoading: false,
            isError: false,
            refetch: vi.fn(),
          };
        }
        return {
          data: [
            {
              "400m": 205,
              "800m": 212,
              "1k": 218,
              "1mi": 225,
              "3k": 232,
              "5k": 240,
              "10k": 252,
              "21.1k": 265,
            },
          ],
          isLoading: false,
          isError: false,
          refetch: vi.fn(),
        };
      },
    );

    const { container, unmount } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <DeepAnalyticsWidget
          metricKey="paceCurve"
          sportType="RUN"
          title="跑步 配速曲线"
        />
      </NextIntlClientProvider>,
    );

    expect(screen.queryByTestId("curve-kpi-strip")).toBeNull();
    expect(container.querySelector("[data-curve-annotation]")).toBeNull();
    expect(screen.queryByText("本期")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /跑步 配速曲线/ }));
    const runDialog = screen.getByRole("dialog");
    const runTableWrapper = within(runDialog).getByTestId("curve-table");
    const runCardGrid = within(runDialog).getByTestId("curve-card-grid");
    expect(runTableWrapper).toHaveClass("hidden", "md:block");
    expect(runCardGrid).toHaveClass("grid-cols-3", "md:hidden");

    const runTable = within(runTableWrapper).getByRole("table", {
      name: "跑步 配速曲线",
    });
    expect(
      within(runTable)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["距离", "本期 (/km)", "全部"]);
    expect(
      Array.from(runTable.querySelectorAll("tbody th[scope='row']")).map(
        (th) => th.textContent,
      ),
    ).toEqual(["400m", "800m", "1k", "3k", "5k", "10k", "半马"]);
    expect(within(runTable).getAllByText("3:38").length).toBeGreaterThan(0);
    expect(within(runTable).getAllByText("4:00").length).toBeGreaterThan(0);
    expect(within(runTable).getAllByText("4:12").length).toBeGreaterThan(0);
    expect(within(runTable).getAllByText("4:25").length).toBeGreaterThan(0);

    // Selecting a row highlights the linked chart point and toggles off cleanly
    const btn5k = within(runTable).getByRole("button", { name: "5k" });
    fireEvent.click(btn5k);
    expect(btn5k).toHaveAttribute("aria-pressed", "true");
    expect(btn5k.closest("tr")).toHaveAttribute("data-state", "selected");
    expect(
      runDialog.querySelector('[data-chart-kind="curve-profile"]'),
    ).toHaveAttribute("data-active-key", "5k");
    fireEvent.click(btn5k);
    expect(btn5k).toHaveAttribute("aria-pressed", "false");
    expect(btn5k.closest("tr")).not.toHaveAttribute("data-state");

    // Switching range clears any selected row
    fireEvent.click(btn5k);
    expect(btn5k).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(runDialog).getByRole("button", { name: "30天" }));
    expect(btn5k).toHaveAttribute("aria-pressed", "false");
    unmount();

    const swimRendered = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <DeepAnalyticsWidget
          metricKey="paceCurve"
          sportType="SWIM"
          title="游泳 配速曲线"
        />
      </NextIntlClientProvider>,
    );
    expect(
      swimRendered.container.querySelector("[data-curve-annotation]"),
    ).toBeNull();
    expect(screen.queryByText("本期")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /游泳 配速曲线/ }));
    const swimDialog = screen.getByRole("dialog");
    expect(swimDialog).toHaveAccessibleName("游泳 配速曲线 (/100m)");
    expect(within(swimDialog).getByTestId("curve-table")).toHaveClass(
      "hidden",
      "md:block",
    );
    expect(within(swimDialog).getByTestId("curve-card-grid")).toHaveClass(
      "grid-cols-3",
      "md:hidden",
    );
    const swimTable = within(swimDialog).getByRole("table", {
      name: "游泳 配速曲线",
    });
    expect(
      within(swimTable)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["距离", "本期 (/100m)", "全部"]);
    expect(within(swimTable).getAllByText("1:28").length).toBeGreaterThan(0);
    expect(within(swimTable).getAllByText("1:38").length).toBeGreaterThan(0);
    expect(within(swimTable).getAllByText("1:48").length).toBeGreaterThan(0);
  });

  it("renders em-dash empty slots as disabled rows and adapts table headers to imperial units", () => {
    dataMocks.usePaceDistanceCurve.mockReturnValue({
      data: [
        {
          "400m": 205,
          "800m": 212,
          "1k": 218,
          "1mi": 225,
          "3k": 232,
          "5k": 240,
          "10k": 252,
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    const { unmount } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <DeepAnalyticsWidget
          metricKey="paceCurve"
          sportType="RUN"
          title="跑步 配速曲线"
        />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /跑步 配速曲线/ }));
    const zhTable = within(screen.getByRole("dialog")).getByRole("table");
    const halfMarathonBtn = within(zhTable).getByRole("button", {
      name: "半马",
    });
    expect(halfMarathonBtn).toBeDisabled();
    expect(within(halfMarathonBtn.closest("tr")!).getAllByText("—")).toHaveLength(
      2,
    );
    unmount();

    dataMocks.systemUnit = "imperial";
    const { unmount: unmountEnRun } = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <DeepAnalyticsWidget
          metricKey="paceCurve"
          sportType="RUN"
          title="Running Pace Curve"
        />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Running Pace Curve/ }));
    const enRunTable = within(screen.getByRole("dialog")).getByRole("table");
    expect(
      within(enRunTable)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["Distance", "Period (/mi)", "All"]);
    expect(
      within(enRunTable).getByRole("button", { name: "1mi" }),
    ).toBeInTheDocument();
    unmountEnRun();

    dataMocks.usePaceDistanceCurve.mockReturnValue({
      data: [
        {
          "50m": 78,
          "100m": 88,
          "200m": 94,
          "400m_swim": 98,
          "800m_swim": 103,
          "1500m_swim": 108,
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <DeepAnalyticsWidget
          metricKey="paceCurve"
          sportType="SWIM"
          title="Swimming Pace Curve"
        />
      </NextIntlClientProvider>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Swimming Pace Curve/ }),
    );
    const enSwimTable = within(screen.getByRole("dialog")).getByRole("table");
    expect(
      within(enSwimTable)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["Distance", "Period (/100yd)", "All"]);
  });
});

describe("overview chart details without a curve grid", () => {
  it.each([
    ["pmcCombined", "PMC 综合曲线", "14天"],
    ["maxPower", "跑步 5 分钟最佳功率", "今年"],
  ] as const)(
    "opens %s and carries changes back to the card",
    (metricKey, title, period) => {
      const { container } = render(
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <DeepAnalyticsWidget metricKey={metricKey} title={title} />
        </NextIntlClientProvider>,
      );
      const name = metricKey === "maxPower" ? title + " (W)" : title;
      fireEvent.click(screen.getByRole("button", { name }));
      const dialog = screen.getByRole("dialog", { name });
      expect(dialog).toHaveTextContent(
        zhMessages.V2HomePage.deepAnalytics.noDataInRange,
      );
      const button = Array.from(dialog.querySelectorAll("button")).find(
        (item) => item.textContent === period,
      );
      expect(button).toBeDefined();
      fireEvent.click(button!);
      expect(
        container.querySelector('[aria-pressed="true"]'),
      ).toHaveTextContent(period);
    },
  );
});

describe("curve request recovery", () => {
  it.each([true, false])(
    "retries only failed series when primary failed is %s",
    (bothFailed) => {
      const current = vi.fn();
      const best = vi.fn();
      dataMocks.usePowerDurationCurve.mockImplementation((ranges) => {
        const historical = ranges[0].mode === "all-time";
        return {
          data: bothFailed || historical ? undefined : [{ "5m": 250 }],
          isError: bothFailed || historical,
          refetch: historical ? best : current,
        };
      });
      render(
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <DeepAnalyticsWidget metricKey="powerCurve" title="跑步 功率曲线" />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: /重试/ }));
      expect(best).toHaveBeenCalledTimes(1);
      expect(current).toHaveBeenCalledTimes(bothFailed ? 1 : 0);
    },
  );
});

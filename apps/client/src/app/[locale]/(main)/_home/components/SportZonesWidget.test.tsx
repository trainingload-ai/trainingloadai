import React from "react";
import dayjs from "dayjs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSportZonesTimeRange, SportZonesWidget } from "./SportZonesWidget";

const mockHrDist = vi.fn();
const mockResolvedHr = vi.fn();
const mockUserZones = vi.fn();
const mockPaceDist = vi.fn();
const mockPowerDist = vi.fn();

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string, values?: Record<string, string>) => {
    const map: Record<string, string> = {
      paceZonesRun: "跑步配速区间",
      paceZonesCycling: "骑行配速区间",
      paceZonesSwim: "游泳配速区间",
      powerZonesCycling: "骑行功率区间",
      hrZones: "心率区间",
      hrZonesRun: "跑步心率区间",
      hrZonesCycling: "骑行心率区间",
      hrZonesSwim: "游泳心率区间",
      zonesTruncatedSinceDate: "仅统计 {date} 区间更新后的活动",
      zonesActiveSinceDatePendingActivity:
        "新区间已于 {date} 生效，将在下次活动后开始累计",
    };
    const template = map[key] ?? key;
    if (!values) return template;
    return Object.entries(values).reduce(
      (acc, [param, val]) => acc.replaceAll(`{${param}}`, String(val)),
      template,
    );
  },
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({ systemUnit: "metric" }),
}));

vi.mock("@/api/use-pace", () => ({
  usePaceZonesDistribution: (...args: unknown[]) => mockPaceDist(...args),
}));

vi.mock("@/api/use-power", () => ({
  usePowerZonesDistribution: (...args: unknown[]) => mockPowerDist(...args),
}));

vi.mock("@/api/use-heart-rate", () => ({
  useHeartRateZonesDistribution: (...args: unknown[]) => mockHrDist(...args),
  useHeartRateZones: (...args: unknown[]) => mockResolvedHr(...args),
}));

vi.mock("@/hooks/useUserZones", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useUserZones")>(
    "@/hooks/useUserZones",
  );
  return {
    ...actual,
    useUserZones: (enabled: boolean) => mockUserZones(enabled),
  };
});

vi.mock("@/api/usePMC", () => ({
  useFitnessStatus: () => ({ data: undefined }),
}));

vi.mock("@/hooks/useChartPalette", () => ({
  useChartPalette: () => ({
    scheme: "light",
    colors: {},
    progressColors: {},
    getMetricColor: () => "#3b82f6",
  }),
}));

beforeEach(() => {
  mockPaceDist.mockReturnValue({ data: undefined, isLoading: false });
  mockPowerDist.mockReturnValue({ data: undefined, isLoading: false });
  mockHrDist.mockReturnValue({ data: [{ zones: [] }], isLoading: false });
  mockResolvedHr.mockReturnValue({ data: { zones: [] }, isLoading: false });
  mockUserZones.mockReturnValue({ data: [] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SportZonesWidget HR specialization & general fallback", () => {
  it("renders sport-specific heart rate distribution for RUN, CYCLING, SWIM, and general all", () => {
    mockHrDist.mockReturnValue({
      data: [
        {
          zones: [
            { name: "Z1", min: 100, max: 125, duration: 600, percent: 40 },
            { name: "Z2", min: 125, max: 145, duration: 900, percent: 60 },
          ],
        },
      ],
      isLoading: false,
    });

    const { rerender } = render(<SportZonesWidget metricKey="hrZonesRun" />);
    expect(screen.getByText("跑步心率区间")).toBeInTheDocument();
    expect(mockHrDist).toHaveBeenLastCalledWith(expect.any(Array), "RUN");
    expect(screen.getByText("100–125 bpm")).toBeInTheDocument();

    rerender(<SportZonesWidget metricKey="hrZonesCycling" />);
    expect(screen.getByText("骑行心率区间")).toBeInTheDocument();
    expect(mockHrDist).toHaveBeenLastCalledWith(expect.any(Array), "CYCLING");

    rerender(<SportZonesWidget metricKey="hrZonesSwim" />);
    expect(screen.getByText("游泳心率区间")).toBeInTheDocument();
    expect(mockHrDist).toHaveBeenLastCalledWith(expect.any(Array), "SWIM");

    rerender(<SportZonesWidget metricKey="hrZones" sportType="all" />);
    expect(screen.getByText("心率区间")).toBeInTheDocument();
    expect(mockHrDist).toHaveBeenLastCalledWith(expect.any(Array), "all");
  });

  it("falls back seamlessly to resolved/general heart rate zones when sport-specific zones are not configured", () => {
    mockHrDist.mockReturnValue({ data: [{ zones: [] }], isLoading: false });
    mockResolvedHr.mockReturnValue({ data: { zones: [] }, isLoading: false });
    mockUserZones.mockReturnValue({
      data: [
        {
          sportType: "UNKNOWN",
          zoneType: "HEART_RATE",
          zones: [
            { name: "Z1 Recovery", min: 95, max: 120 },
            { name: "Z2 Aerobic", min: 120, max: 142 },
          ],
        },
      ],
    });

    render(<SportZonesWidget metricKey="hrZonesSwim" />);

    expect(screen.getByText("游泳心率区间")).toBeInTheDocument();
    expect(screen.getByText("95–120 bpm")).toBeInTheDocument();
    expect(screen.getByText("120–142 bpm")).toBeInTheDocument();
    expect(screen.queryByText("暂未配置该运动区间")).toBeNull();
  });

  it("prefers resolved backend heart rate zones when distribution is empty", () => {
    mockHrDist.mockReturnValue({ data: [{ zones: [] }], isLoading: false });
    mockResolvedHr.mockReturnValue({
      data: {
        zones: [
          { name: "Z1", min: 110, max: 130 },
          { name: "Z2", min: 130, max: 150 },
        ],
      },
      isLoading: false,
    });

    render(<SportZonesWidget metricKey="cyclingHrZones" />);

    expect(screen.getByText("骑行心率区间")).toBeInTheDocument();
    expect(mockResolvedHr).toHaveBeenLastCalledWith(undefined, "CYCLING", true);
    expect(screen.getByText("110–130 bpm")).toBeInTheDocument();
    expect(screen.queryByText("暂未配置该运动区间")).toBeNull();
  });

  it("shows empty state only when neither sport-specific nor general heart rate zones exist", () => {
    render(<SportZonesWidget metricKey="hrZonesRun" />);
    expect(screen.getByText("暂未配置该运动区间")).toBeInTheDocument();
  });
});

describe("HOME-06: SportZonesWidget pace zone unit formatting", () => {
  it("renders resolved RUN/CYCLING/SWIM bounds and explicit PERCENT without 1:20-1:40/km or 0:00-0:00/km", () => {
    // Resolved RUN TP=4 m/s 80-100% -> 250-312.5 sec/km -> 4:10–5:13/km
    mockPaceDist.mockReturnValueOnce({
      data: [
        {
          zones: [
            {
              name: "Z4",
              min: 250,
              max: 312.5,
              boundUnit: "SEC_PER_KM",
              boundSource: "SETTING_RESOLVED",
              duration: 600,
              percent: 100,
            },
          ],
        },
      ],
      isLoading: false,
    });
    const { rerender } = render(<SportZonesWidget metricKey="paceZonesRun" />);
    expect(screen.getByText("4:10–5:13/km")).toBeInTheDocument();

    // Activity FRIEL sec/m fallback -> 0.391-0.410 sec/m -> 6:31–6:50/km
    mockPaceDist.mockReturnValueOnce({
      data: [
        {
          zones: [
            {
              name: "Z1",
              min: 0.391,
              max: 0.41,
              boundUnit: "SEC_PER_M",
              boundSource: "ACTIVITY",
              duration: 600,
              percent: 100,
            },
          ],
        },
      ],
      isLoading: false,
    });
    rerender(<SportZonesWidget metricKey="paceZonesRun" sportType="RUN" />);
    expect(screen.getByText("6:31–6:50/km")).toBeInTheDocument();

    // Missing threshold percentage -> 80–100% (never 1:20–1:40/km)
    mockPaceDist.mockReturnValueOnce({
      data: [
        {
          zones: [
            {
              name: "Z4",
              min: 80,
              max: 100,
              boundUnit: "PERCENT",
              boundSource: "SETTING_PERCENT",
              duration: 0,
              percent: 0,
            },
          ],
        },
      ],
      isLoading: false,
    });
    rerender(<SportZonesWidget metricKey="paceZonesRun" sportType="all" />);
    expect(screen.getByText("80–100%")).toBeInTheDocument();

    // Cycling km/h and Swim sec/100m
    mockPaceDist.mockReturnValueOnce({
      data: [
        {
          zones: [
            {
              name: "Z4",
              min: 23,
              max: 28.8,
              boundUnit: "KMH",
              duration: 600,
              percent: 100,
            },
          ],
        },
      ],
      isLoading: false,
    });
    rerender(<SportZonesWidget metricKey="paceZonesCycling" />);
    expect(screen.getByText("23–29 km/h")).toBeInTheDocument();

    mockPaceDist.mockReturnValueOnce({
      data: [
        {
          zones: [
            {
              name: "Z4",
              min: 100,
              max: 125,
              boundUnit: "SEC_PER_100M",
              duration: 600,
              percent: 100,
            },
          ],
        },
      ],
      isLoading: false,
    });
    rerender(<SportZonesWidget metricKey="paceZonesSwim" />);
    expect(screen.getByText("1:40–2:05/100m")).toBeInTheDocument();
  });
});

describe("HOME-07 & HOME-08: 7-zone conservation and error/fallback gating", () => {
  it("HOME-07: preserves all 7 cycling power zones without truncating Z7 (conserving 100% duration)", () => {
    mockPowerDist.mockReturnValueOnce({
      data: [
        {
          zones: [
            {
              name: "Z1",
              order: 1,
              min: 0,
              max: 140,
              duration: 60,
              percent: 10,
            },
            {
              name: "Z2",
              order: 2,
              min: 140,
              max: 190,
              duration: 60,
              percent: 10,
            },
            {
              name: "Z3",
              order: 3,
              min: 190,
              max: 230,
              duration: 60,
              percent: 10,
            },
            {
              name: "Z4",
              order: 4,
              min: 230,
              max: 265,
              duration: 60,
              percent: 10,
            },
            {
              name: "Z5",
              order: 5,
              min: 265,
              max: 300,
              duration: 60,
              percent: 10,
            },
            {
              name: "Z6",
              order: 6,
              min: 300,
              max: 380,
              duration: 60,
              percent: 10,
            },
            {
              name: "Z7 Neuromuscular",
              order: 7,
              min: 380,
              duration: 240,
              percent: 40,
            },
          ],
        },
      ],
      isLoading: false,
      isSuccess: true,
    });

    const { container } = render(
      <SportZonesWidget metricKey="powerZonesCycling" />,
    );

    expect(screen.getByText("Z1")).toBeInTheDocument();
    expect(screen.getByText("Z7 Neuromuscular")).toBeInTheDocument();
    expect(container.querySelector('[style*="width: 40%"]')).not.toBeNull();
  });

  it("HOME-08: blocks fallback to configured zones when distribution query errors and renders retry", () => {
    const refetch = vi.fn();
    mockHrDist.mockReturnValueOnce({
      data: undefined,
      isLoading: false,
      isSuccess: false,
      isError: true,
      refetch,
    });
    mockUserZones.mockReturnValueOnce({
      data: [
        {
          sportType: "RUN",
          zoneType: "HEART_RATE",
          zones: [{ name: "Z1 Recovery", min: 100, max: 120 }],
        },
      ],
    });

    render(<SportZonesWidget metricKey="hrZonesRun" />);

    // Must NOT fall back to 0-duration configured zone rows on error
    expect(screen.queryByText("100–120 bpm")).toBeNull();
    expect(screen.queryByText("暂未配置该运动区间")).toBeNull();
    const retryBtn = screen.getByRole("button", { name: /retry|重试/i });
    expect(retryBtn).toBeInTheDocument();
    retryBtn.click();
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});

describe("SportZonesWidget period comparisons and 3-band intensity", () => {
  it.each([3, 5, 8])("overlaps periods with capped responsive bars for %i zones", (count) => {
    const zones = Array.from({ length: count }, (_, i) => ({
      name: "Z" + (i + 1), min: 100 + 10 * i, max: 110 + 10 * i,
      duration: 100, percent: 100 / count,
    }));
    mockHrDist.mockReturnValue({
      data: [{ zones }, { zones: [...zones].reverse() }],
      isLoading: false, isSuccess: true,
    });
    render(<SportZonesWidget metricKey="hrZonesRun" />);
    fireEvent.click(screen.getByRole("button", { name: "跑步心率区间" }));
    const dialog = screen.getByRole("dialog");
    const current = dialog.querySelector<SVGPathElement>('path[fill^="url"]')!;
    const plot = current.ownerSVGElement!;
    const previous = plot.querySelector("path")!;
    const bounds = (bar: SVGPathElement) => {
      const xs = Array.from(bar.getAttribute("d")!.matchAll(/([\d.]+),/g), ([, x]) => Number(x));
      return { x: Math.min(...xs), width: Math.max(...xs) - Math.min(...xs) };
    };
    // Grid lines now extend under the internal ticks. Each bar pair is
    // centered on its own pointer target within the usable data range.
    const first = dialog.querySelector<HTMLElement>("[data-chart-point]")!;
    const inset = parseFloat(first.parentElement!.style.right);
    const viewWidth = Number(plot.getAttribute("viewBox")!.split(" ")[2]);
    const slot = (viewWidth - inset) / count;
    expect(slot).toBeGreaterThan(0);
    expect(slot * count).toBeGreaterThan(viewWidth * 0.8);
    expect(Number(plot.querySelector("line")!.getAttribute("x2"))).toBe(viewWidth);
    const front = bounds(current);
    const back = bounds(previous);
    expect((front.x + front.width + back.x) / 2).toBeCloseTo(slot / 2, 1);
    expect(front.width).toBeCloseTo(Math.min(slot / 2, 36), 1);
    expect(front.x - bounds(previous).x).toBeCloseTo(front.width / 2, 1);
    expect(dialog.querySelectorAll("[data-chart-point]")).toHaveLength(count);
  });

  it("offers rolling days on the card and longer intervals in details, queries 90d/YTD windows, and shows polarization bar", () => {
    const range90 = buildSportZonesTimeRange("90d", "2026-12-18");
    const rangeYtd = buildSportZonesTimeRange("ytd", "2026-12-18");
    expect(range90.mode).toBe("range");
    expect(rangeYtd.mode).toBe("range");
    if (rangeYtd.mode === "range") {
      expect(dayjs(rangeYtd.startDate).format("YYYY-MM-DD")).toBe("2026-01-01");
      expect(dayjs(rangeYtd.endDate).format("YYYY-MM-DD")).toBe("2026-12-18");
    }
    if (range90.mode === "range") {
      expect(dayjs(range90.startDate).format("YYYY-MM-DD")).toBe("2026-09-20");
      expect(dayjs(range90.endDate).format("YYYY-MM-DD")).toBe("2026-12-18");
    }

    mockHrDist.mockReturnValue({
      data: [
        {
          intensity: {
            low: 750,
            mid: 220,
            high: 30,
            basis: {
              metric: "HEART_RATE",
              sport: "RUN",
              lower: 140,
              upper: 170,
              method: "AeT / LTHR",
            },
          },
          zones: [
            { name: "Z1", min: 100, max: 120, duration: 200, percent: 20 },
            { name: "Z2", min: 120, max: 140, duration: 550, percent: 55 },
            { name: "Z3", min: 140, max: 155, duration: 150, percent: 15 },
            { name: "Z4", min: 155, max: 170, duration: 70, percent: 7 },
            { name: "Z5", min: 170, max: 190, duration: 30, percent: 3 },
          ],
        },
      ],
      isLoading: false,
      isSuccess: true,
    });

    render(<SportZonesWidget metricKey="hrZonesRun" />);

    expect(screen.getByRole("button", { name: "7天" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "14天" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "30天" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "90天" })).toBeNull();
    expect(screen.queryByTestId("zone-polarization-strip")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "跑步心率区间" }));
    const strip = screen.getByTestId("zone-polarization-strip");
    expect(strip).toHaveTextContent("75%");
    expect(strip).toHaveTextContent("22%");
    expect(strip).toHaveTextContent("3%");
    expect(screen.getByTestId("zone-intensity-basis")).toHaveTextContent(
      "zoneIntensityEstimated · AeT / LTHR · 140 / 170 bpm",
    );
    fireEvent.click(screen.getByRole("button", { name: "rangeSixMonths" }));
    expect(mockHrDist.mock.lastCall?.[0]).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "rangeOneYear" }));
    const [now, before] = mockHrDist.mock.lastCall?.[0];
    expect(Date.parse(now.startDate) - Date.parse(before.endDate)).toBe(1);
  });

  it("hides polarization bar when fewer than 3 zones or zero duration fallback is rendered", () => {
    mockHrDist.mockReturnValue({
      data: [
        {
          zones: [
            { name: "Z1", min: 100, max: 120, duration: 0, percent: 0 },
            { name: "Z2", min: 120, max: 140, duration: 0, percent: 0 },
            { name: "Z3", min: 140, max: 155, duration: 0, percent: 0 },
          ],
        },
      ],
      isLoading: false,
      isSuccess: true,
    });

    render(<SportZonesWidget metricKey="hrZonesRun" />);
    expect(screen.queryByTestId("zone-polarization-strip")).toBeNull();
  });

  it("shows VDOT and TP basis captions for running pace zones and variable copy when basis is null", () => {
    const expectedUpper = (29.54 + 5.000663 * 50 - 0.007546 * 2500) / 60 * 0.9;
    mockPaceDist.mockReturnValue({
      data: [
        {
          intensity: {
            low: 530,
            mid: 320,
            high: 150,
            basis: {
              metric: "PACE",
              sport: "RUN",
              method: "VDOT",
              lower: expectedUpper * 0.87,
              upper: expectedUpper,
            },
          },
          zones: [
            { name: "Z1", min: 330, max: 390, duration: 530, percent: 53 },
            { name: "Z2", min: 290, max: 330, duration: 320, percent: 32 },
            { name: "Z3", min: 255, max: 290, duration: 150, percent: 15 },
          ],
        },
      ],
      isLoading: false,
      isSuccess: true,
    });

    const { rerender } = render(<SportZonesWidget metricKey="paceZonesRun" />);
    fireEvent.click(screen.getByRole("button", { name: "跑步配速区间" }));
    expect(screen.getByTestId("zone-polarization-strip")).toBeInTheDocument();
    expect(screen.getByTestId("zone-intensity-basis")).toHaveTextContent(
      "zoneIntensityEstimated · VDOT · 4:54 / 4:16 /km",
    );

    mockPaceDist.mockReturnValue({
      data: [
        {
          intensity: {
            low: 800,
            mid: 150,
            high: 50,
            basis: null,
          },
          zones: [
            { name: "Z1", min: 330, max: 390, duration: 800, percent: 80 },
            { name: "Z2", min: 290, max: 330, duration: 150, percent: 15 },
            { name: "Z3", min: 255, max: 290, duration: 50, percent: 5 },
          ],
        },
      ],
      isLoading: false,
      isSuccess: true,
    });
    rerender(<SportZonesWidget metricKey="paceZonesRun" />);
    expect(screen.getByTestId("zone-intensity-basis")).toHaveTextContent(
      "zoneIntensityEstimated · zoneIntensityVariable",
    );
  });

  it("removes the blank polarization spacer when settled without intensity but keeps it during initial loading", () => {
    mockPaceDist.mockReturnValue({
      data: [
        {
          zones: [
            { name: "Z1", min: 20, max: 25, duration: 600, percent: 60 },
            { name: "Z2", min: 25, max: 30, duration: 400, percent: 40 },
          ],
        },
      ],
      isLoading: false,
      isSuccess: true,
    });

    const { rerender } = render(<SportZonesWidget metricKey="paceZonesCycling" />);
    fireEvent.click(screen.getByRole("button", { name: "骑行配速区间" }));
    const dialog = screen.getByRole("dialog");
    expect(screen.queryByTestId("zone-polarization-strip")).toBeNull();
    expect(dialog.querySelector(".min-h-15")).toBeNull();

    mockPaceDist.mockReturnValue({
      data: undefined,
      isLoading: true,
      isSuccess: false,
    });
    rerender(<SportZonesWidget metricKey="paceZonesCycling" />);
    expect(dialog.querySelector(".min-h-15")).not.toBeNull();
  });
});

it("shares zone comparison settings between the inline card and the detail period", () => {
  const zone = { name: "Z1", min: 100, max: 125, duration: 720, percent: 100 };
  mockHrDist.mockReturnValue({ data: [{ zones: [zone] }, { zones: [zone] }] });
  render(<SportZonesWidget metricKey="hrZonesSwim" sportType="SWIM" />);
  expect(mockHrDist.mock.calls.at(-1)?.[0]).toHaveLength(2);
  fireEvent.contextMenu(screen.getByText("游泳心率区间"));
  fireEvent.click(screen.getByRole("switch"));
  expect(mockHrDist.mock.calls.at(-1)?.[0]).toHaveLength(1);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  fireEvent.click(screen.getByText("游泳心率区间"));
  fireEvent.click(screen.getByText("rangeOneYear"));
  expect(mockHrDist.mock.calls.at(-1)?.[0]).toHaveLength(1);
  expect(screen.queryByText("previousPeriod")).toBeNull();
});

it("keeps the configured zones but shows an empty detail when neither period has activity", () => {
  mockHrDist.mockReturnValue({
    data: [{ zones: [{ name: "Z2", min: 120, max: 140, duration: 0, percent: 0 }] }],
    isLoading: false,
  });
  render(<SportZonesWidget metricKey="hrZones" />);
  expect(screen.getByText("120–140 bpm")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "心率区间" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("所选时间范围内暂无数据");
});

describe("SportZonesWidget effective-window truncation notice", () => {
  it("shows localized post-update notice without raw ISO timestamps when truncatedByZoneChange is true with activity data", () => {
    const effectiveIso = "2026-12-27T20:19:00.000Z";
    const expectedDate = dayjs(effectiveIso).format("YYYY-MM-DD");
    mockHrDist.mockReturnValue({
      data: [
        {
          zoneEffectiveFrom: effectiveIso,
          truncatedByZoneChange: true,
          zones: [
            { name: "Z1", min: 110, max: 123, duration: 600, percent: 40 },
            { name: "Z2", min: 123, max: 136, duration: 900, percent: 60 },
          ],
        },
      ],
      isLoading: false,
      isSuccess: true,
    });

    render(<SportZonesWidget metricKey="hrZonesRun" />);
    const notice = screen.getByTestId("zone-effective-window-notice");
    expect(notice).toHaveTextContent(`仅统计 ${expectedDate} 区间更新后的活动`);
    expect(notice.textContent).not.toContain("T20:19");
    expect(notice).toHaveClass("shrink-0");

    const wrapper = notice.parentElement;
    expect(wrapper).not.toBeNull();
    expect(wrapper).toHaveClass("flex", "h-full", "min-h-0", "flex-col");

    const listRoot = wrapper?.firstElementChild;
    expect(listRoot).not.toBeNull();
    expect(listRoot).not.toBe(notice);
    expect(listRoot).toHaveClass("h-auto", "min-h-0", "flex-1");
    expect(listRoot).not.toHaveClass("h-full");
    expect(wrapper?.lastElementChild).toBe(notice);

    // Compact frame reserves +2rem extra minHeight for the footer notice (5 zones: 2 + 5*2.375 + 2 = 15.875rem).
    const cardBody = notice.closest("article")?.querySelector<HTMLElement>(
      '[style*="min-height"]',
    );
    expect(cardBody?.style.minHeight).toBe("15.875rem");
  });

  it("reserves extra minHeight for 7-zone power cards when notice is shown and avoids clipping list rows", () => {
    mockPowerDist.mockReturnValue({
      data: [
        {
          zoneEffectiveFrom: "2026-12-27T20:19:00.000Z",
          truncatedByZoneChange: true,
          zones: Array.from({ length: 7 }, (_, i) => ({
            name: `Z${i + 1}`,
            order: i + 1,
            min: i * 40,
            max: (i + 1) * 40,
            duration: 120,
            percent: 100 / 7,
          })),
        },
      ],
      isLoading: false,
      isSuccess: true,
    });

    render(<SportZonesWidget metricKey="powerZonesCycling" />);
    const notice = screen.getByTestId("zone-effective-window-notice");
    const wrapper = notice.parentElement;
    expect(wrapper).toHaveClass("flex", "h-full", "min-h-0", "flex-col");
    expect(wrapper?.firstElementChild).toHaveClass("h-auto", "min-h-0", "flex-1");
    expect(wrapper?.firstElementChild).not.toHaveClass("h-full");
    // 7 zones: 2 + 7*2.375 + 2 = 20.625rem.
    const cardBody = notice.closest("article")?.querySelector<HTMLElement>(
      '[style*="min-height"]',
    );
    expect(cardBody?.style.minHeight).toBe("20.625rem");
  });

  it("renders current zone ranges with pending-activity notice when truncatedByZoneChange is true and total duration is 0", () => {
    const effectiveIso = "2027-01-01T19:14:21.805Z";
    const expectedDate = dayjs(effectiveIso).format("YYYY-MM-DD");
    mockPaceDist.mockReturnValue({
      data: [
        {
          zoneEffectiveFrom: effectiveIso,
          truncatedByZoneChange: true,
          zones: [
            {
              name: "Z1",
              min: 490,
              max: 566,
              boundUnit: "SEC_PER_KM",
              boundSource: "SETTING_CUSTOM",
              duration: 0,
              percent: 0,
            },
            {
              name: "Z5",
              min: 320,
              max: 360,
              boundUnit: "SEC_PER_KM",
              boundSource: "SETTING_CUSTOM",
              duration: 0,
              percent: 0,
            },
          ],
        },
      ],
      isLoading: false,
      isSuccess: true,
    });

    render(<SportZonesWidget metricKey="paceZonesRun" />);
    expect(screen.getByText("8:10–9:26/km")).toBeInTheDocument();
    expect(screen.getByText("5:20–6:00/km")).toBeInTheDocument();
    expect(screen.getByTestId("zone-effective-window-notice")).toHaveTextContent(
      `新区间已于 ${expectedDate} 生效，将在下次活动后开始累计`,
    );

    fireEvent.click(screen.getByRole("button", { name: "跑步配速区间" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      `新区间已于 ${expectedDate} 生效，将在下次活动后开始累计`,
    );
  });

  it("omits notice when truncatedByZoneChange is false or omitted", () => {
    mockHrDist.mockReturnValue({
      data: [
        {
          zoneEffectiveFrom: "2026-12-27T20:19:00.000Z",
          truncatedByZoneChange: false,
          zones: [
            { name: "Z1", min: 110, max: 123, duration: 600, percent: 100 },
          ],
        },
      ],
      isLoading: false,
      isSuccess: true,
    });

    const { rerender } = render(<SportZonesWidget metricKey="hrZonesRun" />);
    expect(screen.queryByTestId("zone-effective-window-notice")).toBeNull();

    mockHrDist.mockReturnValue({
      data: [
        {
          zones: [
            { name: "Z1", min: 110, max: 123, duration: 600, percent: 100 },
          ],
        },
      ],
      isLoading: false,
      isSuccess: true,
    });
    rerender(<SportZonesWidget metricKey="hrZonesRun" />);
    expect(screen.queryByTestId("zone-effective-window-notice")).toBeNull();
  });
});

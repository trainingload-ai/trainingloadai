import React from "react";
import dayjs from "dayjs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildSportZonesTimeRange,
  computeZonePolarization,
  SportZonesWidget,
} from "./SportZonesWidget";

const mockHrDist = vi.fn();
const mockResolvedHr = vi.fn();
const mockUserZones = vi.fn();
const mockPaceDist = vi.fn();
const mockPowerDist = vi.fn();

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => {
    const map: Record<string, string> = {
      paceZonesRun: "跑步配速区间",
      paceZonesCycling: "骑行配速区间",
      paceZonesSwim: "游泳配速区间",
      powerZonesCycling: "骑行功率区间",
      hrZones: "心率区间",
      hrZonesRun: "跑步心率区间",
      hrZonesCycling: "骑行心率区间",
      hrZonesSwim: "游泳心率区间",
    };
    return map[key] ?? key;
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
    useUserZones: () => mockUserZones(),
  };
});

vi.mock("@/api/usePMC", () => ({
  useDashboardPMC: () => ({ fitnessData: undefined }),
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
            { name: "Z1", order: 1, min: 0, max: 140, duration: 60, percent: 10 },
            { name: "Z2", order: 2, min: 140, max: 190, duration: 60, percent: 10 },
            { name: "Z3", order: 3, min: 190, max: 230, duration: 60, percent: 10 },
            { name: "Z4", order: 4, min: 230, max: 265, duration: 60, percent: 10 },
            { name: "Z5", order: 5, min: 265, max: 300, duration: 60, percent: 10 },
            { name: "Z6", order: 6, min: 300, max: 380, duration: 60, percent: 10 },
            { name: "Z7 Neuromuscular", order: 7, min: 380, duration: 240, percent: 40 },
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

describe("SportZonesWidget 90d/YTD range expansion and 3-band intensity polarization", () => {
  it("computes 3-band polarization percentages summing to 100 and returns null for < 3 zones or zero duration", () => {
    expect(computeZonePolarization([{ durationSec: 600 }, { durationSec: 600 }])).toBeNull();
    expect(
      computeZonePolarization([
        { durationSec: 0 },
        { durationSec: 0 },
        { durationSec: 0 },
      ]),
    ).toBeNull();

    const fiveZone = computeZonePolarization([
      { durationSec: 300 },
      { durationSec: 500 },
      { durationSec: 100 },
      { durationSec: 60 },
      { durationSec: 40 },
    ]);
    expect(fiveZone).toMatchObject({
      lowPct: 80,
      midPct: 10,
      highPct: 10,
      lowZoneTag: "Z1–Z2",
      midZoneTag: "Z3",
      highZoneTag: "Z4–Z5",
    });

    const sevenZone = computeZonePolarization([
      { durationSec: 100 },
      { durationSec: 200 },
      { durationSec: 100 },
      { durationSec: 50 },
      { durationSec: 50 },
      { durationSec: 50 },
      { durationSec: 50 },
    ]);
    expect(sevenZone).not.toBeNull();
    expect(sevenZone!.lowPct + sevenZone!.midPct + sevenZone!.highPct).toBe(100);
    expect(sevenZone!.highZoneTag).toBe("Z4+");
  });

  it("renders 7天/14天/30天/90天/今年 ranges (default 7天), queries 90d/YTD windows, and shows polarization bar", () => {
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

    expect(screen.getByRole("button", { name: "7天" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "14天" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "30天" })).toBeInTheDocument();
    const btn90 = screen.getByRole("button", { name: "90天" });
    const btnYtd = screen.getByRole("button", { name: "今年" });
    expect(btn90).toBeInTheDocument();
    expect(btnYtd).toBeInTheDocument();

    expect(screen.getByTestId("zone-polarization-strip")).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("15%")).toBeInTheDocument();
    expect(screen.getByText("10%")).toBeInTheDocument();

    fireEvent.click(btn90);
    expect(btn90).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(btnYtd);
    expect(btnYtd).toHaveAttribute("aria-pressed", "true");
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
});

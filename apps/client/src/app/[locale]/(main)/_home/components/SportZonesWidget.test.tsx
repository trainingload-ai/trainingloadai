import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SportZonesWidget } from "./SportZonesWidget";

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

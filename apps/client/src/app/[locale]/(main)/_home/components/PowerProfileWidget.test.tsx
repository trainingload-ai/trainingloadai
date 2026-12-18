import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../../packages/messages/client-core/en.json";
import zhMessages from "../../../../../../../../packages/messages/client-core/zh.json";
import {
  analyzePowerProfile,
  analyzePowerProfileFromCurveBody,
  classifyPowerProfileRiderType,
  FEMALE_POWER_PROFILE_GRID,
  MALE_POWER_PROFILE_GRID,
  resolvePowerProfileWatts,
} from "./power-profile-model";
import { PowerProfileWidget } from "./PowerProfileWidget";

const mocks = vi.hoisted(() => ({
  usePowerDurationCurve: vi.fn(),
  useUserProfile: vi.fn(),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/api/use-power", () => ({
  usePowerDurationCurve: (...args: unknown[]) =>
    mocks.usePowerDurationCurve(...args),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => mocks.useUserProfile(),
}));

vi.mock("@/hooks/useChartPalette", () => ({
  useChartPalette: () => ({
    scheme: "light",
    colors: { power: "#7c3aed" },
    progressColors: {},
    plannedDashedStroke: "#9ca3af",
    getMetricColor: () => "#7c3aed",
  }),
}));

beforeEach(() => {
  mocks.usePowerDurationCurve.mockReturnValue({
    data: [{ "5s": 1020, "1m": 515, "5m": 275, "20m": 245, "60m": 225 }],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  mocks.useUserProfile.mockReturnValue({
    data: { weight: 70, gender: "male", ftp: 235 },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("power-profile-model Coggan 9-tier & rider archetype logic", () => {
  it("computes FTP as max(20m * 0.95, 60m) and falls back to profile FTP when curve lacks long efforts", () => {
    expect(
      resolvePowerProfileWatts({ "5s": 1100, "1m": 520, "5m": 310, "20m": 300, "60m": 270 }, 250),
    ).toEqual({ "5s": 1100, "1m": 520, "5m": 310, FTP: 285 });

    expect(
      resolvePowerProfileWatts({ "5s": 1100, "1m": 520, "5m": 310, "20m": 260, "60m": 265 }, 250),
    ).toEqual({ "5s": 1100, "1m": 520, "5m": 310, FTP: 265 });

    expect(
      resolvePowerProfileWatts({ "5s": 1100, "1m": 520, "5m": 310 }, 255),
    ).toEqual({ "5s": 1100, "1m": 520, "5m": 310, FTP: 255 });

    expect(resolvePowerProfileWatts(undefined, 255)).toEqual({});
  });

  it("applies distinct Male vs Female 9-tier Coggan standards", () => {
    const maleAnalysis = analyzePowerProfile({
      watts: { "5s": 900, "1m": 450, "5m": 250, FTP: 210 },
      weightKg: 60,
      gender: "male",
    });
    const femaleAnalysis = analyzePowerProfile({
      watts: { "5s": 900, "1m": 450, "5m": 250, FTP: 210 },
      weightKg: 60,
      gender: "female",
    });

    expect(maleAnalysis.standard).toBe("male");
    expect(maleAnalysis.isDefaultMaleFallback).toBe(false);
    expect(femaleAnalysis.standard).toBe("female");
    expect(femaleAnalysis.isDefaultMaleFallback).toBe(false);
    // Same 3.5 W/kg FTP ranks higher (smaller tier index) on the Female Coggan standard than Male.
    const maleFtpTier = maleAnalysis.dimensions.find((d) => d.key === "FTP")!.tierIndex!;
    const femaleFtpTier = femaleAnalysis.dimensions.find((d) => d.key === "FTP")!.tierIndex!;
    expect(femaleFtpTier).toBeLessThan(maleFtpTier);
    expect(femaleAnalysis.grid).toBe(FEMALE_POWER_PROFILE_GRID);
    expect(maleAnalysis.grid).toBe(MALE_POWER_PROFILE_GRID);
  });

  it("classifies all 5 rider archetypes accurately from relative 4-dimension differences", () => {
    expect(
      classifyPowerProfileRiderType({
        grid: MALE_POWER_PROFILE_GRID,
        values: { "5s": 15.0, "1m": 7.5, "5m": 4.1, FTP: 3.45 },
      }),
    ).toBe("allRounder");

    expect(
      classifyPowerProfileRiderType({
        grid: MALE_POWER_PROFILE_GRID,
        values: { "5s": 21.5, "1m": 7.0, "5m": 3.5, FTP: 2.9 },
      }),
    ).toBe("sprinter");

    expect(
      classifyPowerProfileRiderType({
        grid: MALE_POWER_PROFILE_GRID,
        values: { "5s": 13.5, "1m": 9.8, "5m": 3.8, FTP: 3.0 },
      }),
    ).toBe("anaerobic");

    expect(
      classifyPowerProfileRiderType({
        grid: MALE_POWER_PROFILE_GRID,
        values: { "5s": 12.0, "1m": 6.4, "5m": 6.1, FTP: 3.6 },
      }),
    ).toBe("climber");

    expect(
      classifyPowerProfileRiderType({
        grid: MALE_POWER_PROFILE_GRID,
        values: { "5s": 11.8, "1m": 6.3, "5m": 4.2, FTP: 5.2 },
      }),
    ).toBe("timeTrialist");
  });
});

describe("PowerProfileWidget", () => {
  it("renders tier + rider type badge, 4 range options including All, inline anchor callouts, and chart/table dual-mode toggle", () => {
    const { container } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <PowerProfileWidget title="骑行 功率画像" sportType="CYCLING" />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("骑行 功率画像")).toBeInTheDocument();
    expect(screen.getByTestId("power-profile-badge")).toHaveTextContent(
      /良好 · 全能型|一般 · 全能型/,
    );
    expect(screen.getByTestId("power-profile-band-chart")).toBeInTheDocument();
    expect(container.querySelectorAll("[data-power-profile-callout]")).toHaveLength(4);
    expect(screen.getByText(/14\.57 W\/kg/)).toBeInTheDocument();
    expect(screen.getByText("1020 W")).toBeInTheDocument();

    // 4 range buttons: 30天 / 90天 / 今年 / 全部
    const allBtn = screen.getByRole("button", { name: "全部" });
    expect(screen.getByRole("button", { name: "30天" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "90天" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "今年" })).toBeInTheDocument();
    fireEvent.click(allBtn);
    expect(allBtn).toHaveAttribute("aria-pressed", "true");
    expect(mocks.usePowerDurationCurve).toHaveBeenLastCalledWith(
      [{ mode: "all-time" }],
      "CYCLING",
    );

    // Mutually exclusive Chart | Table toggle
    const chartBtn = screen.getByRole("button", { name: "图表" });
    const tableBtn = screen.getByRole("button", { name: "表格" });
    expect(chartBtn).toHaveAttribute("aria-pressed", "true");
    expect(tableBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("power-profile-reference-table")).toBeNull();

    fireEvent.click(tableBtn);
    expect(tableBtn).toHaveAttribute("aria-pressed", "true");
    expect(chartBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("power-profile-band-chart")).toBeNull();
    const refTable = screen.getByTestId("power-profile-reference-table");
    expect(refTable).toBeInTheDocument();
    // Plan A: no separate current-measured row; 4 measured values live inline inside their matched tier cells
    expect(screen.queryByTestId("power-profile-current-row")).toBeNull();
    expect(refTable.querySelectorAll('[data-matched-cell="true"]')).toHaveLength(4);
    expect(screen.getByTestId("power-profile-table-legend")).toBeInTheDocument();

    // Switching back to Chart hides table and restores chart
    fireEvent.click(chartBtn);
    expect(screen.queryByTestId("power-profile-reference-table")).toBeNull();
    const chartEl = screen.getByTestId("power-profile-band-chart");
    const xAxisEl = screen.getByTestId("power-profile-x-axis");
    expect(chartEl).toBeInTheDocument();
    expect(xAxisEl).toBeInTheDocument();
    // X-axis dimension labels sit below the stepped band chart
    expect(
      chartEl.compareDocumentPosition(xAxisEl) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Clicking the green tier/archetype badge opens the plain-language explanation popover
    const badgeBtn = screen.getByTestId("power-profile-badge");
    expect(badgeBtn.tagName).toBe("BUTTON");
    expect(screen.queryByTestId("power-profile-badge-popover")).toBeNull();
    fireEvent.click(badgeBtn);
    const popover = screen.getByTestId("power-profile-badge-popover");
    expect(popover).toBeInTheDocument();
    expect(popover).toHaveTextContent(
      zhMessages.V2HomePage.deepAnalytics.badgeBasisTitle,
    );
    expect(popover).toHaveTextContent(
      zhMessages.V2HomePage.deepAnalytics.badgeAdviceTitle,
    );

    // Table view embeds measured W/kg + W directly inside matched tier cells (no standalone row)
    fireEvent.click(tableBtn);
    expect(screen.queryByTestId("power-profile-current-row")).toBeNull();
    const matched5s = screen
      .getByTestId("power-profile-reference-table")
      .querySelector('[data-matched-key="5s"]');
    expect(matched5s).toHaveTextContent("14.57");
    expect(matched5s).toHaveTextContent("1020W");
  });

  it("places cross-tier, boundary-tier, and partial measurements into exact per-cell slots without a standalone current row", () => {
    // 1. Cross-tier case: 5s/5m/FTP in veryGood, 1m in good (68kg: 15.71 / 7.71 / 4.82 / 4.03)
    mocks.useUserProfile.mockReturnValue({
      data: { weight: 68, gender: "male", ftp: 274 },
    });
    mocks.usePowerDurationCurve.mockReturnValue({
      data: [{ "5s": 1068, "1m": 524, "5m": 328, "20m": 288, "60m": 258 }],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    const { unmount } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <PowerProfileWidget title="骑行 功率画像" sportType="CYCLING" />
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "表格" }));
    const table = screen.getByTestId("power-profile-reference-table");
    expect(screen.queryByTestId("power-profile-current-row")).toBeNull();
    expect(table.querySelectorAll('[data-matched-cell="true"]')).toHaveLength(4);
    expect(
      table.querySelector('[data-matched-key="5s"]')?.getAttribute("data-matched-tier"),
    ).toBe("veryGood");
    expect(
      table.querySelector('[data-matched-key="1m"]')?.getAttribute("data-matched-tier"),
    ).toBe("good");
    expect(
      table.querySelector('[data-matched-key="5m"]')?.getAttribute("data-matched-tier"),
    ).toBe("veryGood");
    expect(
      table.querySelector('[data-matched-key="FTP"]')?.getAttribute("data-matched-tier"),
    ).toBe("veryGood");

    // Overview and AI Coach card models produce identical tier & riderType for the same athlete values
    const overviewAnalysis = analyzePowerProfile({
      watts: { "5s": 1068, "1m": 524, "5m": 328, FTP: 274 },
      weightKg: 68,
      gender: "male",
    });
    const coachAnalysis = analyzePowerProfileFromCurveBody(
      {
        curveVariant: "profile_bars",
        valueUnit: "W/kg",
        valueFormat: "number",
        segments: [
          { key: "5s", label: "5s", value: 15.71, displayValue: "15.71 W/kg", accessoryText: "1068 W" },
          { key: "1m", label: "1m", value: 7.71, displayValue: "7.71 W/kg", accessoryText: "524 W" },
          { key: "5m", label: "5m", value: 4.82, displayValue: "4.82 W/kg", accessoryText: "328 W" },
          { key: "FTP", label: "FTP", value: 4.03, displayValue: "4.03 W/kg", accessoryText: "274 W" },
        ],
      },
      "male",
    );
    expect(coachAnalysis?.overallTierKey).toBe(overviewAnalysis.overallTierKey);
    expect(coachAnalysis?.riderType).toBe(overviewAnalysis.riderType);
    unmount();

    // 2. Boundary case: exceeding worldClass + missing 1m dimension
    mocks.usePowerDurationCurve.mockReturnValue({
      data: [{ "5s": 1650, "5m": 500, "60m": 430 }],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const { unmount: unmountTop } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <PowerProfileWidget title="骑行 功率画像" sportType="CYCLING" />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "表格" }));
    const topTable = screen.getByTestId("power-profile-reference-table");
    expect(topTable.querySelectorAll('[data-matched-cell="true"]')).toHaveLength(3);
    expect(topTable.querySelector('[data-matched-key="1m"]')).toBeNull();
    expect(
      topTable.querySelector('[data-matched-key="5s"]')?.getAttribute("data-matched-tier"),
    ).toBe("worldClass");
    expect(
      topTable.querySelector('[data-matched-key="5m"]')?.getAttribute("data-matched-tier"),
    ).toBe("worldClass");
    expect(
      topTable.querySelector('[data-matched-key="FTP"]')?.getAttribute("data-matched-tier"),
    ).toBe("worldClass");
    unmountTop();

    // 3. Boundary case: below untrained
    mocks.usePowerDurationCurve.mockReturnValue({
      data: [{ "5s": 400, "1m": 240, "5m": 90, "60m": 65 }],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <PowerProfileWidget title="骑行 功率画像" sportType="CYCLING" />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "表格" }));
    const bottomTable = screen.getByTestId("power-profile-reference-table");
    expect(bottomTable.querySelectorAll('[data-matched-cell="true"]')).toHaveLength(4);
    for (const k of ["5s", "1m", "5m", "FTP"]) {
      expect(
        bottomTable.querySelector(`[data-matched-key="${k}"]`)?.getAttribute("data-matched-tier"),
      ).toBe("untrained");
    }
  });

  it("gracefully falls back to watts with weight setup prompt when user weight is missing", () => {
    mocks.useUserProfile.mockReturnValue({
      data: { weight: null, gender: null, ftp: 245 },
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <PowerProfileWidget title="Power Profile" sportType="CYCLING" />
      </NextIntlClientProvider>,
    );

    expect(screen.queryByTestId("power-profile-badge")).toBeNull();
    expect(screen.queryByTestId("power-profile-band-chart")).toBeNull();
    expect(screen.getByText("1020 W")).toBeInTheDocument();
    expect(screen.getByText("233 W")).toBeInTheDocument();
    expect(screen.getByTestId("power-profile-missing-weight-hint")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/account",
    );
  });

  it("shows mild male-reference note when gender is unset but weight is available", () => {
    mocks.useUserProfile.mockReturnValue({
      data: { weight: 70, gender: undefined, ftp: 245 },
    });

    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <PowerProfileWidget title="功率画像" sportType="CYCLING" />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByText(zhMessages.V2HomePage.deepAnalytics.defaultMaleStandardNote),
    ).toBeInTheDocument();
  });
});

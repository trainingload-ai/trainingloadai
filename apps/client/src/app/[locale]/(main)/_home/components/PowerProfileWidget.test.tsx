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
  analyzePowerProfile,
  analyzePowerProfileFromCurveBody,
  classifyPowerProfileRiderType,
  FEMALE_POWER_PROFILE_GRID,
  MALE_POWER_PROFILE_GRID,
  resolvePowerProfileWatts,
} from "./power-profile-model";
import { PowerProfileWidget } from "./PowerProfileWidget";

function chooseProfileView(label: string) {
  const trigger = screen.getByRole("combobox");
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: label }), { key: "Enter" });
  expect(trigger).toHaveTextContent(label);
}

const mocks = vi.hoisted(() => ({
  usePowerDurationCurve: vi.fn(),
  useUserProfile: vi.fn(),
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
      resolvePowerProfileWatts(
        { "5s": 1100, "1m": 520, "5m": 310, "20m": 300, "60m": 270 },
        250,
      ),
    ).toEqual({ "5s": 1100, "1m": 520, "5m": 310, FTP: 285 });

    expect(
      resolvePowerProfileWatts(
        { "5s": 1100, "1m": 520, "5m": 310, "20m": 260, "60m": 265 },
        250,
      ),
    ).toEqual({ "5s": 1100, "1m": 520, "5m": 310, FTP: 265 });

    expect(
      resolvePowerProfileWatts({ "5s": 1100, "1m": 520, "5m": 310 }, 255),
    ).toEqual({ "5s": 1100, "1m": 520, "5m": 310, FTP: 255 });

    expect(resolvePowerProfileWatts(undefined, 255)).toEqual({});
  });

  it("grades the displayed W/kg and keeps the five-minute archetype distinct", () => {
    const profile = analyzePowerProfile({
      watts: { "5m": 295 },
      weightKg: 70,
      gender: "male",
    });
    expect(profile.dimensions[2]).toMatchObject({ wkg: 4.21, tierKey: "good" });
    expect(
      analyzePowerProfile({
        watts: { "5s": 910, "1m": 490, "5m": 385, FTP: 280 },
        weightKg: 70,
        gender: "male",
      }).riderType,
    ).toBe("climber");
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
    const maleFtpTier = maleAnalysis.dimensions.find(
      (d) => d.key === "FTP",
    )!.tierIndex!;
    const femaleFtpTier = femaleAnalysis.dimensions.find(
      (d) => d.key === "FTP",
    )!.tierIndex!;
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
  it("shows just the three periods and each effort relative to its own lifetime best", () => {
    mocks.useUserProfile.mockReturnValue({ data: { weight: 68 } });
    mocks.usePowerDurationCurve.mockImplementation((ranges) => ({
      data: [
        ranges?.[0]?.mode === "all-time"
          ? { "5s": 810, "1m": 462, "5m": 332, "20m": 274 }
          : { "5s": 796, "1m": 448, "5m": 318, "20m": 260 },
      ],
    }));
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <PowerProfileWidget title="骑行 功率画像" sportType="CYCLING" />
      </NextIntlClientProvider>,
    );
    const preview = within(screen.getByRole("article"));
    expect(preview.queryByTestId("power-profile-badge")).toBeNull();
    expect(preview.queryByRole("combobox")).toBeNull();
    expect(preview.queryByRole("button", { name: "全部" })).toBeNull();
    expect(preview.getByRole("button", { name: "90天" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    for (const label of [
      /5s.*796 W.*11.71 W.kg.*98%/,
      /1m.*448 W.*97%/,
      /5m.*318 W.*96%/,
      /20m.*260 W.*95%/,
    ]) {
      expect(preview.getByRole("button", { name: label })).toBeInTheDocument();
    }
    fireEvent.click(preview.getByRole("button", { name: /5m.*318 W/ }));
    const detail = within(screen.getByRole("dialog"));
    const selected = detail.getByRole("button", { name: /5m.*本期.*318.*332/ });
    expect(selected.parentElement).toHaveClass(
      "grid-cols-2",
      "sm:grid-cols-4",
      "md:hidden",
    );
    expect(selected.parentElement?.childElementCount).toBe(4);
    expect(selected).toHaveAttribute("aria-pressed", "true");
    const tableWrapper = detail.getByTestId("curve-table");
    expect(tableWrapper).toHaveClass("hidden", "md:block");
    const table = within(tableWrapper).getByRole("table", {
      name: "骑行 功率画像",
    });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["时长", "本期 (W)", "全部"]);
    expect(
      Array.from(table.querySelectorAll("tbody th[scope='row']")).map(
        (th) => th.textContent,
      ),
    ).toEqual(["5s", "1m", "5m", "20m"]);
    const selected5mBtn = within(table).getByRole("button", { name: "5m" });
    expect(selected5mBtn).toHaveAttribute("aria-pressed", "true");
    expect(selected5mBtn.closest("tr")).toHaveAttribute(
      "data-state",
      "selected",
    );
  });

  it("follows the selected profile view while the curve is pending", () => {
    mocks.usePowerDurationCurve.mockReturnValue({ isLoading: true });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <PowerProfileWidget title="骑行 功率画像" sportType="CYCLING" />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByText("骑行 功率画像"));
    const sheet = screen.getByRole("dialog");
    expect(sheet.querySelectorAll("[data-skeleton-bar]")).toHaveLength(4);
    chooseProfileView(zhMessages.V2HomePage.deepAnalytics.viewChart);
    expect(sheet.querySelectorAll('[aria-busy="true"] circle')).toHaveLength(4);
    chooseProfileView(zhMessages.V2HomePage.deepAnalytics.viewTable);
    expect(sheet.querySelectorAll('[aria-busy="true"] > div')).toHaveLength(10);
    expect(sheet.querySelector("[data-skeleton-bar]")).toBeNull();
  });

  it("keeps the rider analysis, all-time band chart and reference table in details", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <PowerProfileWidget title="骑行 功率画像" sportType="CYCLING" />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("骑行 功率画像")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /20m.*245 W/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/14\.57 W\/kg/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("骑行 功率画像"));
    const sheet = screen.getByRole("dialog");
    expect(screen.getByTestId("power-profile-badge")).toHaveTextContent(
      /良好 · 全能型|一般 · 全能型/,
    );

    const picker = within(sheet).getByRole("combobox", { name: "分析视图" });
    expect(picker).toHaveTextContent("本期");
    expect(within(sheet).queryByRole("button", { name: "全部" })).toBeNull();
    chooseProfileView(zhMessages.V2HomePage.deepAnalytics.viewChart);
    expect(screen.getByTestId("power-profile-band-chart")).toBeInTheDocument();
    expect(sheet.querySelectorAll("[data-power-profile-callout]")).toHaveLength(
      4,
    );
    expect(within(sheet).getByText(/14\.57 W\/kg/)).toBeInTheDocument();
    expect(within(sheet).getByText("1020 W")).toBeInTheDocument();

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
    expect(mocks.usePowerDurationCurve).toHaveBeenCalledWith(
      [{ mode: "all-time" }],
      "CYCLING",
    );

    expect(screen.queryByTestId("power-profile-reference-table")).toBeNull();
    chooseProfileView("表格");
    expect(allBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("power-profile-band-chart")).toBeNull();
    const refTable = screen.getByTestId("power-profile-reference-table");
    expect(refTable).toBeInTheDocument();
    // Plan A: no separate current-measured row; 4 measured values live inline inside their matched tier cells
    expect(screen.queryByTestId("power-profile-current-row")).toBeNull();
    expect(
      refTable.querySelectorAll('[data-matched-cell="true"]'),
    ).toHaveLength(4);
    expect(
      screen.getByTestId("power-profile-table-legend"),
    ).toBeInTheDocument();

    // Switching back to Chart hides table and restores chart
    chooseProfileView("图表");
    expect(screen.queryByTestId("power-profile-reference-table")).toBeNull();
    const chartEl = screen.getByTestId("power-profile-band-chart");
    const xAxisEl = screen.getByTestId("power-profile-x-axis");
    expect(chartEl).toBeInTheDocument();
    expect(xAxisEl).toBeInTheDocument();
    // X-axis dimension labels sit below the stepped band chart
    expect(
      chartEl.compareDocumentPosition(xAxisEl) &
        Node.DOCUMENT_POSITION_FOLLOWING,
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
    chooseProfileView("表格");
    expect(screen.queryByTestId("power-profile-current-row")).toBeNull();
    const matched5s = screen
      .getByTestId("power-profile-reference-table")
      .querySelector('[data-matched-key="5s"]');
    expect(matched5s).toHaveTextContent("14.57");
    expect(matched5s).toHaveTextContent("1020W");
    chooseProfileView("本期");
    expect(within(sheet).queryByRole("button", { name: "全部" })).toBeNull();
    expect(within(sheet).getByRole("button", { name: "90天" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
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

    fireEvent.click(screen.getByText("骑行 功率画像"));
    chooseProfileView("表格");
    const table = screen.getByTestId("power-profile-reference-table");
    expect(screen.queryByTestId("power-profile-current-row")).toBeNull();
    expect(table.querySelectorAll('[data-matched-cell="true"]')).toHaveLength(
      4,
    );
    expect(
      table
        .querySelector('[data-matched-key="5s"]')
        ?.getAttribute("data-matched-tier"),
    ).toBe("veryGood");
    expect(
      table
        .querySelector('[data-matched-key="1m"]')
        ?.getAttribute("data-matched-tier"),
    ).toBe("good");
    expect(
      table
        .querySelector('[data-matched-key="5m"]')
        ?.getAttribute("data-matched-tier"),
    ).toBe("veryGood");
    expect(
      table
        .querySelector('[data-matched-key="FTP"]')
        ?.getAttribute("data-matched-tier"),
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
          {
            key: "5s",
            label: "5s",
            value: 15.71,
            displayValue: "15.71 W/kg",
            accessoryText: "1068 W",
          },
          {
            key: "1m",
            label: "1m",
            value: 7.71,
            displayValue: "7.71 W/kg",
            accessoryText: "524 W",
          },
          {
            key: "5m",
            label: "5m",
            value: 4.82,
            displayValue: "4.82 W/kg",
            accessoryText: "328 W",
          },
          {
            key: "FTP",
            label: "FTP",
            value: 4.03,
            displayValue: "4.03 W/kg",
            accessoryText: "274 W",
          },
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
    fireEvent.click(screen.getByText("骑行 功率画像"));
    chooseProfileView("表格");
    const topTable = screen.getByTestId("power-profile-reference-table");
    expect(
      topTable.querySelectorAll('[data-matched-cell="true"]'),
    ).toHaveLength(3);
    expect(topTable.querySelector('[data-matched-key="1m"]')).toBeNull();
    expect(
      topTable
        .querySelector('[data-matched-key="5s"]')
        ?.getAttribute("data-matched-tier"),
    ).toBe("worldClass");
    expect(
      topTable
        .querySelector('[data-matched-key="5m"]')
        ?.getAttribute("data-matched-tier"),
    ).toBe("worldClass");
    expect(
      topTable
        .querySelector('[data-matched-key="FTP"]')
        ?.getAttribute("data-matched-tier"),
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
    fireEvent.click(screen.getByText("骑行 功率画像"));
    chooseProfileView("表格");
    const bottomTable = screen.getByTestId("power-profile-reference-table");
    expect(
      bottomTable.querySelectorAll('[data-matched-cell="true"]'),
    ).toHaveLength(4);
    for (const k of ["5s", "1m", "5m", "FTP"]) {
      expect(
        bottomTable
          .querySelector(`[data-matched-key="${k}"]`)
          ?.getAttribute("data-matched-tier"),
      ).toBe("untrained");
    }
  });

  it.each(["card", "details"])("retries both failed curves from the %s", (entry) => {
    const current = vi.fn();
    const history = vi.fn();
    mocks.usePowerDurationCurve.mockImplementation((ranges) => ({
      isError: true,
      refetch: ranges?.[0]?.mode === "all-time" ? history : current,
    }));
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <PowerProfileWidget title="画像" sportType="CYCLING" />
      </NextIntlClientProvider>,
    );
    if (entry === "details") fireEvent.click(screen.getByText("画像"));
    const scope = entry === "details" ? within(screen.getByRole("dialog")) : screen;
    fireEvent.click(scope.getByRole("button", { name: /重试/ }));
    expect(current).toHaveBeenCalledTimes(1);
    expect(history).toHaveBeenCalledTimes(1);
  });

  it("retries missing history without dropping the current profile", () => {
    const retry = vi.fn();
    mocks.usePowerDurationCurve.mockImplementation((ranges) =>
      ranges?.[0]?.mode === "all-time"
        ? { isError: true, refetch: retry }
        : { data: [{ "5s": 793, "1m": 448, "5m": 318, "20m": 260 }] },
    );
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <PowerProfileWidget title="画像" sportType="CYCLING" />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByText("画像"));
    const sheet = screen.getByRole("dialog");
    expect(sheet).toHaveTextContent("318");
    fireEvent.click(within(sheet).getByRole("button", { name: /重试/ }));
    expect(retry).toHaveBeenCalledTimes(1);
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
    expect(screen.getByText(/1020 W/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Power Profile"));
    chooseProfileView(enMessages.V2HomePage.deepAnalytics.viewChart);
    expect(screen.getByText("233 W")).toBeInTheDocument();
    expect(
      screen.getByTestId("power-profile-missing-weight-hint"),
    ).toBeInTheDocument();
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

    fireEvent.click(screen.getByText("功率画像"));
    chooseProfileView(zhMessages.V2HomePage.deepAnalytics.viewChart);
    expect(
      screen.getByText(
        zhMessages.V2HomePage.deepAnalytics.defaultMaleStandardNote,
      ),
    ).toBeInTheDocument();
  });
});

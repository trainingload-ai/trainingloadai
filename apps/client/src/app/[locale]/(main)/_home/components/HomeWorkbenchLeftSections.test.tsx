import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { HomeWorkbenchSection } from "@shared/home-workbench";
import type { useHomeWorkbenchConfig } from "@/hooks/useHomeWorkbenchConfig";
import {
  HomeEditModeContentGuard,
  HomeWorkbenchSections,
} from "./HomeWorkbenchLeftSections";
import { HomeWorkbenchEditableSections as HomeWorkbenchEditableSectionsForTest } from "./HomeWorkbenchEditableSections";

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: (ns?: string) => (key: string) => {
    if (ns === "V2HomePage.workbenchWidgets") {
      const map: Record<string, string> = {
        paceZonesRun: "跑步配速区间",
        paceZonesCycling: "骑行配速区间",
        paceZonesSwim: "游泳配速区间",
        powerZonesCycling: "骑行功率区间",
        hrZones: "心率区间",
        hrZonesRun: "跑步心率区间",
        hrZonesCycling: "骑行心率区间",
        hrZonesSwim: "游泳心率区间",
        totalVolumeKg: "力量总容量",
        sessions: "力量次数",
        totalSets: "力量总组数",
        speedRun: "跑步配速",
        speedCycling: "骑行速度",
        speedSwim: "游泳配速",
        weekSpeedRun: "跑步本周配速",
        weekSpeedCycling: "骑行本周速度",
        weekSpeedSwim: "游泳本周配速",
      };
      return map[key] ?? key;
    }
    return key;
  },
}));

vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<unknown>) => {
    const source = String(loader);
    if (source.includes("HomeWorkbenchEditableSections")) {
      return function DynamicEditableSections(props: Record<string, unknown>) {
        // Resolve synchronously via eager import in test environment.
        return React.createElement(
          HomeWorkbenchEditableSectionsForTest as React.ComponentType<
            Record<string, unknown>
          >,
          props,
        );
      };
    }
    return () => null;
  },
}));

const useHealthOverviewMock = vi.fn(() => ({ data: null, isLoading: false }));

vi.mock("@/api/health-data", () => ({
  useHealthOverview: (...args: unknown[]) =>
    (useHealthOverviewMock as (...callArgs: unknown[]) => unknown)(...args),
}));

vi.mock("@/components/health/HealthOverviewSection", () => ({
  HealthMetricCard: () => null,
  HealthMetricCardEmpty: () => null,
  HealthMetricCardLoading: () => null,
  useHealthOverviewCopy: () => ({}),
}));

const onStrengthWidgetClick = vi.fn();

vi.mock("./StrengthSummaryWidget", () => ({
  StrengthSummaryWidget: () => (
    <button type="button" onClick={onStrengthWidgetClick}>
      查看力量详情
    </button>
  ),
}));

vi.mock("./SportZonesWidget", () => ({
  SportZonesWidget: () => null,
}));

vi.mock("./RightColumnStatWidget", () => ({
  RightColumnStatWidget: () => null,
}));

vi.mock("./ThresholdMetricWidget", () => ({
  ThresholdMetricWidget: () => null,
}));

vi.mock("./DeepAnalyticsWidget", () => ({
  DeepAnalyticsWidget: () => null,
}));

function createMockWorkbench(
  isEditing: boolean,
  overrides: Partial<ReturnType<typeof useHomeWorkbenchConfig>> = {},
): ReturnType<typeof useHomeWorkbenchConfig> {
  return {
    config: {
      version: 2,
      presetId: "running",
      leftSections: [],
      rightSections: [],
    },
    isEditing,
    isCurrentPresetCustomized: false,
    customizedPresetIds: new Set(),
    startEditing: vi.fn(),
    selectPreset: vi.fn(),
    isHydrated: true,
    settingsUnavailable: false,
    profileUnavailable: false,
    retrySettings: vi.fn(),
    saveFailed: false,
    retrySave: vi.fn(),
    previewPreset: vi.fn(),
    resetCurrentPreset: vi.fn(),
    saveEditing: vi.fn(),
    cancelEditing: vi.fn(),
    addSection: vi.fn(),
    renameSection: vi.fn(),
    removeSection: vi.fn(),
    moveSection: vi.fn(),
    reorderSections: vi.fn(),
    setSectionSpan: vi.fn(),
    addWidgetToSection: vi.fn(),
    setWidgetSpan: vi.fn(),
    reorderWidgets: vi.fn(),
    removeWidget: vi.fn(),
    ...overrides,
  };
}

describe("HomeEditModeContentGuard", () => {
  it("makes wrapped content inert and blocks inner button clicks in edit mode", () => {
    const onAskAi = vi.fn();

    const { container } = render(
      <HomeEditModeContentGuard isEditing draggable={false}>
        <button type="button" onClick={onAskAi}>
          问 Trainingload AI
        </button>
      </HomeEditModeContentGuard>,
    );

    const inertWrapper = container.querySelector('[data-home-edit-inert="true"]');
    expect(inertWrapper).not.toBeNull();
    expect(inertWrapper).toHaveAttribute("inert");
    expect(inertWrapper?.className).toContain("pointer-events-none");
    expect(inertWrapper?.className).toContain("opacity-85");

    const shield = container.querySelector('[data-home-edit-shield="true"]');
    expect(shield).not.toBeNull();
    expect(shield?.className).toContain("cursor-default");

    fireEvent.click(screen.getByText("问 Trainingload AI"));
    expect(onAskAi).not.toHaveBeenCalled();

    if (shield) {
      fireEvent.click(shield);
    }
    expect(onAskAi).not.toHaveBeenCalled();
  });

  it("uses grab cursor on shield when draggable in edit mode and restores interaction when not editing", () => {
    const onAction = vi.fn();

    const { container, rerender } = render(
      <HomeEditModeContentGuard isEditing draggable>
        <button type="button" onClick={onAction}>
          切换 7天
        </button>
      </HomeEditModeContentGuard>,
    );

    const shield = container.querySelector('[data-home-edit-shield="true"]');
    expect(shield?.className).toContain("cursor-grab");

    fireEvent.click(screen.getByText("切换 7天"));
    expect(onAction).not.toHaveBeenCalled();

    rerender(
      <HomeEditModeContentGuard isEditing={false} draggable={false}>
        <button type="button" onClick={onAction}>
          切换 7天
        </button>
      </HomeEditModeContentGuard>,
    );

    expect(
      container.querySelector('[data-home-edit-inert="true"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-home-edit-shield="true"]'),
    ).toBeNull();

    fireEvent.click(screen.getByText("切换 7天"));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});

describe("HomeWorkbenchSections edit mode behavior", () => {
  const sections: HomeWorkbenchSection[] = [
    {
      id: "sec-weekly-load",
      title: "本周负荷",
      lockedPreset: "weekly_load",
      span: 2,
      widgets: [{ id: "w-load", type: "preset_weekly_load", span: 2 }],
    },
    {
      id: "sec-custom",
      title: "训练概览",
      span: 2,
      widgets: [
        {
          id: "w-strength",
          type: "strength_summary",
          metricKey: "totalSets",
          span: 1,
        },
      ],
    },
  ];

  it("blocks widget button clicks while keeping edit controls active and renders compact add buttons", () => {
    onStrengthWidgetClick.mockClear();
    const onWeeklyChartClick = vi.fn();
    const removeWidget = vi.fn();
    const addSection = vi.fn();
    const workbench = createMockWorkbench(true, { removeWidget, addSection });

    render(
      <HomeWorkbenchSections
        column="left"
        sections={sections}
        workbench={workbench}
        renderWeeklyLoad={() => (
          <button type="button" onClick={onWeeklyChartClick}>
            14天
          </button>
        )}
      />,
    );

    const weeklyButton = screen.getByText("14天");
    const strengthButton = screen.getByText("查看力量详情");

    // Inner widget buttons are inside inert wrappers and do not trigger on click
    expect(weeklyButton.closest("[inert]")).not.toBeNull();
    expect(strengthButton.closest("[inert]")).not.toBeNull();

    fireEvent.click(weeklyButton);
    fireEvent.click(strengthButton);
    expect(onWeeklyChartClick).not.toHaveBeenCalled();
    expect(onStrengthWidgetClick).not.toHaveBeenCalled();

    // Edit controls remain outside inert subtrees and fully interactive
    const removeBtn = screen.getByRole("button", { name: "移除指标" });
    expect(removeBtn.closest("[inert]")).toBeNull();
    expect(removeBtn.className).not.toContain("-right-");
    expect(removeBtn.className).not.toContain("-top-");

    const deleteSectionBtn = screen.getByRole("button", { name: "删除区块" });
    expect(deleteSectionBtn.closest("[inert]")).toBeNull();
    expect(deleteSectionBtn.className).not.toContain("-right-");
    expect(deleteSectionBtn.className).not.toContain("-top-");

    fireEvent.click(removeBtn);
    expect(removeWidget).toHaveBeenCalledWith("left", "sec-custom", "w-strength");

    // Compact "添加指标" & "添加区块" button specs (h-7, px-2, 14px icon, 12px caption medium)
    const addMetricBtn = screen.getByRole("button", { name: "添加指标" });
    expect(addMetricBtn.closest("[inert]")).toBeNull();
    expect(addMetricBtn.className).toContain("h-7");
    expect(addMetricBtn.className).toContain("px-2");
    expect(addMetricBtn.className).toContain("text-caption");
    expect(addMetricBtn.className).toContain("font-medium");
    expect(addMetricBtn.className).toContain("[&_svg]:size-3.5");

    const addSectionBtn = screen.getByRole("button", { name: "添加区块" });
    expect(addSectionBtn.closest("[inert]")).toBeNull();
    expect(addSectionBtn.className).toContain("h-7");
    expect(addSectionBtn.className).toContain("px-2");
    expect(addSectionBtn.className).toContain("text-caption");
    expect(addSectionBtn.className).toContain("font-medium");
    expect(addSectionBtn.className).toContain("[&_svg]:size-3.5");
  });

  it("allows widget button clicks when not in edit mode", () => {
    onStrengthWidgetClick.mockClear();
    const workbench = createMockWorkbench(false);

    render(
      <HomeWorkbenchSections
        column="left"
        sections={[sections[1]]}
        workbench={workbench}
      />,
    );

    const strengthButton = screen.getByText("查看力量详情");
    expect(strengthButton.closest("[inert]")).toBeNull();

    fireEvent.click(strengthButton);
    expect(onStrengthWidgetClick).toHaveBeenCalledTimes(1);
  });

  it("lists general and sport-specific heart rate zone options in the add-metric dialog and strips hardcoded (kg) from strength volume", () => {
    const addWidgetToSection = vi.fn();
    const workbench = createMockWorkbench(true, { addWidgetToSection });

    render(
      <HomeWorkbenchSections
        column="left"
        sections={[sections[1]]}
        workbench={workbench}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "添加指标" }));

    expect(screen.getByRole("button", { name: "心率区间" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "跑步心率区间" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "骑行心率区间" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "游泳心率区间" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "力量总容量" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "力量总容量 (kg)" })).toBeNull();

    // Filtering by Swimming shows Swimming HR Zones and hides Running/Cycling HR Zones
    const swimTab = screen.getByRole("tab", { name: "游泳" });
    fireEvent.mouseDown(swimTab, { button: 0 });
    fireEvent.click(swimTab);
    expect(swimTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "游泳心率区间" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "跑步心率区间" })).toBeNull();
    expect(screen.queryByRole("button", { name: "骑行心率区间" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "游泳心率区间" }));
    expect(addWidgetToSection).toHaveBeenCalledWith(
      "left",
      "sec-custom",
      expect.objectContaining({
        type: "sport_zones",
        metricKey: "hrZonesSwim",
        sportType: "SWIM",
      }),
    );
  });

  it("splits pace/speed and weekly speed/pace by sport in the add-metric dialog without generic speed options", () => {
    const addWidgetToSection = vi.fn();
    const workbench = createMockWorkbench(true, { addWidgetToSection });

    render(
      <HomeWorkbenchSections
        column="right"
        sections={[sections[1]]}
        workbench={workbench}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "添加指标" }));

    // Generic unscoped pace/speed options must not appear
    expect(screen.queryByRole("button", { name: "配速/速度" })).toBeNull();
    expect(screen.queryByRole("button", { name: "本周速度/配速" })).toBeNull();

    // All tab shows all 3 sport-specific options for both activity trends and weekly summaries
    expect(screen.getByRole("button", { name: "跑步配速" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "骑行速度" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "游泳配速" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "跑步本周配速" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "骑行本周速度" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "游泳本周配速" })).toBeInTheDocument();

    // Filtering by Cycling shows only cycling speed options
    const cyclingTab = screen.getByRole("tab", { name: "骑行" });
    fireEvent.mouseDown(cyclingTab, { button: 0 });
    fireEvent.click(cyclingTab);
    expect(cyclingTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "骑行速度" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "骑行本周速度" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "跑步配速" })).toBeNull();
    expect(screen.queryByRole("button", { name: "游泳配速" })).toBeNull();
    expect(screen.queryByRole("button", { name: "跑步本周配速" })).toBeNull();
    expect(screen.queryByRole("button", { name: "游泳本周配速" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "骑行本周速度" }));
    expect(addWidgetToSection).toHaveBeenCalledWith(
      "right",
      "sec-custom",
      expect.objectContaining({
        type: "fitness_stat",
        metricKey: "weekSpeed",
        sportType: "CYCLING",
      }),
    );

    // Re-open and add Running Pace under Running tab
    fireEvent.click(screen.getByRole("button", { name: "添加指标" }));
    const runTab = screen.getByRole("tab", { name: "跑步" });
    fireEvent.mouseDown(runTab, { button: 0 });
    fireEvent.click(runTab);
    expect(runTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "跑步配速" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "骑行速度" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "跑步配速" }));
    expect(addWidgetToSection).toHaveBeenCalledWith(
      "right",
      "sec-custom",
      expect.objectContaining({
        type: "activity_chart",
        metricKey: "speed",
        sportType: "RUN",
      }),
    );
  });

  it("uses @container/home-col container queries instead of viewport sm: breakpoints for 2-column left grids", () => {
    const workbench = createMockWorkbench(false);
    const { container } = render(
      <HomeWorkbenchSections
        column="left"
        sections={sections}
        workbench={workbench}
        renderWeeklyLoad={() => <div>weekly-load</div>}
      />,
    );

    const root = container.firstElementChild as HTMLElement;
    expect(root.className.split(/\s+/)).toContain("@container/home-col");

    const allClassNames = Array.from(container.querySelectorAll("*"))
      .map((el) => el.className)
      .filter((c): c is string => typeof c === "string")
      .join(" ");

    expect(allClassNames).toContain("@min-[580px]/home-col:grid-cols-2");
    expect(allClassNames).toContain("@min-[580px]/home-col:col-span-2");
    expect(allClassNames).not.toContain("sm:grid-cols-2");
    expect(allClassNames).not.toContain("sm:col-span-2");
  });

  it("B2: keeps @dnd-kit out of initial HomeWorkbenchLeftSections and defers below-fold health-data/overview query behind IntersectionObserver", () => {
    const leftSource = readFileSync(
      resolve(__dirname, "HomeWorkbenchLeftSections.tsx"),
      "utf8",
    );
    expect(leftSource).not.toContain("@dnd-kit/core");
    expect(leftSource).not.toContain("@dnd-kit/sortable");

    const miniCardsSource = readFileSync(
      resolve(__dirname, "../FitnessStateMiniCards.tsx"),
      "utf8",
    );
    expect(miniCardsSource).not.toContain("@dnd-kit/core");
    expect(miniCardsSource).not.toContain(
      'import { MetricHistoryDialog } from',
    );

    useHealthOverviewMock.mockClear();
    let triggerIntersect: (() => void) | null = null;
    const prevIO = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class {
      private cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe() {
        triggerIntersect = () =>
          this.cb(
            [{ isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof IntersectionObserver;

    try {
      const workbench = createMockWorkbench(false);
      render(
        <HomeWorkbenchSections
          column="left"
          sections={[
            sections[0],
            {
              id: "sec-recovery",
              title: "恢复与健康",
              span: 2,
              widgets: [
                { id: "w-sleep", type: "health_metric", metricKey: "sleep", span: 1 },
              ],
            },
          ]}
          workbench={workbench}
          renderWeeklyLoad={() => <div>weekly-load</div>}
        />,
      );

      // Below-fold recovery section has not entered viewport yet -> health query disabled
      expect(useHealthOverviewMock).toHaveBeenLastCalledWith(35, undefined, false);
      expect(triggerIntersect).toBeTypeOf("function");

      act(() => {
        triggerIntersect?.();
      });
      expect(useHealthOverviewMock).toHaveBeenLastCalledWith(35, undefined, true);
    } finally {
      globalThis.IntersectionObserver = prevIO;
    }
  });
});

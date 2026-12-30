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
import { ChartTitle } from "./HomeChartControls";

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: (ns?: string) => (key: string, values?: { title: string }) => {
    if (ns === "V2HomePage.workbenchConfigurator") {
      if (key === "addMetricAction") return "添加指标";
      if (key === "addMetricShort") return "添加";
      if (key === "addMetricAria") return `添加指标 ${values?.title}`;
      if (key === "deleteSectionAria") return `删除区块 ${values?.title}`;
      if (key === "shrinkSectionAria") return "缩小区块至半宽";
      if (key === "widenSectionAria") return "放大区块至满宽";
      if (key === "collapseSectionAria") return `收起区块 ${values?.title}`;
      if (key === "expandSectionAria") return `展开区块 ${values?.title}`;
    }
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

vi.mock("next/dynamic", () => ({ default: () => () => null }));

const useHealthOverviewMock = vi.fn(() => ({ data: null, isLoading: false }));

vi.mock("@/api/health-data", () => ({
  useHealthOverview: (...args: unknown[]) =>
    (useHealthOverviewMock as (...callArgs: unknown[]) => unknown)(...args),
}));

vi.mock("@/components/health/HealthOverviewSection", () => ({
  HealthMetricCard: () => null,
  useHealthOverviewCopy: () => ({
    rangeDays: (days: number) => `${days}天`,
    latest: "最近",
    sleep: "睡眠",
    noPeriodData: "所选时段暂无数据",
  }),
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
  it("keeps a single live chart title above the glass without re-enabling it", () => {
    const open = vi.fn();
    const card = (title: string, editing: boolean) => (
      <HomeEditModeContentGuard isEditing={editing} draggable>
        <ChartTitle title={title} onClick={open} />
      </HomeEditModeContentGuard>
    );
    const { container, rerender } = render(card("骑行心率区间", true));
    const title = screen.getByText("骑行心率区间");
    expect(title.closest("[data-home-widget-title]")).not.toBeNull();
    expect(title.closest("[inert]")?.className).not.toContain("opacity-");
    expect(container.querySelector("[data-home-edit-shield]")).toBeInTheDocument();
    fireEvent.click(title);
    expect(open).not.toHaveBeenCalled();

    rerender(card("游泳心率区间", true));
    expect(screen.queryByText("骑行心率区间")).toBeNull();
    expect(screen.getByText("游泳心率区间").closest("[inert]")).not.toBeNull();
    rerender(card("游泳心率区间", false));
    fireEvent.click(screen.getByText("游泳心率区间"));
    expect(open).toHaveBeenCalledTimes(1);
  });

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
    expect(shield?.className).toContain("backdrop-blur");
    expect(screen.getByText("切换 7天").closest("[inert]")).not.toBeNull();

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

  it("blocks widget button clicks while keeping edit controls active and renders compact add buttons", async () => {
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

    await screen.findByRole("button", { name: "添加指标 训练概览" });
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

    const deleteSectionBtn = screen.getByRole("button", { name: "删除区块 训练概览" });
    expect(deleteSectionBtn.closest("[inert]")).toBeNull();
    expect(deleteSectionBtn.className).not.toContain("-right-");
    expect(deleteSectionBtn.className).not.toContain("-top-");

    fireEvent.click(removeBtn);
    expect(removeWidget).toHaveBeenCalledWith("left", "sec-custom", "w-strength");

    // Keep the compact desktop actions distinct from the touch targets.
    const addMetricBtn = screen.getByRole("button", { name: "添加指标 训练概览" });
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

  it("offers just the next width after the handle, even when folded, only for resizable sections", async () => {
    const workbench = createMockWorkbench(true);
    const view = (span: 1 | 2, singleColumn = false) => (
      <HomeWorkbenchSections
        column="left"
        sections={[sections[0], { ...sections[1], span }]}
        singleColumn={singleColumn}
        workbench={workbench}
      />
    );
    const { rerender } = render(view(2));
    const shrink = await screen.findByRole("button", { name: "缩小区块至半宽" });
    expect(shrink.previousElementSibling).toHaveAttribute("aria-label", "拖拽排序区块");
    expect(screen.queryByRole("button", { name: "放大区块至满宽" })).toBeNull();
    fireEvent.click(shrink);
    expect(workbench.setSectionSpan).toHaveBeenCalledWith("left", "sec-custom", 1);
    rerender(view(1));
    fireEvent.click(screen.getByRole("button", { name: "收起区块 训练概览" }));
    fireEvent.click(screen.getByRole("button", { name: "放大区块至满宽" }));
    expect(workbench.setSectionSpan).toHaveBeenCalledWith("left", "sec-custom", 2);
    expect(screen.getByRole("button", { name: "展开区块 训练概览" })).toBeVisible();
    expect(screen.getByRole("button", { name: "添加指标 训练概览" })).toHaveTextContent(/^添加$/);
    rerender(view(2, true));
    expect(screen.queryByRole("button", { name: /区块至/ })).toBeNull();
  });

  it("retains edit targets while mounting offscreen previews on intersection", async () => {
    const observers = new Map<Element, () => void>();
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private callback: IntersectionObserverCallback) {}
      observe(node: Element) {
        observers.set(node, () => this.callback(
          [{ isIntersecting: true, target: node } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        ));
      }
      disconnect() {}
    });
    try {
      const group = {
        ...sections[1],
        widgets: Array.from({ length: 4 }, (_, i) => ({
          ...sections[1].widgets[0], id: "x" + i,
        })),
      };
      const { container } = render(
        <HomeWorkbenchSections
          column="left"
          sections={[sections[0], group]}
          workbench={createMockWorkbench(true)}
          renderWeeklyLoad={() => null}
        />,
      );
      await screen.findByRole("button", { name: "添加指标 训练概览" });
      expect(screen.getAllByRole("button", { name: "移除指标" })).toHaveLength(4);
      expect(screen.getAllByText("查看力量详情")).toHaveLength(2);
      const target = container.querySelector('[data-widget-id="x2"]')!;
      const boundary = target.querySelector("[data-edit-preview]")!.parentElement!;
      act(() => observers.get(boundary)!());
      expect(screen.getAllByText("查看力量详情")).toHaveLength(3);
      expect(container.querySelector('[data-widget-id="x2"]')).toBe(target);
      expect(container.querySelectorAll("[data-edit-preview]")).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps the fold on the same editable section across reorder and rename, only for this edit session", async () => {
    const workbench = createMockWorkbench(true);
    const extra = { id: "empty", title: "空组", widgets: [] };
    const view = (list: HomeWorkbenchSection[], editing = true) => (
      <HomeWorkbenchSections
        column="left"
        sections={list}
        workbench={{ ...workbench, isEditing: editing }}
      />
    );
    const { rerender } = render(view([...sections, extra]));
    await screen.findByRole("button", { name: "收起区块 训练概览" });
    expect(screen.getAllByRole("button", { name: /^收起区块/ })).toHaveLength(2);
    const toggle = screen.getByRole("button", { name: "收起区块 训练概览", expanded: true });
    fireEvent.click(toggle);
    expect(screen.queryByRole("button", { name: "移除指标" })).toBeNull();
    expect(screen.queryByText("查看力量详情")).toBeNull();
    const moved = [sections[0], extra, { ...sections[1], title: "力量" }];
    rerender(view(moved));
    expect(screen.getByRole("button", { name: "展开区块 力量", expanded: false })).toBe(toggle);
    fireEvent.click(screen.getByRole("button", { name: "收起区块 空组" }));
    expect(screen.queryByText(/向该区块添加指标卡/)).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByText("查看力量详情").closest("[inert]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "展开区块 空组" })).toBeInTheDocument();
    rerender(view(moved, false));
    expect(screen.queryByRole("button", { name: /^(展开|收起)区块/ })).toBeNull();
    rerender(view(moved));
    expect(screen.getAllByRole("button", { name: /^收起区块/ })).toHaveLength(2);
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

  it("lists general and sport-specific heart rate zone options in the add-metric dialog and strips hardcoded (kg) from strength volume", async () => {
    const addWidgetToSection = vi.fn();
    const workbench = createMockWorkbench(true, { addWidgetToSection });

    render(
      <HomeWorkbenchSections
        column="left"
        sections={[sections[1]]}
        workbench={workbench}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "添加指标 训练概览" }));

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

  it("splits pace/speed and weekly speed/pace by sport in the add-metric dialog without generic speed options", async () => {
    const addWidgetToSection = vi.fn();
    const workbench = createMockWorkbench(true, { addWidgetToSection });

    render(
      <HomeWorkbenchSections
        column="right"
        sections={[sections[1]]}
        workbench={workbench}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "添加指标 训练概览" }));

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
    fireEvent.click(screen.getByRole("button", { name: "添加指标 训练概览" }));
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

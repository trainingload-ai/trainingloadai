import React, { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildHomeWorkbenchPreset,
  getCustomizedHomeWorkbenchPresetIds,
  isHomeWorkbenchPresetCustomized,
  resetHomeWorkbenchPreset,
  saveHomeWorkbenchConfig,
  switchHomeWorkbenchPreset,
  type HomeWorkbenchConfig,
  type HomeWorkbenchPresetId,
} from "@shared/home-workbench";
import type {
  HomeWorkbenchColumn,
  useHomeWorkbenchConfig,
} from "@/hooks/useHomeWorkbenchConfig";
import { MobileNavigationHeader } from "@/components/mobile-app/components/MobileNavigationHeader";
import { MobileNavigationProvider } from "@/components/mobile-app/components/MobileNavigationProvider";
import { MobileHomeHeaderControls } from "./MobileHomeHeaderControls";
import { shouldSwitchTabOnSwipe } from "./MobileDashboardEditorSheet";

const toastSuccess = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    message: vi.fn(),
  },
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => "/",
  useRouter: () => ({ back: vi.fn(), replace: vi.fn() }),
}));

vi.mock(
  "@/components/mobile-app/hooks/use-unread-notification-count",
  () => ({
    useUnreadNotificationCount: () => ({ count: 0 }),
  }),
);

vi.mock("@/components/ui/ThemeLogo", () => ({
  default: () => <span data-testid="theme-logo">TrainingLoad.ai</span>,
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: (ns?: string) => (key: string, values?: Record<string, string>) => {
    const tables: Record<string, Record<string, string>> = {
      SharedUI: {
        close: "关闭",
        dialog: "对话框",
      },
      MobileApp: {
        "titles.today": "今日",
        "actions.back": "返回",
      },
      "V2HomePage.workbenchConfigurator": {
        editDashboard: "编辑仪表盘",
        editShort: "编辑",
        done: "完成",
        cancel: "取消",
        presets: "预设",
        customized: "已自定义",
        resetCurrentPreset: "恢复当前预设默认布局",
        switchPresetAria: "切换首页预设",
        editDashboardAria: "编辑首页布局",
        presetSheetTitle: "首页预设",
        presetResetToast: "已恢复当前预设默认布局",
        mainChartsTab: "主图表",
        statusMetricsTab: "状态与指标",
        columnTabsAria: "仪表盘分区",
        addMetricAction: "添加指标",
        addMetricShort: "添加",
        addMetricAria: "添加指标 {title}",
        addSection: "新建区块",
        newSectionPlaceholder: "输入新建区块标题...",
        sectionTitlePlaceholder: "区块标题",
        emptySectionHint: "点击右上角「+」添加指标卡",
        lockedSectionBadge: "固定",
        dragSectionAria: "拖动排序区块 {title}",
        collapseSectionAria: "收起区块 {title}",
        expandSectionAria: "展开区块 {title}",
        dragWidgetAria: "拖动排序指标 {title}",
        deleteSectionAria: "删除区块 {title}",
        removeWidgetAria: "移除指标 {title}",
        "presetNames.running": "跑步",
        "presetNames.cycling": "骑行",
        "presetNames.swimming": "游泳",
        "presetNames.triathlon": "铁三",
        "presetNames.strength": "力量",
      },
      "V2HomePage.workbenchSections": {
        powerAbility: "功率能力",
        zoneDistribution: "区间分布",
        cyclingVolume: "骑行量",
        fitnessCurve: "体能曲线（PMC）",
        recoveryAndHealth: "恢复与健康",
        currentState: "当前状态",
        cyclingThresholds: "骑行阈值",
        thisWeek: "本周",
      },
      "V2HomePage.workbenchWidgets": {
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
      },
    };
    const template = tables[ns ?? ""]?.[key] ?? key;
    if (!values) return template;
    return template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");
  },
}));

type WorkbenchHook = ReturnType<typeof useHomeWorkbenchConfig>;

function createMockWorkbench(
  presetId: HomeWorkbenchPresetId = "cycling",
  overrides: Partial<WorkbenchHook> = {},
): WorkbenchHook {
  return {
    config: buildHomeWorkbenchPreset(presetId, "zh"),
    isEditing: false,
    isCurrentPresetCustomized: false,
    customizedPresetIds: new Set<HomeWorkbenchPresetId>(),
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

function createTouch(clientX: number, clientY: number) {
  return { clientX, clientY };
}

function swipeHorizontal(
  target: Element,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
  const startTouch = createTouch(from.x, from.y);
  const midTouch = createTouch(midX, midY);
  const endTouch = createTouch(to.x, to.y);
  fireEvent.touchStart(target, {
    touches: [startTouch],
    changedTouches: [startTouch],
  });
  fireEvent.touchMove(target, {
    touches: [midTouch],
    changedTouches: [midTouch],
  });
  fireEvent.touchMove(target, {
    touches: [endTouch],
    changedTouches: [endTouch],
  });
  fireEvent.touchEnd(target, {
    touches: [],
    changedTouches: [endTouch],
  });
}

const originalInnerWidth = window.innerWidth;
const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  toastSuccess.mockClear();
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: 390,
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query.includes("max-width: 767px"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
});

afterAll(() => {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: originalInnerWidth,
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
});

describe("shouldSwitchTabOnSwipe", () => {
  it("switches only when horizontal delta exceeds 48px and 1.4x vertical delta", () => {
    expect(
      shouldSwitchTabOnSwipe({ dx: -48, dy: 0, activeColumn: "left" }),
    ).toBeNull();
    expect(
      shouldSwitchTabOnSwipe({ dx: -49, dy: 0, activeColumn: "left" }),
    ).toBe("right");
    expect(
      shouldSwitchTabOnSwipe({ dx: 60, dy: 0, activeColumn: "left" }),
    ).toBeNull();
    expect(
      shouldSwitchTabOnSwipe({ dx: 60, dy: 10, activeColumn: "right" }),
    ).toBe("left");
    expect(
      shouldSwitchTabOnSwipe({ dx: -70, dy: 50, activeColumn: "left" }),
    ).toBeNull();
    expect(
      shouldSwitchTabOnSwipe({ dx: -71, dy: 50, activeColumn: "left" }),
    ).toBe("right");
  });
});

describe("MobileHomeHeaderControls", () => {
  it("enables the mobile preset and edit triggers only once settings arrive", async () => {
    const header = (isHydrated: boolean) => (
      <MobileNavigationProvider>
        <MobileNavigationHeader />
        <MobileHomeHeaderControls workbench={createMockWorkbench("cycling", { isHydrated })} />
      </MobileNavigationProvider>
    );
    const view = render(header(false));
    const edit = await screen.findByRole("button", { name: "编辑首页布局" });
    const presets = screen.getByRole("button", { name: "切换首页预设: 骑行" });
    expect(edit).toBeDisabled();
    expect(presets).toBeDisabled();
    view.rerender(header(true));
    await waitFor(() => expect(edit).toBeEnabled());
    expect(presets).toBeEnabled();
  });

  it("shows the current sport in the top bar and updates its visible and accessible names after selection", async () => {
    function Harness() {
      const [presetId, setPresetId] =
        useState<HomeWorkbenchPresetId>("triathlon");
      const workbench = createMockWorkbench(presetId, {
        selectPreset: (next) => setPresetId(next),
      });
      return (
        <MobileNavigationProvider>
          <MobileNavigationHeader />
          <MobileHomeHeaderControls workbench={workbench} />
        </MobileNavigationProvider>
      );
    }

    render(<Harness />);

    const presetBtn = await screen.findByRole("button", {
      name: "切换首页预设: 铁三",
    });
    expect(presetBtn).toHaveAttribute("data-preset-id", "triathlon");
    expect(presetBtn).toHaveAttribute("title", "切换首页预设: 铁三");
    expect(presetBtn).toHaveAttribute("aria-haspopup", "dialog");
    expect(presetBtn).toHaveTextContent(/^铁三$/);
    expect(presetBtn.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("theme-logo")).toBeInTheDocument();

    const editBtn = screen.getByRole("button", { name: "编辑首页布局" });
    expect(editBtn).toHaveAttribute("title", "编辑首页布局");
    expect(editBtn).toHaveTextContent("");

    fireEvent.click(presetBtn);

    expect(
      await screen.findByRole("option", { name: "铁三", selected: true }),
    ).toBeInTheDocument();

    // MobilePresetSheet uses the unified compact-sheet chrome matching MetricDetailDialog
    const presetSheet = screen.getByRole("dialog");
    expect(presetSheet).toHaveAttribute("data-mobile-variant", "compact-sheet");
    expect(presetSheet).toHaveClass(
      "h-auto",
      "rounded-t-overlay",
      "bg-popover",
      "pb-safe",
      "overflow-hidden",
    );
    expect(
      presetSheet.querySelector('[data-slot="compact-sheet-handle"]'),
    ).not.toBeNull();
    expect(presetSheet.querySelector("[data-mobile-top-bar]")).toBeNull();
    const sheetHeader = presetSheet.querySelector(
      '[data-slot="mobile-preset-sheet-header"]',
    );
    expect(sheetHeader).toHaveTextContent("首页预设");
    const closeBtn = presetSheet.querySelector(
      '[data-slot="mobile-preset-sheet-close"]',
    );
    expect(closeBtn).not.toBeNull();
    expect(closeBtn?.className).toContain("rounded-control");
    expect(closeBtn?.className).not.toContain("rounded-full");
    expect(closeBtn?.className).not.toContain("shadow-sm");

    fireEvent.click(screen.getByRole("option", { name: "跑步" }));

    await waitFor(() => {
      expect(presetBtn).toHaveAttribute("data-preset-id", "running");
      expect(presetBtn).toHaveAttribute("aria-label", "切换首页预设: 跑步");
      expect(presetBtn).toHaveAttribute("title", "切换首页预设: 跑步");
      expect(presetBtn).toHaveTextContent(/^跑步$/);
      expect(presetBtn).toHaveAttribute("aria-expanded", "false");
    });
  });

  it("shows customized badge and resets current preset with toast in MobilePresetSheet only after save confirms (HOME-22)", async () => {
    let savedCallback: (() => void) | undefined;
    const resetCurrentPreset = vi.fn((onSaved?: () => void) => {
      savedCallback = onSaved;
    });
    const selectPreset = vi.fn();
    const workbench = createMockWorkbench("cycling", {
      isCurrentPresetCustomized: true,
      customizedPresetIds: new Set<HomeWorkbenchPresetId>(["cycling"]),
      resetCurrentPreset,
      selectPreset,
    });

    render(
      <MobileNavigationProvider>
        <MobileNavigationHeader />
        <MobileHomeHeaderControls workbench={workbench} />
      </MobileNavigationProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "切换首页预设: 骑行" }),
    );

    const cyclingOption = await screen.findByRole("option", { selected: true });
    expect(cyclingOption).toHaveTextContent("骑行");
    expect(cyclingOption).toHaveTextContent("已自定义");

    const resetBtn = screen.getByRole("button", {
      name: "恢复当前预设默认布局",
    });
    expect(resetBtn).toBeEnabled();
    fireEvent.click(resetBtn);

    expect(resetCurrentPreset).toHaveBeenCalledTimes(1);
    // Toast must NOT fire prematurely before save completes
    expect(toastSuccess).not.toHaveBeenCalled();
    savedCallback?.();
    expect(toastSuccess).toHaveBeenCalledWith("已恢复当前预设默认布局");
  });

  it("disables reset button when current preset is not customized", async () => {
    const workbench = createMockWorkbench("cycling", {
      isCurrentPresetCustomized: false,
    });

    render(
      <MobileNavigationProvider>
        <MobileNavigationHeader />
        <MobileHomeHeaderControls workbench={workbench} />
      </MobileNavigationProvider>,
    );

    const presetTrigger = await screen.findByRole("button", {
      name: "切换首页预设: 骑行",
    });
    fireEvent.click(presetTrigger);

    const resetBtn = await screen.findByRole("button", {
      name: "恢复当前预设默认布局",
    });
    expect(resetBtn).toBeDisabled();

    expect(presetTrigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    await waitFor(() => {
      expect(presetTrigger).toHaveAttribute("aria-expanded", "false");
    });
  });

  it("switches editor tabs via click and horizontal swipe while blocking swipes on dnd handles and vertical scrolls", async () => {
    const startEditing = vi.fn();
    const workbench = createMockWorkbench("cycling", { startEditing });

    render(
      <MobileNavigationProvider>
        <MobileNavigationHeader />
        <MobileHomeHeaderControls workbench={workbench} />
      </MobileNavigationProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "编辑首页布局" }),
    );

    expect(startEditing).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole("heading", { name: "编辑仪表盘" }),
    ).toBeInTheDocument();

    const mainTab = screen.getByRole("tab", { name: "主图表" });
    const statusTab = screen.getByRole("tab", { name: "状态与指标" });
    expect(mainTab).toHaveAttribute("aria-selected", "true");
    expect(statusTab).toHaveAttribute("aria-selected", "false");

    // Localized widget titles are rendered (no raw keys like powerZonesCycling)
    expect(screen.getByText("骑行功率区间")).toBeInTheDocument();
    expect(screen.queryByText("powerZonesCycling")).toBeNull();

    // Dedicated drag handles carry data-dnd-handle="true" and 44x44px touch target
    const handle = screen.getByRole("button", {
      name: "拖动排序指标 骑行功率区间",
    });
    expect(handle).toHaveAttribute("data-dnd-handle", "true");
    expect(handle.className).toContain("touch-none");
    expect(handle.className).toContain("size-11");

    const swipeArea = document.querySelector(
      '[data-mobile-editor-swipe-area="true"]',
    )!;
    const track = document.querySelector('[data-mobile-editor-track="true"]')!;
    expect(track).toHaveAttribute("data-active-column", "left");

    // jsdom has no hit testing. Keep this gesture inside the active column.
    const originalHitTest = document.elementFromPoint;
    document.elementFromPoint = () => handle;
    try {
      swipeHorizontal(handle, { x: 260, y: 200 }, { x: 100, y: 204 });
    } finally {
      document.elementFromPoint = originalHitTest;
    }
    expect(track).toHaveAttribute("data-active-column", "left");
    // @dnd-kit detaches its document capture-phase click blocker after 50ms;
    // wait for teardown so subsequent click interactions are not swallowed.
    await new Promise((resolve) => setTimeout(resolve, 60));

    // Vertical scroll MUST NOT switch tabs
    swipeHorizontal(swipeArea, { x: 200, y: 300 }, { x: 185, y: 120 });
    expect(track).toHaveAttribute("data-active-column", "left");

    // Diagonal swipe with |dx| <= |dy| * 1.4 MUST NOT switch tabs
    swipeHorizontal(swipeArea, { x: 260, y: 300 }, { x: 200, y: 240 });
    expect(track).toHaveAttribute("data-active-column", "left");

    // Clear horizontal left swipe switches to right column ("状态与指标")
    const zones = screen.getByRole("button", { name: "收起区块 区间分布", expanded: true });
    fireEvent.click(zones);
    expect(screen.queryByText("骑行功率区间")).toBeNull();
    swipeHorizontal(swipeArea, { x: 280, y: 200 }, { x: 160, y: 206 });
    expect(track).toHaveAttribute("data-active-column", "right");
    expect(statusTab).toHaveAttribute("aria-selected", "true");
    const statusSection = screen.getAllByRole("button", { name: /^收起区块/ })[0];
    fireEvent.click(statusSection);
    expect(statusSection).toHaveAttribute("aria-expanded", "false");

    // Clear horizontal right swipe switches back to left column ("主图表")
    swipeHorizontal(swipeArea, { x: 120, y: 200 }, { x: 250, y: 204 });
    expect(track).toHaveAttribute("data-active-column", "left");
    expect(mainTab).toHaveAttribute("aria-selected", "true");

    // Direct tab click switches immediately
    expect(screen.getByRole("button", { name: "展开区块 区间分布", expanded: false })).toBe(zones);
    fireEvent.click(zones);
    expect(screen.getByText("骑行功率区间")).toBeInTheDocument();
    fireEvent.mouseDown(statusTab);
    fireEvent.click(statusTab);
    expect(track).toHaveAttribute("data-active-column", "right");
    expect(statusSection).toHaveAttribute("aria-expanded", "false");
  });

  it("supports section/widget add and remove, cancel rollback, and save persistence", async () => {
    const savedHistory: HomeWorkbenchConfig[] = [];

    function StatefulHarness() {
      const [saved, setSaved] = useState<HomeWorkbenchConfig>(() =>
        buildHomeWorkbenchPreset("cycling", "zh"),
      );
      const [draft, setDraft] = useState<HomeWorkbenchConfig | null>(null);
      const current = draft ?? saved;

      const updateDraft = (
        updater: (c: HomeWorkbenchConfig) => HomeWorkbenchConfig,
      ) => setDraft((prev) => updater(prev ?? saved));

      const colKey = (col: HomeWorkbenchColumn) =>
        col === "left" ? "leftSections" : "rightSections";

      const workbench: WorkbenchHook = {
        ...createMockWorkbench("cycling"),
        config: current,
        isEditing: draft !== null,
        startEditing: () => setDraft(saved),
        cancelEditing: () => setDraft(null),
        saveEditing: () => {
          if (!draft) return;
          setSaved(draft);
          savedHistory.push(draft);
          setDraft(null);
        },
        addSection: (col, title) =>
          updateDraft((c) => ({
            ...c,
            [colKey(col)]: [
              ...c[colKey(col)],
              { id: `sec-new-${c[colKey(col)].length}`, title, widgets: [] },
            ],
          })),
        removeSection: (col, sectionId) =>
          updateDraft((c) => ({
            ...c,
            [colKey(col)]: c[colKey(col)].filter((s) => s.id !== sectionId),
          })),
        addWidgetToSection: (col, sectionId, widget) =>
          updateDraft((c) => ({
            ...c,
            [colKey(col)]: c[colKey(col)].map((s) =>
              s.id === sectionId
                ? {
                    ...s,
                    widgets: [
                      ...s.widgets,
                      { ...widget, id: `w-added-${s.widgets.length}` },
                    ],
                  }
                : s,
            ),
          })),
        removeWidget: (col, sectionId, widgetId) =>
          updateDraft((c) => ({
            ...c,
            [colKey(col)]: c[colKey(col)].map((s) =>
              s.id === sectionId
                ? {
                    ...s,
                    widgets: s.widgets.filter((w) => w.id !== widgetId),
                  }
                : s,
            ),
          })),
      };

      return (
        <MobileNavigationProvider>
          <MobileNavigationHeader />
          <MobileHomeHeaderControls workbench={workbench} />
          <div data-testid="saved-left-section-count">
            {saved.leftSections.length}
          </div>
          <div data-testid="saved-zone-widget-count">
            {saved.leftSections.find((s) => s.id === "sec-bike-zones")?.widgets
              .length ?? 0}
          </div>
        </MobileNavigationProvider>
      );
    }

    render(<StatefulHarness />);

    const initialSectionCount = Number(
      screen.getByTestId("saved-left-section-count").textContent,
    );
    expect(screen.getByTestId("saved-zone-widget-count")).toHaveTextContent(
      "2",
    );

    // 1. Open editor, remove a widget and add a section, then CANCEL -> must roll back
    fireEvent.click(
      await screen.findByRole("button", { name: "编辑首页布局" }),
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "移除指标 骑行功率区间" }),
    );
    expect(screen.queryByText("骑行功率区间")).toBeNull();

    const leftNewInput = screen.getAllByLabelText("输入新建区块标题...")[0];
    fireEvent.change(leftNewInput, { target: { value: "临时区块" } });
    fireEvent.click(screen.getAllByRole("button", { name: "新建区块" })[0]);
    expect(screen.getByDisplayValue("临时区块")).toBeInTheDocument();

    const cancelBtn = screen.getByRole("button", { name: "取消" });
    const doneBtn = screen.getByRole("button", { name: "完成" });
    expect(cancelBtn).toHaveTextContent("");
    expect(doneBtn).toHaveTextContent("");
    expect(cancelBtn.className).toContain("size-9");
    expect(doneBtn.className).toContain("size-9");

    fireEvent.click(cancelBtn);
    expect(savedHistory).toHaveLength(0);
    expect(screen.getByTestId("saved-left-section-count")).toHaveTextContent(
      String(initialSectionCount),
    );
    expect(screen.getByTestId("saved-zone-widget-count")).toHaveTextContent(
      "2",
    );

    // 2. Re-open editor -> rolled-back widget is still present; add metric & section, then SAVE
    fireEvent.click(screen.getByRole("button", { name: "编辑首页布局" }));
    expect(await screen.findByText("骑行功率区间")).toBeInTheDocument();

    const addMetricBtn = screen.getByRole("button", {
      name: "添加指标 区间分布",
    });
    const deleteSectionBtn = screen.getByRole("button", {
      name: "删除区块 区间分布",
    });
    const removeWidgetBtn = screen.getByRole("button", {
      name: "移除指标 骑行功率区间",
    });
    expect(addMetricBtn).toHaveTextContent(/^添加$/);
    expect(addMetricBtn).toHaveAttribute("title", "添加指标 区间分布");
    expect(addMetricBtn).toHaveClass("h-11", "min-w-11");
    expect(deleteSectionBtn).toHaveClass("size-11");
    expect(removeWidgetBtn.className).toContain("size-8");

    const toggle = screen.getByRole("button", { name: "收起区块 区间分布" });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(addMetricBtn);
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    // Widget picker renders single-row horizontal scrollable sport filter tabs
    const sportTabList = await screen.findByRole("tablist", {
      name: "按运动类型筛选指标",
    });
    expect(sportTabList.className).toContain("flex-nowrap");
    const sportScroller = sportTabList.closest(
      '[data-widget-picker-sport-tabs-scroller="true"]',
    );
    expect(sportScroller?.className).toContain("overflow-x-auto");
    const healthTab = screen.getByRole("tab", { name: "健康与综合" });
    expect(healthTab.className).toContain("whitespace-nowrap");
    expect(healthTab.className).toContain("shrink-0");
    fireEvent.mouseDown(healthTab, { button: 0 });
    fireEvent.click(healthTab);
    expect(healthTab).toHaveAttribute("aria-selected", "true");

    fireEvent.click(await screen.findByRole("button", { name: /睡眠/ }));
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("骑行功率区间")).toBeInTheDocument();

    const newInputAgain = screen.getAllByLabelText("输入新建区块标题...")[0];
    fireEvent.change(newInputAgain, { target: { value: "比赛备战" } });
    fireEvent.click(screen.getAllByRole("button", { name: "新建区块" })[0]);

    fireEvent.click(screen.getByRole("button", { name: "完成" }));

    expect(savedHistory).toHaveLength(1);
    expect(screen.getByTestId("saved-left-section-count")).toHaveTextContent(
      String(initialSectionCount + 1),
    );
    expect(screen.getByTestId("saved-zone-widget-count")).toHaveTextContent(
      "3",
    );
  });

  it("shares per-preset persistence and reset state with Item 95 workbench helpers across preset switches", async () => {
    function PerPresetHarness() {
      const [saved, setSaved] = useState<HomeWorkbenchConfig>(() =>
        buildHomeWorkbenchPreset("cycling", "zh"),
      );
      const [draft, setDraft] = useState<HomeWorkbenchConfig | null>(null);
      const current = draft ?? saved;

      const updateDraft = (
        updater: (c: HomeWorkbenchConfig) => HomeWorkbenchConfig,
      ) => setDraft((prev) => updater(prev ?? saved));

      const colKey = (col: HomeWorkbenchColumn) =>
        col === "left" ? "leftSections" : "rightSections";

      const workbench: WorkbenchHook = {
        ...createMockWorkbench(current.presetId),
        config: current,
        isEditing: draft !== null,
        isCurrentPresetCustomized: isHomeWorkbenchPresetCustomized(
          current,
          current.presetId,
          "zh",
        ),
        customizedPresetIds: new Set(
          getCustomizedHomeWorkbenchPresetIds(current, "zh"),
        ),
        startEditing: () => setDraft(saved),
        cancelEditing: () => setDraft(null),
        saveEditing: () => {
          if (!draft) return;
          setSaved(saveHomeWorkbenchConfig(draft, "zh"));
          setDraft(null);
        },
        selectPreset: (presetId) => {
          setSaved((curr) => switchHomeWorkbenchPreset(curr, presetId, "zh"));
        },
        resetCurrentPreset: (onSaved?: () => void) => {
          setSaved((curr) =>
            resetHomeWorkbenchPreset(curr, curr.presetId, "zh"),
          );
          onSaved?.();
        },
        addSection: (col, title) =>
          updateDraft((c) => ({
            ...c,
            [colKey(col)]: [
              ...c[colKey(col)],
              { id: `sec-custom-${c[colKey(col)].length}`, title, widgets: [] },
            ],
          })),
      };

      return (
        <MobileNavigationProvider>
          <MobileNavigationHeader />
          <MobileHomeHeaderControls workbench={workbench} />
          <div data-testid="active-preset">{saved.presetId}</div>
          <div data-testid="left-titles">
            {saved.leftSections.map((s) => s.title).join("|")}
          </div>
        </MobileNavigationProvider>
      );
    }

    render(<PerPresetHarness />);

    // Customize cycling preset via mobile editor
    fireEvent.click(
      await screen.findByRole("button", { name: "编辑首页布局" }),
    );
    const input = await screen.findAllByLabelText("输入新建区块标题...");
    fireEvent.change(input[0], { target: { value: "骑行专属区块" } });
    fireEvent.click(screen.getAllByRole("button", { name: "新建区块" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "完成" }));

    expect(screen.getByTestId("left-titles")).toHaveTextContent("骑行专属区块");

    // Open preset sheet -> cycling shows customized badge & reset is enabled; switch to running
    const presetTrigger = screen.getByRole("button", {
      name: "切换首页预设: 骑行",
    });
    fireEvent.click(presetTrigger);
    expect(
      await screen.findByRole("option", { selected: true }),
    ).toHaveTextContent("已自定义");
    expect(
      screen.getByRole("button", { name: "恢复当前预设默认布局" }),
    ).toBeEnabled();
    fireEvent.click(screen.getByRole("option", { name: "跑步" }));

    await waitFor(() => {
      expect(screen.getByTestId("active-preset")).toHaveTextContent("running");
      expect(presetTrigger).toHaveAttribute("aria-label", "切换首页预设: 跑步");
    });
    expect(screen.getByTestId("left-titles")).not.toHaveTextContent(
      "骑行专属区块",
    );

    // Running preset is untouched -> reset disabled; cycling still retains customized badge
    fireEvent.click(presetTrigger);
    expect(
      await screen.findByRole("button", { name: "恢复当前预设默认布局" }),
    ).toBeDisabled();
    const cyclingOption = screen
      .getAllByRole("option")
      .find((opt) => opt.textContent?.includes("骑行"))!;
    expect(cyclingOption).toHaveTextContent("已自定义");

    // Switch back to cycling -> custom section is preserved, then reset restores default
    fireEvent.click(cyclingOption);
    await waitFor(() => {
      expect(screen.getByTestId("left-titles")).toHaveTextContent(
        "骑行专属区块",
      );
      expect(presetTrigger).toHaveAttribute("aria-label", "切换首页预设: 骑行");
    });

    fireEvent.click(presetTrigger);
    fireEvent.click(
      await screen.findByRole("button", { name: "恢复当前预设默认布局" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("left-titles")).not.toHaveTextContent(
        "骑行专属区块",
      ),
    );
    expect(toastSuccess).toHaveBeenCalledWith("已恢复当前预设默认布局");
  });
});

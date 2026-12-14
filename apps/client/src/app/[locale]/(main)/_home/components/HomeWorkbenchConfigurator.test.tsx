import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { useHomeWorkbenchConfig } from "@/hooks/useHomeWorkbenchConfig";
import { HomeWorkbenchConfigurator } from "./HomeWorkbenchConfigurator";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => {
    const map: Record<string, string> = {
      done: "完成",
      cancel: "取消",
      editDashboard: "编辑仪表盘",
      presets: "预设",
      customized: "已自定义",
      resetCurrentPreset: "恢复默认布局",
      "presetNames.running": "跑步",
      "presetNames.cycling": "骑行",
      "presetNames.swimming": "游泳",
      "presetNames.triathlon": "铁三",
      "presetNames.strength": "力量",
    };
    return map[key] ?? key;
  },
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

const EXPECTED_SHARED_TOKENS = [
  "h-7",
  "gap-1",
  "rounded-control",
  "px-2",
  "text-caption",
  "font-medium",
  "[&_svg]:size-3.5",
];

const FORBIDDEN_MISMATCH_TOKENS = ["h-8", "px-3", "rounded-md", "text-xs", "[&_svg]:size-4"];

function expectCompactToolbarButton(button: HTMLElement) {
  const classes = button.className.split(/\s+/);
  for (const token of EXPECTED_SHARED_TOKENS) {
    expect(classes).toContain(token);
  }
  for (const token of FORBIDDEN_MISMATCH_TOKENS) {
    expect(classes).not.toContain(token);
  }
}

describe("HomeWorkbenchConfigurator", () => {
  let slot: HTMLDivElement;

  beforeEach(() => {
    slot = document.createElement("div");
    slot.id = "workspace-toolbar-slot";
    document.body.appendChild(slot);
  });

  afterEach(() => {
    cleanup();
    slot.remove();
  });

  it("aligns done, cancel, and presets buttons to identical compact toolbar dimensions in edit mode", () => {
    const saveEditing = vi.fn();
    const cancelEditing = vi.fn();
    const workbench = createMockWorkbench(true, { saveEditing, cancelEditing });

    render(<HomeWorkbenchConfigurator workbench={workbench} />);

    const doneButton = screen.getByRole("button", { name: "完成" });
    const cancelButton = screen.getByRole("button", { name: "取消" });
    const presetsButton = screen.getByRole("button", { name: "预设" });

    expectCompactToolbarButton(doneButton);
    expectCompactToolbarButton(cancelButton);
    expectCompactToolbarButton(presetsButton);

    fireEvent.click(doneButton);
    expect(saveEditing).toHaveBeenCalledTimes(1);

    fireEvent.click(cancelButton);
    expect(cancelEditing).toHaveBeenCalledTimes(1);
  });

  it("aligns edit and presets buttons to identical compact toolbar dimensions outside edit mode", () => {
    const startEditing = vi.fn();
    const selectPreset = vi.fn();
    const workbench = createMockWorkbench(false, { startEditing, selectPreset });

    render(<HomeWorkbenchConfigurator workbench={workbench} />);

    const editButton = screen.getByRole("button", { name: "编辑仪表盘" });
    const presetsButton = screen.getByRole("button", { name: "预设" });

    expectCompactToolbarButton(editButton);
    expectCompactToolbarButton(presetsButton);

    fireEvent.click(editButton);
    expect(startEditing).toHaveBeenCalledTimes(1);

    expect(presetsButton).toHaveAttribute("aria-haspopup", "menu");
    expect(presetsButton).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(presetsButton);
    expect(presetsButton).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByRole("menuitem", { name: "骑行" }));
    expect(selectPreset).toHaveBeenCalledWith("cycling");
  });
});

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Switch } from "@/components/ui/switch";
import { ThirdPartySyncOptions } from "./third-party-connection-dialog-ui";

afterEach(cleanup);

describe("ThirdPartySyncOptions and selection controls", () => {
  it("renders each sync option as a separate bg-surface card with gap-2 and high-contrast checkboxes", () => {
    const { container } = render(
      <ThirdPartySyncOptions
        options={[
          {
            id: "activities",
            label: "新活动",
            description: "自动同步完成的新活动",
            checked: true,
            onCheckedChange: vi.fn(),
          },
          {
            id: "wellness",
            label: "健康与恢复",
            description: "同步睡眠、静息心率和 HRV",
            checked: false,
            onCheckedChange: vi.fn(),
          },
          {
            id: "training",
            label: "计划上行",
            description: "将训练课同步到手表",
            checked: false,
            onCheckedChange: vi.fn(),
          },
        ]}
      />,
    );

    const list = container.querySelector("[data-third-party-sync-options]");
    expect(list).toHaveClass("flex", "flex-col", "gap-2");
    expect(list).not.toHaveClass("bg-surface");

    const rows = container.querySelectorAll("label");
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).toHaveClass("rounded-control", "bg-surface", "p-3");
    }

    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes).toHaveLength(3);
    for (const checkbox of checkboxes) {
      expect(checkbox).toHaveClass(
        "bg-track",
        "data-[state=checked]:bg-brand",
        "data-[state=checked]:text-brand-foreground",
        "dark:data-[state=checked]:bg-brand",
        "dark:data-[state=checked]:text-brand-foreground",
      );
      expect(checkbox).not.toHaveClass("bg-input-surface");
    }
  });

  it("renders Switch unchecked track with full bg-input token and inset definition", () => {
    render(<Switch aria-label="自动同步" checked={false} />);
    const toggle = screen.getByRole("switch", { name: "自动同步" });
    expect(toggle).toHaveClass(
      "data-[state=unchecked]:bg-input",
      "dark:data-[state=unchecked]:bg-input",
    );
  });
});

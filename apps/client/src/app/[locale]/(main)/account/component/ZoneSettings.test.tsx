import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BenchmarkType } from "@/api/settings";
import { ZoneSettings } from "./zoneSettings";

vi.mock("next-intl", () => ({
  useTranslations: (ns?: string) => (key: string) =>
    ns ? `${ns}.${key}` : key,
}));

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => false,
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({ systemUnit: "metric" }),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({
    data: {
      ftp: 189,
      cp: 200,
      maxHeartRate: 190,
      lthr: 172,
      restingHeartRate: 50,
      tp: 3.000116953875632,
      cs: 3.2,
    },
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useUserZones", () => ({
  useUserZone: () => ({
    data: {
      benchmark: BenchmarkType.FTP,
      changeSource: "USER_MANUAL",
      zones: [{ name: "Z1 Recovery", min: 0, max: 55 }],
    },
    isLoading: false,
  }),
  useUpdateUserZone: () => ({ mutateAsync: vi.fn() }),
  useResetUserZone: () => ({ mutateAsync: vi.fn() }),
}));

afterEach(cleanup);

describe("ZoneSettings layout and toolbar", () => {
  it("merges tabs, selectors, and formatted reference value into one top toolbar and places reset in the bottom-left footer", () => {
    const { container } = render(<ZoneSettings />);

    const toolbar = container.querySelector("[data-zone-editor-toolbar]");
    expect(toolbar).toBeInTheDocument();
    expect(toolbar?.querySelector('[role="tablist"]')).toBeInTheDocument();
    expect(
      toolbar?.querySelector("[data-zone-reference-value]"),
    ).toHaveTextContent("189 W");

    // No "(当前应用)" suffix in benchmark trigger text
    expect(toolbar?.textContent).not.toContain("ZoneSettings.editor.current");

    // Reset button is at bottom-left of the footer bar, not in the top toolbar
    const footer = container.querySelector("[data-zone-editor-footer]");
    expect(footer).toBeInTheDocument();
    const resetBtn = screen.getByRole("button", { name: "ZoneSettings.reset" });
    expect(footer).toContainElement(resetBtn);
    expect(toolbar).not.toContainElement(resetBtn);
    expect(
      screen.getByRole("button", { name: "ZoneSettings.editor.addZone" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "ZoneSettings.editor.saveChanges" }),
    ).toBeInTheDocument();
  });
});

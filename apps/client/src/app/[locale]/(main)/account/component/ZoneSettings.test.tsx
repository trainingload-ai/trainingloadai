import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
      cp: undefined,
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
    const referenceValue = toolbar?.querySelector("[data-zone-reference-value]");
    expect(referenceValue).toHaveTextContent("189 W");
    expect(referenceValue).toHaveClass("shrink-0", "ml-auto");

    // Select triggers stay content-fitted on one line instead of stretching w-full
    const comboboxes = screen.getAllByRole("combobox");
    expect(comboboxes[0]).toHaveClass("w-auto", "whitespace-nowrap");
    expect(comboboxes[1]).toHaveClass("w-auto", "whitespace-nowrap");
    expect(comboboxes[1]).not.toHaveClass("w-full");

    // Zone row inputs keep visible input-surface fill on a subtle row hover
    const row = container.querySelector("[data-zone-editor-row]");
    expect(row).toHaveClass("hover:bg-surface/50");
    const rowInputs = row?.querySelectorAll("input") ?? [];
    expect(rowInputs.length).toBe(3);
    for (const input of rowInputs) {
      expect(input).toHaveClass("bg-input-surface");
      expect(input).not.toHaveClass("bg-transparent");
    }

    // No "(当前应用)" suffix or "当前实际应用" warning line
    expect(toolbar?.textContent).not.toContain("ZoneSettings.editor.current");
    expect(toolbar?.textContent).not.toContain(
      "ZoneSettings.editor.currentUsed",
    );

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

  it("shows an X icon instead of inline no-data text on unavailable benchmark options and keeps no currentUsed warning", async () => {
    render(<ZoneSettings />);

    // Open the benchmark Select dropdown (2nd combobox after sport selector)
    const comboboxes = screen.getAllByRole("combobox");
    expect(comboboxes.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(comboboxes[1]);

    // CP has no data -> disabled option renders clean label + X icon + title/aria hint
    const cpOption = await screen.findByRole("option", {
      name: "ZoneSettings.benchmark.cp",
    });
    expect(cpOption).toHaveAttribute("data-disabled");
    expect(cpOption).toHaveAttribute("title", "ZoneSettings.cpNoData");
    expect(cpOption).toHaveAttribute(
      "aria-description",
      "ZoneSettings.cpNoData",
    );
    expect(cpOption.textContent).toBe("ZoneSettings.benchmark.cp");
    expect(
      cpOption.querySelector("[data-zone-benchmark-unavailable]"),
    ).toBeInTheDocument();

    // Selecting custom benchmark does not render any currentUsed warning row
    const customOption = screen.getByRole("option", {
      name: "ZoneSettings.benchmark.custom",
    });
    fireEvent.click(customOption);
    expect(
      screen.queryByText(/ZoneSettings\.editor\.currentUsed/),
    ).not.toBeInTheDocument();
  });
});

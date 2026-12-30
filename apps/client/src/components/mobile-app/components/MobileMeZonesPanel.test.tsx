import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultZoneTemplate } from "@shared/zone-validation";
import { BenchmarkType } from "@/api/settings";
import { MobileZonesPanel } from "./MobileMeZonesPanel";

const mocks = vi.hoisted(() => ({
  zonesData: [] as Array<{
    sportType: string;
    zoneType: string;
    benchmark: BenchmarkType;
    zones: Array<{ name: string; min: number; max: number; color?: string }>;
  }>,
  mutateAsync: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: (ns?: string) => (key: string) =>
    ns ? `${ns}.${key}` : key,
}));

vi.mock("sonner", () => ({
  toast: {
    error: mocks.toastError,
    success: mocks.toastSuccess,
  },
}));

vi.mock("@/hooks/useUserZones", () => ({
  useUserZones: () => ({
    data: mocks.zonesData,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useUpdateUserZone: () => ({
    mutateAsync: mocks.mutateAsync,
    isPending: false,
  }),
}));

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  mocks.zonesData = [];
  mocks.mutateAsync.mockReset();
  mocks.toastError.mockReset();
  mocks.toastSuccess.mockReset();
});

describe("MobileZonesPanel default templates and validation", () => {
  it("loads type-specific default templates for POWER, HEART_RATE, and PACE when no zones are saved", async () => {
    render(<MobileZonesPanel />);

    // Segmented control uses compact iOS height with concentric radii and aria-pressed
    const powerBtn = screen.getByRole("button", { name: "ZoneSettings.power" });
    expect(powerBtn.parentElement).toHaveClass("h-9", "p-1", "rounded-control");
    expect(powerBtn).toHaveClass("h-7", "text-mobile-control", "rounded-xs");
    expect(powerBtn).toHaveAttribute("aria-pressed", "true");

    // Default POWER/FTP uses 0-55%
    await waitFor(() => {
      expect(screen.getByText("0")).toBeInTheDocument();
      expect(screen.getAllByText("55").length).toBeGreaterThan(0);
      // Default rows render before the saved signature is ready for tab changes.
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    });

    // Switch to PACE -> uses PACE default template (65-78%, not 0-55%)
    fireEvent.click(screen.getByRole("button", { name: "ZoneSettings.pace" }));
    const paceTemplate = createDefaultZoneTemplate({
      zoneType: "PACE",
      benchmark: BenchmarkType.CS,
      sportType: "CYCLING",
    });
    await waitFor(() => {
      expect(screen.getByText(String(paceTemplate[0].min))).toBeInTheDocument();
      expect(screen.getAllByText(String(paceTemplate[0].max)).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText("0")).not.toBeInTheDocument();

    // Switch to HEART_RATE -> uses LTHR default template (65-81%)
    fireEvent.click(screen.getByRole("button", { name: "ZoneSettings.heartRate" }));
    const hrTemplate = createDefaultZoneTemplate({
      zoneType: "HEART_RATE",
      benchmark: BenchmarkType.LTHR,
      sportType: "CYCLING",
    });
    await waitFor(() => {
      expect(screen.getByText(String(hrTemplate[0].min))).toBeInTheDocument();
      expect(screen.getAllByText(String(hrTemplate[0].max)).length).toBeGreaterThan(0);
    });
  });

  it("edits a zone in MobileFieldSheet with linked min/max wheels, color presets, keyboard name, and focus return", async () => {
    mocks.zonesData = [
      {
        sportType: "CYCLING",
        zoneType: "POWER",
        benchmark: BenchmarkType.FTP,
        zones: [{ name: "Z1 Recovery", min: 50, max: 52 }],
      },
    ];
    render(<MobileZonesPanel />);

    const rowTrigger = (await screen.findByText("Z1 Recovery")).closest("button")!;
    fireEvent.click(rowTrigger);
    const dialog = within(screen.getByRole("dialog"));

    // Default uses wheels without number spinbuttons
    expect(dialog.queryByRole("spinbutton")).toBeNull();
    expect(dialog.getAllByRole("listbox")).toHaveLength(2);

    // Raising min past max links max upward so min <= max always holds
    fireEvent.click(dialog.getByRole("button", { name: "+1 Min" }));
    fireEvent.click(dialog.getByRole("button", { name: "+1 Min" }));
    fireEvent.click(dialog.getByRole("button", { name: "+1 Min" }));
    expect(dialog.getByText("53 – 53 %")).toBeVisible();

    // Color preset + name edit
    fireEvent.click(dialog.getByRole("button", { name: "Color 3" }));
    expect(dialog.getByRole("button", { name: "Color 3" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(dialog.getByRole("textbox", { name: "Name" }), {
      target: { value: "Z1 Easy" },
    });

    // Save edit closes sheet and restores focus to row trigger
    fireEvent.click(dialog.getByRole("button", { name: "UserProfile.save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("Z1 Easy")).toBeVisible();
    expect(screen.getAllByText("53").length).toBeGreaterThanOrEqual(2);
  });

  it("validates zone bounds via validateZoneSettingInput before saving", async () => {
    mocks.zonesData = [
      {
        sportType: "CYCLING",
        zoneType: "PACE",
        benchmark: BenchmarkType.TP,
        zones: [{ name: "Z1", min: 0, max: 55 }],
      },
    ];
    render(<MobileZonesPanel />);

    // Wait for initial POWER tab signature initialization before switching tabs
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    });

    fireEvent.click(screen.getByRole("button", { name: "ZoneSettings.pace" }));
    await waitFor(() => {
      expect(screen.getByText("TP")).toBeInTheDocument();
      expect(screen.getByText("0")).toBeInTheDocument();
    });

    // Add a row, confirm its sheet, then click the panel Save button while Z1 still violates PACE min >= 30%
    fireEvent.click(screen.getByRole("button", { name: "Add zone" }));
    const sheetDialog = within(screen.getByRole("dialog"));
    fireEvent.click(sheetDialog.getByRole("button", { name: "UserProfile.save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(mocks.mutateAsync).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(
      "ZoneSettings.editor.validation.percentRange",
    );
  });
});

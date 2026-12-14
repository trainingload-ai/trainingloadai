import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

    // Default POWER/FTP uses 0-55%
    await waitFor(() => {
      expect(screen.getByText("0")).toBeInTheDocument();
      expect(screen.getAllByText("55").length).toBeGreaterThan(0);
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

    // Add a row so Save becomes enabled, while Z1 still violates PACE min >= 30%
    fireEvent.click(screen.getByRole("button", { name: "Add zone" }));
    const saveButtons = screen.getAllByRole("button", { name: "Save" });
    fireEvent.click(saveButtons[0]);

    expect(mocks.mutateAsync).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(
      "ZoneSettings.editor.validation.percentRange",
    );
  });
});

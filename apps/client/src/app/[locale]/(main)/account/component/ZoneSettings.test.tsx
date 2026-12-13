import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultZoneTemplate } from "@shared/zone-validation";
import { SportType } from "@/api/activities";
import { BenchmarkType, type UserProfile, type ZoneSetting } from "@/api/settings";
import { ZoneEditor, ZONE_TYPES, type Benchmark } from "./zoneEditor";
import { ZoneSettings } from "./zoneSettings";

const zoneMocks = vi.hoisted(() => ({
  profile: {
    ftp: 189,
    cp: undefined,
    maxHeartRate: 190,
    lthr: 172,
    restingHeartRate: 50,
    tp: 3.000116953875632,
    cs: 3.2,
  } as UserProfile,
  userZone: {
    benchmark: "FTP" as BenchmarkType,
    changeSource: "USER_MANUAL",
    zones: [{ name: "Z1 Recovery", min: 0, max: 55 }],
  } as
    | {
        benchmark: BenchmarkType;
        changeSource?: string;
        zones: ZoneSetting[];
      }
    | undefined,
}));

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
    data: zoneMocks.profile,
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useUserZones", () => ({
  useUserZone: () => ({
    data: zoneMocks.userZone,
    isLoading: false,
  }),
  useUpdateUserZone: () => ({ mutateAsync: vi.fn() }),
  useResetUserZone: () => ({ mutateAsync: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  zoneMocks.profile = {
    ftp: 189,
    cp: undefined,
    maxHeartRate: 190,
    lthr: 172,
    restingHeartRate: 50,
    tp: 3.000116953875632,
    cs: 3.2,
  } as UserProfile;
  zoneMocks.userZone = {
    benchmark: BenchmarkType.FTP,
    changeSource: "USER_MANUAL",
    zones: [{ name: "Z1 Recovery", min: 0, max: 55 }],
  };
});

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
    expect(cpOption).toHaveClass(
      "flex-nowrap",
      "whitespace-nowrap",
      "items-center",
      "pr-8",
    );
    expect(cpOption.textContent).toBe("ZoneSettings.benchmark.cp");

    const unavailableIcon = cpOption.querySelector(
      "[data-zone-benchmark-unavailable]",
    );
    expect(unavailableIcon).toBeInTheDocument();

    // Unavailable X icon must live in the shared right-aligned indicator slot,
    // not inside SelectPrimitive.ItemText (which would drop it onto a second line).
    const cpIndicatorSlot = cpOption.querySelector(
      '[data-slot="select-item-indicator"]',
    );
    expect(cpIndicatorSlot).toBeInTheDocument();
    expect(cpIndicatorSlot).toContainElement(unavailableIcon as HTMLElement);
    expect(cpIndicatorSlot).toHaveClass(
      "absolute",
      "top-1/2",
      "right-2",
      "-translate-y-1/2",
    );
    const cpLabelId = cpOption.getAttribute("aria-labelledby");
    expect(cpLabelId).toBeTruthy();
    const cpItemText = cpLabelId ? document.getElementById(cpLabelId) : null;
    expect(cpItemText).toBeInTheDocument();
    expect(cpItemText).not.toContainElement(unavailableIcon as HTMLElement);

    // Selected FTP option uses the exact same right-aligned indicator slot classes
    const ftpOption = screen.getByRole("option", {
      name: "ZoneSettings.benchmark.ftp",
    });
    const ftpIndicatorSlot = ftpOption.querySelector(
      '[data-slot="select-item-indicator"]',
    );
    expect(ftpIndicatorSlot).toBeInTheDocument();
    expect(ftpIndicatorSlot?.className).toBe(cpIndicatorSlot?.className);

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

function readRenderedZoneRows(container: HTMLElement) {
  return Array.from(container.querySelectorAll("[data-zone-editor-row]")).map(
    (row) => {
      const inputs = Array.from(row.querySelectorAll("input"));
      return {
        name: inputs[0]?.value,
        min: Number(inputs[1]?.value),
        max: Number(inputs[2]?.value),
      };
    },
  );
}

describe("ZoneEditor default templates when no zones are saved", () => {
  it("loads valid PACE (RUN/TP), HEART_RATE (RUN/LTHR), POWER (CYCLING/FTP), and PACE (CUSTOM) defaults without initial validation errors", () => {
    zoneMocks.userZone = undefined;

    const paceBenchmarks: Benchmark[] = [
      {
        label: "CS",
        value: BenchmarkType.CS,
        getValue: (p) => p?.cs || undefined,
        isDisabled: (p) => !p?.cs,
      },
      {
        label: "TP",
        value: BenchmarkType.TP,
        getValue: (p) => p?.tp || undefined,
        isDisabled: (p) => !p?.tp,
      },
      {
        label: "Custom",
        value: BenchmarkType.CUSTOM,
        getValue: () => 1,
      },
    ];

    const hrBenchmarks: Benchmark[] = [
      {
        label: "LTHR",
        value: BenchmarkType.LTHR,
        getValue: (p) => p?.lthr || undefined,
        isDisabled: (p) => !p?.lthr,
      },
      {
        label: "Max HR",
        value: BenchmarkType.MHR,
        getValue: (p) => p?.maxHeartRate || 200,
      },
      {
        label: "Custom",
        value: BenchmarkType.CUSTOM,
        getValue: () => 1,
      },
    ];

    const powerBenchmarks: Benchmark[] = [
      {
        label: "FTP",
        value: BenchmarkType.FTP,
        getValue: (p) => p?.ftp || undefined,
        isDisabled: (p) => !p?.ftp,
      },
      {
        label: "Custom",
        value: BenchmarkType.CUSTOM,
        getValue: () => 1,
      },
    ];

    // 1. PACE (RUN/TP): CS unavailable -> resolves to TP
    zoneMocks.profile = {
      tp: 3.288915,
      cs: undefined,
      maxHeartRate: 190,
      lthr: 168,
      restingHeartRate: 56,
    } as UserProfile;
    const paceTp = render(
      <ZoneEditor
        zoneType={ZONE_TYPES.PACE}
        defaultSport={SportType.RUN}
        benchmarks={paceBenchmarks}
      />,
    );
    expect(readRenderedZoneRows(paceTp.container)).toEqual(
      createDefaultZoneTemplate({
        zoneType: ZONE_TYPES.PACE,
        benchmark: BenchmarkType.TP,
        sportType: SportType.RUN,
      }),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "ZoneSettings.editor.saveChanges" }),
    ).not.toBeDisabled();
    paceTp.unmount();

    // 2. HEART_RATE (RUN/LTHR)
    const hrLthr = render(
      <ZoneEditor
        zoneType={ZONE_TYPES.HEART_RATE}
        defaultSport={SportType.RUN}
        benchmarks={hrBenchmarks}
      />,
    );
    expect(readRenderedZoneRows(hrLthr.container)).toEqual(
      createDefaultZoneTemplate({
        zoneType: ZONE_TYPES.HEART_RATE,
        benchmark: BenchmarkType.LTHR,
        sportType: SportType.RUN,
      }),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "ZoneSettings.editor.saveChanges" }),
    ).not.toBeDisabled();
    hrLthr.unmount();

    // 3. POWER (CYCLING/FTP)
    zoneMocks.profile = { ftp: 240 } as UserProfile;
    const powerFtp = render(
      <ZoneEditor
        zoneType={ZONE_TYPES.POWER}
        defaultSport={SportType.CYCLING}
        benchmarks={powerBenchmarks}
      />,
    );
    expect(readRenderedZoneRows(powerFtp.container)).toEqual(
      createDefaultZoneTemplate({
        zoneType: ZONE_TYPES.POWER,
        benchmark: BenchmarkType.FTP,
        sportType: SportType.CYCLING,
      }),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "ZoneSettings.editor.saveChanges" }),
    ).not.toBeDisabled();
    powerFtp.unmount();

    // 4. PACE (RUN/CUSTOM): no CS/TP -> falls back to CUSTOM absolute pace bounds
    zoneMocks.profile = {} as UserProfile;
    const paceCustom = render(
      <ZoneEditor
        zoneType={ZONE_TYPES.PACE}
        defaultSport={SportType.RUN}
        benchmarks={paceBenchmarks}
      />,
    );
    expect(readRenderedZoneRows(paceCustom.container)).toEqual(
      createDefaultZoneTemplate({
        zoneType: ZONE_TYPES.PACE,
        benchmark: BenchmarkType.CUSTOM,
        sportType: SportType.RUN,
      }),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "ZoneSettings.editor.saveChanges" }),
    ).not.toBeDisabled();
    paceCustom.unmount();
  });
});

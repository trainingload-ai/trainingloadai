import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import { toast } from "sonner";
import { queryKeys } from "@/lib/query-keys";
import { useStore } from "@/lib/store";
import { MobileProfilePanel } from "./MobileMeProfilePanel";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: { basis?: string }) =>
    values?.basis ? `${key} ${values.basis}` : key,
}));
const request = vi.mocked(apiFetch);
const writes = () =>
  request.mock.calls.flatMap(([url, init]) =>
    init?.method === "PUT" ? [[url, JSON.parse(String(init.body))]] : [],
  );

function showProfile() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <MobileProfilePanel />
    </QueryClientProvider>,
  );
  return { client, ...view };
}

async function edit(label: string, value: string) {
  fireEvent.click(await screen.findByText(label));
  const dialog = within(screen.getByRole("dialog"));
  const input = dialog.queryByLabelText(label, { selector: "input" });
  if (input) {
    fireEvent.change(input, { target: { value } });
    if (label === "fields.timezone.label") fireEvent.click(dialog.getByText(value, { exact: false }));
  }
  fireEvent.click(dialog.getByRole("button", { name: "save" }));
}

describe("mobile profile writes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStore.setState({
      systemUnit: "metric",
      swimPoolLength: null,
      swimPoolLengthUnit: null,
    });
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    request.mockImplementation(async (url, init) => {
      if (init?.method === "PUT") return true;
      if (url === "/users/settings") return { UNIT_SYSTEM: "metric" };
      return { timezone: "Asia/Shanghai", maxHeartRate: 180 };
    });
  });

  it("uses compact iOS segmented height with concentric radii and identifies the active sport", async () => {
    showProfile();
    const initial = await screen.findByRole("button", { name: "tabs.default" });
    expect(initial.parentElement).toHaveClass("h-9", "p-1", "rounded-control");
    expect(initial).toHaveClass("h-7", "text-mobile-control", "rounded-xs");
    expect(initial).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByText("tabs.swim"));
    expect(await screen.findByText("tabs.swim")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("tabs.default")).toHaveAttribute("aria-pressed", "false");
  });

  it("matches Mobile MetricValueSheet layout with hero, estimate apply, history subpage, focus return and discard", async () => {
    request.mockImplementation(async (url) => {
      if (url.startsWith("/users/estimate-fitness-metric")) return 184;
      if (url.startsWith("/users/fitness-metrics")) return [{ recordedAt: "2025-12-09", value: 177 }];
      return { timezone: "UTC", maxHeartRate: 180 };
    });
    showProfile();
    const trigger = (await screen.findByText("fields.maxHeartRate.label")).closest("button")!;
    fireEvent.click(trigger);
    const dialogEl = screen.getByRole("dialog");
    const dialog = within(dialogEl);

    // Estimate card renders with apply button; applying updates footer input
    expect(await dialog.findByText("184 bpm")).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "fitnessMetricDialog.actions.apply" }));
    expect(dialog.getByLabelText("fields.maxHeartRate.label", { selector: "input" })).toHaveValue(184);

    // Footer contains full-width primary Save and secondary History button
    const footer = dialogEl.querySelector("footer");
    expect(footer).not.toBeNull();
    expect(within(footer!).getByRole("button", { name: "save" })).toBeVisible();
    const historyBtn = within(footer!).getByRole("button", { name: "History" });
    expect(historyBtn).toBeVisible();

    // Opening History switches the sheet in-place to history rows and back arrow
    fireEvent.click(historyBtn);
    expect(await dialog.findByText("177 bpm")).toBeVisible();
    expect(dialog.getByText("2025-12-09")).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "Back" }));

    // Closing via top-right close button restores focus and discards unsaved draft
    fireEvent.click(dialog.getByRole("button", { name: "common.cancel" }));
    await waitFor(() => expect(trigger).toHaveFocus());
    fireEvent.click(trigger);
    expect(
      within(screen.getByRole("dialog")).getByLabelText("fields.maxHeartRate.label", { selector: "input" }),
    ).toHaveValue(180);
    expect(writes()).toHaveLength(0);
  });

  it("does not silently apply defaults for unset heart rate and edits height/weight via Mobile ruler", async () => {
    request.mockImplementation(async (url, init) => {
      if (init?.method === "PUT") return true;
      if (url.startsWith("/users/estimate-fitness-metric")) return null;
      if (url.startsWith("/users/fitness-metrics")) return [];
      if (url.startsWith("/users/body-metrics")) return [];
      return { timezone: "UTC", weight: 65.2, height: 175 };
    });
    showProfile();

    // Unset resting HR keeps Save disabled until user types a valid value
    fireEvent.click(await screen.findByText("fields.restingHeartRate.label"));
    let dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("button", { name: "save" })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText("fields.restingHeartRate.label", { selector: "input" }), {
      target: { value: "52" },
    });
    expect(dialog.getByRole("button", { name: "save" })).toBeEnabled();
    fireEvent.click(dialog.getByRole("button", { name: "common.cancel" }));

    // Weight uses horizontal ruler slider with 0.1 kg step and max 300 kg
    fireEvent.click(await screen.findByText("fields.weight.label"));
    dialog = within(screen.getByRole("dialog"));
    const weightSlider = dialog.getByRole("slider", { name: "fields.weight.label" });
    expect(weightSlider).toHaveAttribute("aria-orientation", "horizontal");
    expect(weightSlider).toHaveAttribute("aria-valuemax", "300");
    fireEvent.keyDown(weightSlider, { key: "End" });
    expect(weightSlider).toHaveAttribute("aria-valuenow", "300");
    fireEvent.click(dialog.getByRole("button", { name: "save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(writes()).toEqual([
      [
        "/users/body-metrics?type=WEIGHT",
        {
          metrics: [{ effectiveDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), value: "300" }],
          preserveOtherDates: true,
        },
      ],
    ]);
  });

  it("updates only today's running HR and refreshes profile, estimates, history and zones", async () => {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(
      new Date(),
    );
    const running = new Map([
      ["2020-01-01", "170"],
      [today, "180"],
    ]);
    const cycling = new Map([[today, "165"]]);
    request.mockImplementation(async (url, init) => {
      const params = new URL(url, "https://example.test").searchParams;
      const sport = params.get("sportType") ?? params.get("sport");
      const history = sport === "CYCLING" ? cycling : running;
      if (init?.method !== "PUT") {
        if (url.startsWith("/users/estimate-fitness-metric")) return 188;
        if (url.startsWith("/users/fitness-metrics")) return [{ recordedAt: today, value: Number(history.get(today)) }];
        return { timezone: "Asia/Shanghai", maxHeartRate: Number(history.get(today)) };
      }
      const { metrics, preserveOtherDates } = JSON.parse(String(init.body));
      if (!preserveOtherDates) history.clear();
      for (const row of metrics) history.set(row.effectiveDate, row.value);
      return true;
    });
    const { client } = showProfile();
    const staleKeys = [
      queryKeys.user.fitnessMetricPairs("RUN"),
      queryKeys.user.fitnessMetricDialog("MAX_HR", "RUN"),
      queryKeys.user.fitnessMetricEffectiveHistory("MAX_HR", "RUN"),
      queryKeys.heartRate.zonePreviews("RUN"),
      ["metric-history-maxHr", "RUN"],
    ];
    staleKeys.forEach((key) => client.setQueryData(key, []));
    const updatedBefore = new Map(staleKeys.map((key) => [key, client.getQueryState(key)?.dataUpdatedAt ?? 0]));
    fireEvent.click(await screen.findByText("tabs.run"));
    await edit("fields.maxHeartRate.label", "195");
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(await screen.findByText("195 bpm")).toBeVisible();
    expect(running.get("2020-01-01")).toBe("170");
    fireEvent.click(screen.getByText("tabs.cycling"));
    expect(await screen.findByText("165 bpm")).toBeVisible();
    expect(writes()).toEqual([
      [
        "/users/fitness-metrics?type=MAX_HR&sportType=RUN",
        {
          metrics: [{ effectiveDate: today, value: "195" }],
          preserveOtherDates: true,
        },
      ],
    ]);
    staleKeys.forEach((key) => {
      const state = client.getQueryState(key);
      const refreshed = Boolean(state?.isInvalidated) || (state?.dataUpdatedAt ?? 0) > (updatedBefore.get(key) ?? 0);
      expect(refreshed).toBe(true);
    });
  });

  it("writes weight, height, and birthDate through the body history endpoint", async () => {
    showProfile();

    // Weight via horizontal ruler slider
    fireEvent.click(await screen.findByText("fields.weight.label"));
    let dialog = within(screen.getByRole("dialog"));
    const weightSlider = dialog.getByRole("slider", { name: "fields.weight.label" });
    fireEvent.keyDown(weightSlider, { key: "ArrowRight", shiftKey: true });
    fireEvent.click(dialog.getByRole("button", { name: "save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));

    // Height via vertical ruler slider
    fireEvent.click(screen.getByText("fields.height.label"));
    dialog = within(screen.getByRole("dialog"));
    const heightSlider = dialog.getByRole("slider", { name: "fields.height.label" });
    expect(heightSlider).toHaveAttribute("aria-orientation", "vertical");
    fireEvent.keyDown(heightSlider, { key: "ArrowUp" });
    fireEvent.click(dialog.getByRole("button", { name: "save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));

    // BirthDate via wheel columns
    fireEvent.click(screen.getByText("fields.birthDate.label"));
    dialog = within(screen.getByRole("dialog"));
    fireEvent.click(within(dialog.getByRole("listbox", { name: "year" })).getByRole("option", { name: "1995" }));
    fireEvent.click(within(dialog.getByRole("listbox", { name: "month" })).getByRole("option", { name: "02" }));
    fireEvent.click(within(dialog.getByRole("listbox", { name: "day" })).getByRole("option", { name: "23" }));
    fireEvent.click(dialog.getByRole("button", { name: "save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(3));

    expect(writes()).toEqual([
      [
        "/users/body-metrics?type=WEIGHT",
        {
          metrics: [{ effectiveDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), value: "71" }],
          preserveOtherDates: true,
        },
      ],
      [
        "/users/body-metrics?type=HEIGHT",
        {
          metrics: [{ effectiveDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), value: "176" }],
          preserveOtherDates: true,
        },
      ],
      [
        "/users/body-metrics?type=BIRTHDAY",
        {
          metrics: [{ effectiveDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), value: "1995-02-23" }],
          preserveOtherDates: true,
        },
      ],
    ]);
  });

  it("keeps the edited gender on an unconfirmed write and allows retry", async () => {
    showProfile();
    fireEvent.click(await screen.findByText("fields.gender.label"));
    fireEvent.click(screen.getByText("fields.gender.options.female"));
    request.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByText("save"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("save"));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(writes()).toHaveLength(2);
    expect(writes()[1]).toEqual([
      "/users/body-metrics?type=GENDER",
      {
        metrics: [{ effectiveDate: expect.any(String), value: "female" }],
        preserveOtherDates: true,
      },
    ]);
  });

  it.each([
    ["run", "CS /km", "CS", "300", "3.333", "04:10 /km"],
    ["swim", "TP /100m", "TP", "80", "1.25", "01:40 /100m"],
  ])(
    "edits %s pace in seconds and writes speed once",
    async (sport, label, type, value, speed, display) => {
      request.mockImplementation(async (url, init) => {
        if (init?.method === "PUT") return true;
        if (url === "/users/settings") return { UNIT_SYSTEM: "metric" };
        return { timezone: "UTC", cs: 4, tp: 1 };
      });
      showProfile();
      fireEvent.click(await screen.findByText("tabs." + sport));
      expect(await screen.findByText(display)).toBeVisible();
      await edit(label, value);
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      expect(writes()).toEqual([
        [
          `/users/fitness-metrics?type=${type}&sportType=${sport.toUpperCase()}`,
          {
            metrics: [{ effectiveDate: expect.any(String), value: speed }],
            preserveOtherDates: true,
          },
        ],
      ]);
    },
  );

  it.each([
    ["default", "fields.restingHeartRate.label", "RESTING_HR", "52"],
    ["run", "fields.lactateThresholdHeartRate.label", "LTHR", "163"],
    ["cycling", "FTP", "FTP", "230"],
    ["cycling", "CP", "CP", "235"],
    ["run", "W′", "W_PRIME", "15400"],
    ["cycling", "Pmax", "P_MAX", "840"],
  ])("scopes %s %s to its metric type and date", async (sport, label, type, value) => {
    showProfile();
    fireEvent.click(await screen.findByText("tabs." + sport));
    await edit(label, value);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const target = sport === "default" ? "UNKNOWN" : sport.toUpperCase();
    expect(writes()).toEqual([
      [
        `/users/fitness-metrics?type=${type}&sportType=${target}`,
        {
          metrics: [{ effectiveDate: expect.any(String), value }],
          preserveOtherDates: true,
        },
      ],
    ]);
  });

  it("keeps timezone on the profile endpoint", async () => {
    showProfile();
    await screen.findByText("fields.timezone.label");
    request.mockResolvedValueOnce({ timezone: "Europe/London" });
    await edit("fields.timezone.label", "Europe/London");
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(writes()).toEqual([["/users/profile", { timezone: "Europe/London" }]]);
  });

  it("previews live heart-rate zones per draft model, shows estimated basis/saved override, and retries errors", async () => {
    let previewCalls = 0;
    request.mockImplementation(async (url, init) => {
      if (init?.method === "PUT") return { heartRateZoneModel: "FRIEL" };
      if (url === "/users/zones/preview?sportType=UNKNOWN&zoneType=HEART_RATE") {
        previewCalls += 1;
        if (previewCalls === 1) throw new Error("preview unavailable");
        return {
          hasSavedSetting: true,
          models: {
            MHR: {
              benchmark: "MHR",
              benchmarkSource: "ESTIMATED_MAX_HR",
              zones: [
                { order: 1, name: "Z1 Recovery", min: 90, max: 112 },
                { order: 2, name: "Z2 Aerobic", min: 113, max: 132 },
                { order: 3, name: "Z3 Tempo", min: 133, max: 152 },
                { order: 4, name: "Z4 Threshold", min: 153, max: 170 },
                { order: 5, name: "Z5 Anaerobic", min: 171, max: 190 },
              ],
            },
            FRIEL: {
              benchmark: "LTHR",
              benchmarkSource: "PROFILE",
              zones: [
                { order: 1, name: "Z1 Recovery", min: 95, max: 130 },
                { order: 5, name: "Z5a SuperThreshold", min: 166, max: 172 },
                { order: 6, name: "Z5b AerobicCapacity", min: 173, max: 180 },
                { order: 7, name: "Z5c AnaerobicCapacity", min: 181, max: 195 },
              ],
            },
          },
        };
      }
      return { timezone: "UTC", heartRateZoneModel: "MHR" };
    });

    showProfile();
    fireEvent.click(await screen.findByText("fields.heartRateZoneModel.label"));
    const dialog = within(screen.getByRole("dialog"));

    // Error state + retry without submitting the sheet
    expect(await dialog.findByText("zonePreview.error")).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "zonePreview.retry" }));
    expect(writes()).toHaveLength(0);

    // MHR preview with estimated basis and saved override notice
    expect(await dialog.findByText("90–112")).toBeVisible();
    expect(dialog.getByText("171–190")).toBeVisible();
    expect(dialog.getByText(/zonePreview\.estimated fields\.maxHeartRate\.label/)).toBeVisible();
    expect(dialog.getByText("zonePreview.savedOverride")).toBeVisible();

    // Switching draft immediately updates preview before saving
    fireEvent.click(dialog.getByText("fields.heartRateZoneModel.options.friel"));
    expect(dialog.getByText("181–195")).toBeVisible();
    expect(dialog.getByText(/zonePreview\.basis fields\.lactateThresholdHeartRate\.label/)).toBeVisible();
    expect(writes()).toHaveLength(0);

    fireEvent.click(dialog.getByRole("button", { name: "save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(writes()).toEqual([["/users/profile", { heartRateZoneModel: "FRIEL" }]]);
  });

  it("numbers selected load sources 1..4, renumbers on toggle, and supports button & keyboard reordering", async () => {
    request.mockImplementation(async (_url, init) =>
      init?.method === "PUT"
        ? { loadSources: ["PACE", "HEART_RATE", "POWER"] }
        : { timezone: "UTC", loadSources: ["HEART_RATE", "POWER"] },
    );
    showProfile();
    fireEvent.click(await screen.findByText("fields.loadSources.label"));
    const dialog = within(screen.getByRole("dialog"));

    const hrBtn = dialog.getByRole("button", { name: /^fields\.loadSources\.options\.HEART_RATE/ });
    const powerBtn = dialog.getByRole("button", { name: /^fields\.loadSources\.options\.POWER/ });
    const paceBtn = dialog.getByRole("button", { name: /^fields\.loadSources\.options\.PACE/ });
    const rpeBtn = dialog.getByRole("button", { name: /^fields\.loadSources\.options\.SESSIONRPE/ });

    expect(hrBtn).toHaveAttribute("aria-pressed", "true");
    expect(hrBtn).toHaveTextContent("1");
    expect(powerBtn).toHaveTextContent("2");
    expect(paceBtn).toHaveAttribute("aria-pressed", "false");
    expect(paceBtn).not.toHaveTextContent(/[1-4]/);
    expect(rpeBtn).not.toHaveTextContent(/[1-4]/);

    // Append PACE to end -> becomes #3
    fireEvent.click(paceBtn);
    expect(paceBtn).toHaveAttribute("aria-pressed", "true");
    expect(paceBtn).toHaveTextContent("3");

    // Move PACE up twice using button & Alt+ArrowUp keyboard shortcut
    fireEvent.click(dialog.getByRole("button", { name: "moveUp fields.loadSources.options.PACE" }));
    expect(paceBtn).toHaveTextContent("2");
    expect(powerBtn).toHaveTextContent("3");
    fireEvent.keyDown(paceBtn, { key: "ArrowUp", altKey: true });
    expect(paceBtn).toHaveTextContent("1");
    expect(hrBtn).toHaveTextContent("2");
    expect(dialog.getByRole("button", { name: "moveUp fields.loadSources.options.PACE" })).toHaveAttribute("aria-disabled", "true");

    // Toggle HEART_RATE off -> remaining renumber continuously 1, 2; then re-add at end -> 3
    fireEvent.click(hrBtn);
    expect(paceBtn).toHaveTextContent("1");
    expect(powerBtn).toHaveTextContent("2");
    fireEvent.click(hrBtn);
    expect(hrBtn).toHaveTextContent("3");

    fireEvent.click(dialog.getByRole("button", { name: "save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(writes()).toEqual([["/users/profile", { loadSources: ["PACE", "POWER", "HEART_RATE"] }]]);
  });

  it("shows swim pool length only on SWIM tab, supports presets/units/custom bounds, and persists via /users/settings/swim-pool", async () => {
    let savedSettings: Record<string, string> = { UNIT_SYSTEM: "metric" };
    request.mockImplementation(async (url, init) => {
      if (url === "/users/settings") return savedSettings;
      if (url === "/users/settings/swim-pool" && init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        savedSettings = {
          UNIT_SYSTEM: "metric",
          SWIM_POOL_LENGTH: String(body.length),
          SWIM_POOL_LENGTH_UNIT: body.unit,
        };
        return {
          SWIM_POOL_LENGTH: String(body.length),
          SWIM_POOL_LENGTH_UNIT: body.unit,
        };
      }
      return { timezone: "UTC" };
    });

    const first = showProfile();
    await screen.findByText("tabs.default");
    expect(screen.queryByText("fields.swimPoolLength.label")).toBeNull();

    fireEvent.click(screen.getByText("tabs.swim"));
    const poolTrigger = (await screen.findByText("fields.swimPoolLength.label")).closest("button")!;
    expect(poolTrigger).toHaveTextContent("25m · fields.swimPoolLength.defaultTag");

    // Open sheet: select 50m preset, validate out-of-range custom input, then save 33.3 yd
    fireEvent.click(poolTrigger);
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "50m" }));
    expect(dialog.getByRole("button", { name: "50m" })).toHaveAttribute("aria-pressed", "true");
    const customInput = dialog.getByLabelText("fields.swimPoolLength.customLabel", { selector: "input" });
    expect(customInput).toHaveValue(50);

    fireEvent.change(customInput, { target: { value: "9" } });
    expect(dialog.getByText("fields.swimPoolLength.invalid")).toBeVisible();
    expect(dialog.getByRole("button", { name: "save" })).toBeDisabled();

    fireEvent.change(customInput, { target: { value: "1001" } });
    expect(dialog.getByRole("button", { name: "save" })).toBeDisabled();

    fireEvent.click(dialog.getByRole("button", { name: "25yd" }));
    expect(dialog.getByRole("button", { name: "yd" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(customInput, { target: { value: "33.3" } });
    expect(dialog.getByRole("button", { name: "save" })).toBeEnabled();

    // Fail first save attempt -> keep sheet open, retry succeeds
    request.mockRejectedValueOnce(new Error("network down"));
    fireEvent.click(dialog.getByRole("button", { name: "save" }));
    expect(await dialog.findByText("network down")).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("fields.swimPoolLength.saved"));

    expect(writes()).toEqual([
      ["/users/settings/swim-pool", { length: 33.3, unit: "YARD" }],
      ["/users/settings/swim-pool", { length: 33.3, unit: "YARD" }],
    ]);
    expect(poolTrigger).toHaveTextContent("33.3yd");
    expect(poolTrigger).not.toHaveTextContent("defaultTag");

    // Simulate reload: fresh store + fresh QueryClient reads persisted /users/settings
    first.unmount();
    useStore.setState({ swimPoolLength: null, swimPoolLengthUnit: null, systemUnit: "metric" });
    showProfile();
    fireEvent.click(await screen.findByText("tabs.swim"));
    await waitFor(() =>
      expect(screen.getByText("fields.swimPoolLength.label").closest("button")).toHaveTextContent("33.3yd"),
    );
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import { toast } from "sonner";
import { queryKeys } from "@/lib/query-keys";
import { MobileProfilePanel } from "./MobileMeProfilePanel";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));
vi.mock("./MobileSheet", () => ({
  MobileSheet: ({ open, children }: React.PropsWithChildren<{ open: boolean }>) =>
    open ? children : null,
}));

const request = vi.mocked(apiFetch);
const writes = () =>
  request.mock.calls.flatMap(([url, init]) =>
    init?.method === "PUT" ? [[url, JSON.parse(String(init.body))]] : [],
  );

function showProfile() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MobileProfilePanel />
    </QueryClientProvider>,
  );
  return client;
}

async function edit(label: string, value: string) {
  fireEvent.click(await screen.findByText(label));
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.click(screen.getByText("Save"));
}

describe("mobile profile writes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    request.mockImplementation(async (_url, init) =>
      init?.method === "PUT" ? true : { timezone: "Asia/Shanghai", maxHeartRate: 180 },
    );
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
        return { timezone: "Asia/Shanghai", maxHeartRate: Number(history.get(today)) };
      }
      const { metrics, preserveOtherDates } = JSON.parse(String(init.body));
      if (!preserveOtherDates) history.clear();
      for (const row of metrics) history.set(row.effectiveDate, row.value);
      return true;
    });
    const client = showProfile();
    const staleKeys = [
      queryKeys.user.fitnessMetricPairs("RUN"),
      queryKeys.user.fitnessMetricDialog("MAX_HR", "RUN"),
      queryKeys.user.fitnessMetricEffectiveHistory("MAX_HR", "RUN"),
      queryKeys.heartRate.zonePreviews("RUN"),
      ["metric-history-maxHr", "RUN"],
    ];
    staleKeys.forEach((key) => client.setQueryData(key, []));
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
    staleKeys.forEach((key) => expect(client.getQueryState(key)?.isInvalidated).toBe(true));
  });

  it.each([
    ["fields.weight.label", "WEIGHT", "65.5"],
    ["fields.height.label", "HEIGHT", "178"],
    ["fields.birthDate.label", "BIRTHDAY", "1995-02-23"],
  ])("writes %s through the body history endpoint", async (label, type, value) => {
    showProfile();
    await edit(label, value);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(writes()).toEqual([
      [
        `/users/body-metrics?type=${type}`,
        {
          metrics: [{ effectiveDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), value }],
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
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Save"));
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
    ["run", "CS /km", "CS", "300", "3.333", "250 s"],
    ["swim", "TP /100m", "TP", "80", "1.25", "100 s"],
  ])(
    "edits %s pace in seconds and writes speed once",
    async (sport, label, type, value, speed, display) => {
      request.mockImplementation(async (_url, init) =>
        init?.method === "PUT" ? true : { timezone: "UTC", cs: 4, tp: 1 },
      );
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
});

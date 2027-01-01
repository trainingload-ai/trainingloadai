import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CalendarWorkoutExternalSyncIcons,
  resolveExternalSyncErrorReasonKey,
  resolveExternalSyncVisualTone,
} from "./CalendarWorkoutExternalSyncIcons";
import type {
  PlanWorkoutExternalSyncStatusResponse,
  PlanWorkoutExternalSyncTriggerResponse,
} from "@/api/plan-workout-external-sync";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toastSuccess: vi.fn(),
  toastInfo: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mocks.toastSuccess(...args),
    info: (...args: unknown[]) => mocks.toastInfo(...args),
    error: (...args: unknown[]) => mocks.toastError(...args),
  },
}));

vi.mock("@/lib/api", () => ({
  apiFetch: (...args: unknown[]) => mocks.apiFetch(...args),
}));

vi.mock("@/components/third-party/provider-favicon", () => ({
  isThirdPartyProviderBrand: (provider: string) =>
    ["garmin", "wahoo", "intervals_icu", "suunto", "coros"].includes(provider),
  thirdPartyProviderName: (provider: string) =>
    ({
      garmin: "Garmin",
      wahoo: "Wahoo",
      intervals_icu: "Intervals.icu",
      suunto: "Suunto",
      coros: "COROS",
    })[provider] ?? provider,
  ProviderFavicon: ({
    provider,
    className,
  }: {
    provider: string;
    className?: string;
  }) => <span data-testid={`favicon-${provider}`} className={className} />,
}));

vi.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  Tooltip: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="tooltip-root">{children}</div>
  ),
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  TooltipContent: ({ children }: { children: React.ReactNode }) => (
    <div role="tooltip">{children}</div>
  ),
}));

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

describe("CalendarWorkoutExternalSyncIcons", () => {
  beforeEach(() => {
    mocks.apiFetch.mockReset();
    mocks.toastSuccess.mockReset();
    mocks.toastInfo.mockReset();
    mocks.toastError.mockReset();
  });

  it("maps statuses to the three visual tones (normal / muted / error)", () => {
    expect(resolveExternalSyncVisualTone("SYNCED")).toBe("normal");
    expect(resolveExternalSyncVisualTone("DEGRADED")).toBe("normal");
    expect(resolveExternalSyncVisualTone("NOT_SYNCED")).toBe("muted");
    expect(resolveExternalSyncVisualTone("PENDING")).toBe("muted");
    expect(resolveExternalSyncVisualTone("OUT_OF_WINDOW")).toBe("muted");
    expect(resolveExternalSyncVisualTone("PAST_DATE")).toBe("muted");
    expect(resolveExternalSyncVisualTone("FAILED")).toBe("error");
    expect(resolveExternalSyncVisualTone("CONFLICT")).toBe("error");
    expect(resolveExternalSyncVisualTone("UNSUPPORTED")).toBe("error");
  });

  it("renders normal, muted, and error states with tooltips and blocks click when out of 7-day window", async () => {
    const response: PlanWorkoutExternalSyncStatusResponse = {
      workoutId: "w-1",
      scheduledDate: "2026-11-15",
      timezone: "Asia/Shanghai",
      localToday: "2026-11-04",
      windowEndExclusive: "2026-11-11",
      windowEligibility: "OUT_OF_WINDOW",
      providers: [
        {
          provider: "garmin",
          status: "SYNCED",
          canSync: false,
          deliveryQuality: "LOSSLESS",
          lastSyncedAt: "2026-11-04T01:00:00.000Z",
          errorCode: null,
          errorMessage: null,
        },
        {
          provider: "wahoo",
          status: "OUT_OF_WINDOW",
          canSync: false,
          deliveryQuality: null,
          lastSyncedAt: null,
          errorCode: null,
          errorMessage: null,
        },
        {
          provider: "intervals_icu",
          status: "FAILED",
          canSync: false,
          deliveryQuality: null,
          lastSyncedAt: null,
          errorCode: "HTTP_500",
          errorMessage: "Upstream timeout",
        },
      ],
    };
    mocks.apiFetch.mockResolvedValueOnce(response);

    renderWithQuery(<CalendarWorkoutExternalSyncIcons workoutId="w-1" />);

    const group = await screen.findByTestId("workout-external-sync-icons");
    expect(group).toHaveClass("grid-cols-3");
    const garminBtn = group.querySelector(
      'button[data-provider="garmin"]',
    ) as HTMLButtonElement;
    const wahooBtn = group.querySelector(
      'button[data-provider="wahoo"]',
    ) as HTMLButtonElement;
    const intervalsBtn = group.querySelector(
      'button[data-provider="intervals_icu"]',
    ) as HTMLButtonElement;

    expect(garminBtn.dataset.syncTone).toBe("normal");
    expect(wahooBtn.dataset.syncTone).toBe("muted");
    expect(intervalsBtn.dataset.syncTone).toBe("error");
    expect(
      garminBtn.querySelector('[data-sync-badge="synced"]'),
    ).not.toBeNull();
    expect(
      intervalsBtn.querySelector('[data-sync-badge="error"]'),
    ).not.toBeNull();
    expect(wahooBtn.querySelector("[data-sync-badge]")).toBeNull();

    expect(wahooBtn).toBeDisabled();
    fireEvent.click(wahooBtn);
    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);

    const tooltips = screen.getAllByRole("tooltip");
    expect(tooltips.map((el) => el.textContent).join(" | ")).toContain(
      "reasons.outOfWindow",
    );
    expect(tooltips.map((el) => el.textContent).join(" | ")).toContain(
      "Upstream timeout",
    );
  });

  it("triggers single-workout sync on click inside 7-day window, shows loading state, and updates cache", async () => {
    const initial: PlanWorkoutExternalSyncStatusResponse = {
      workoutId: "w-2",
      scheduledDate: "2026-11-06",
      timezone: "Asia/Shanghai",
      localToday: "2026-11-04",
      windowEndExclusive: "2026-11-11",
      windowEligibility: "ELIGIBLE",
      providers: [
        {
          provider: "intervals_icu",
          status: "NOT_SYNCED",
          canSync: true,
          deliveryQuality: null,
          lastSyncedAt: null,
          errorCode: null,
          errorMessage: null,
        },
      ],
    };
    let resolveTrigger!: (value: PlanWorkoutExternalSyncTriggerResponse) => void;
    mocks.apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return new Promise<PlanWorkoutExternalSyncTriggerResponse>((resolve) => {
          resolveTrigger = resolve;
        });
      }
      return Promise.resolve(initial);
    });

    renderWithQuery(<CalendarWorkoutExternalSyncIcons workoutId="w-2" />);

    const button = (await screen.findByRole("button", {
      name: /Intervals\.icu/,
    })) as HTMLButtonElement;
    expect(button).not.toBeDisabled();
    expect(button.dataset.syncTone).toBe("muted");

    fireEvent.click(button);

    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith(
        "/plan-workouts/w-2/external-sync/intervals_icu",
        { method: "POST" },
      );
      expect(button.dataset.syncStatus).toBe("PENDING");
      expect(button).toBeDisabled();
    });

    resolveTrigger({
      ...initial,
      provider: "intervals_icu",
      item: {
        provider: "intervals_icu",
        status: "SYNCED",
        canSync: true,
        deliveryQuality: "LOSSLESS",
        lastSyncedAt: "2026-11-04T02:00:00.000Z",
        errorCode: null,
        errorMessage: null,
      },
      providers: [
        {
          provider: "intervals_icu",
          status: "SYNCED",
          canSync: true,
          deliveryQuality: "LOSSLESS",
          lastSyncedAt: "2026-11-04T02:00:00.000Z",
          errorCode: null,
          errorMessage: null,
        },
      ],
    });

    await waitFor(() => {
      expect(button.dataset.syncStatus).toBe("SYNCED");
      expect(button.dataset.syncTone).toBe("normal");
      expect(mocks.toastSuccess).toHaveBeenCalledTimes(1);
    });
  });

  it("maps internal error codes like TARGET_RANGE_INVALID to human-readable copy and allows retry inside 7-day window", async () => {
    const response: PlanWorkoutExternalSyncStatusResponse = {
      workoutId: "w-cfg",
      scheduledDate: "2026-11-06",
      timezone: "Asia/Shanghai",
      localToday: "2026-11-04",
      windowEndExclusive: "2026-11-11",
      windowEligibility: "ELIGIBLE",
      providers: [
        {
          provider: "garmin",
          status: "UNSUPPORTED",
          canSync: true,
          deliveryQuality: null,
          lastSyncedAt: null,
          errorCode: "TARGET_RANGE_INVALID",
          errorMessage: "TARGET_RANGE_INVALID",
        },
        {
          provider: "wahoo",
          status: "UNSUPPORTED",
          canSync: false,
          deliveryQuality: null,
          lastSyncedAt: null,
          errorCode: "WAHOO_UNSUPPORTED_SPORT",
          errorMessage: "WAHOO_UNSUPPORTED_SPORT",
        },
      ],
    };

    mocks.apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return Promise.resolve({
          ...response,
          provider: "garmin",
          item: {
            provider: "garmin",
            status: "PENDING",
            canSync: false,
            deliveryQuality: null,
            lastSyncedAt: null,
            errorCode: null,
            errorMessage: null,
          },
          providers: [
            {
              provider: "garmin",
              status: "PENDING",
              canSync: false,
              deliveryQuality: null,
              lastSyncedAt: null,
              errorCode: null,
              errorMessage: null,
            },
            response.providers[1],
          ],
        });
      }
      return Promise.resolve(response);
    });

    renderWithQuery(<CalendarWorkoutExternalSyncIcons workoutId="w-cfg" />);

    const group = await screen.findByTestId("workout-external-sync-icons");
    const garminBtn = group.querySelector(
      'button[data-provider="garmin"]',
    ) as HTMLButtonElement;
    const wahooBtn = group.querySelector(
      'button[data-provider="wahoo"]',
    ) as HTMLButtonElement;

    expect(garminBtn.dataset.syncTone).toBe("error");
    expect(garminBtn).not.toBeDisabled();
    expect(wahooBtn.dataset.syncTone).toBe("error");
    expect(wahooBtn).toBeDisabled();

    const tooltipText = screen
      .getAllByRole("tooltip")
      .map((el) => el.textContent)
      .join(" | ");
    expect(tooltipText).toContain("reasons.targetRangeInvalid");
    expect(tooltipText).toContain("actions.clickResync");
    expect(tooltipText).toContain("reasons.unsupportedSport");
    expect(tooltipText).not.toContain("TARGET_RANGE_INVALID");
    expect(tooltipText).not.toContain("WAHOO_UNSUPPORTED_SPORT");

    fireEvent.click(garminBtn);
    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith(
        "/plan-workouts/w-cfg/external-sync/garmin",
        { method: "POST" },
      );
      expect(mocks.toastInfo).toHaveBeenCalledTimes(1);
    });
  });

  it("does not fetch when enabled is false", () => {
    renderWithQuery(
      <CalendarWorkoutExternalSyncIcons workoutId="w-3" enabled={false} />,
    );
    expect(mocks.apiFetch).not.toHaveBeenCalled();
  });

  it("maps WORKOUT_READ_ONLY_ORIGIN to reasons.readOnlyOrigin in tooltips and error helper", async () => {
    expect(resolveExternalSyncErrorReasonKey("WORKOUT_READ_ONLY_ORIGIN")).toBe(
      "reasons.readOnlyOrigin",
    );

    const response: PlanWorkoutExternalSyncStatusResponse = {
      workoutId: "w-ext-ai",
      scheduledDate: "2026-11-06",
      timezone: "Asia/Shanghai",
      localToday: "2026-11-04",
      windowEndExclusive: "2026-11-11",
      windowEligibility: "ELIGIBLE",
      providers: [
        {
          provider: "garmin",
          status: "NOT_SYNCED",
          canSync: false,
          deliveryQuality: null,
          lastSyncedAt: null,
          errorCode: "WORKOUT_READ_ONLY_ORIGIN",
          errorMessage: null,
        },
      ],
    };
    mocks.apiFetch.mockResolvedValueOnce(response);

    renderWithQuery(<CalendarWorkoutExternalSyncIcons workoutId="w-ext-ai" />);

    const group = await screen.findByTestId("workout-external-sync-icons");
    const garminBtn = group.querySelector(
      'button[data-provider="garmin"]',
    ) as HTMLButtonElement;
    expect(garminBtn).toBeDisabled();

    const tooltipText = screen
      .getAllByRole("tooltip")
      .map((el) => el.textContent)
      .join(" | ");
    expect(tooltipText).toContain("reasons.readOnlyOrigin");
    expect(tooltipText).not.toContain("WORKOUT_READ_ONLY_ORIGIN");
  });
});

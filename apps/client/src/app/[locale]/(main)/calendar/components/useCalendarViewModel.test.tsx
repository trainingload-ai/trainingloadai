import React from "react";
import dayjs from "dayjs";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCalendarViewModel } from "./useCalendarViewModel";
import { CALENDAR_ACTIVE_PLAN_META_PATH } from "./calendar-query-keys";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn().mockResolvedValue({ plan: null }),
  getScheduledWorkouts: vi.fn().mockResolvedValue({ inPlan: [], independent: [] }),
  getCompetitionEvents: vi.fn().mockResolvedValue([]),
  usePMCData: vi.fn(),
  useMonthlyActivities: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "zh",
}));
vi.mock("@/lib/store", () => ({
  useStore: () => ({ weekStartDay: "MONDAY" }),
}));
vi.mock("@/lib/api", () => ({
  apiFetch: mocks.apiFetch,
}));
vi.mock("@/api/plans", () => ({
  getScheduledWorkouts: mocks.getScheduledWorkouts,
}));
vi.mock("@/api/competition-events", () => ({
  getCompetitionEvents: mocks.getCompetitionEvents,
}));
vi.mock("@/api/usePMC", () => ({
  usePMCData: mocks.usePMCData.mockReturnValue({ data: [] }),
}));
vi.mock("@/hooks/useActivities", () => ({
  useMonthlyActivities: mocks.useMonthlyActivities.mockReturnValue({
    data: { activities: [] },
  }),
}));

describe("useCalendarViewModel request gating, deduplication, and lightweight plan meta", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("respects explicit enabled gating, fetches lightweight active-plan metadata without full workouts payload, and merges competition-events", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const month = dayjs("2026-12-01");
    const range = { start: dayjs("2026-11-25"), end: dayjs("2027-01-11") };

    const { rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useCalendarViewModel(month, range, month, true, month, enabled),
      { initialProps: { enabled: false }, wrapper },
    );

    expect(mocks.apiFetch).not.toHaveBeenCalled();
    expect(mocks.getScheduledWorkouts).not.toHaveBeenCalled();
    expect(mocks.getCompetitionEvents).not.toHaveBeenCalled();
    expect(mocks.usePMCData).toHaveBeenLastCalledWith(
      expect.objectContaining({ startDate: "2026-11-25", endDate: "2027-01-11" }),
      { enabled: false },
    );
    expect(mocks.useMonthlyActivities).toHaveBeenLastCalledWith(
      "2026-11-25",
      "2027-01-11",
      expect.objectContaining({ enabled: false }),
    );

    rerender({ enabled: true });

    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
      expect(mocks.getScheduledWorkouts).toHaveBeenCalledTimes(1);
      expect(mocks.getCompetitionEvents).toHaveBeenCalledTimes(1);
    });
    expect(mocks.apiFetch).toHaveBeenCalledWith(
      CALENDAR_ACTIVE_PLAN_META_PATH,
      { method: "GET" },
    );
    expect(mocks.getScheduledWorkouts).toHaveBeenCalledWith(
      "2026-11-25",
      "2027-01-11",
    );
    expect(mocks.getCompetitionEvents).toHaveBeenCalledWith(
      "2026-11-25",
      "2027-01-11",
      undefined,
      { includeCancelled: true },
    );
    queryClient.clear();
  });
});

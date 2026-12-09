import React from "react";
import dayjs from "dayjs";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCalendarViewModel } from "./useCalendarViewModel";

const mocks = vi.hoisted(() => ({
  getScheduledWorkouts: vi.fn().mockResolvedValue({ inPlan: [], independent: [] }),
  getCompetitionEvents: vi.fn().mockResolvedValue([]),
  useActivePlan: vi.fn((enabled?: boolean) => ({
    workoutsByDate: {},
    range: null,
    active: null,
    enabled,
  })),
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
vi.mock("@/api/plans", () => ({
  getScheduledWorkouts: mocks.getScheduledWorkouts,
}));
vi.mock("@/api/competition-events", () => ({
  getCompetitionEvents: mocks.getCompetitionEvents,
}));
vi.mock("@/api/usePlans", () => ({
  useActivePlan: mocks.useActivePlan,
}));
vi.mock("@/api/usePMC", () => ({
  usePMCData: mocks.usePMCData.mockReturnValue({ data: [] }),
}));
vi.mock("@/hooks/useActivities", () => ({
  useMonthlyActivities: mocks.useMonthlyActivities.mockReturnValue({
    data: { activities: [] },
  }),
}));

describe("useCalendarViewModel request gating and deduplication", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("defers all calendar queries while viewport is unresolved and merges competition-events into one request", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const month = dayjs("2026-12-01");
    const range = { start: dayjs("2026-11-01"), end: dayjs("2027-01-31") };

    const { rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useCalendarViewModel(month, range, month, true, month, enabled),
      { initialProps: { enabled: false }, wrapper },
    );

    expect(mocks.getScheduledWorkouts).not.toHaveBeenCalled();
    expect(mocks.getCompetitionEvents).not.toHaveBeenCalled();
    expect(mocks.useActivePlan).toHaveBeenCalledWith(false);
    expect(mocks.usePMCData).toHaveBeenLastCalledWith(
      expect.objectContaining({ startDate: "2026-11-01", endDate: "2027-01-31" }),
      { enabled: false },
    );
    expect(mocks.useMonthlyActivities).toHaveBeenLastCalledWith(
      "2026-11-01",
      "2027-01-31",
      expect.objectContaining({ enabled: false }),
    );

    rerender({ enabled: true });

    await waitFor(() => {
      expect(mocks.getScheduledWorkouts).toHaveBeenCalledTimes(1);
      expect(mocks.getCompetitionEvents).toHaveBeenCalledTimes(1);
    });
    expect(mocks.getCompetitionEvents).toHaveBeenCalledWith(
      "2026-11-01",
      "2027-01-31",
      undefined,
      { includeCancelled: true },
    );
    queryClient.clear();
  });
});

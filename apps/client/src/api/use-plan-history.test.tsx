import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlanWorkout, TrainingPlanDetail } from "./plans";
import { usePlanHistory } from "./use-plan-history";

const schedule = vi.hoisted(() => vi.fn());
vi.mock("./plans", () => ({ getScheduledWorkouts: schedule }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("persistent plan history", () => {
  it("loads older calendar pages without mixing plans or replacing a fresh active workout", async () => {
    const active = { id: "current", planId: "primary", status: "DONE", revision: 2 } as PlanWorkout;
    const october = { id: "october", planId: "primary", scheduledDate: "2026-10-19" } as PlanWorkout;
    const september = { id: "september", planId: "primary", scheduledDate: "2026-09-21" } as PlanWorkout;
    schedule.mockImplementation(async (from: string) => ({
      inPlan: from === "2026-10-12" ? [october, { ...active, status: "PLANNED", revision: 1 }, { id: "other", planId: "other-plan" }] : [september],
      independent: [{ id: "independent", planId: null }],
    }));
    const plan = { id: "primary", planningMode: "ROLLING", startDate: "2026-01-05", workouts: [active] } as TrainingPlanDetail;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => usePlanHistory(plan, "2026-12-08"), { wrapper });
    await waitFor(() => expect(result.current.plan?.workouts).toHaveLength(2));
    expect(schedule).toHaveBeenCalledWith("2026-10-12", "2026-12-07");
    expect(result.current.plan?.workouts.find((workout) => workout.id === "current")).toEqual(active);
    expect(result.current.hasEarlier).toBe(true);
    act(() => result.current.loadEarlier());
    await waitFor(() => expect(result.current.plan?.workouts).toHaveLength(3));
    expect(schedule).toHaveBeenCalledWith("2026-09-14", "2026-10-11");
    expect(result.current.plan?.workouts.map((workout) => workout.id).sort()).toEqual(["current", "october", "september"]);
    client.clear();
  });
});

import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteIndependentWorkout,
  updatePlan,
  type PlanWorkout,
} from "@/api/plans";
import { useWorkoutDetailCommands } from "./use-workout-detail-commands";
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/api/plans", () => ({
  deleteIndependentWorkout: vi.fn(),
  updatePlan: vi.fn(),
}));
vi.mock("@/hooks/usePlanWorkoutActions", () => ({
  usePlanWorkoutActions: () => ({ pendingWorkoutId: null }),
}));
vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const course = {
  id: "course",
  status: "PLANNED",
  scheduledDate: "2026-12-08",
  calendarTodayYmd: "2026-12-08",
  links: [],
  capabilities: { delete: true },
} as unknown as PlanWorkout;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    {children}
  </QueryClientProvider>
);
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);
describe("shared calendar deletion permission", () => {
  it.each([null, "primary-plan"])(
    "blocks historical deletion for plan %s even when a stale capability allowed it",
    async (planId) => {
      const { result } = renderHook(
        () =>
          useWorkoutDetailCommands({
            ...course,
            planId,
            scheduledDate: "2026-12-07",
          }),
        { wrapper },
      );
      expect(result.current.capabilities.delete).toBe(false);
      await act(async () => {
        expect(await result.current.onDelete()).toBe(false);
      });
      expect(deleteIndependentWorkout).not.toHaveBeenCalled();
      expect(updatePlan).not.toHaveBeenCalled();
    },
  );
  it("permits today's unlinked independent workout through the shared command", async () => {
    const { result } = renderHook(() => useWorkoutDetailCommands(course), {
      wrapper,
    });
    expect(result.current.capabilities.delete).toBe(true);
    await act(async () => {
      await result.current.onDelete();
    });
    expect(deleteIndependentWorkout).toHaveBeenCalledWith("course");
  });
});

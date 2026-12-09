import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarCreateWorkoutSheet } from "./calendar-create-workout-sheet";
import { createPlanWorkout, getActivePlan } from "@/api/plans";
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/api/plans", () => ({
  createPlanWorkout: vi.fn(),
  getActivePlan: vi.fn(),
}));
vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: vi.fn(),
}));
vi.mock("@/components/plan/WorkoutEditorSheet", () => ({
  WorkoutEditorSheet: ({ headerExtra, onSave }: any) => (
    <div>
      {headerExtra}
      <button onClick={() => onSave({ sportType: "RUN", text: "work 15m" })}>
        Save course
      </button>
    </div>
  ),
}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getActivePlan).mockResolvedValue({
    plan: { id: "primary" },
  } as any);
});
describe("manual courses belong to the single current plan", () => {
  it.each(["primary", undefined])(
    "creates in the current plan without a scope selector: %s",
    async (activePlanId) => {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <CalendarCreateWorkoutSheet
            open
            onOpenChange={vi.fn()}
            scheduledDate="2026-12-09"
            activePlanId={activePlanId}
          />
        </QueryClientProvider>,
      );
      expect(screen.queryByText("scopeIndependent")).toBeNull();
      expect(screen.queryByText("scopeInPlan")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Save course" }));
      await waitFor(() =>
        expect(createPlanWorkout).toHaveBeenCalledWith(
          "primary",
          expect.objectContaining({
            scheduledDate: "2026-12-09",
            text: "work 15m",
          }),
        ),
      );
    },
  );
});

import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchIndependentWorkoutDraft } from "@/api/plans";
import { CoachIndependentWorkoutDraftPanel } from "./coach-independent-workout-draft";
vi.mock("@/api/plans", () => ({ fetchIndependentWorkoutDraft: vi.fn() }));
vi.mock("../calendar/components/CalendarWorkoutPreviewDetails", () => ({
  CalendarWorkoutPreviewDetails: ({ workout }: any) => (
    <section>
      <h2>{workout.name}</h2>
      <p>Shared course inspector</p>
    </section>
  ),
}));
vi.mock("@/components/coach-panel/PendingWorkoutCard", () => ({
  PendingWorkoutCard: () => null,
}));
beforeEach(() => vi.clearAllMocks());
describe("historical course draft compatibility", () => {
  it("reads its canonical snapshot through the common inspector without exposing an independent creation form", async () => {
    vi.mocked(fetchIndependentWorkoutDraft).mockResolvedValue({
      calendarWorkout: { name: "Recovery course" },
    } as any);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CoachIndependentWorkoutDraftPanel
          id="legacy-draft"
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: "Recovery course" });
    expect(screen.getByText("Shared course inspector")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /创建|Create|编辑/ }),
    ).toBeNull();
    expect(fetchIndependentWorkoutDraft).toHaveBeenCalledWith("legacy-draft");
  });
});

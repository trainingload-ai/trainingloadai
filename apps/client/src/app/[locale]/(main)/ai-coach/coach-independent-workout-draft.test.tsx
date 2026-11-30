import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchIndependentWorkoutDraft,
  type IndependentWorkoutDraft,
} from "@/api/plans";
import type { WorkoutEditorPayload } from "@/components/plan/WorkoutEditorSheet";
import zh from "../../../../../../../packages/messages/client-core/zh.json";
import { previewWorkouts } from "./preview/preview-fixtures";
import { CoachIndependentWorkoutDraftPanel } from "./coach-independent-workout-draft";

vi.mock("@/api/plans", () => ({ fetchIndependentWorkoutDraft: vi.fn() }));
vi.mock("@/components/workout/WorkoutRenderer", () => ({
  WorkoutRenderer: () => <div>Workout chart</div>,
}));
vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: vi.fn(),
}));
vi.mock("@/components/plan/WorkoutEditorSheet", () => ({
  WorkoutEditorSheet: ({
    onSave,
  }: {
    onSave: (payload: WorkoutEditorPayload) => Promise<void>;
  }) => (
    <button
      onClick={() =>
        void onSave({
          name: "Edited workout",
          notes: "Updated notes",
          sportType: "RUN",
          sportDefinitionCode: "ROAD_RUNNING",
          definition: {
            kind: "ENDURANCE",
            version: 1,
            source: "STRUCTURE",
            structure: previewWorkouts[0].structure!,
          },
        } as WorkoutEditorPayload)
      }
    >
      Save draft
    </button>
  ),
}));
let current: IndependentWorkoutDraft;
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  current = {
    id: "draft",
    state: "READY",
    revision: 1,
    workoutId: null,
    workout: {
      scheduledDate: "2026-12-02",
      name: "Easy run",
      notes: "Easy effort",
      sportType: "RUN",
      text: "work 30m",
      definition: {
        kind: "ENDURANCE",
        version: 1,
        source: "STRUCTURE",
        structure: previewWorkouts[0].structure!,
      },
    },
  };
  vi.mocked(fetchIndependentWorkoutDraft).mockImplementation(
    async (_, input) => {
      if (input)
        current = {
          ...current,
          revision: current.revision + 1,
          workout: input.workout ?? current.workout,
          state:
            input.action === "CONFIRM"
              ? "APPLIED"
              : input.action === "DISCARD"
                ? "DISCARDED"
                : "READY",
        };
      return current;
    },
  );
});
function mount() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <NextIntlClientProvider
        locale="zh"
        messages={zh}
        timeZone="Asia/Shanghai"
      >
        <CoachIndependentWorkoutDraftPanel id="draft" onClose={vi.fn()} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
describe("independent draft details", () => {
  it("shares the dialog's description and rules layout, then saves before creating with the latest revision", async () => {
    mount();
    await screen.findByRole("heading", { name: "Easy run" });
    expect(screen.getByLabelText("备注")).toHaveValue("Easy effort");
    expect(screen.getByLabelText("规则")).toHaveValue("work 30m");
    fireEvent.click(screen.getByRole("button", { name: "编辑训练" }));
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByRole("heading", { name: "Edited workout" });
    expect(screen.getByRole("button", { name: "创建" })).toBeVisible();
    expect(
      vi
        .mocked(fetchIndependentWorkoutDraft)
        .mock.calls.filter(([, input]) => input),
    ).toEqual([
      [
        "draft",
        expect.objectContaining({ action: "SAVE", expectedRevision: 1 }),
      ],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "创建" }));
    await waitFor(() =>
      expect(fetchIndependentWorkoutDraft).toHaveBeenCalledWith("draft", {
        action: "CONFIRM",
        expectedRevision: 2,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "创建" })).toBeNull(),
    );
  });
  it("discards without creating a scheduled workout", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "放弃调整" }));
    await waitFor(() =>
      expect(fetchIndependentWorkoutDraft).toHaveBeenCalledWith("draft", {
        action: "DISCARD",
        expectedRevision: 1,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "创建" })).toBeNull(),
    );
  });
});

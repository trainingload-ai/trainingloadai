import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../packages/messages/client-core/en.json";
import { getScheduledWorkouts, type PlanWorkout } from "@/api/plans";
import { LogStrengthActivityDialog } from "@/components/activities/LogStrengthActivityDialog";
import { MobileSheet } from "@/components/mobile-app/components/MobileSheet";
import { ViewWorkoutDialog } from "./view-workout-dialog";

const { logActivity, invalidatePlans } = vi.hoisted(() => ({
  logActivity: vi.fn(),
  invalidatePlans: vi.fn(),
}));

const workout: PlanWorkout = {
  id: "strength-course",
  planId: "plan",
  dayOffset: 0,
  weekIndex: 0,
  dayIndex: 0,
  sessionIndex: 0,
  text: "Squat course",
  dslVersion: 1,
  name: "Squat course",
  sportType: "STRENGTH",
  structureKind: "STRENGTH",
  status: "PLANNED",
  scheduledDate: "2026-12-05",
  notes: null,
  links: [],
  summary: {
    kind: "STRENGTH",
    durationSeconds: 1800,
    durationSource: "EXPLICIT",
    plannedSessionRpe: null,
    exerciseCount: 1,
    warmupSetCount: 0,
    workingSetCount: 1,
    totalRepsMin: 5,
    totalRepsMax: 5,
    timedSetSeconds: 0,
    volumeLoadKg: null,
    volumeLoadLb: null,
    loadConfidence: "LOW",
    hardSession: null,
    lowerBodyLoad: "UNKNOWN",
    upperBodyLoad: "UNKNOWN",
  },
  structure: {
    kind: "STRENGTH",
    version: 1,
    durationSeconds: 1800,
    exercises: [
      {
        exerciseCode: "barbell_back_squat",
        name: "Back squat",
        setGroups: [
          {
            id: "planned-set",
            setType: "WORK",
            setCount: 1,
            prescription: {
              kind: "REPS",
              repsMin: 5,
              repsMax: 5,
              amrap: false,
            },
            load: { kind: "OPEN" },
          },
        ],
      },
    ],
  },
};

vi.mock("@/api/usePlans", () => ({
  usePlanWorkoutDetail: () => ({ data: workout, isLoading: false }),
}));
vi.mock("@/api/plans", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/plans")>()),
  getScheduledWorkouts: vi.fn(async () => ({ inPlan: [], independent: [] })),
}));
vi.mock("./use-workout-detail-commands", () => ({
  useWorkoutDetailCommands: () => ({ capabilities: {}, pending: false }),
}));
vi.mock("./workout-detail-actions", () => ({
  WorkoutDetailActions: () => null,
}));
vi.mock("./plan-workout-activity-link-control", () => ({
  PlanWorkoutActivityLinkControl: () => null,
}));
vi.mock("@deployment/managed-ui", () => ({
  ManagedWorkoutExternalActions: () => null,
}));
vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: invalidatePlans,
}));
vi.mock("@/api/activity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/activity")>()),
  logStrengthActivity: logActivity,
}));
vi.mock("@/hooks/use-strength-exercise-library", () => ({
  useStrengthExerciseLibrary: () => ({
    ownerId: "owner",
    data: { version: 1, presets: [], usage: {}, appliedOperationIds: [] },
  }),
}));
vi.mock("@/hooks/use-mobile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/use-mobile")>()),
  useIsMobile: () => true,
  useMobileViewport: () => true,
  usePcViewport: () => false,
  useMobileOnlyOpen: (open: boolean) => open,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getScheduledWorkouts).mockResolvedValue({
    inPlan: [],
    independent: [],
  });
  logActivity.mockResolvedValue({ activityId: 1, activityHashId: "logged" });
});
afterEach(cleanup);

function renderFlow(embedded: boolean, onOpenChange = vi.fn()) {
  const detail = (
    <ViewWorkoutDialog
      open
      mobile
      mobileEmbedded={embedded}
      onOpenChange={onOpenChange}
      planId="plan"
      workoutId="strength-course"
    />
  );
  render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <QueryClientProvider client={new QueryClient()}>
        {embedded ? (
          <MobileSheet
            open
            fullScreen
            title="Course details"
            onOpenChange={onOpenChange}
          >
            {detail}
          </MobileSheet>
        ) : (
          detail
        )}
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return onOpenChange;
}

describe("mobile strength logging from course details", () => {
  it("replaces the embedded course header and returns to the same sheet", async () => {
    renderFlow(true);
    fireEvent.click(screen.getByRole("button", { name: "Log Strength" }));
    expect(
      await screen.findByRole("heading", { name: "Log Strength" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Course details" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "Log Strength" })).toBeVisible();
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Log Strength" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      await screen.findByRole("heading", { name: "Course details" }),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Log Strength" }),
      ).toHaveFocus(),
    );
  });

  it("closes the whole embedded sheet from the log close control", async () => {
    const onOpenChange = renderFlow(true);
    fireEvent.click(screen.getByRole("button", { name: "Log Strength" }));
    await screen.findByRole("heading", { name: "Log Strength" });
    expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("restores the training title editor when the course is unlinked", async () => {
    renderFlow(true);
    fireEvent.click(screen.getByRole("button", { name: "Log Strength" }));
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Unlink" }));
    expect(await screen.findByLabelText("Title")).toHaveValue("Squat course");
    expect(
      screen.queryByRole("group", { name: "Linked course" }),
    ).not.toBeInTheDocument();
  });

  it("returns to course details after saving and invalidates the plan", async () => {
    renderFlow(true);
    fireEvent.click(screen.getByRole("button", { name: "Log Strength" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    await waitFor(() => expect(logActivity).toHaveBeenCalledOnce());
    expect(logActivity.mock.calls[0][0]).toMatchObject({
      planId: "plan",
      workoutId: "strength-course",
    });
    expect(
      await screen.findByRole("heading", { name: "Course details" }),
    ).toBeVisible();
    expect(invalidatePlans).toHaveBeenCalled();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("keeps one header and returns correctly in a standalone course drawer", async () => {
    renderFlow(false);
    fireEvent.click(screen.getByRole("button", { name: "Log Strength" }));
    expect(
      await screen.findByRole("heading", { name: "Log Strength" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Squat course", level: 2 }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      await screen.findByRole("heading", { name: "Squat course" }),
    ).toBeVisible();
  });

  it("focuses the heading after selecting a course in a standalone log dialog", async () => {
    vi.mocked(getScheduledWorkouts).mockImplementation(async (start) => ({
      inPlan: [
        { ...workout, scheduledDate: start },
        {
          ...workout,
          id: "second-course",
          name: "Second course",
          scheduledDate: start,
        },
      ],
      independent: [],
    }));
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryClientProvider client={new QueryClient()}>
          <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Choose a course" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /Squat course/ }),
    );
    await waitFor(() => {
      expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "Log Strength" }),
      ).toHaveFocus();
    });
  });
});

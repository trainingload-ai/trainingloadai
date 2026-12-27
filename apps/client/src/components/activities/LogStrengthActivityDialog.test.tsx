// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../packages/messages/client-core/en.json";
import { useStore } from "@/lib/store";
import { LogStrengthActivityDialog } from "./LogStrengthActivityDialog";

const {
  logStrengthActivityMock,
  getScheduledWorkoutsMock,
  getPlanWorkoutDetailMock,
  viewportState,
} = vi.hoisted(() => ({
  logStrengthActivityMock: vi.fn(),
  getScheduledWorkoutsMock: vi.fn(),
  getPlanWorkoutDetailMock: vi.fn(),
  viewportState: { isMobile: false, isPc: true },
}));

vi.mock("@/hooks/use-mobile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/use-mobile")>()),
  useIsMobile: () => viewportState.isMobile,
  usePcViewport: () => viewportState.isPc,
}));

vi.mock("@/api/activity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/activity")>();
  return {
    ...actual,
    logStrengthActivity: logStrengthActivityMock,
  };
});

vi.mock("@/api/plans", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/plans")>();
  return {
    ...actual,
    getScheduledWorkouts: getScheduledWorkoutsMock,
    getPlanWorkoutDetail: getPlanWorkoutDetailMock,
  };
});

vi.mock("@/hooks/use-strength-exercise-library", () => ({
  useStrengthExerciseLibrary: () => ({
    ownerId: "owner",
    data: {
      version: 1,
      usage: {},
      appliedOperationIds: [],
      presets: [
        {
          id: "custom_mixed",
          exercise: {
            id: "old-exercise",
            exerciseCode: "custom_mixed",
            name: "Mixed prescription",
            equipmentCode: "barbell",
            notes: "Keep the prescribed setup",
            setGroups: [
              {
                id: "old-warmup",
                setType: "WARMUP",
                setCount: 1,
                prescription: {
                  kind: "REPS",
                  repsMin: 5,
                  repsMax: 5,
                  amrap: false,
                },
                load: { kind: "ABSOLUTE", value: 25, unit: "LB" },
                restSeconds: 45,
              },
              {
                id: "old-work",
                setType: "WORK",
                setCount: 2,
                prescription: {
                  kind: "REPS",
                  repsMin: 6,
                  repsMax: 8,
                  amrap: false,
                },
                load: { kind: "PERCENT_1RM", value: 70 },
                restSeconds: 120,
                effort: { kind: "RIR", value: 2 },
              },
              {
                id: "old-drop",
                setType: "DROP",
                setCount: 1,
                prescription: { kind: "TIME", durationSeconds: 30 },
                load: {
                  kind: "BODYWEIGHT_OFFSET",
                  direction: "ASSISTED",
                  value: 15,
                  unit: "KG",
                },
              },
            ],
          },
        },
        {
          id: "barbell_back_squat",
          exercise: {
            exerciseCode: "barbell_back_squat",
            name: "Barbell Back Squat",
            setGroups: [
              {
                setType: "WORK",
                setCount: 3,
                prescription: {
                  kind: "REPS",
                  repsMin: 5,
                  repsMax: 5,
                  amrap: false,
                },
                load: { kind: "OPEN" },
                restSeconds: 90,
              },
            ],
          },
        },
        {
          id: "plank",
          exercise: {
            exerciseCode: "plank",
            name: "Forearm Plank",
            setGroups: [
              {
                setType: "WORK",
                setCount: 3,
                prescription: { kind: "TIME", durationSeconds: 60 },
                load: { kind: "BODYWEIGHT" },
                restSeconds: 45,
              },
            ],
          },
        },
      ],
    },
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const course = (id: string, name = id) => ({
  id,
  planId: "plan-1",
  name,
  notes: "Course instructions",
  status: "PLANNED",
  structureKind: "STRENGTH",
  scheduledDate: "2026-12-06",
  links: [],
  summary: { durationSeconds: 1800 },
  structure: {
    kind: "STRENGTH",
    version: 1,
    durationSeconds: 1800,
    exercises: [
      {
        exerciseCode: "barbell_back_squat",
        name: "Course squat",
        setGroups: [
          {
            id: `group-${id}`,
            setType: "WORK",
            setCount: 2,
            prescription: {
              kind: "REPS",
              repsMin: 5,
              repsMax: 5,
              amrap: false,
            },
            load: { kind: "ABSOLUTE", unit: "KG", value: 80 },
          },
        ],
      },
    ],
  },
});

describe("LogStrengthActivityDialog", () => {
  beforeEach(() => {
    viewportState.isMobile = false;
    viewportState.isPc = true;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T12:00:00.000Z"));
    useStore.setState({ systemUnit: "metric" });
    logStrengthActivityMock.mockReset();
    getScheduledWorkoutsMock.mockReset();
    getPlanWorkoutDetailMock.mockReset();
    getScheduledWorkoutsMock.mockResolvedValue({ inPlan: [], independent: [] });
    logStrengthActivityMock.mockResolvedValue({
      activityId: 501,
      activityHashId: "strength-hash-501",
      workoutId: null,
      durationSeconds: 2700,
      finishedAt: "2026-12-03T11:45:00.000Z",
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("picks exercises with auto-presets, toggles warm-up via set number, clones sets, and logs", async () => {
    const onLogged = vi.fn();
    const onOpenChange = vi.fn();

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog
          open
          onOpenChange={onOpenChange}
          onLogged={onLogged}
        />
      </NextIntlClientProvider>,
    );

    // Picker is open by default for free logging; pick Back squat.
    fireEvent.click(
      await screen.findByRole("button", { name: "Barbell Back Squat" }),
    );

    // Single click cycles: Working -> Warm-up -> Failure -> Drop -> Working.
    fireEvent.click(screen.getByRole("button", { name: "Working set 1" }));
    expect(screen.getByRole("button", { name: "Warm-up" })).toHaveTextContent(
      "W",
    );

    // Click set 2 twice: Working -> Warm-up -> Failure.
    fireEvent.click(screen.getByRole("button", { name: "Working set 1" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Warm-up" })[1]);
    expect(screen.getByRole("button", { name: "Failure" })).toHaveTextContent(
      "F",
    );

    // Context menu (same menu as long-press) opens picker directly for Drop set.
    fireEvent.contextMenu(
      screen.getByRole("button", { name: "Working set 1" }),
    );
    fireEvent.click(
      await screen.findByRole("menuitemradio", { name: "Drop set" }),
    );
    expect(screen.getByRole("button", { name: "Drop set" })).toHaveTextContent(
      "D",
    );

    const weightInputs = screen.getAllByLabelText("Weight");
    fireEvent.change(weightInputs[0], { target: { value: "40" } });
    fireEvent.change(weightInputs[2], { target: { value: "100" } });

    fireEvent.click(screen.getByRole("button", { name: "Add set" }));

    const nextWeightInputs = screen.getAllByLabelText("Weight");
    expect(nextWeightInputs).toHaveLength(4);
    expect(nextWeightInputs[3]).toHaveValue(100);

    // Also add Plank and verify it auto-presets to Bodyweight + Seconds (no weight column).
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    fireEvent.click(screen.getByRole("button", { name: "Forearm Plank" }));
    expect(screen.getAllByLabelText("Seconds")).toHaveLength(3);

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(logStrengthActivityMock).toHaveBeenCalledTimes(1);
    });

    const payload = logStrengthActivityMock.mock.calls[0][0];
    expect(payload.durationSeconds).toBe(2700);
    expect(payload.exercises).toHaveLength(2);
    expect(payload.exercises[0]).toMatchObject({
      exerciseCode: "barbell_back_squat",
      name: "Barbell Back Squat",
    });
    expect(payload.exercises[0].sets[0]).toMatchObject({
      setType: "WARMUP",
      load: { kind: "ABSOLUTE", value: 40, unit: "KG" },
    });
    expect(payload.exercises[0].sets[1]).toMatchObject({
      setType: "FAILURE",
    });
    expect(payload.exercises[0].sets[2]).toMatchObject({
      setType: "DROP",
    });
    expect(payload.exercises[0].sets[3]).toMatchObject({
      setIndex: 3,
      setType: "DROP",
      completedReps: 5,
      load: { kind: "ABSOLUTE", value: 100, unit: "KG" },
      source: "MANUAL",
    });
    expect(payload.exercises[1]).toMatchObject({
      exerciseCode: "plank",
      name: "Forearm Plank",
    });
    expect(payload.exercises[1].sets[0]).toMatchObject({
      completedDurationSeconds: 60,
      load: { kind: "BODYWEIGHT" },
    });
    expect(onLogged).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  }, 15_000);

  it("prefills planned strength workout exercises and submits planId + workoutId", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog
          open
          onOpenChange={vi.fn()}
          plannedWorkout={{
            planId: "plan-1",
            workoutId: "workout-9",
            name: "Lower Body Strength",
            scheduledDate: "2026-12-03",
            structure: {
              kind: "STRENGTH",
              version: 1,
              durationSeconds: 3600,
              plannedSessionRpe: 7,
              exercises: [
                {
                  exerciseCode: "barbell_back_squat",
                  name: "Back Squat",
                  setGroups: [
                    {
                      id: "grp-1",
                      setType: "WORK",
                      setCount: 2,
                      prescription: {
                        kind: "REPS",
                        repsMin: 5,
                        repsMax: 5,
                        amrap: false,
                      },
                      load: { kind: "ABSOLUTE", value: 85, unit: "KG" },
                    },
                  ],
                },
              ],
            },
          }}
        />
      </NextIntlClientProvider>,
    );

    expect(screen.getByDisplayValue("Lower Body Strength")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unlink" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Date" }),
    ).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("60")).toBeInTheDocument();
    expect(screen.getByText("Back Squat")).toBeInTheDocument();
    expect(screen.getAllByDisplayValue("85")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(logStrengthActivityMock).toHaveBeenCalledTimes(1);
    });
    const payload = logStrengthActivityMock.mock.calls[0][0];
    expect(payload.planId).toBe("plan-1");
    expect(payload.workoutId).toBe("workout-9");
    expect(payload.durationSeconds).toBe(3600);
    expect(payload.sessionRpe).toBe(7);
    expect(payload.exercises[0].sets).toHaveLength(2);
    expect(payload.exercises[0].sets[0].plannedSetGroupId).toBe("grp-1");
  });

  it("discovers same-day planned strength workout in free mode, loads %1RM hints, and links on save", async () => {
    getScheduledWorkoutsMock.mockResolvedValue({
      inPlan: [
        {
          id: "w-today-1",
          planId: "plan-today",
          name: "Upper Push A",
          status: "PLANNED",
          structureKind: "STRENGTH",
          scheduledDate: "2026-12-06",
          links: [],
          structure: {
            kind: "STRENGTH",
            version: 1,
            durationSeconds: 3000,
            plannedSessionRpe: 8,
            exercises: [
              {
                exerciseCode: "benchPress",
                name: "Bench Press",
                setGroups: [
                  {
                    id: "grp-bp",
                    setType: "WORK",
                    setCount: 2,
                    prescription: {
                      kind: "REPS",
                      repsMin: 6,
                      repsMax: 8,
                      amrap: false,
                    },
                    load: { kind: "PERCENT_1RM", value: 75 },
                  },
                ],
              },
            ],
          },
        },
      ],
      independent: [],
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );

    expect(
      await screen.findByRole("group", { name: "Linked course" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Load & link" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Upper Push A" }),
    ).toBeInTheDocument();

    expect(screen.getByText("Bench Press")).toBeInTheDocument();
    expect(screen.getAllByPlaceholderText("75% 1RM")).toHaveLength(2);
    expect(screen.getAllByPlaceholderText("6-8")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(logStrengthActivityMock).toHaveBeenCalledTimes(1);
    });
    const payload = logStrengthActivityMock.mock.calls[0][0];
    expect(payload.planId).toBe("plan-today");
    expect(payload.workoutId).toBe("w-today-1");
    expect(payload.durationSeconds).toBe(3000);
  });
  it("preserves each set's unit, bodyweight and assistance when logging a mixed exercise", async () => {
    const loads = [
      { kind: "ABSOLUTE", value: 10, unit: "KG" },
      { kind: "ABSOLUTE", value: 20, unit: "LB" },
      { kind: "BODYWEIGHT" },
      {
        kind: "BODYWEIGHT_OFFSET",
        value: 5,
        unit: "KG",
        direction: "ASSISTED",
      },
    ] as const;
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog
          open
          onOpenChange={vi.fn()}
          plannedWorkout={{
            workoutId: "mixed-loads",
            name: "Mixed loads",
            scheduledDate: "2026-12-05",
            structure: {
              kind: "STRENGTH",
              version: 1,
              durationSeconds: 600,
              exercises: [
                {
                  name: "Pull-up",
                  setGroups: loads.map((load, i) => ({
                    id: `group-${i}`,
                    setType: "WORK" as const,
                    setCount: 1,
                    load,
                    prescription:
                      i === 3
                        ? { kind: "TIME" as const, durationSeconds: 30 }
                        : {
                            kind: "REPS" as const,
                            repsMin: 6,
                            repsMax: 6,
                            amrap: false,
                          },
                  })),
                },
              ],
            },
          }}
        />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(logStrengthActivityMock).toHaveBeenCalledTimes(1),
    );
    expect(
      logStrengthActivityMock.mock.calls[0][0].exercises[0].sets.map(
        (set: { load: unknown }) => set.load,
      ),
    ).toEqual(loads);
    const sets = logStrengthActivityMock.mock.calls[0][0].exercises[0].sets;
    expect(sets[0].completedReps).toBe(6);
    expect(sets[0].completedDurationSeconds).toBeUndefined();
    expect(sets[3].completedDurationSeconds).toBe(30);
    expect(sets[3].completedReps).toBeUndefined();
  });
  it("overlays the exercise picker, preserves the form on dismiss, and adds without submitting", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );
    expect(
      await screen.findByRole("heading", { name: "Choose an exercise" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Save" }),
    ).not.toBeInTheDocument();
    const squatButton = screen.getByRole("button", {
      name: "Barbell Back Squat",
    });
    expect(squatButton).toHaveTextContent("Personal preset");
    expect(squatButton).toHaveTextContent("3 sets");
    fireEvent.click(
      await screen.findByRole("button", { name: "Barbell Back Squat" }),
    );
    fireEvent.change(screen.getAllByLabelText("Weight")[0], {
      target: { value: "55" },
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Preserve this session" },
    });
    const titleInput = screen.getByLabelText("Title");
    const weightInput = screen.getAllByLabelText("Weight")[0];
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    expect(titleInput).toBeInTheDocument();
    expect(weightInput).toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "Choose an exercise" }),
    ).toBeVisible();
    fireEvent.click(
      within(
        screen.getByRole("dialog", { name: "Choose an exercise" }),
      ).getByRole("button", { name: "Cancel" }),
    );
    expect(screen.getAllByLabelText("Weight")[0]).toHaveValue(55);
    expect(screen.getByLabelText("Title")).toHaveValue("Preserve this session");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Add exercise" }),
      ).toHaveFocus(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "Studio carry" } });
    fireEvent.keyDown(search, { key: "Enter", isComposing: true });
    expect(
      await screen.findByRole("heading", { name: "Choose an exercise" }),
    ).toBeInTheDocument();
    expect(logStrengthActivityMock).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Create a custom exercise" }),
    );
    expect(logStrengthActivityMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    await waitFor(() =>
      expect(screen.getByRole("group", { name: "Studio carry" })).toHaveFocus(),
    );
    expect(screen.getByLabelText("Title")).toHaveValue("Preserve this session");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(logStrengthActivityMock).toHaveBeenCalledTimes(1),
    );
    const payload = logStrengthActivityMock.mock.calls[0][0];
    expect(payload.activityName).toBe("Preserve this session");
    expect(payload.exercises[0].sets[0].load.value).toBe(55);
    expect(payload.exercises[1]).toMatchObject({
      name: "Studio carry",
      sets: [{ completedReps: 8 }, { completedReps: 8 }, { completedReps: 8 }],
    });
  }, 15_000);
  it("expands personal prescriptions without treating range or percentage goals as actual results", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Mixed prescription" }),
    );
    const group = screen.getByRole("group", { name: "Mixed prescription" });
    const weights = within(group).getAllByLabelText("Weight");
    expect(weights).toHaveLength(4);
    expect(weights[0]).toHaveValue(25);
    expect(weights[1]).toHaveValue(null);
    expect(weights[1]).toHaveAttribute("placeholder", "70% 1RM");
    expect(within(group).getAllByLabelText("Reps")[1]).toHaveAttribute(
      "placeholder",
      "6-8",
    );
    expect(within(group).getByLabelText("Seconds")).toHaveValue(30);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(logStrengthActivityMock).toHaveBeenCalledTimes(1),
    );
    const exercise = logStrengthActivityMock.mock.calls[0][0].exercises[0];
    expect(exercise).toMatchObject({
      exerciseCode: "custom_mixed",
      equipmentCode: "barbell",
      notes: "Keep the prescribed setup",
    });
    expect(exercise.sets).toHaveLength(4);
    expect(exercise.sets[0]).toMatchObject({
      setType: "WARMUP",
      completedReps: 5,
      load: { kind: "ABSOLUTE", value: 25, unit: "LB" },
    });
    expect(exercise.sets[1].load).toEqual({ kind: "OPEN" });
    expect(exercise.sets[1].completedReps).toBeUndefined();
    expect(exercise.sets[1].actualRir).toBeUndefined();
    expect(exercise.sets[3]).toMatchObject({
      setType: "DROP",
      completedDurationSeconds: 30,
      load: {
        kind: "BODYWEIGHT_OFFSET",
        direction: "ASSISTED",
        value: 15,
        unit: "KG",
      },
    });
    expect(
      exercise.sets.every(
        (set: { plannedSetGroupId?: string }) => !set.plannedSetGroupId,
      ),
    ).toBe(true);
  });
  it("opens multiple courses in a dialog and saves the selected course by default", async () => {
    getScheduledWorkoutsMock.mockResolvedValue({
      inPlan: [
        course("morning", "Morning strength"),
        course("evening", "Evening strength"),
      ],
      independent: [],
    });
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );
    const chooseCourse = await screen.findByRole("button", {
      name: "Choose a course",
    });
    expect(screen.queryByText("Evening strength")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("group", { name: "Linked course" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "Choose a course" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(
      screen.queryByRole("dialog", { name: "Choose an exercise" }),
    ).not.toBeInTheDocument();
    fireEvent.click(chooseCourse);
    const chooser = await screen.findByRole("dialog", {
      name: "Choose a course",
    });
    fireEvent.click(
      within(chooser).getByRole("button", { name: "Evening strength" }),
    );
    expect(
      await screen.findByRole("group", { name: "Linked course" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "Choose a course" }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(logStrengthActivityMock).toHaveBeenCalledTimes(1),
    );
    expect(logStrengthActivityMock.mock.calls[0][0]).toMatchObject({
      planId: "plan-1",
      workoutId: "evening",
    });
  });

  it("unlinks without deleting recorded values or reattaching the course", async () => {
    getScheduledWorkoutsMock.mockResolvedValue({
      inPlan: [course("single")],
      independent: [],
    });
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );
    fireEvent.change(
      await screen.findAllByLabelText("Weight").then((items) => items[0]),
      { target: { value: "95" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Unlink" }));
    await waitFor(() =>
      expect(getScheduledWorkoutsMock).toHaveBeenCalledTimes(2),
    );
    expect(
      screen.queryByRole("group", { name: "Linked course" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByLabelText("Weight")[0]).toHaveValue(95);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Choose a course" }),
      ).toHaveFocus(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Choose a course" }));
    const chooser = await screen.findByRole("dialog", {
      name: "Choose a course",
    });
    fireEvent.click(within(chooser).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Choose a course" }),
      ).toHaveFocus(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(logStrengthActivityMock).toHaveBeenCalledTimes(1),
    );
    const payload = logStrengthActivityMock.mock.calls[0][0];
    expect(payload.workoutId).toBeUndefined();
    expect(payload.planId).toBeUndefined();
    expect(payload.exercises[0].sets[0].load.value).toBe(95);
    expect(
      payload.exercises[0].sets.every(
        (set: { plannedSetGroupId?: string }) => !set.plannedSetGroupId,
      ),
    ).toBe(true);
  });

  it("allows an unlinked record without choosing among multiple courses", async () => {
    getScheduledWorkoutsMock.mockResolvedValue({
      inPlan: [course("a"), course("b")],
      independent: [],
    });
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );
    await screen.findByRole("button", { name: "Choose a course" });
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Barbell Back Squat" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(logStrengthActivityMock).toHaveBeenCalledTimes(1),
    );
    expect(logStrengthActivityMock.mock.calls[0][0].workoutId).toBeUndefined();
  });

  it("dismisses only the course chooser with Escape and preserves the parent draft", async () => {
    getScheduledWorkoutsMock.mockResolvedValue({
      inPlan: [course("a"), course("b")],
      independent: [],
    });
    const onOpenChange = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={onOpenChange} />
      </NextIntlClientProvider>,
    );
    const chooseCourse = await screen.findByRole("button", {
      name: "Choose a course",
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Actual session" },
    });
    fireEvent.change(screen.getByLabelText("Duration"), {
      target: { value: "52" },
    });
    fireEvent.click(chooseCourse);
    const chooser = await screen.findByRole("dialog", {
      name: "Choose a course",
    });
    fireEvent.keyDown(chooser, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Choose a course" }),
      ).not.toBeInTheDocument(),
    );
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Title")).toHaveValue("Actual session");
    expect(screen.getByLabelText("Duration")).toHaveValue(52);
    await waitFor(() => expect(chooseCourse).toHaveFocus());
    expect(logStrengthActivityMock).not.toHaveBeenCalled();
  });

  it.each([
    ["Asia/Shanghai", "2026-12-05T16:30:00.000Z", "2026-12-06"],
    ["America/Los_Angeles", "2026-12-06T03:30:00.000Z", "2026-12-05"],
    ["Pacific/Kiritimati", "2026-12-05T11:30:00.000Z", "2026-12-06"],
  ])(
    "uses the local calendar day in %s for automatic course linking",
    async (timezone, now, date) => {
      vi.stubEnv("TZ", timezone);
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(now));
      getScheduledWorkoutsMock.mockResolvedValue({
        inPlan: [
          { ...course("local-day"), scheduledDate: `${date}T00:00:00.000Z` },
        ],
        independent: [],
      });
      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
        </NextIntlClientProvider>,
      );
      expect(
        await screen.findByRole("group", { name: "Linked course" }),
      ).toBeInTheDocument();
      expect(getScheduledWorkoutsMock).toHaveBeenCalledWith(date, date, {
        suppressErrorToast: true,
      });
      expect(
        screen.queryByRole("button", { name: "Choose a course" }),
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() =>
        expect(logStrengthActivityMock).toHaveBeenCalledOnce(),
      );
      expect(logStrengthActivityMock.mock.calls[0][0]).toMatchObject({
        workoutId: "local-day",
        startedAt: now,
        timezone,
      });
    },
  );

  it("preserves edits made while a default course's details are loading", async () => {
    let finish!: (value: unknown) => void;
    getScheduledWorkoutsMock.mockResolvedValue({
      inPlan: [{ ...course("late"), structure: undefined }],
      independent: [],
    });
    getPlanWorkoutDetailMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );
    await waitFor(() =>
      expect(getPlanWorkoutDetailMock).toHaveBeenCalledOnce(),
    );
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "My actual session" },
    });
    fireEvent.change(screen.getByLabelText("Duration"), {
      target: { value: "52" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Barbell Back Squat" }),
    );
    await act(async () => {
      finish(course("late"));
    });
    expect(
      await screen.findByRole("group", { name: "Linked course" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("My actual session");
    expect(screen.getByLabelText("Duration")).toHaveValue(52);
    expect(screen.getAllByLabelText("Weight")).toHaveLength(3);
    expect(screen.queryByText("Course squat")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(logStrengthActivityMock).toHaveBeenCalledTimes(1),
    );
    expect(logStrengthActivityMock.mock.calls[0][0].workoutId).toBe("late");
  });
  it("shows a retry when the initially linked course's details fail to load", async () => {
    getPlanWorkoutDetailMock.mockRejectedValueOnce(new Error("Offline"));
    getPlanWorkoutDetailMock.mockResolvedValueOnce(course("initial"));
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog
          open
          onOpenChange={vi.fn()}
          plannedWorkout={{
            planId: "plan-1",
            workoutId: "initial",
            name: "Initial course",
          }}
        />
      </NextIntlClientProvider>,
    );
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findAllByLabelText("Weight")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("places training title in the surface sidebar and renders single-layer card inputs on desktop", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Barbell Back Squat" }),
    );

    const dialog = screen.getByRole("dialog", { name: "Log Strength" });
    const sidebar = dialog.querySelector('[data-slot="strength-log-sidebar"]');
    const main = dialog.querySelector('[data-slot="strength-log-main"]');
    expect(sidebar).not.toBeNull();
    expect(main).not.toBeNull();
    expect(sidebar).toHaveClass("pc:bg-surface");
    expect(main).toHaveClass("pc:bg-popover");

    const titleInput = within(sidebar as HTMLElement).getByLabelText("Title");
    expect(titleInput).toHaveClass("pc:bg-card!");
    expect(
      within(main as HTMLElement).queryByLabelText("Title"),
    ).not.toBeInTheDocument();

    const durationInput = within(sidebar as HTMLElement).getByLabelText(
      "Duration",
    );
    expect(durationInput).toHaveAttribute("data-slot", "input-group-control");
    expect(durationInput.parentElement).toHaveClass(
      "bg-card",
      "rounded-control",
      "h-9",
    );

    const rpeInput = within(sidebar as HTMLElement).getByLabelText(
      "Effort",
    );
    expect(rpeInput).toHaveAttribute("data-slot", "input-group-control");
    expect(rpeInput.parentElement).toHaveClass(
      "bg-card",
      "rounded-control",
      "h-9",
    );

    const weightInput = within(main as HTMLElement).getAllByLabelText(
      "Weight",
    )[0];
    expect(weightInput).not.toHaveAttribute("data-slot", "input-group-control");
    expect(weightInput).toHaveClass("bg-card!", "rounded-control", "h-9");
    expect(weightInput.parentElement?.tagName).toBe("TD");

    const addExerciseButton = within(main as HTMLElement).getByRole("button", {
      name: "Add exercise",
    });
    expect(addExerciseButton).toHaveClass("pc:rounded-control", "pc:h-8");
  });

  it("renders a compact inline course error in the sidebar without LoadErrorState and supports retry/skip", async () => {
    getScheduledWorkoutsMock.mockRejectedValueOnce(new Error("500"));
    getScheduledWorkoutsMock.mockResolvedValueOnce({ inPlan: [], independent: [] });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );

    const dialog = screen.getByRole("dialog", { name: "Log Strength" });
    const sidebar = dialog.querySelector(
      '[data-slot="strength-log-sidebar"]',
    ) as HTMLElement;
    const courseSection = sidebar.querySelector(
      '[data-slot="strength-log-course-section"]',
    ) as HTMLElement;

    const alert = await within(courseSection).findByRole("alert");
    expect(alert).toHaveTextContent(enMessages.ErrorBoundary.loadFailed);
    // Must not render the tall full LoadErrorState description block in the narrow sidebar.
    expect(
      within(courseSection).queryByText(
        enMessages.ErrorBoundary.loadFailedDescription,
      ),
    ).not.toBeInTheDocument();
    // Sidebar date/time/duration controls remain visible alongside the compact error card.
    expect(within(sidebar).getByLabelText("Date")).toBeInTheDocument();
    expect(within(sidebar).getByLabelText("Time")).toBeInTheDocument();
    expect(within(sidebar).getByLabelText("Duration")).toBeInTheDocument();

    fireEvent.click(
      within(courseSection).getByRole("button", {
        name: enMessages.ErrorBoundary.retry,
      }),
    );
    await waitFor(() =>
      expect(within(courseSection).queryByRole("alert")).not.toBeInTheDocument(),
    );
    expect(
      within(courseSection).getByText(enMessages.LogStrengthActivityDialog.noCourses),
    ).toBeInTheDocument();
  });

  it("renders exercise thumbnail icons before names and initializes OPEN weight units from systemUnit", async () => {
    useStore.setState({ systemUnit: "imperial" });
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Barbell Back Squat" }),
    );

    const squatGroup = screen.getByRole("group", { name: "Barbell Back Squat" });
    const badge = squatGroup.querySelector('[data-slot="muscle-anatomy-badge"]');
    expect(badge).not.toBeNull();
    expect(within(squatGroup).getByText("Weight (lb)")).toBeInTheDocument();

    const weightInput = within(squatGroup).getAllByLabelText("Weight")[0];
    fireEvent.change(weightInput, { target: { value: "225" } });

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(logStrengthActivityMock).toHaveBeenCalledTimes(1));

    const payload = logStrengthActivityMock.mock.calls[0][0];
    expect(payload.exercises[0].sets[0].load).toEqual({
      kind: "ABSOLUTE",
      value: 225,
      unit: "LB",
    });
  });

  it("opens the two-column exercise preview dialog from the exercise header without losing unsaved form state", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Barbell Back Squat" }),
    );

    const squatGroup = screen.getByRole("group", { name: "Barbell Back Squat" });
    const weightInput = within(squatGroup).getAllByLabelText("Weight")[0];
    fireEvent.change(weightInput, { target: { value: "135" } });

    const previewTrigger = squatGroup.querySelector(
      '[data-slot="strength-log-exercise-preview-trigger"]',
    ) as HTMLButtonElement;
    expect(previewTrigger).not.toBeNull();
    // Ensure zero invalid nested buttons inside the trigger.
    expect(previewTrigger.querySelector("button")).toBeNull();

    fireEvent.click(previewTrigger);

    const previewDialog = await screen.findByRole("dialog", {
      name: "Barbell Back Squat",
    });
    expect(
      previewDialog.querySelector('[data-slot="exercise-preview-demo-column"]'),
    ).not.toBeNull();
    expect(
      previewDialog.querySelector(
        '[data-slot="exercise-preview-muscles-column"]',
      ),
    ).not.toBeNull();
    expect(within(previewDialog).getByText("Front")).toBeInTheDocument();
    expect(within(previewDialog).getByText("Back")).toBeInTheDocument();

    // Closing the preview dialog via Escape preserves unsaved sets & weights.
    fireEvent.keyDown(previewDialog, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Barbell Back Squat" }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.getByRole("dialog", { name: "Log Strength" }),
    ).toBeInTheDocument();
    expect(within(squatGroup).getAllByLabelText("Weight")[0]).toHaveValue(135);
  });

  it("uses an anchored Select/Popover dropdown for Time on desktop instead of the mobile wheel modal", async () => {
    useStore.setState({ timeFormat: "24h" });
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <LogStrengthActivityDialog
          open
          onOpenChange={vi.fn()}
          plannedWorkout={{
            planId: "plan-1",
            workoutId: "workout-time-desktop",
            name: "Upper Push",
            scheduledDate: "2026-12-06",
            structure: {
              kind: "STRENGTH",
              version: 1,
              durationSeconds: 2700,
              exercises: [
                {
                  exerciseCode: "barbell_back_squat",
                  name: "Barbell Back Squat",
                  setGroups: [
                    {
                      id: "grp-1",
                      setType: "WORK",
                      setCount: 1,
                      prescription: {
                        kind: "REPS",
                        repsMin: 5,
                        repsMax: 5,
                        amrap: false,
                      },
                      load: { kind: "ABSOLUTE", value: 100, unit: "KG" },
                    },
                  ],
                },
              ],
            },
          }}
        />
      </NextIntlClientProvider>,
    );

    const timeTrigger = screen.getByRole("button", { name: "Time" });
    expect(timeTrigger).toHaveAttribute(
      "data-slot",
      "strength-log-time-select-trigger",
    );
    fireEvent.click(timeTrigger);

    const popover = document.querySelector(
      '[data-slot="strength-log-time-select-popover"]',
    ) as HTMLElement;
    expect(popover).not.toBeNull();
    // Desktop must NOT render the mobile wheel modal Done button.
    expect(
      within(popover).queryByRole("button", { name: "Done" }),
    ).not.toBeInTheDocument();

    const [hourList, minuteList] = within(popover).getAllByRole("listbox");
    fireEvent.click(within(hourList).getByRole("option", { name: "07" }));
    fireEvent.click(within(minuteList).getByRole("option", { name: "30" }));
    expect(timeTrigger).toHaveTextContent("07:30");

    // Pressing Escape dismisses only the time popover and keeps the log dialog open.
    fireEvent.keyDown(popover, { key: "Escape" });
    await waitFor(() =>
      expect(
        document.querySelector('[data-slot="strength-log-time-select-popover"]'),
      ).toBeNull(),
    );
    expect(
      screen.getByRole("dialog", { name: "Log Strength" }),
    ).toBeInTheDocument();
  });

  it("keeps the mobile scroll-wheel sheet for Time on mobile viewports (< md)", async () => {
    viewportState.isMobile = true;
    viewportState.isPc = false;
    useStore.setState({ timeFormat: "24h" });
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const scrollToSpy = vi
      .spyOn(HTMLElement.prototype, "scrollTo")
      .mockImplementation(() => {});
    try {
      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <LogStrengthActivityDialog
            open
            onOpenChange={vi.fn()}
            plannedWorkout={{
              planId: "plan-1",
              workoutId: "workout-time-mobile",
              name: "Upper Push",
              scheduledDate: "2026-12-06",
              structure: {
                kind: "STRENGTH",
                version: 1,
                durationSeconds: 2700,
                exercises: [
                  {
                    exerciseCode: "barbell_back_squat",
                    name: "Barbell Back Squat",
                    setGroups: [
                      {
                        id: "grp-1",
                        setType: "WORK",
                        setCount: 1,
                        prescription: {
                          kind: "REPS",
                          repsMin: 5,
                          repsMax: 5,
                          amrap: false,
                        },
                        load: { kind: "ABSOLUTE", value: 100, unit: "KG" },
                      },
                    ],
                  },
                ],
              },
            }}
          />
        </NextIntlClientProvider>,
      );

      const timeTrigger = screen.getByRole("button", { name: "Time" });
      expect(timeTrigger).not.toHaveAttribute(
        "data-slot",
        "strength-log-time-select-trigger",
      );
      fireEvent.click(timeTrigger);

      expect(
        document.querySelector('[data-slot="strength-log-time-select-popover"]'),
      ).toBeNull();
      expect(
        await screen.findByRole("button", { name: "Done" }),
      ).toBeInTheDocument();
    } finally {
      scrollToSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

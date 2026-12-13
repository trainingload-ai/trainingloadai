import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStore } from "@/lib/store";
import { WorkoutEditorSheet } from "./WorkoutEditorSheet";

const parseWorkoutDefinitionMock = vi.hoisted(() =>
  vi.fn(async () => ({
    kind: "ENDURANCE" as const,
    text: "work 30m",
    structure: {
      kind: "ENDURANCE" as const,
      version: 1 as const,
      blocks: [{ type: "work" as const, steps: [{ duration: 1800 }] }],
    },
    summary: { totalDurationSeconds: 1800 },
  })),
);

vi.mock("@/api/workout", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/workout")>();
  return {
    ...actual,
    parseWorkoutDefinition: parseWorkoutDefinitionMock,
  };
});

const viewport = vi.hoisted(() => ({ pc: false }));
beforeEach(() => {
  viewport.pc = false;
  useStore.setState({
    systemUnit: "metric",
    swimPoolLength: null,
    swimPoolLengthUnit: null,
  });
});

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace: string) =>
    (key: string, values?: Record<string, string | number>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
}));

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => !viewport.pc,
  usePcViewport: () => viewport.pc,
}));

vi.mock("@/hooks/useUserZones", () => ({
  useUserZones: () => ({ data: [] }),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: undefined }),
}));

vi.mock("@/api/sports", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/sports")>();
  return {
    ...actual,
    usePlanningSportCatalog: () => ({ data: [] }),
  };
});

vi.mock("@/components/plan/StrengthWorkoutBuilder", () => ({
  createDefaultStrengthWorkout: () => ({
    kind: "STRENGTH",
    version: 1,
    durationSeconds: 2700,
    plannedSessionRpe: 6,
    exercises: [],
  }),
  StrengthWorkoutBuilder: () => <div>strength-builder</div>,
}));

vi.mock("@/components/plan/StructuredWorkoutBuilder", () => ({
  StructuredWorkoutBuilder: ({
    value,
    poolLength,
    poolLengthUnit,
  }: {
    value: Array<{ primaryTarget?: { value?: string; unit?: string } }>;
    poolLength?: number | null;
    poolLengthUnit?: "METER" | "YARD";
  }) => (
    <div
      data-testid="endurance-builder"
      data-pool-length={poolLength ?? ""}
      data-pool-unit={poolLengthUnit ?? ""}
      data-first-target-unit={value[0]?.primaryTarget?.unit ?? ""}
      data-first-target-value={value[0]?.primaryTarget?.value ?? ""}
    >
      {value.length}
    </div>
  ),
}));

vi.mock("@/components/workout/WorkoutPlanChart", () => ({
  WorkoutPlanChart: () => null,
}));

vi.mock("@/components/workout/WorkoutRenderer", () => ({
  WorkoutRenderer: () => null,
}));

describe("WorkoutEditorSheet mobile plan layout", () => {
  afterEach(cleanup);
  it("retains the PC header and sidebar when embedding either workout editor", () => {
    viewport.pc = true;
    const props = { open: true, onOpenChange: vi.fn(), onSave: vi.fn(), title: "Create workout", showNameField: true, mobilePlanLayout: true };
    const { rerender } = render(<WorkoutEditorSheet {...props} initialValue={{ text: "", name: "Workout A", notes: "Keep these notes", sportType: "RUN", structureKind: "ENDURANCE" }} />);
    const header = screen.getByTestId("workout-editor-header");
    const sidebar = screen.getByTestId("workout-editor-sidebar");
    expect(screen.getByTestId("workout-editor-preview")).toBeInTheDocument();
    const main = screen.getByTestId("workout-editor-main");
    expect(within(main).getByTestId("endurance-builder")).toBeInTheDocument();

    rerender(<WorkoutEditorSheet {...props} initialValue={{ text: "", name: "Workout A", notes: "Keep these notes", sportType: "STRENGTH", sportDefinitionCode: "STRENGTH_TRAINING", structureKind: "STRENGTH" }} />);
    expect(screen.getByTestId("workout-editor-header")).toBe(header);
    expect(screen.getByTestId("workout-editor-sidebar")).toBe(sidebar);
    expect(screen.queryByTestId("workout-editor-preview")).not.toBeInTheDocument();
    expect(screen.getByTestId("workout-editor-main")).toBe(main);
    expect(within(main).getByText("strength-builder")).toBeInTheDocument();
    expect(within(header).getByDisplayValue("Workout A")).toBeInTheDocument();
    expect(within(sidebar).getByDisplayValue("Keep these notes")).toBeInTheDocument();
    expect(screen.queryByText("WorkoutEditor.buttons.uploadFit")).toBeNull();
  });
  it("starts with workout type before schedule and keeps type switching in the editor", () => {
    render(
      <WorkoutEditorSheet
        open
        onOpenChange={vi.fn()}
        onSave={vi.fn()}
        title="Desktop title"
        mobileTitle="Add workout"
        mobileScheduleLabel="Week 1 · Monday · Session 1"
        mobilePlanLayout
        initialValue={{
          text: "",
          notes: "",
          structureKind: "ENDURANCE",
          sportType: "RUN",
          sportDefinitionCode: "ROAD_RUNNING",
        }}
      />,
    );

    const editor = screen.getByTestId("mobile-plan-workout-editor");
    expect(screen.getByRole("dialog")).toHaveClass(
      "bg-background",
      "text-foreground",
    );
    const typeLabel = within(editor).getByText(
      "WorkoutEditor.mobile.workoutType",
    );
    const scheduledLabel = within(editor).getByText(
      "WorkoutEditor.mobile.scheduledAt",
    );
    expect(within(editor).getByTestId("mobile-workout-schedule")).toHaveClass(
      "flex",
      "min-h-[52px]",
    );
    expect(scheduledLabel.nextElementSibling).toHaveClass(
      "truncate",
      "text-right",
    );

    const orderedFields = [
      typeLabel,
      scheduledLabel,
      within(editor).getByText("WorkoutEditor.fields.name.label"),
      within(editor).getByText("WorkoutEditor.fields.notes.label"),
      within(editor).getByText("WorkoutEditor.mobile.sport"),
      within(editor).getByText("WorkoutEditor.mobile.editMode"),
    ];
    for (let index = 0; index < orderedFields.length - 1; index += 1) {
      expect(
        orderedFields[index]!.compareDocumentPosition(
          orderedFields[index + 1]!,
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    expect(
      within(editor).getByText("WorkoutEditor.mobile.manualMode"),
    ).toBeVisible();
    expect(
      within(editor).getByText("WorkoutEditor.mobile.dslMode"),
    ).toBeVisible();
    expect(screen.getByTestId("mobile-workout-kind-endurance")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(editor).getByTestId("endurance-builder")).toHaveTextContent(
      "3",
    );
    expect(screen.getByTestId("workout-editor-preview")).toHaveClass(
      "overflow-hidden",
    );

    fireEvent.click(screen.getByTestId("mobile-workout-mode-rules"));

    const dslEditor = screen.getByTestId("mobile-workout-dsl-editor");
    expect(
      within(dslEditor).getByText("WorkoutEditor.mobile.dslHint"),
    ).toBeVisible();
    const dslInput = within(dslEditor).getByLabelText(
      "WorkoutEditor.fields.rules.label",
    );
    expect(dslInput).toHaveClass("font-mono");
    expect((dslInput as HTMLTextAreaElement).value).toContain("warmup");
    expect(
      within(dslEditor).getByPlaceholderText(
        "WorkoutEditor.mobile.dslPlaceholder",
      ),
    ).toBeVisible();

    fireEvent.click(screen.getByTestId("mobile-workout-kind-strength"));

    expect(screen.getByRole("radio", { name: "WorkoutEditor.mobile.strength" })).toBeChecked();
    expect(screen.queryByTestId("workout-editor-preview")).not.toBeInTheDocument();
    expect(screen.queryByTestId("mobile-workout-dsl-editor")).not.toBeInTheDocument();
    expect(screen.getByText("strength-builder")).toBeVisible();
  });

  it("opens new mobile endurance workouts in the visual editor without a DSL seed", () => {
    render(<WorkoutEditorSheet open onOpenChange={vi.fn()} onSave={vi.fn()} title="New workout" mobilePlanLayout />);
    expect(screen.getByTestId("mobile-workout-mode-manual")).toHaveAttribute("aria-pressed", "true");
    for (const builder of screen.getAllByTestId("endurance-builder")) expect(builder).toHaveTextContent("3");
    expect(screen.queryByTestId("mobile-workout-dsl-editor")).not.toBeInTheDocument();
  });

  it("opens text-only endurance workouts in the DSL editor", () => {
    render(
      <WorkoutEditorSheet
        open
        onOpenChange={vi.fn()}
        onSave={vi.fn()}
        title="Desktop title"
        mobileTitle="Edit workout"
        mobilePlanLayout
        initialValue={{
          text: "warmup 10m\nwork 30m\ncooldown 5m",
          structureKind: "ENDURANCE",
          sportType: "RUN",
          sportDefinitionCode: "ROAD_RUNNING",
        }}
      />,
    );

    expect(screen.getByTestId("mobile-workout-mode-rules")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("mobile-workout-dsl-editor")).toBeVisible();
  });

  it("shows Garmin truncation hints for overlong titles and notes on desktop layout", () => {
    viewport.pc = true;
    const longTitle = "跑".repeat(260);
    const longNotes = "备".repeat(1050);
    render(
      <WorkoutEditorSheet
        open
        onOpenChange={vi.fn()}
        onSave={vi.fn()}
        title="Edit workout"
        showNameField
        mobilePlanLayout
        initialValue={{
          text: "work 30m",
          name: longTitle,
          notes: longNotes,
          sportType: "RUN",
          structureKind: "ENDURANCE",
        }}
      />,
    );
    expect(
      screen.getByText(/WorkoutEditor\.fields\.name\.truncationHint/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/WorkoutEditor\.fields\.notes\.truncationHint/),
    ).toBeInTheDocument();
  });

  it("allows saving with an empty or whitespace-only title and normalizes name to null", async () => {
    viewport.pc = true;
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <WorkoutEditorSheet
        open
        onOpenChange={vi.fn()}
        onSave={onSave}
        title="Edit workout"
        showNameField
        mobilePlanLayout
        initialValue={{
          text: "work 30m",
          name: "   ",
          notes: "",
          sportType: "RUN",
          structureKind: "ENDURANCE",
        }}
      />,
    );
    fireEvent.click(
      screen.getAllByRole("button", { name: "WorkoutEditor.buttons.saveDraft" })[0]!,
    );
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          name: null,
          sportType: "RUN",
        }),
      );
    });
  });

  it("defaults new SWIM workouts to the athlete's configured swim pool length and unit", async () => {
    viewport.pc = true;
    useStore.setState({
      systemUnit: "metric",
      swimPoolLength: 50,
      swimPoolLengthUnit: "METER",
    });
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <WorkoutEditorSheet
        open
        onOpenChange={vi.fn()}
        onSave={onSave}
        title="New swim workout"
        showNameField
        mobilePlanLayout
        initialValue={{
          text: "",
          name: "Aerobic Swim",
          notes: "",
          sportType: "SWIM",
          sportDefinitionCode: "POOL_SWIMMING",
          structureKind: "ENDURANCE",
        }}
      />,
    );

    for (const builder of screen.getAllByTestId("endurance-builder")) {
      expect(builder).toHaveAttribute("data-pool-length", "50");
      expect(builder).toHaveAttribute("data-pool-unit", "METER");
    }

    fireEvent.click(
      screen.getAllByRole("button", { name: "WorkoutEditor.buttons.saveDraft" })[0]!,
    );
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          sportType: "SWIM",
          poolLength: 50,
          poolLengthUnit: "METER",
        }),
      );
    });
  });

  it("WE05 & WE04: passes systemUnit on DSL validate and forwards sportType to parseWorkoutDefinition", async () => {
    viewport.pc = true;
    useStore.setState({ systemUnit: "imperial" });
    parseWorkoutDefinitionMock.mockResolvedValueOnce({
      kind: "ENDURANCE" as const,
      text: "work 5m pace 6:13",
      structure: {
        kind: "ENDURANCE" as const,
        version: 1 as const,
        blocks: [
          {
            type: "work" as const,
            steps: [
              {
                duration: 300,
                stepKind: "WORK" as const,
                primaryTargetMeta: {
                  kind: "SPEED" as const,
                  value: 372.8227,
                  valueHigh: 372.8227,
                  unit: "sec/km",
                },
              },
            ],
          },
        ],
      },
      summary: { totalDurationSeconds: 300 },
    } as never);

    render(
      <WorkoutEditorSheet
        open
        onOpenChange={vi.fn()}
        onSave={vi.fn()}
        title="Imperial Run"
        initialValue={{
          text: "work 5m pace 10:00 mi",
          name: "Imperial Run",
          notes: "",
          sportType: "RUN",
          structureKind: "ENDURANCE",
        }}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "WorkoutEditor.buttons.validate" }),
    );

    await waitFor(() => {
      expect(parseWorkoutDefinitionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          source: "TEXT",
          text: "work 5m pace 10:00 mi",
          sportType: "RUN",
        }),
      );
    });

    await waitFor(() => {
      const builder = screen.getByTestId("endurance-builder");
      expect(builder).toHaveAttribute("data-first-target-unit", "sec/mi");
      expect(builder).toHaveAttribute("data-first-target-value", "600");
    });
  });
});

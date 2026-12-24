import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { useState } from "react";
import {
  applyStrengthLibraryOperations,
  emptyStrengthExerciseLibrary,
  type StrengthExerciseLibrary,
  type StrengthLibraryOperation,
} from "@shared/strength-exercise-library";
import messages from "../../../../../packages/messages/client-core/en.json";
import { StrengthExerciseLibraryPage } from "./strength-exercise-library-page";
import { StrengthCourseEditor } from "../plan/strength-course-editor";
import { StrengthPlanNumberField } from "../plan/strength-plan-fields";
import { standardStrengthLibraryExercises } from "@/lib/strength-exercise-library";
import { hasStrengthExerciseIllustration } from "@deployment/exercise-illustrations";

const fixture = vi.hoisted(() => ({
  desktop: true,
  ownerId: "account-a",
  library: null as unknown as StrengthExerciseLibrary,
  change: vi.fn(),
}));

vi.mock("next-intl", async (original) => {
  const actual = await original<typeof import("next-intl")>();
  return {
    ...actual,
    useLocale: () => "en",
    useTranslations: (namespace?: string) =>
      actual.createTranslator({
        locale: "en",
        messages,
        namespace: namespace as never,
      }),
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
vi.mock("@/hooks/useSetPageTitle", () => ({ useSetPageTitle() {} }));
vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => false,
  usePcViewport: () => fixture.desktop,
}));
vi.mock("@/lib/store", () => ({
  useStore: (select: (value: { systemUnit: string }) => unknown) =>
    select({ systemUnit: "metric" }),
}));
vi.mock("@/hooks/use-strength-exercise-library", () => ({
  useStrengthExerciseLibrary: () => {
    const [, update] = useState(0);
    return {
      ownerId: fixture.ownerId,
      data: fixture.library,
      isPending: false,
      error: null,
      saving: false,
      change: async (operation: StrengthLibraryOperation) => {
        await fixture.change(operation);
        fixture.library = applyStrengthLibraryOperations(fixture.library, [
          operation,
        ]);
        update((value) => value + 1);
        return fixture.library;
      },
    };
  },
}));

const pointerCaptureDescriptor = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "hasPointerCapture",
);
beforeAll(() => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  Object.defineProperty(Element.prototype, "hasPointerCapture", {
    configurable: true,
    value: () => false,
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  if (pointerCaptureDescriptor)
    Object.defineProperty(
      Element.prototype,
      "hasPointerCapture",
      pointerCaptureDescriptor,
    );
  else Reflect.deleteProperty(Element.prototype, "hasPointerCapture");
});

describe("client personal exercise library", () => {
  beforeEach(() => {
    fixture.desktop = true;
    fixture.ownerId = "account-a";
    fixture.library = emptyStrengthExerciseLibrary();
    fixture.change.mockReset();
  });

  it("combines filters and search, keeps them when returning from editing, and resets on a new chooser", async () => {
    const user = userEvent.setup();
    render(<StrengthExerciseLibraryPage />);
    await user.click(
      screen.getAllByRole("button", { name: "Add exercise" })[0],
    );
    await user.click(screen.getByRole("combobox", { name: "Body part" }));
    await user.click(screen.getByRole("option", { name: "Legs & glutes" }));
    await user.click(screen.getByRole("combobox", { name: "Equipment" }));
    await user.click(screen.getByRole("option", { name: "Barbell" }));
    await user.type(
      screen.getByRole("searchbox", { name: "Search exercises" }),
      "杠铃背蹲",
    );
    expect(
      screen
        .getByRole("list", { name: "Choose an exercise" })
        .querySelectorAll("li"),
    ).toHaveLength(1);
    await user.click(
      screen.getByRole("button", { name: "Barbell Back Squat" }),
    );
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.getByRole("combobox", { name: "Body part" }),
    ).toHaveTextContent("Legs & glutes");
    expect(
      screen.getByRole("combobox", { name: "Equipment" }),
    ).toHaveTextContent("Barbell");
    expect(
      screen.getByRole("searchbox", { name: "Search exercises" }),
    ).toHaveValue("杠铃背蹲");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(
      screen.getByRole("combobox", { name: "Body part" }),
    ).toHaveTextContent("All body parts");
    expect(
      screen.getByRole("searchbox", { name: "Search exercises" }),
    ).toHaveValue("杠铃背蹲");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(
      screen.getAllByRole("button", { name: "Add exercise" })[0],
    );
    expect(
      screen.getByRole("searchbox", { name: "Search exercises" }),
    ).toHaveValue("");
    const chooseList = screen.getByRole("list", { name: "Choose an exercise" });
    expect(within(chooseList).getByText("Popular exercises")).toBeInTheDocument();
    expect(within(chooseList).getAllByRole("button").length).toBeGreaterThanOrEqual(
      360,
    );
    expect(fixture.change).not.toHaveBeenCalled();
  }, 15_000);

  it("starts with saved actions only, chooses a standard action before editing, then saves one preset", async () => {
    const user = userEvent.setup();
    render(<StrengthExerciseLibraryPage />);
    expect(screen.getByText("No saved exercises")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: "Barbell Back Squat",
      }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getAllByRole("button", { name: "Add exercise" })[0],
    );
    expect(
      screen.getByRole("searchbox", { name: "Search exercises" }),
    ).toHaveFocus();
    expect(
      screen.queryByRole("textbox", { name: "Exercise Name" }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", {
        name: "Barbell Back Squat",
      }),
    );
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Barbell Back Squat",
      }),
    ).toBeInTheDocument();
    const setCount = within(dialog).getByLabelText(
      messages.WorkoutEditor.strength.setGroup.sets,
    );
    await user.clear(setCount);
    await user.type(setCount, "5");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    const operation = fixture.change.mock.calls[0][0];
    expect(operation.kind).toBe("SAVE");
    expect(operation.exercise.exerciseCode).toBe("barbell_back_squat");
    expect(
      operation.exercise.setGroups.reduce(
        (sum: number, group: { setCount: number }) => sum + group.setCount,
        0,
      ),
    ).toBe(5);
    expect(
      screen.getByRole("table", { name: "Exercise library" }),
    ).toHaveTextContent("Barbell Back Squat");
    expect(
      screen.getByRole("table", { name: "Exercise library" }),
    ).toHaveTextContent("5 sets · 5–8 reps");
    expect(fixture.library.usage).toEqual({});
    await user.type(
      screen.getByRole("searchbox", { name: "Search your exercises" }),
      "杠铃背蹲",
    );
    expect(
      screen.getByRole("table", { name: "Exercise library" }),
    ).toHaveTextContent("Barbell Back Squat");
  }, 15_000);

  it("shows saved set targets under semantic headers and keeps filtering the personal table", async () => {
    const user = userEvent.setup();
    fixture.library = applyStrengthLibraryOperations(
      emptyStrengthExerciseLibrary(),
      [
        {
          id: "initial",
          kind: "SAVE",
          exercise: {
            name: "Squat",
            exerciseCode: "barbell_back_squat",
            setGroups: [
              {
                setType: "WORK",
                setCount: 1,
                prescription: {
                  kind: "REPS",
                  repsMin: 12,
                  repsMax: 12,
                  amrap: false,
                },
                load: { kind: "OPEN" },
              },
              {
                setType: "WORK",
                setCount: 2,
                prescription: {
                  kind: "REPS",
                  repsMin: 10,
                  repsMax: 10,
                  amrap: false,
                },
                load: { kind: "OPEN" },
              },
            ],
          },
        },
      ],
    );
    render(<StrengthExerciseLibraryPage />);
    const table = screen.getByRole("table", { name: "Exercise library" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Exercise", "Body part", "Equipment", "Preset", "Actions"]);
    expect(within(table).getByRole("rowheader")).toHaveTextContent(
      "Barbell Back Squat",
    );
    expect(table).toHaveTextContent("Quadriceps");
    expect(table).toHaveTextContent("3 sets · 1 × 12 reps / 2 × 10 reps");
    await user.click(screen.getByRole("combobox", { name: "Equipment" }));
    await user.click(screen.getByRole("option", { name: "Dumbbells" }));
    expect(
      within(table).getByText("No matching exercises"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(within(table).getByRole("rowheader")).toHaveTextContent(
      "Barbell Back Squat",
    );
    expect(fixture.change).not.toHaveBeenCalled();
  });

  it("keeps the original list below the PC breakpoint even when the viewport is not mobile", () => {
    fixture.library = applyStrengthLibraryOperations(
      emptyStrengthExerciseLibrary(),
      [
        {
          id: "initial",
          kind: "SAVE",
          exercise: {
            name: "My drill",
            exerciseCode: "custom_drill",
            setGroups: [],
          },
        },
      ],
    );
    fixture.desktop = false;
    const view = render(<StrengthExerciseLibraryPage />);
    expect(
      screen.getByRole("list", { name: "Exercise library" }),
    ).toHaveTextContent("My drill");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    fixture.desktop = true;
    view.rerender(<StrengthExerciseLibraryPage />);
    expect(
      screen.getByRole("table", { name: "Exercise library" }),
    ).toHaveTextContent("My drill");
    expect(
      screen.queryByRole("list", { name: "Exercise library" }),
    ).not.toBeInTheDocument();
  });

  it("keeps failed edits open for retry and preserves the standard action identity", async () => {
    const user = userEvent.setup();
    fixture.change.mockRejectedValueOnce(new Error("offline"));
    render(<StrengthExerciseLibraryPage />);
    await user.click(
      screen.getAllByRole("button", { name: "Add exercise" })[0],
    );
    await user.click(
      screen.getByRole("button", {
        name: "Side Plank",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      messages.StrengthLibrary.saveError,
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(fixture.library.presets[0].exercise.exerciseCode).toBe("side_plank");
    expect(
      fixture.library.presets[0].exercise.setGroups[0].prescription,
    ).toMatchObject({ kind: "TIME", durationSeconds: 30 });
  });

  it("commits a bounded numeric draft on Enter without submitting its form", async () => {
    const user = userEvent.setup();
    const save = vi.fn();
    function NumberForm() {
      const [value, setValue] = useState<number | undefined>(4);
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save(value);
          }}
        >
          <StrengthPlanNumberField
            label="Sets"
            value={value}
            min={0}
            max={200}
            mobile={false}
            kind="reps"
            onChange={setValue}
          />
          <button type="submit">Save</button>
        </form>
      );
    }
    render(<NumberForm />);
    const count = screen.getByLabelText("Sets");
    await user.clear(count);
    await user.type(count, "250{Enter}");
    expect(count).toHaveValue("200");
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledExactlyOnceWith(200);
  });

  it("confirms an exercise edit without submitting the parent course form", async () => {
    const user = userEvent.setup();
    const saveCourse = vi.fn();
    function Course() {
      const [value, setValue] = useState({
        kind: "STRENGTH" as const,
        version: 1 as const,
        exercises: [standardStrengthLibraryExercises()[0]],
      });
      return (
        <StrengthCourseEditor
          Title="h2"
          titleId="course-title"
          title="Course"
          name="Course"
          notes=""
          value={value}
          editScope="full"
          saving={false}
          error={null}
          onNameChange={() => {}}
          onNotesChange={() => {}}
          onChange={setValue}
          onKindChange={() => {}}
          onClose={() => {}}
          onSave={saveCourse}
        />
      );
    }
    render(<Course />);
    await user.click(
      screen.getByRole("button", { name: /Exercise options$/i }),
    );
    await user.click(
      screen.getByRole("menuitem", {
        name: messages.WorkoutEditor.strength.exercise.edit,
      }),
    );
    await user.click(
      screen.getByRole("button", {
        name: messages.LogStrengthActivityDialog.pickerDone,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(saveCourse).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", {
        name: messages.WorkoutEditor.buttons.saveDraft,
      }),
    );
    expect(saveCourse).toHaveBeenCalledOnce();
  });

  it("allows a name-only custom action and clears editors when switching accounts", async () => {
    const user = userEvent.setup();
    const view = render(<StrengthExerciseLibraryPage />);
    await user.click(
      screen.getAllByRole("button", { name: "Add exercise" })[0],
    );
    await user.click(
      screen.getByRole("button", { name: "Create a custom exercise" }),
    );
    const name = screen.getByLabelText(
      messages.WorkoutEditor.strength.exercise.name,
    );
    expect(name).toBeRequired();
    await user.type(name, "Pause squat");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(fixture.library.presets[0].id).toMatch(/^custom_/);
    expect(fixture.library.presets[0].exercise.setGroups).toEqual([]);
    await user.click(
      within(screen.getByRole("table", { name: "Exercise library" })).getByRole(
        "button",
        { name: /^Pause squat/ },
      ),
    );
    fixture.ownerId = "account-b";
    fixture.library = emptyStrengthExerciseLibrary();
    view.rerender(<StrengthExerciseLibraryPage />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Pause squat")).not.toBeInTheDocument();
  });
  it("requires confirmation to remove a saved preset and keeps the built-in action available", async () => {
    const user = userEvent.setup();
    fixture.library = applyStrengthLibraryOperations(
      emptyStrengthExerciseLibrary(),
      [
        {
          id: "initial",
          kind: "SAVE",
          exercise: {
            name: "My squat",
            exerciseCode: "barbell_back_squat",
            setGroups: [],
          },
        },
      ],
    );
    render(<StrengthExerciseLibraryPage />);
    await user.click(
      screen.getByRole("button", {
        name: `Remove ${"Barbell Back Squat"}`,
      }),
    );
    expect(fixture.change).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(fixture.library.presets).toHaveLength(0));
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: "Add exercise" })[0],
      ).toHaveFocus(),
    );
    expect(fixture.change.mock.calls[0][0]).toMatchObject({
      kind: "REMOVE",
      exerciseId: "barbell_back_squat",
    });
    await user.click(
      screen.getAllByRole("button", { name: "Add exercise" })[0],
    );
    expect(
      screen.getByRole("button", {
        name: "Barbell Back Squat",
      }),
    ).toBeInTheDocument();
  });

  it("renders exercise visuals according to the active deployment illustration adapter", async () => {
    const user = userEvent.setup();
    const benchHasIllustration = hasStrengthExerciseIllustration(
      "barbell-bench-press",
    );
    render(<StrengthExerciseLibraryPage />);
    await user.click(
      screen.getAllByRole("button", { name: "Add exercise" })[0],
    );

    const benchButton = screen.getByRole("button", {
      name: "Barbell Bench Press",
    });
    const benchBadge = benchButton.querySelector(
      '[data-slot="muscle-anatomy-badge"]',
    );
    if (benchHasIllustration) {
      expect(benchBadge).toHaveAttribute("data-visual-kind", "illustration");
      expect(benchBadge?.querySelector("img")).toHaveAttribute(
        "src",
        expect.stringMatching(/\/thumbs\/barbell-bench-press\.webp$/),
      );
    } else {
      expect(benchBadge).toHaveAttribute("data-visual-kind", "anatomy-svg");
      expect(benchBadge?.querySelector("img")).toBeNull();
      expect(benchBadge?.querySelector("svg")).not.toBeNull();
    }

    const frontSquatButton = screen.getByRole("button", {
      name: "Barbell Front Squat",
    });
    const frontSquatBadge = frontSquatButton.querySelector(
      '[data-slot="muscle-anatomy-badge"]',
    );
    expect(frontSquatBadge).toHaveAttribute("data-visual-kind", "anatomy-svg");
    expect(frontSquatBadge?.querySelector("img")).toBeNull();
    expect(frontSquatBadge?.querySelector("svg")).not.toBeNull();

    await user.click(benchButton);
    const dialog = screen.getByRole("dialog");
    const detail = dialog.querySelector('[data-slot="muscle-anatomy-detail"]');
    if (benchHasIllustration) {
      expect(detail).toHaveAttribute("data-visual-kind", "illustration");
      expect(detail?.querySelector("img")).toHaveAttribute(
        "src",
        expect.stringMatching(/\/detail\/barbell-bench-press\.webp$/),
      );

      await user.click(within(dialog).getByRole("button", { name: "Muscles" }));
      expect(detail).toHaveAttribute("data-visual-kind", "anatomy-svg");
      expect(within(dialog).getByText("Front")).toBeInTheDocument();
      expect(within(dialog).getByText("Back")).toBeInTheDocument();
    } else {
      expect(detail).toHaveAttribute("data-visual-kind", "anatomy-svg");
      expect(detail?.querySelector("img")).toBeNull();
      expect(
        within(dialog).queryByRole("button", { name: "Demo" }),
      ).not.toBeInTheDocument();
      expect(within(dialog).getByText("Front")).toBeInTheDocument();
      expect(within(dialog).getByText("Back")).toBeInTheDocument();
    }
  }, 15_000);
});

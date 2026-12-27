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
  systemUnit: "metric" as "metric" | "imperial",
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
    select({ systemUnit: fixture.systemUnit }),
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

describe("client personal exercise library", { timeout: 20_000 }, () => {
  beforeEach(() => {
    fixture.desktop = true;
    fixture.systemUnit = "metric";
    fixture.ownerId = "account-a";
    fixture.library = emptyStrengthExerciseLibrary();
    fixture.change.mockReset();
  });

  it("renders a two-column split layout without Add exercise button, filters with flat 8 body parts and 7 equipment categories, and preserves catalog filters", async () => {
    const user = userEvent.setup();
    render(<StrengthExerciseLibraryPage />);

    // No "+ Add exercise" button in header or empty state
    expect(
      screen.queryByRole("button", { name: "Add exercise" }),
    ).not.toBeInTheDocument();

    const personalPane = document.querySelector(
      '[data-slot="library-personal-pane"]',
    ) as HTMLElement;
    const catalogPane = document.querySelector(
      '[data-slot="library-catalog-pane"]',
    ) as HTMLElement;
    expect(personalPane).not.toBeNull();
    expect(catalogPane).not.toBeNull();
    expect(within(personalPane).getByText("No saved exercises")).toBeInTheDocument();
    expect(
      within(personalPane).getByText(messages.StrengthLibrary.emptyGuide),
    ).toBeInTheDocument();

    // Unfiltered right catalog shows Popular exercises + All exercises in gray surface containers
    const catalogList = within(catalogPane).getByRole("list", {
      name: "All exercises",
    });
    expect(within(catalogList).getByText("Popular exercises")).toBeInTheDocument();
    expect(
      within(catalogList).getAllByRole("button").length,
    ).toBeGreaterThanOrEqual(360);

    // Body part dropdown has exactly 9 flat options (All + 8 core body parts)
    await user.click(
      within(catalogPane).getByRole("combobox", { name: "Body part" }),
    );
    const bodyOptions = screen.getAllByRole("option");
    expect(bodyOptions).toHaveLength(9);
    await user.click(screen.getByRole("option", { name: "Legs" }));

    // Equipment dropdown has exactly 8 flat options (All + 7 equipment buckets)
    await user.click(
      within(catalogPane).getByRole("combobox", { name: "Equipment" }),
    );
    const equipOptions = screen.getAllByRole("option");
    expect(equipOptions).toHaveLength(8);
    await user.click(screen.getByRole("option", { name: "Barbell" }));

    await user.type(
      within(catalogPane).getByRole("searchbox", { name: "Search exercises" }),
      "杠铃背蹲",
    );
    expect(
      within(catalogPane)
        .getByRole("list", { name: "All exercises" })
        .querySelectorAll("li"),
    ).toHaveLength(1);

    // Open editor directly from right pane and cancel -> filters remain intact
    await user.click(
      within(catalogPane).getByRole("button", { name: "Barbell Back Squat" }),
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      within(catalogPane).getByRole("combobox", { name: "Body part" }),
    ).toHaveTextContent("Legs");
    expect(
      within(catalogPane).getByRole("combobox", { name: "Equipment" }),
    ).toHaveTextContent("Barbell");

    await user.click(
      within(catalogPane).getByRole("button", { name: "Clear filters" }),
    );
    expect(
      within(catalogPane).getByRole("combobox", { name: "Body part" }),
    ).toHaveTextContent("All body parts");
    expect(fixture.change).not.toHaveBeenCalled();
  }, 15_000);

  it("opens unsaved default exercise with 1 clean set (no RPE/built-in recommendation), saves to left personal pane, and marks Saved badge on right", async () => {
    const user = userEvent.setup();
    render(<StrengthExerciseLibraryPage />);

    const catalogPane = document.querySelector(
      '[data-slot="library-catalog-pane"]',
    ) as HTMLElement;
    const squatBtn = within(catalogPane).getByRole("button", {
      name: "Barbell Back Squat",
    });
    // Default catalog row shows muscle · equipment only (no trailing default set count)
    expect(squatBtn).toHaveTextContent("Quadriceps · Barbell");
    expect(squatBtn).not.toHaveTextContent(/\d+\s+sets?/i);

    await user.click(squatBtn);
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Barbell Back Squat" }),
    ).toBeInTheDocument();

    // No "Built-in recommendation", no "Effort" / "RPE", no "Load" kind dropdown
    expect(
      within(dialog).queryByText(messages.StrengthLibrary.reference),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("combobox", {
        name: messages.WorkoutEditor.strength.setGroup.effort,
      }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("combobox", {
        name: messages.WorkoutEditor.strength.setGroup.load,
      }),
    ).not.toBeInTheDocument();

    // Starts with 1 clean set, inline rest in header, compact weight + kg/lb toggle
    const setCount = within(dialog).getByLabelText(
      messages.WorkoutEditor.strength.setGroup.sets,
    );
    expect(setCount).toHaveValue("1");
    await user.clear(setCount);
    await user.type(setCount, "3");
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
    ).toBe(3);
    expect(operation.exercise.setGroups[0].effort).toBeUndefined();
    expect(operation.exercise.setGroups[0].load).toEqual({
      kind: "ABSOLUTE",
      value: 0,
      unit: "KG",
    });

    const personalPane = document.querySelector(
      '[data-slot="library-personal-pane"]',
    ) as HTMLElement;
    const table = within(personalPane).getByRole("table", {
      name: "Exercise library",
    });
    expect(table).toHaveTextContent("Barbell Back Squat");
    expect(table).toHaveTextContent("3 sets");
    expect(table).not.toHaveTextContent("8–12 reps");
    expect(
      within(catalogPane).getByRole("button", { name: "Barbell Back Squat" }),
    ).toHaveTextContent("Saved");
    expect(fixture.library.usage).toEqual({});

    await user.type(
      within(personalPane).getByRole("searchbox", {
        name: "Search your exercises",
      }),
      "杠铃背蹲",
    );
    expect(table).toHaveTextContent("Barbell Back Squat");
  }, 15_000);

  it("shows saved set targets under semantic headers in the personal pane", async () => {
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
    expect(table).toHaveTextContent("3 sets");
    expect(table).not.toHaveTextContent("12 reps");
    expect(table).not.toHaveTextContent("10 reps");

    await user.type(
      screen.getByRole("searchbox", { name: "Search your exercises" }),
      "Nonexistent",
    );
    expect(
      within(table).getByText("No matching exercises"),
    ).toBeInTheDocument();
    expect(fixture.change).not.toHaveBeenCalled();
  }, 15_000);

  it("renders segmented tabs on narrow viewports and switches to two-column split on desktop", async () => {
    const user = userEvent.setup();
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
    expect(screen.getByRole("tablist")).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /Personal presets/ }),
    ).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("list", { name: "Exercise library" }),
    ).toHaveTextContent("My drill");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /All exercises/ }));
    expect(
      screen.getByRole("list", { name: "All exercises" }),
    ).toBeInTheDocument();

    fixture.desktop = true;
    view.rerender(<StrengthExerciseLibraryPage />);
    expect(
      screen.getByRole("table", { name: "Exercise library" }),
    ).toHaveTextContent("My drill");
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("keeps failed edits open for retry and preserves the standard action identity", async () => {
    const user = userEvent.setup();
    fixture.change.mockRejectedValueOnce(new Error("offline"));
    render(<StrengthExerciseLibraryPage />);
    const catalogPane = document.querySelector(
      '[data-slot="library-catalog-pane"]',
    ) as HTMLElement;
    await user.click(
      within(catalogPane).getByRole("button", { name: "Side Plank" }),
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

  it("allows a name-only custom action from unmatched catalog search and clears editors when switching accounts", async () => {
    const user = userEvent.setup();
    const view = render(<StrengthExerciseLibraryPage />);
    const catalogPane = document.querySelector(
      '[data-slot="library-catalog-pane"]',
    ) as HTMLElement;
    await user.type(
      within(catalogPane).getByRole("searchbox", { name: "Search exercises" }),
      "My custom pause squat",
    );
    await user.click(
      within(catalogPane).getByRole("button", {
        name: "Create a custom exercise",
      }),
    );
    const name = screen.getByLabelText(
      messages.WorkoutEditor.strength.exercise.name,
    );
    expect(name).toBeRequired();
    expect(name).toHaveValue("My custom pause squat");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(fixture.library.presets[0].id).toMatch(/^custom_/);
    expect(fixture.library.presets[0].exercise.setGroups).toEqual([]);
    await user.click(
      within(screen.getByRole("table", { name: "Exercise library" })).getByRole(
        "button",
        { name: /^My custom pause squat/ },
      ),
    );
    fixture.ownerId = "account-b";
    fixture.library = emptyStrengthExerciseLibrary();
    view.rerender(<StrengthExerciseLibraryPage />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("My custom pause squat")).not.toBeInTheDocument();
  });

  it("requires confirmation to remove a saved preset and keeps the built-in action available in the catalog pane", async () => {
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
    expect(fixture.change.mock.calls[0][0]).toMatchObject({
      kind: "REMOVE",
      exerciseId: "barbell_back_squat",
    });
    const catalogPane = document.querySelector(
      '[data-slot="library-catalog-pane"]',
    ) as HTMLElement;
    expect(
      within(catalogPane).getByRole("button", {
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
    const catalogPane = document.querySelector(
      '[data-slot="library-catalog-pane"]',
    ) as HTMLElement;

    const benchButton = within(catalogPane).getByRole("button", {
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

    const frontSquatButton = within(catalogPane).getByRole("button", {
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

  it("initializes default weight unit from user systemUnit (metric->kg, imperial->lb) while preserving saved preset units", async () => {
    const user = userEvent.setup();

    // 1. Imperial user: unsaved default exercise starts in lb, and "+ Add set" keeps lb
    fixture.systemUnit = "imperial";
    const view = render(<StrengthExerciseLibraryPage />);
    const catalogPane = document.querySelector(
      '[data-slot="library-catalog-pane"]',
    ) as HTMLElement;
    await user.click(
      within(catalogPane).getByRole("button", { name: "Barbell Back Squat" }),
    );
    const imperialDialog = screen.getByRole("dialog");
    expect(
      within(imperialDialog).getByRole("button", {
        name: `${messages.WorkoutEditor.strength.setGroup.loadUnit}: lb`,
      }),
    ).toHaveTextContent("lb");
    await user.click(
      within(imperialDialog).getByRole("button", {
        name: messages.LogStrengthActivityDialog.addSet,
      }),
    );
    expect(
      within(imperialDialog).getAllByRole("button", {
        name: `${messages.WorkoutEditor.strength.setGroup.loadUnit}: lb`,
      }),
    ).toHaveLength(2);
    await user.click(
      within(imperialDialog).getByRole("button", { name: "Save" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(fixture.change.mock.calls[0][0].exercise.setGroups[0].load).toEqual({
      kind: "ABSOLUTE",
      value: 0,
      unit: "LB",
    });

    // 2. Saved preset with explicit KG unit is preserved even when systemUnit is imperial
    fixture.library = applyStrengthLibraryOperations(
      emptyStrengthExerciseLibrary(),
      [
        {
          id: "saved-kg",
          kind: "SAVE",
          exercise: {
            name: "Bench",
            exerciseCode: "barbell_bench_press",
            setGroups: [
              {
                setType: "WORK",
                setCount: 1,
                prescription: {
                  kind: "REPS",
                  repsMin: 8,
                  repsMax: 8,
                  amrap: false,
                },
                load: { kind: "ABSOLUTE", value: 80, unit: "KG" },
                restSeconds: 120,
              },
            ],
          },
        },
      ],
    );
    view.rerender(<StrengthExerciseLibraryPage />);
    const personalPane = document.querySelector(
      '[data-slot="library-personal-pane"]',
    ) as HTMLElement;
    await user.click(
      within(personalPane).getByRole("button", { name: "Barbell Bench Press" }),
    );
    const savedDialog = screen.getByRole("dialog");
    expect(
      within(savedDialog).getByRole("button", {
        name: `${messages.WorkoutEditor.strength.setGroup.loadUnit}: kg`,
      }),
    ).toHaveTextContent("kg");
    await user.click(within(savedDialog).getByRole("button", { name: "Cancel" }));

    // 3. Metric user: unsaved default exercise starts in kg
    fixture.systemUnit = "metric";
    view.rerender(<StrengthExerciseLibraryPage />);
    await user.click(
      within(catalogPane).getByRole("button", { name: "Barbell Back Squat" }),
    );
    const metricDialog = screen.getByRole("dialog");
    expect(
      within(metricDialog).getByRole("button", {
        name: `${messages.WorkoutEditor.strength.setGroup.loadUnit}: kg`,
      }),
    ).toHaveTextContent("kg");
  }, 15_000);

  it("opens the editor when clicking or pressing Enter/Space on a personal table row, while delete stops propagation", async () => {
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
                setCount: 3,
                prescription: {
                  kind: "REPS",
                  repsMin: 8,
                  repsMax: 10,
                  amrap: false,
                },
                load: { kind: "ABSOLUTE", value: 100, unit: "KG" },
                restSeconds: 120,
              },
            ],
          },
        },
      ],
    );
    render(<StrengthExerciseLibraryPage />);
    const table = screen.getByRole("table", { name: "Exercise library" });

    // 1. Clicking a non-name cell (e.g. body part / preset cell) opens the editor dialog
    await user.click(within(table).getByText("Quadriceps"));
    const clickDialog = screen.getByRole("dialog");
    expect(clickDialog).toHaveTextContent("Barbell Back Squat");
    await user.click(within(clickDialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    // 2. Pressing Enter and Space on the focused table row opens the editor dialog
    const dataRow = within(table).getAllByRole("row")[1];
    dataRow.focus();
    await user.keyboard("{Enter}");
    const enterDialog = screen.getByRole("dialog");
    expect(enterDialog).toHaveTextContent("Barbell Back Squat");
    await user.click(within(enterDialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    dataRow.focus();
    await user.keyboard(" ");
    const spaceDialog = screen.getByRole("dialog");
    expect(spaceDialog).toHaveTextContent("Barbell Back Squat");
    await user.click(within(spaceDialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    // 3. Clicking the delete button stops propagation and opens only the remove confirmation (not the editor)
    await user.click(
      within(table).getByRole("button", { name: "Remove Barbell Back Squat" }),
    );
    const removeDialog = screen.getByRole("alertdialog");
    expect(removeDialog).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

import { useState } from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { StrengthWorkoutIrV1 } from "@shared/strength-workout-ir";
import { strengthPlanSetRows } from "@/lib/strength-plan-editor-model";
import { StrengthWorkoutBuilder } from "./StrengthWorkoutBuilder";

const viewport = vi.hoisted(() => ({ mobile: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => viewport.mobile }));
vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: (ns: string) => (key: string, args?: { number: number }) =>
    `${ns}.${key}${args ? ` ${args.number}` : ""}`,
}));
vi.mock("@/lib/store", () => ({
  useStore: (select: (s: { systemUnit: string }) => unknown) =>
    select({ systemUnit: "metric" }),
}));
vi.mock("@/components/activities/strength-log-value-sheet", () => ({
  StrengthLogValueSheet: () => null,
}));

const initial: StrengthWorkoutIrV1 = {
  kind: "STRENGTH",
  version: 1,
  exercises: [
    {
      name: "Squat",
      setGroups: [
        {
          setType: "WORK",
          setCount: 3,
          prescription: { kind: "REPS", repsMin: 8, repsMax: 8, amrap: true },
          load: { kind: "ABSOLUTE", value: 40, unit: "KG" },
          restSeconds: 90,
        },
      ],
    },
  ],
};
function Editor({ readOnly = false }: { readOnly?: boolean }) {
  const [value, onChange] = useState(initial);
  return (
    <>
      <StrengthWorkoutBuilder
        value={value}
        onChange={onChange}
        readOnly={readOnly}
      />
      <output data-testid="payload">{JSON.stringify(value)}</output>
    </>
  );
}
function rows() {
  return strengthPlanSetRows(
    JSON.parse(screen.getByTestId("payload").textContent!).exercises[0],
  );
}
beforeAll(() => vi.stubGlobal("PointerEvent", MouseEvent));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  viewport.mobile = false;
});

describe.each([false, true])("strength set type (mobile=%s)", (mobile) => {
  beforeEach(() => {
    viewport.mobile = mobile;
  });
  it("cycles only the selected set type without opening a dialog", () => {
    render(<Editor />);
    fireEvent.click(
      screen.getAllByRole("button", {
        name: "LogStrengthActivityDialog.setType.work 2",
      })[0],
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
    const changed = rows();
    expect(changed.map(({ group }) => group.setType)).toEqual([
      "WORK",
      "WARMUP",
      "WORK",
    ]);
    for (const { group } of changed) {
      expect(group.prescription).toEqual(
        initial.exercises[0].setGroups[0].prescription,
      );
      expect(group.load).toEqual(initial.exercises[0].setGroups[0].load);
      expect(group.restSeconds).toBe(90);
    }
    for (const type of ["warmup", "failure", "drop"]) {
      fireEvent.click(
        screen.getByRole("button", {
          name: `LogStrengthActivityDialog.setType.${type}`,
        }),
      );
    }
    expect(rows().map(({ group }) => group.setType)).toEqual([
      "WORK",
      "WORK",
      "WORK",
    ]);
  });
  it("offers a focused type menu and restores focus after selection", async () => {
    render(<Editor />);
    const trigger = screen.getByRole("button", {
      name: "LogStrengthActivityDialog.setType.work 2",
    });
    fireEvent.contextMenu(trigger);
    const menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("menuitemradio")).toHaveLength(4);
    fireEvent.click(
      within(menu).getByRole("menuitemradio", {
        name: "LogStrengthActivityDialog.setType.drop",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(rows().map(({ group }) => group.setType)).toEqual([
      "WORK",
      "DROP",
      "WORK",
    ]);
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("does not change read-only sets", () => {
    render(<Editor readOnly />);
    const trigger = screen.getByRole("button", {
      name: "LogStrengthActivityDialog.setType.work 2",
    });
    expect(trigger).toBeDisabled();
    fireEvent.click(trigger);
    expect(rows().map(({ group }) => group.setType)).toEqual([
      "WORK",
      "WORK",
      "WORK",
    ]);
  });
});

async function openExerciseEditor() {
  fireEvent.keyDown(
    screen.getByRole("button", {
      name: "Bodyweight Squat LogStrengthActivityDialog.exerciseOptions",
    }),
    { key: "ArrowDown" },
  );
  const menu = await screen.findByRole("menu");
  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual([
    "WorkoutEditor.strength.exercise.edit",
    "WorkoutEditor.buttons.delete",
  ]);
  fireEvent.click(
    within(menu).getByRole("menuitem", {
      name: "WorkoutEditor.strength.exercise.edit",
    }),
  );
  return screen.findByRole("dialog", {
    name: "LogStrengthActivityDialog.exerciseOptions",
  });
}

it("edits the name, total sets and individual targets together using Select fields", async () => {
  render(<Editor />);
  const dialog = await openExerciseEditor();
  expect(
    within(dialog).getAllByRole("combobox", {
      name: "WorkoutEditor.strength.setGroup.setType",
    }),
  ).toHaveLength(3);
  expect(within(dialog).queryByRole("radio")).toBeNull();
  expect(within(dialog).queryByLabelText("AMRAP")).toBeNull();
  expect(
    within(dialog).queryByRole("combobox", {
      name: "WorkoutEditor.strength.setGroup.load",
    }),
  ).toBeNull();
  expect(
    within(dialog).queryByRole("combobox", {
      name: "WorkoutEditor.strength.setGroup.effort",
    }),
  ).toBeNull();
  const nameField = within(dialog).getByRole("textbox", {
    name: "WorkoutEditor.strength.exercise.name",
  });
  fireEvent.change(nameField, { target: { value: "Squat " } });
  expect(nameField).toHaveValue("Squat ");
  fireEvent.change(nameField, { target: { value: "Custom squat" } });
  fireEvent.change(
    within(dialog).getByRole("textbox", {
      name: "WorkoutEditor.strength.setGroup.sets",
    }),
    { target: { value: "4" } },
  );
  const second = within(dialog).getByRole("region", {
    name: "LogStrengthActivityDialog.table.set 2",
  });
  fireEvent.keyDown(
    within(second).getByRole("combobox", {
      name: "WorkoutEditor.strength.setGroup.setType",
    }),
    { key: "ArrowDown" },
  );
  fireEvent.click(
    await screen.findByRole("option", {
      name: "LogStrengthActivityDialog.setType.warmup",
    }),
  );
  fireEvent.change(
    within(second).getByRole("textbox", {
      name: "WorkoutEditor.strength.setGroup.minReps",
    }),
    { target: { value: "9" } },
  );
  expect(rows()).toHaveLength(3);
  fireEvent.click(
    within(dialog).getByRole("button", {
      name: "LogStrengthActivityDialog.pickerDone",
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const value = JSON.parse(screen.getByTestId("payload").textContent!);
  expect(value.exercises[0].name).toBe("Custom squat");
  expect(rows()).toHaveLength(4);
  expect(rows()[1].group).toMatchObject({
    setType: "WARMUP",
    prescription: { repsMin: 9, repsMax: 9, amrap: true },
  });
  for (const index of [0, 2, 3])
    expect(rows()[index].group).toMatchObject({
      setType: "WORK",
      prescription: { repsMin: 8, repsMax: 8 },
      load: { kind: "ABSOLUTE", value: 40, unit: "KG" },
      restSeconds: 90,
    });
});

it("discards all exercise edits on cancel", async () => {
  render(<Editor />);
  const before = screen.getByTestId("payload").textContent;
  const dialog = await openExerciseEditor();
  fireEvent.change(
    within(dialog).getByRole("textbox", {
      name: "WorkoutEditor.strength.exercise.name",
    }),
    { target: { value: "Discard me" } },
  );
  fireEvent.change(
    within(dialog).getByRole("textbox", {
      name: "WorkoutEditor.strength.setGroup.sets",
    }),
    { target: { value: "1" } },
  );
  fireEvent.click(
    within(dialog).getByRole("button", {
      name: "LogStrengthActivityDialog.cancel",
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByTestId("payload").textContent).toBe(before);
});


it("cancels keyboard reordering before Escape dismisses the exercise dialog", async () => {
  render(<Editor />);
  const before = screen.getByTestId("payload").textContent;
  const dialog = await openExerciseEditor();
  const handle = within(dialog).getAllByRole("button", {
    name: "SharedUI.sortable.drag undefined",
  })[0];
  handle.focus();
  fireEvent.keyDown(handle, { key: " ", code: "Space" });
  await waitFor(() => expect(handle).toHaveAttribute("aria-pressed", "true"));
  fireEvent.keyDown(document, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(handle).not.toHaveAttribute("aria-pressed", "true"));
  expect(dialog).toBeInTheDocument();
  expect(screen.getByTestId("payload").textContent).toBe(before);
  fireEvent.keyDown(document, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

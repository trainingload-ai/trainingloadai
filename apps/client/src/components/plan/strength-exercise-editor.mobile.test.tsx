import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import type { StrengthExerciseIrV1 } from "@shared/strength-workout-ir";
import messages from "../../../../../packages/messages/client-core/en.json";
import { StrengthExerciseEditor } from "./strength-exercise-editor";

vi.mock("@/lib/store", () => ({
  useStore: (
    select: (state: { systemUnit: string; timeFormat: string }) => unknown,
  ) => select({ systemUnit: "metric", timeFormat: "24h" }),
}));

const exercise: StrengthExerciseIrV1 = {
  exerciseCode: "standard_mixed",
  name: "Mixed exercise",
  equipmentCode: "dumbbell",
  notes: "Keep the saved cue",
  setGroups: [
    {
      id: "warmup",
      setType: "WARMUP",
      setCount: 1,
      prescription: { kind: "REPS", repsMin: 8, repsMax: 10, amrap: false },
      load: { kind: "BODYWEIGHT" },
      restSeconds: 30,
      effort: { kind: "RPE", value: 5 },
    },
    {
      id: "work",
      setType: "WORK",
      setCount: 2,
      prescription: { kind: "TIME", durationSeconds: 45 },
      load: { kind: "ABSOLUTE", value: 45, unit: "LB" },
      restSeconds: 60,
      effort: { kind: "RIR", value: 2 },
    },
  ],
};

function setup(value = exercise, pending = false) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <StrengthExerciseEditor
        value={value}
        mobile
        unit="KG"
        onClose={onClose}
        onConfirm={onConfirm}
        onRestoreFocus={vi.fn()}
        preset={{
          pending,
          saveLabel: "Save",
          backLabel: "Back",
          onBack: vi.fn(),
        }}
      />
    </NextIntlClientProvider>,
  );
  return { onConfirm, onClose };
}

describe("mobile exercise preset editing", () => {
  it("edits one set through child dialogs and keeps all other prescriptions until saving", async () => {
    const { onConfirm } = setup();
    expect(screen.queryByLabelText("Exercise name")).not.toBeInTheDocument();
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Reps" }),
    ).toHaveAccessibleDescription("8–10 Reps");
    expect(
      screen.getAllByRole("button", { name: "Seconds" })[0],
    ).toHaveAccessibleDescription("45 Seconds");
    const edit = screen.getByRole("button", { name: "Edit Set 1" });
    fireEvent.click(edit);
    const set = screen.getByRole("dialog", { name: "Set 1" });
    fireEvent.click(within(set).getByRole("button", { name: "Set Type" }));
    const type = screen.getByRole("dialog", { name: "Set Type" });
    fireEvent.click(within(type).getByRole("radio", { name: "Drop set" }));
    fireEvent.click(within(type).getByRole("button", { name: "Done" }));
    expect(
      within(set).getByRole("button", { name: "Set Type" }),
    ).toHaveAccessibleDescription("Drop set");
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(within(set).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(edit).toHaveFocus());
    expect(
      screen.queryByRole("dialog", { name: "Set 1" }),
    ).not.toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    const saved: StrengthExerciseIrV1 = onConfirm.mock.calls[0][0];
    expect(saved.setGroups[0]).toMatchObject({
      ...exercise.setGroups[0],
      setType: "DROP",
      setCount: 1,
    });
    expect(saved.setGroups).toHaveLength(2);
    expect(saved.setGroups[1]).toEqual(exercise.setGroups[1]);
    expect(exercise.setGroups[0].setType).toBe("WARMUP");
  });

  it("discards a set draft on Escape and preserves the parent preset", async () => {
    const { onConfirm } = setup();
    const edit = screen.getByRole("button", { name: "Edit Set 1" });
    fireEvent.click(edit);
    const set = screen.getByRole("dialog", { name: "Set 1" });
    fireEvent.click(within(set).getByRole("button", { name: "Set Type" }));
    const type = screen.getByRole("dialog", { name: "Set Type" });
    fireEvent.click(within(type).getByRole("radio", { name: "Drop set" }));
    fireEvent.click(within(type).getByRole("button", { name: "Done" }));
    fireEvent.keyDown(set, { key: "Escape" });
    await waitFor(() => expect(edit).toHaveFocus());
    expect(
      screen.getByRole("dialog", { name: "Mixed exercise" }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onConfirm.mock.calls[0][0]).toMatchObject(exercise);
  });

  it("restores focus to the set when confirming replaces its original value button", async () => {
    setup();
    const original = screen.getByRole("button", { name: "Reps" });
    const fallback = screen.getByRole("button", { name: "Edit Set 1" });
    fireEvent.click(original);
    const set = screen.getByRole("dialog", { name: "Set 1" });
    fireEvent.click(within(set).getByRole("button", { name: "Prescription" }));
    const prescription = screen.getByRole("dialog", { name: "Prescription" });
    fireEvent.click(
      within(prescription).getByRole("radio", { name: "Seconds" }),
    );
    fireEvent.click(within(prescription).getByRole("button", { name: "Done" }));
    fireEvent.click(within(set).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(fallback).toHaveFocus());
    expect(original).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Seconds" })).toHaveLength(3);
  });

  it("allows a personal preset to retain only its name after removing every set", () => {
    const { onConfirm } = setup();
    for (let i = 0; i < 3; i++)
      fireEvent.click(screen.getByRole("button", { name: "Remove set 1" }));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onConfirm.mock.calls[0][0]).toMatchObject({
      exerciseCode: exercise.exerciseCode,
      name: exercise.name,
      setGroups: [],
    });
  });
});

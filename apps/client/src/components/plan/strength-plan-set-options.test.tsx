import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StrengthSetGroupIrV1 } from "@shared/strength-workout-ir";
import { StrengthPlanSetOptions } from "./strength-plan-set-options";

vi.mock("next-intl", () => ({
  useTranslations: (namespace?: string) => (key: string) =>
    namespace ? `${namespace}.${key}` : key,
}));

afterEach(cleanup);

function makeGroup(load: StrengthSetGroupIrV1["load"]): StrengthSetGroupIrV1 {
  return {
    setType: "WORK",
    setCount: 3,
    prescription: { kind: "REPS", repsMin: 8, repsMax: 8, amrap: false },
    load,
  };
}

describe("StrengthPlanSetOptions CompactWeightField load preservation (P1-3)", () => {
  it.each<StrengthSetGroupIrV1["load"]>([
    { kind: "PERCENT_1RM", value: 80 },
    { kind: "BODYWEIGHT" },
    { kind: "OPEN" },
    { kind: "BODYWEIGHT_OFFSET", direction: "ADDED", value: 15, unit: "KG" },
    { kind: "ABSOLUTE", value: 60, unit: "KG" },
  ])("does not call onChange on tab-through blur without edits for %o", (load) => {
    const onChange = vi.fn();
    render(
      <StrengthPlanSetOptions
        value={makeGroup(load)}
        onChange={onChange}
        mobile={false}
        unit="KG"
      />,
    );

    const weightInput = screen.getByLabelText("LogStrengthActivityDialog.table.weight");
    fireEvent.focus(weightInput);
    fireEvent.blur(weightInput);

    expect(onChange).not.toHaveBeenCalled();
  });

  it("preserves kind and direction when editing or toggling unit on BODYWEIGHT_OFFSET", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <StrengthPlanSetOptions
        value={makeGroup({
          kind: "BODYWEIGHT_OFFSET",
          direction: "ASSISTED",
          value: 10,
          unit: "KG",
        })}
        onChange={onChange}
        mobile={false}
        unit="KG"
      />,
    );

    const weightInput = screen.getByLabelText("LogStrengthActivityDialog.table.weight");
    fireEvent.change(weightInput, { target: { value: "12.5" } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        load: {
          kind: "BODYWEIGHT_OFFSET",
          direction: "ASSISTED",
          value: 12.5,
          unit: "KG",
        },
      }),
    );

    rerender(
      <StrengthPlanSetOptions
        value={makeGroup({
          kind: "BODYWEIGHT_OFFSET",
          direction: "ADDED",
          value: 10,
          unit: "KG",
        })}
        onChange={onChange}
        mobile={false}
        unit="KG"
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "WorkoutEditor.strength.setGroup.loadUnit: kg",
      }),
    );
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        load: {
          kind: "BODYWEIGHT_OFFSET",
          direction: "ADDED",
          value: 22.05,
          unit: "LB",
        },
      }),
    );
  });

  it.each<StrengthSetGroupIrV1["load"]>([
    { kind: "PERCENT_1RM", value: 75 },
    { kind: "BODYWEIGHT" },
    { kind: "OPEN" },
  ])("does not overwrite %o to ABSOLUTE when toggling unit at 0 value", (load) => {
    const onChange = vi.fn();
    render(
      <StrengthPlanSetOptions
        value={makeGroup(load)}
        onChange={onChange}
        mobile={false}
        unit="KG"
      />,
    );

    const unitButton = screen.getByRole("button", {
      name: "WorkoutEditor.strength.setGroup.loadUnit: kg",
    });
    fireEvent.click(unitButton);

    expect(onChange).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", {
        name: "WorkoutEditor.strength.setGroup.loadUnit: lb",
      }),
    ).toBeVisible();
  });
});

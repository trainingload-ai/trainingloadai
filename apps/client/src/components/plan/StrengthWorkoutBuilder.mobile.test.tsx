import { useState } from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StrengthWorkoutIrV1 } from "@shared/strength-workout-ir";
import {
  createDefaultStrengthWorkout,
  StrengthWorkoutBuilder,
} from "./StrengthWorkoutBuilder";
vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
}));
vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => true,
  usePcViewport: () => false,
}));
vi.mock("@/hooks/use-strength-exercise-library", () => ({
  useStrengthExerciseLibrary: () => ({
    ownerId: "owner",
    data: { version: 1, presets: [], usage: {}, appliedOperationIds: [] },
  }),
}));
vi.mock("@/lib/store", () => ({
  useStore: (select: (s: { systemUnit: string }) => unknown) =>
    select({ systemUnit: "metric" }),
}));
vi.mock("@/components/activities/strength-log-value-sheet", () => ({
  StrengthLogValueSheet: () => null,
}));
function Editor({
  initial = createDefaultStrengthWorkout(),
}: {
  initial?: StrengthWorkoutIrV1;
}) {
  const [value, onChange] = useState(initial);
  return (
    <>
      <StrengthWorkoutBuilder value={value} onChange={onChange} />
      <output data-testid="payload">{JSON.stringify(value)}</output>
    </>
  );
}
describe("strength course creation", () => {
  it("adds from a child sheet while retaining the course editor", async () => {
    render(<Editor />);
    const builder = screen.getByTestId("strength-plan-builder");
    expect(
      screen.queryByLabelText("WorkoutEditor.strength.exercise.name"),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "LogStrengthActivityDialog.addExercise",
      }),
    );
    expect(screen.getByRole("searchbox")).toBeInTheDocument();
    expect(screen.getByTestId("strength-plan-builder")).toBe(builder);
    expect(builder).toBeInTheDocument();
    expect(
      screen.getByRole("dialog", {
        name: "StrengthLibrary.chooseTitle",
      }),
    ).toBeVisible();
    const list = screen.getByRole("list", {
      name: "StrengthLibrary.chooseTitle",
    });
    fireEvent.click(
      within(list).getByRole("button", {
        name: "Forearm Plank",
      }),
    );
    const value = JSON.parse(screen.getByTestId("payload").textContent!);
    expect(value.exercises).toHaveLength(1);
    expect(value.exercises[0].setGroups).toHaveLength(1);
    expect(value.exercises[0].setGroups[0]).toMatchObject({
      setCount: 3,
      prescription: { kind: "TIME", durationSeconds: 45 },
      load: { kind: "BODYWEIGHT" },
    });
    await waitFor(() =>
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("strength-plan-builder")).toBe(builder);
    expect(
      screen.getAllByRole("button", {
        name: "LogStrengthActivityDialog.table.seconds",
      }),
    ).toHaveLength(3);
  });
  it("dismisses only the exercise sheet without changing the draft", async () => {
    render(<Editor />);
    const builder = screen.getByTestId("strength-plan-builder");
    const draft = screen.getByTestId("payload").textContent;
    fireEvent.click(
      screen.getByRole("button", {
        name: "LogStrengthActivityDialog.addExercise",
      }),
    );
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "custom exercise" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "LogStrengthActivityDialog.cancel" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("strength-plan-builder")).toBe(builder);
    expect(screen.getByTestId("payload")).toHaveTextContent(draft!);
  });
  it("adds exactly one set while retaining the targets of previous sets", () => {
    render(
      <Editor
        initial={{
          kind: "STRENGTH",
          version: 1,
          exercises: [
            {
              name: "Squat",
              setGroups: [
                {
                  setType: "WORK",
                  setCount: 3,
                  prescription: {
                    kind: "REPS",
                    repsMin: 8,
                    repsMax: 8,
                    amrap: false,
                  },
                  load: { kind: "OPEN" },
                  restSeconds: 90,
                },
              ],
            },
          ],
        }}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "LogStrengthActivityDialog.addSet" }),
    );
    const value = JSON.parse(screen.getByTestId("payload").textContent!);
    expect(
      value.exercises[0].setGroups.reduce(
        (n: number, g: { setCount: number }) => n + g.setCount,
        0,
      ),
    ).toBe(4);
    expect(value.exercises[0].setGroups[0]).toMatchObject({
      setCount: 4,
      prescription: { repsMin: 8, repsMax: 8 },
      restSeconds: 90,
    });
  });
});

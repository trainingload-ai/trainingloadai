import { useState } from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StrengthExerciseLibrary } from "@shared/strength-exercise-library";
import type { StrengthWorkoutIrV1 } from "@shared/strength-workout-ir";
import messages from "../../../../../packages/messages/client-core/en.json";
import { StrengthWorkoutBuilder } from "../plan/StrengthWorkoutBuilder";

const fixture = vi.hoisted(() => ({
  owner: "owner-a",
  data: undefined as StrengthExerciseLibrary | undefined,
  error: false,
  mobile: false,
  refetch: vi.fn(),
  change: vi.fn(),
  submit: vi.fn(),
}));
vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => fixture.mobile,
  useMobileViewport: () => fixture.mobile,
  usePcViewport: () => !fixture.mobile,
}));
vi.mock("@/hooks/use-strength-exercise-library", () => ({
  useStrengthExerciseLibrary: () => ({
    ownerId: fixture.owner,
    data: fixture.data,
    isError: fixture.error,
    refetch: fixture.refetch,
    isFetching: false,
    change: fixture.change,
  }),
}));
vi.mock("@/lib/store", () => ({
  useStore: (select: (state: { systemUnit: string }) => unknown) =>
    select({ systemUnit: "metric" }),
}));

function Course() {
  const [value, setValue] = useState<StrengthWorkoutIrV1>({
    kind: "STRENGTH",
    version: 1,
    exercises: [],
  });
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          fixture.submit();
        }}
      >
        <StrengthWorkoutBuilder value={value} onChange={setValue} />
        <output data-testid="draft">{JSON.stringify(value)}</output>
      </form>
    </NextIntlClientProvider>
  );
}
const readDraft = (): StrengthWorkoutIrV1 =>
  JSON.parse(screen.getByTestId("draft").textContent!);

beforeEach(() => {
  fixture.owner = "owner-a";
  fixture.error = false;
  fixture.mobile = false;
  fixture.submit.mockClear();
  fixture.change.mockClear();
  fixture.refetch.mockClear();
  fixture.data = {
    version: 1,
    usage: {},
    appliedOperationIds: [],
    presets: [
      {
        id: "custom_training",
        exercise: {
          id: "foreign-exercise",
          exerciseCode: "custom_training",
          name: "My pull",
          equipmentCode: "barbell",
          notes: "Saved note",
          setGroups: [
            {
              id: "foreign-warmup",
              setType: "WARMUP",
              setCount: 1,
              prescription: {
                kind: "REPS",
                repsMin: 5,
                repsMax: 5,
                amrap: false,
              },
              load: { kind: "ABSOLUTE", value: 45, unit: "LB" },
              restSeconds: 60,
            },
            {
              id: "foreign-work",
              setType: "WORK",
              setCount: 2,
              prescription: {
                kind: "REPS",
                repsMin: 6,
                repsMax: 8,
                amrap: true,
              },
              load: { kind: "PERCENT_1RM", value: 75 },
              effort: { kind: "RPE", value: 8 },
              restSeconds: 120,
            },
            {
              setType: "DROP",
              setCount: 1,
              prescription: { kind: "TIME", durationSeconds: 30 },
              load: { kind: "BODYWEIGHT" },
            },
          ],
        },
      },
    ],
  };
});

describe("the unified workout exercise library", () => {
  it("applies mobile body and equipment choices only after confirmation and restores focus", async () => {
    fixture.mobile = true;
    render(<Course />);
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "squat" },
    });
    const bodyPart = screen.getByRole("button", { name: "Body part" });
    fireEvent.click(bodyPart);
    const bodyDialog = screen.getByRole("dialog", { name: "Body part" });
    expect(
      within(bodyDialog).getByRole("radio", { name: "All body parts" }),
    ).toBeChecked();
    fireEvent.click(within(bodyDialog).getByRole("radio", { name: "Legs" }));
    fireEvent.click(within(bodyDialog).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(bodyPart).toHaveFocus());
    expect(bodyPart).toHaveTextContent("Legs");
    expect(bodyPart).toHaveAccessibleDescription("Legs");
    expect(screen.getByRole("searchbox")).toHaveValue("squat");

    const equipment = screen.getByRole("button", { name: "Equipment" });
    fireEvent.click(equipment);
    const equipmentDialog = screen.getByRole("dialog", { name: "Equipment" });
    fireEvent.click(
      within(equipmentDialog).getByRole("radio", { name: "Barbell" }),
    );
    fireEvent.click(
      within(equipmentDialog).getByRole("button", { name: "Done" }),
    );
    await waitFor(() => expect(equipment).toHaveFocus());
    expect(equipment).toHaveTextContent("Barbell");
    expect(equipment).toHaveAccessibleDescription("Barbell");
    const choices = within(
      screen.getByRole("list", { name: "Choose an exercise" }),
    ).getAllByRole("button");
    expect(
      choices.map((choice) => choice.getAttribute("aria-label")),
    ).toEqual(
      expect.arrayContaining([
        "Barbell Back Squat",
        "Barbell Front Squat",
        "Barbell Pause Squat",
        "Barbell Zercher Squat",
      ]),
    );

    fireEvent.click(bodyPart);
    const reopened = screen.getByRole("dialog", { name: "Body part" });
    fireEvent.click(within(reopened).getByRole("radio", { name: "Chest" }));
    fireEvent.click(within(reopened).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(bodyPart).toHaveFocus());
    expect(bodyPart).toHaveTextContent("Legs");
    expect(fixture.submit).not.toHaveBeenCalled();
  });

  it("copies a personal prescription into a course and keeps repeated selections independent", () => {
    render(<Course />);
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    const list = screen.getByRole("list", { name: "Choose an exercise" });
    expect(within(list).getAllByRole("button")[0]).toHaveAccessibleName(
      "My pull",
    );
    fireEvent.click(within(list).getByRole("button", { name: "My pull" }));
    const first = readDraft().exercises[0];
    expect(first).toEqual({
      exerciseCode: "custom_training",
      name: "My pull",
      equipmentCode: "barbell",
      notes: "Saved note",
      setGroups: fixture.data!.presets[0].exercise.setGroups.map(
        ({ id: _id, ...group }) => group,
      ),
    });
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    fireEvent.click(screen.getByRole("button", { name: "My pull" }));
    const result = readDraft();
    expect(result.exercises).toHaveLength(2);
    expect(result.exercises[0]).toEqual(first);
    expect(result.exercises[1]).toEqual(first);
    expect(fixture.data!.presets[0].exercise.id).toBe("foreign-exercise");
    expect(fixture.change).not.toHaveBeenCalled();
    expect(fixture.submit).not.toHaveBeenCalled();
  });

  it("keeps the course intact on a library load error and retries explicitly", () => {
    fixture.data = undefined;
    fixture.error = true;
    render(<Course />);
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    expect(screen.getByRole("alert")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(fixture.refetch).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(readDraft().exercises).toEqual([]);
    expect(fixture.submit).not.toHaveBeenCalled();
  });

  it("edits a custom action without submitting the enclosing course or writing the library", async () => {
    render(<Course />);
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Studio carry" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Create a custom exercise" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    await waitFor(() =>
      expect(readDraft().exercises[0]?.name).toBe("Studio carry"),
    );
    expect(readDraft().exercises[0].exerciseCode).toMatch(/^custom_/);
    expect(fixture.submit).not.toHaveBeenCalled();
    expect(fixture.change).not.toHaveBeenCalled();
  });

  it("clears the prior account's chooser and custom draft when the account changes", () => {
    const view = render(<Course />);
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Private draft" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Create a custom exercise" }),
    );
    fixture.owner = "owner-b";
    fixture.data = {
      version: 1,
      presets: [],
      usage: {},
      appliedOperationIds: [],
    };
    view.rerender(<Course />);
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.queryByDisplayValue("Private draft")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "My pull" }),
    ).not.toBeInTheDocument();
    expect(readDraft().exercises).toEqual([]);
  });
  it.each(["Custom carry", "carry"])(
    "opens %s on Enter and retains invalid input for correction",
    (query) => {
      render(<Course />);
      fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
      const search = screen.getByRole("searchbox");
      fireEvent.change(search, { target: { value: query } });
      fireEvent.keyDown(search, { key: "Enter", isComposing: true });
      expect(screen.getByRole("searchbox")).toBeInTheDocument();
      fireEvent.keyDown(search, { key: "Enter" });
      const name = screen.getByDisplayValue(query);
      fireEvent.change(name, { target: { value: "   " } });
      fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Check the name and set values",
      );
      expect(readDraft().exercises).toEqual([]);
      expect(fixture.submit).not.toHaveBeenCalled();
      fireEvent.change(name, { target: { value: "Corrected carry" } });
      fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
      expect(readDraft().exercises[0].name).toBe("Corrected carry");
    },
  );

  it("styles desktop sidebar controls with card surfaces and renders Plan A surface-grouped list rows without default set counts", () => {
    render(<Course />);
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));

    const search = screen.getByRole("searchbox");
    expect(search.closest('[data-slot="input-group"]')).toHaveClass(
      "pc:bg-card!",
    );

    const bodyTrigger = screen.getByRole("combobox", { name: "Body part" });
    const equipmentTrigger = screen.getByRole("combobox", {
      name: "Equipment",
    });
    expect(bodyTrigger).toHaveClass("pc:bg-card!");
    expect(equipmentTrigger).toHaveClass("pc:bg-card!");

    const list = screen.getByRole("list", { name: "Choose an exercise" });
    expect(within(list).getByText("Popular exercises")).toBeInTheDocument();
    const groups = list.querySelectorAll('[data-slot="picker-section-group"]');
    expect(groups.length).toBeGreaterThanOrEqual(2);
    expect(groups[0]).toHaveClass("rounded-surface", "bg-surface");

    const firstItem = within(list).getAllByRole("button")[0];
    expect(firstItem).toHaveClass("rounded-control", "pc:hover:bg-card");
    const firstBadge = firstItem.querySelector(
      '[data-slot="muscle-anatomy-badge"]',
    );
    expect(firstBadge).not.toBeNull();
    expect(firstBadge).toHaveClass("bg-card");

    // Default catalog exercise omits trailing set count, showing only primary muscle & equipment
    const benchButton = within(list).getByRole("button", {
      name: "Barbell Bench Press",
    });
    expect(benchButton).toHaveTextContent("Chest · Barbell");
    expect(benchButton).not.toHaveTextContent(/\d+\s+sets?/i);
  });
});

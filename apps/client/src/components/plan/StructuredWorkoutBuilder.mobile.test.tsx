import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStepModule, createRepeatModule } from "@/components/plan/plan-workout-builder-model";
import { StructuredWorkoutBuilder } from "./StructuredWorkoutBuilder";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations:
    (namespace: string) =>
    (key: string, values?: Record<string, string | number>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
}));

vi.mock("./use-structured-workout-builder-model", () => ({
  useStructuredWorkoutBuilderModel: ({
    value,
    onChange,
  }: {
    value: Array<{ id: string }>;
    onChange: (value: Array<{ id: string }>) => void;
  }) => ({
    sensors: [],
    heartRateZones: [],
    powerZones: [],
    paceZones: [],
    handleDragEnd: vi.fn(),
    addStep: vi.fn(),
    addRepeat: vi.fn(),
    updateModule: (moduleId: string, next: { id: string }) =>
      onChange(value.map((item) => (item.id === moduleId ? next : item))),
    removeModule: (moduleId: string) =>
      onChange(value.filter((item) => item.id !== moduleId)),
  }),
}));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => true }));
vi.mock("@/components/activities/strength-log-value-sheet", () => ({
  StrengthLogValueSheet: ({
    draft,
    onChange,
    onConfirm,
    onClose,
  }: {
    draft: { value: number; kind: string } | null;
    onChange: (value: number) => void;
    onConfirm: (clear?: boolean) => void;
    onClose: () => void;
  }) =>
    draft ? (
      <div role="dialog" aria-label="Value picker">
        <output aria-label="Picker draft">
          {draft.kind}:{draft.value}
        </output>
        <button
          onClick={() => onChange(draft.kind === "durationSeconds" ? 95 : draft.kind === "distance" ? 0.075 : 175)}
        >
          Choose value
        </button>
        <button onClick={() => onConfirm()}>Done</button>
        <button onClick={onClose}>Cancel</button>
      </div>
    ) : null,
}));

describe("StructuredWorkoutBuilder mobile cards", () => {
  afterEach(cleanup);
  it("shows a compact collapsed step summary and expands on demand", () => {
    const step = {
      ...createStepModule("WARMUP"),
      duration: 10 * 60,
      primaryTarget: {
        kind: "HEART_RATE_CUSTOM" as const,
        value: "140",
        valueHigh: "140",
        relation: "EQUAL" as const,
        unit: "bpm",
      },
    };

    const onChange = vi.fn();
    render(
      <StructuredWorkoutBuilder
        sportType="RUN"
        value={[step]}
        onChange={onChange}
      />,
    );

    const toggle = screen.getByTestId(`mobile-workout-step-${step.id}`);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent(
      'WorkoutEditor.mobile.stepLabel {"number":1}',
    );
    expect(toggle).toHaveTextContent("10 min");
    expect(
      screen.getByText("WorkoutEditor.mobile.manualBuilderHint"),
    ).toBeVisible();

    const addStep = screen.getByTestId("mobile-add-workout-step");
    expect(
      toggle.compareDocumentPosition(addStep) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId("mobile-add-workout-repeat")).toBeVisible();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const stepType = screen.getByLabelText("PlanCreatePage.fields.stepType");
    expect(stepType).toHaveClass(
      "data-[size=sm]:h-10",
      "data-[size=sm]:text-base",
      "bg-input-surface",
    );
    expect(stepType.parentElement).toHaveClass("flex", "min-h-[52px]");

    const targetFields = screen
      .getByText("PlanCreatePage.fields.primaryTarget")
      .closest('[data-slot="workout-target-fields"]');
    expect(targetFields).toHaveClass("bg-surface");
    expect(
      screen.getByLabelText("PlanCreatePage.fields.targetType"),
    ).toHaveClass(
      "data-[size=sm]:h-10",
      "data-[size=sm]:text-base",
      "bg-card",
    );
    expect(
      screen.getByLabelText("PlanCreatePage.fields.targetSource").parentElement,
    ).toHaveClass("flex", "min-h-[52px]");
    expect(
      screen.getByText("PlanCreatePage.fields.targetValue").parentElement,
    ).toHaveClass("flex", "min-h-[52px]");
    const duration = screen.getByRole("button", {
      name: "PlanCreatePage.fields.durationValue",
    });
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    fireEvent.click(duration);
    expect(screen.getByLabelText("Picker draft")).toHaveTextContent(
      "durationSeconds:600",
    );
    fireEvent.click(screen.getByRole("button", { name: "Choose value" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(duration);
    expect(screen.getByLabelText("Picker draft")).toHaveTextContent(
      "durationSeconds:600",
    );
    fireEvent.click(screen.getByRole("button", { name: "Choose value" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onChange.mock.lastCall?.[0][0]).toEqual({ ...step, duration: 95 });
  });
  it("keeps read-only endurance duration disabled", () => {
    const step = createStepModule("WORK");
    const onChange = vi.fn();
    render(<StructuredWorkoutBuilder sportType="RUN" value={[step]} onChange={onChange} readOnly />);
    fireEvent.click(screen.getByTestId(`mobile-workout-step-${step.id}`));
    expect(screen.getByRole("button", { name: "PlanCreatePage.fields.durationValue" })).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("WE01: stores swim distance in canonical kilometers and converts only at display/picker boundary", () => {
    const step = { ...createStepModule("WORK"), durationKind: "DISTANCE" as const, duration: 1.5 };
    const onChange = vi.fn();
    render(<StructuredWorkoutBuilder sportType="SWIM" value={[step]} onChange={onChange} />);
    fireEvent.click(screen.getByTestId(`mobile-workout-step-${step.id}`));
    fireEvent.click(screen.getByRole("button", { name: "PlanCreatePage.fields.durationValue" }));
    expect(screen.getByLabelText("Picker draft")).toHaveTextContent("distance:1.5");
    fireEvent.click(screen.getByRole("button", { name: "Choose value" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onChange.mock.lastCall?.[0][0]).toEqual({ ...step, duration: 0.075 });
  });

  it("retains imported repeat counts above 99 when confirming without a change", () => {
    const repeat = { ...createRepeatModule(), count: 100 };
    const onChange = vi.fn();
    render(<StructuredWorkoutBuilder sportType="RUN" value={[repeat]} onChange={onChange} />);
    fireEvent.click(screen.getByTestId(`mobile-workout-repeat-${repeat.id}`));
    fireEvent.click(screen.getByRole("button", { name: "PlanCreatePage.fields.repeatCount" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onChange.mock.lastCall?.[0][0].count).toBe(100);
  });

  it("edits swim pool length and unit on mobile via presets, wheel, and custom input without disturbing desktop bar", () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    const onPoolLengthChange = vi.fn();
    const { container } = render(
      <StructuredWorkoutBuilder
        sportType="SWIM"
        value={[createStepModule()]}
        onChange={vi.fn()}
        poolLength={25}
        poolLengthUnit="METER"
        onPoolLengthChange={onPoolLengthChange}
      />,
    );

    expect(container.querySelector('[data-slot="swim-pool-length-bar"]')).toHaveClass("hidden", "pc:flex");
    const mobileBar = container.querySelector('[data-slot="swim-pool-length-mobile"]')!;
    expect(mobileBar).toHaveClass("flex", "pc:hidden");

    fireEvent.click(within(mobileBar as HTMLElement).getByRole("button"));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("listbox")).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "25yd" }));
    expect(dialog.getByRole("button", { name: "yd" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(dialog.getByRole("button", { name: "Custom input" }));
    const input = dialog.getByLabelText("PlanCreatePage.swim.poolLengthCustom");
    expect(input).toHaveClass("text-base");
    fireEvent.change(input, { target: { value: "33.3" } });
    fireEvent.click(dialog.getByRole("button", { name: "UserProfile.save" }));

    expect(onPoolLengthChange).toHaveBeenCalledWith({
      poolLength: 33.3,
      poolLengthUnit: "YARD",
    });
  });

});

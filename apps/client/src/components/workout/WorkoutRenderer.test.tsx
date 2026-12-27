import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import zh from "../../../../../packages/messages/client-core/zh.json";
import en from "../../../../../packages/messages/client-core/en.json";
import {
  WorkoutRenderer,
  formatStrengthPrescription,
} from "./WorkoutRenderer";

const mocks = vi.hoisted(() => ({
  chart: vi.fn(),
}));

vi.mock("@/components/workout/WorkoutPlanChart", () => ({
  WorkoutPlanChart: (props: Record<string, unknown>) => {
    mocks.chart(props);
    return <div data-testid="workout-chart" />;
  },
}));

beforeEach(() => {
  mocks.chart.mockReset();
});

describe("WorkoutRenderer", () => {
  it("lets compact charts fill a stretched parent", () => {
    render(
      <WorkoutRenderer
        workout={{
          text: "",
          sportType: "RUN",
          structureKind: "ENDURANCE",
          structure: { version: 1, kind: "ENDURANCE", blocks: [] },
        }}
        density="COMPACT"
        chartFillHeight
      />,
    );

    expect(mocks.chart).toHaveBeenCalledWith(
      expect.objectContaining({
        compact: true,
        fillHeight: true,
        height: 50,
      }),
    );
  });

  it("formats strength effort using localized feel/effort copy instead of raw RPE", () => {
    const makeTranslator =
      (preview: Record<string, string>) =>
      (key: string, values?: Record<string, string | number>) =>
        (preview[key] ?? key).replace(/\{(\w+)\}/g, (_, k) =>
          String(values?.[k] ?? ""),
        );

    const group = {
      id: "sg-1",
      setType: "WORK" as const,
      setCount: 3,
      prescription: { kind: "REPS" as const, repsMin: 8, repsMax: 10, amrap: false },
      load: { kind: "ABSOLUTE" as const, value: 80, unit: "KG" as const },
      effort: { kind: "RPE" as const, value: 8 },
    };

    const zhText = formatStrengthPrescription(
      group,
      makeTranslator(zh.WorkoutEditor.strength.preview),
    );
    expect(zhText).toContain("体感 8");
    expect(zhText).not.toContain("RPE");

    const enText = formatStrengthPrescription(
      group,
      makeTranslator(en.WorkoutEditor.strength.preview),
    );
    expect(enText).toContain("Effort 8");
    expect(enText).not.toContain("RPE");

    const rirText = formatStrengthPrescription(
      { ...group, effort: { kind: "RIR", value: 2 } },
      makeTranslator(zh.WorkoutEditor.strength.preview),
    );
    expect(rirText).toContain("RIR 2");
  });
});

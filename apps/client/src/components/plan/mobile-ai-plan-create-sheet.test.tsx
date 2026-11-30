import { fireEvent, render, screen } from "@testing-library/react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileAiPlanCreateSheet } from "./mobile-ai-plan-create-sheet";

vi.mock("next-intl", () => ({
  useTranslations:
    () => (key: string, values?: Record<string, string | number>) =>
      values ? `${key} ${Object.values(values).join(" ")}` : key,
}));
const originalInnerWidth = window.innerWidth;
beforeEach(() =>
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: 390,
  }),
);
afterAll(() =>
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: originalInnerWidth,
  }),
);
const next = () => fireEvent.click(screen.getByTestId("mobile-ai-plan-next"));
const back = () =>
  fireEvent.click(screen.getByRole("button", { name: "previous" }));

function setup(rolling = false) {
  const onGenerate = vi.fn();
  render(
    <MobileAiPlanCreateSheet
      open
      rolling={rolling}
      onOpenChange={vi.fn()}
      onBackToMode={vi.fn()}
      onGenerate={onGenerate}
    />,
  );
  return onGenerate;
}

describe("MobileAiPlanCreateSheet wizard", () => {
  it("keeps all five steps and retained input before the only generation action", async () => {
    const onGenerate = setup();
    expect(
      await screen.findByRole("heading", { name: "mainSport.title" }),
    ).toHaveFocus();
    expect(screen.queryByTestId("mobile-ai-plan-generate")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "sport.cycle" }));
    next();
    expect(
      screen.getByRole("heading", { name: "trainingIntent.title" }),
    ).toHaveFocus();
    fireEvent.click(
      screen.getByRole("radio", { name: /intent.fitnessBuild.title/ }),
    );
    back();
    expect(screen.getByRole("checkbox", { name: "sport.cycle" })).toBeChecked();
    next();
    next();
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "cycleConstraints.daysPerWeek +" }),
    );
    next();
    expect(
      screen.getByRole("heading", { name: "strength.title" }),
    ).toHaveFocus();
    fireEvent.click(
      screen.getByRole("radio", { name: "strength.preference.INCLUDE" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "strength.sessionsPerWeek +" }),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "barbell" }));
    next();
    expect(screen.getByRole("heading", { name: "brief.title" })).toHaveFocus();
    expect(onGenerate).not.toHaveBeenCalled();
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByTestId("mobile-ai-plan-generate"));
    fireEvent.click(screen.getByTestId("mobile-ai-plan-generate"));
    expect(onGenerate).toHaveBeenCalledTimes(1);
    const params = onGenerate.mock.calls[0][0] as URLSearchParams;
    expect(Object.fromEntries(params)).toMatchObject({
      planIntent: "fitnessBuild",
      sports: "run,cycle,strength",
      weeks: "12",
      days: "6",
      mins: "70",
      strength: "include",
      strengthDays: "3",
      equipment: "bodyweight,dumbbell,barbell",
    });
    expect(params.has("raceD")).toBe(false);
  });

  it("shows valid race fields in step three and resets distance after discipline changes", async () => {
    const onGenerate = setup();
    await screen.findByRole("heading", { name: "mainSport.title" });
    next();
    next();
    fireEvent.change(
      screen.getByRole("combobox", { name: "raceInfo.discipline" }),
      { target: { value: "tri" } },
    );
    expect(
      screen.getByRole("combobox", { name: "raceInfo.distance" }),
    ).toHaveValue("sprint");
    fireEvent.change(
      screen.getByRole("combobox", { name: "raceInfo.distance" }),
      { target: { value: "olympic" } },
    );
    back();
    next();
    expect(
      screen.getByRole("combobox", { name: "raceInfo.distance" }),
    ).toHaveValue("olympic");
    next();
    next();
    fireEvent.click(screen.getByTestId("mobile-ai-plan-generate"));
    expect(
      Object.fromEntries(onGenerate.mock.calls[0][0] as URLSearchParams),
    ).toMatchObject({ raceD: "tri", raceDist: "olympic" });
  });

  it("creates a rolling brief without fixed weeks and hides excluded strength details", async () => {
    const onGenerate = setup(true);
    await screen.findByRole("heading", { name: "mainSport.title" });
    fireEvent.click(screen.getByRole("checkbox", { name: "sport.run" }));
    expect(screen.getByRole("checkbox", { name: "sport.run" })).toBeChecked();
    next();
    next();
    expect(screen.queryByText("cycleConstraints.cycleLength")).toBeNull();
    next();
    fireEvent.click(
      screen.getByRole("radio", { name: "strength.preference.EXCLUDE" }),
    );
    expect(screen.queryByRole("checkbox")).toBeNull();
    next();
    expect(screen.queryByText(/brief.equipment/)).toBeNull();
    fireEvent.click(screen.getByTestId("mobile-ai-plan-generate"));
    const params = onGenerate.mock.calls[0][0] as URLSearchParams;
    expect(params.get("planMode")).toBe("rolling");
    expect(params.get("strength")).toBe("exclude");
    expect(params.has("weeks")).toBe(false);
  });
});

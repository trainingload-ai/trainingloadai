import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OnboardingBirthMonthPicker,
  OnboardingMeasurementPicker,
  OnboardingNumberPicker,
} from "./onboarding-basics-pickers";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

const originalWidth = window.innerWidth;
const animationStyles = document.createElement("style");
// jsdom does not finish CSS exit animations; keep the real Drawer lifecycle.
animationStyles.textContent =
  "[data-vaul-drawer], [data-vaul-overlay] { animation-name: none !important; }";
document.head.append(animationStyles);
beforeEach(() => {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: 375,
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterAll(() => {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: originalWidth,
  });
  vi.unstubAllGlobals();
  animationStyles.remove();
});

describe("onboarding bottom sheet choices", () => {
  it("confirms a heart-rate choice without opening a text input", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OnboardingNumberPicker
        label="Max HR"
        description="Heart rate"
        unit="bpm"
        min={80}
        max={240}
        initial={190}
        value=""
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Max HR/ }));
    const wheel = await screen.findByRole("listbox", { name: "Max HR" });
    fireEvent.keyDown(wheel, { key: "ArrowDown" });
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "confirm" }));
    expect(onChange).toHaveBeenCalledWith("191");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
  it("keeps a scrolled draft local until confirmation and discards it on close", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OnboardingMeasurementPicker
        kind="weight"
        label="Weight"
        description="Optional weight"
        unitSystem="metric"
        value=""
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Weight/ }));
    const wheel = await screen.findByRole("spinbutton", { name: "Weight" });
    fireEvent.keyDown(wheel, { key: "ArrowRight" });
    expect(wheel).toHaveAttribute("aria-valuenow", "75.1");
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "close" }));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: /Weight/ }));
    expect(
      await screen.findByRole("spinbutton", { name: "Weight" }),
    ).toHaveAttribute("aria-valuenow", "75");
    await user.click(screen.getByRole("button", { name: "confirm" }));
    expect(onChange).toHaveBeenCalledWith("75");
  });

  it("preserves an existing value's precision when opening and confirming", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OnboardingMeasurementPicker
        kind="height"
        label="Height"
        description="Optional height"
        unitSystem="metric"
        value="175.25"
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Height/ }));
    await screen.findByRole("spinbutton", { name: "Height" });
    await user.click(screen.getByRole("button", { name: "confirm" }));
    expect(onChange).toHaveBeenCalledWith("175.25");
  });

  it("uses whole centimeters after adjusting a precise existing height", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OnboardingMeasurementPicker
        kind="height"
        label="Height"
        description="Optional height"
        unitSystem="metric"
        value="175.25"
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Height/ }));
    fireEvent.keyDown(
      await screen.findByRole("spinbutton", { name: "Height" }),
      { key: "ArrowUp" },
    );
    await user.click(screen.getByRole("button", { name: "confirm" }));
    expect(onChange).toHaveBeenCalledWith("176");
  });

  it("supports clearing an optional measurement", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OnboardingMeasurementPicker
        kind="weight"
        label="Weight"
        description="Optional weight"
        unitSystem="imperial"
        value="154"
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Weight/ }));
    await user.click(await screen.findByRole("button", { name: "clear" }));
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("lets an empty measurement's clear action dismiss the sheet", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OnboardingMeasurementPicker
        kind="weight"
        label="Weight"
        description="Optional weight"
        unitSystem="metric"
        value=""
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Weight/ }));
    const clear = await screen.findByRole("button", { name: "clear" });
    expect(clear).toBeEnabled();
    await user.click(clear);
    expect(onChange).toHaveBeenCalledWith("");
    expect(
      await screen.findByRole("button", { name: /Weight/ }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("confirms the year and month together instead of writing intermediate choices", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OnboardingBirthMonthPicker
        label="Birth month"
        description="Used for age"
        value="1995-09"
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Birth month/ }));
    const year = await screen.findByRole("listbox", { name: "year" });
    fireEvent.keyDown(year, { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByRole("listbox", { name: "month" }), {
      key: "ArrowDown",
    });
    expect(within(year).getByRole("option", { name: "1994" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "confirm" }));
    expect(onChange).toHaveBeenCalledWith("1994-10");
  });
});

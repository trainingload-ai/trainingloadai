// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { HikingCalorieCalculatorClient } from "./client";

let root: Root;
let container: HTMLDivElement;

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("HikingCalorieCalculatorClient interaction", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it("renders default 825 total / 644 net kcal, switches to Distance + Elevation Gain mode, and loads scenarios", async () => {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <HikingCalorieCalculatorClient />
        </NextIntlClientProvider>,
      );
    });

    expect(
      container.querySelector('[data-testid="total-kcal"]')?.textContent,
    ).toContain("825");
    expect(
      container.querySelector('[data-testid="net-kcal"]')?.textContent,
    ).toContain("644");
    expect(
      container.querySelector('[data-testid="kcal-per-hour"]')?.textContent,
    ).toContain("412");
    expect(
      container.querySelector('[data-testid="metabolic-watts"]')?.textContent,
    ).toContain("479.6");

    // Load Heavy Backpacking Climb row (80kg + 15kg pack, 4.0 km/h, +8%, Rocky, 180 min -> 1,786 kcal)
    const heavyRowBtn = container.querySelector<HTMLButtonElement>(
      'tr[data-scenario-row="heavyBackpacking"] button',
    );
    expect(heavyRowBtn).not.toBeNull();
    await act(async () => {
      heavyRowBtn!.click();
    });
    expect(
      container.querySelector('[data-testid="total-kcal"]')?.textContent,
    ).toContain("1,786");
    expect(
      container.querySelector('[data-testid="kcal-per-hour"]')?.textContent,
    ).toContain("595");

    // Load Gentle Trail Descent row (-6% downhill -> 252 kcal)
    const downhillRowBtn = container.querySelector<HTMLButtonElement>(
      'tr[data-scenario-row="gentleDescent"] button',
    );
    await act(async () => {
      downhillRowBtn!.click();
    });
    expect(
      container.querySelector('[data-testid="total-kcal"]')?.textContent,
    ).toContain("252");

    // Switch to Distance + Elevation Gain mode -> 9 km, 450 m, 120 min (70kg + 5kg, Dirt) -> 825 kcal
    const elevModeBtn = [...container.querySelectorAll('[role="radio"]')].find(
      (el) => el.textContent?.includes("Distance + Elevation Gain"),
    ) as HTMLButtonElement;
    expect(elevModeBtn).toBeDefined();
    await act(async () => {
      elevModeBtn.click();
    });

    const durationInput = container.querySelector<HTMLInputElement>(
      'input[name="durationMinutes"]',
    )!;
    await act(async () => {
      setInputValue(durationInput, "120");
    });

    expect(
      container.querySelector('[data-testid="total-kcal"]')?.textContent,
    ).toContain("825");
    expect(container.textContent).toContain("+5.0%");
    expect(container.textContent).toContain("4.5 km/h");
  });
});

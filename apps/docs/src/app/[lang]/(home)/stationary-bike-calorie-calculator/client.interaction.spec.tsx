// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { StationaryBikeCalorieCalculatorClient } from "./client";

let root: Root;
let container: HTMLDivElement;

function stubBrowserGlobals() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
}

async function renderCalculator(search = "") {
  window.history.replaceState(
    null,
    "",
    `/stationary-bike-calorie-calculator${search}`,
  );
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <StationaryBikeCalorieCalculatorClient />
      </NextIntlClientProvider>,
    );
  });
}

async function typeInto(id: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function blurInput(id: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    input.focus();
    input.blur();
  });
}

beforeEach(() => {
  stubBrowserGlobals();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

describe("StationaryBikeCalorieCalculatorClient interactions", () => {
  it("renders prefilled default state (Upright Moderate 6.8 MET, 75 kg, 45 min) with clean param-free URL", async () => {
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");
    await renderCalculator();

    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toBe("402 kcal");
    expect(
      container.querySelector('[data-testid="net-kcal"]')?.textContent,
    ).toBe("343 kcal");
    expect(
      container.querySelector('[data-testid="kcal-per-hour"]')?.textContent,
    ).toBe("536 kcal/hr");
    expect(
      container.querySelector('[data-testid="kcal-per-min"]')?.textContent,
    ).toBe("8.9 kcal/min");
    expect(
      container.querySelector('[data-testid="effort-met"]')?.textContent,
    ).toBe("6.8");
    expect(window.location.search).toBe("");
    // Only the setup replaceState call in renderCalculator, never mutated by client effect
    expect(replaceStateSpy).toHaveBeenCalledTimes(1);
    replaceStateSpy.mockRestore();
  });

  it("supports 20/30/45/60-min quick duration presets and switching bike types & MET tiers", async () => {
    await renderCalculator();

    for (const preset of [20, 30, 45, 60]) {
      const btn = container.querySelector<HTMLButtonElement>(
        `[data-testid="effort-duration-preset-${preset}"]`,
      )!;
      expect(btn).not.toBeNull();
      await act(async () => btn.click());
      expect(
        container.querySelector<HTMLInputElement>("#stationary-duration")
          ?.value,
      ).toBe(String(preset));
      expect(btn.getAttribute("aria-pressed")).toBe("true");
    }

    // 60 min at 6.8 MET, 75 kg -> 536 kcal gross
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toBe("536 kcal");

    // Click Recumbent radio option inside ToolChoiceGroup
    const recumbentRadio = container.querySelector<HTMLButtonElement>(
      '[role="radio"][value="recumbent"]',
    )!;
    await act(async () => recumbentRadio.click());
    expect(
      container.querySelector('[data-testid="effort-met"]')?.textContent,
    ).toBe("5.5");

    // Switch to Air Bike and select HIIT (14.0 MET)
    const airbikeRadio = container.querySelector<HTMLButtonElement>(
      '[role="radio"][value="airbike"]',
    )!;
    await act(async () => airbikeRadio.click());
    const hiitTier = container.querySelector<HTMLButtonElement>(
      '[data-testid="tier-airbike_hiit"]',
    )!;
    await act(async () => hiitTier.click());
    expect(
      container.querySelector('[data-testid="effort-met"]')?.textContent,
    ).toBe("14.0");
  });

  it("switches to Power / Watts tab via keyboard navigation and computes kJ, Active, Gross, and optional weight", async () => {
    await renderCalculator();

    const tablist = container.querySelector<HTMLDivElement>('[role="tablist"]')!;
    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(tabs).toHaveLength(2);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[1].getAttribute("aria-selected")).toBe("false");

    await act(async () => {
      tablist.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });

    expect(tabs[0].getAttribute("aria-selected")).toBe("false");
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");

    // Default 160 W, 45 min, 23.9% eff, 75 kg -> 432 kJ, 432 active kcal, 491 gross kcal, 576 kcal/hr
    expect(
      container.querySelector('[data-testid="power-kj"]')?.textContent,
    ).toBe("432 kJ");
    expect(
      container.querySelector('[data-testid="power-active-kcal"]')?.textContent,
    ).toBe("432 kcal");
    expect(
      container.querySelector('[data-testid="power-gross-kcal"]')?.textContent,
    ).toBe("491 kcal");
    expect(
      container.querySelector('[data-testid="power-kcal-per-hour"]')
        ?.textContent,
    ).toBe("576 kcal/hr");
    expect(
      container.querySelector('[data-testid="power-substrate"]')?.textContent,
    ).toBe("58% Carbs / 42% Fat");

    // Clearing optional weight keeps Active Cycling Calories populated while Gross becomes —
    await typeInto("stationary-power-weight", "");
    expect(
      container.querySelector('[data-testid="power-active-kcal"]')?.textContent,
    ).toBe("432 kcal");
    expect(
      container.querySelector('[data-testid="power-gross-kcal"]')?.textContent,
    ).toBe("—");

    // Clicking 20% efficiency preset increases active kcal (432 / (4.184 * 0.2) = 516 kcal)
    const eff20Btn = container.querySelector<HTMLButtonElement>(
      '[data-testid="eff-preset-20"]',
    )!;
    await act(async () => eff20Btn.click());
    expect(
      container.querySelector('[data-testid="power-active-kcal"]')?.textContent,
    ).toBe("516 kcal");
  });

  it("clamps kg/lb boundary conversions on unit toggle so valid inputs never turn invalid", async () => {
    await renderCalculator();

    const kgBtn = container.querySelector<HTMLButtonElement>(
      "#stationary-weight-unit-kg",
    )!;
    const lbsBtn = container.querySelector<HTMLButtonElement>(
      "#stationary-weight-unit-lbs",
    )!;

    // 30 kg -> 66 lb -> back to kg clamps to 30 kg (never 29.9 kg invalid!)
    await typeInto("stationary-weight", "30");
    await act(async () => lbsBtn.click());
    expect(
      container.querySelector<HTMLInputElement>("#stationary-weight")?.value,
    ).toBe("66");
    await act(async () => kgBtn.click());
    expect(
      container.querySelector<HTMLInputElement>("#stationary-weight")?.value,
    ).toBe("30");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("kcal");

    // 250 kg -> 551 lb -> valid
    await typeInto("stationary-weight", "250");
    await act(async () => lbsBtn.click());
    expect(
      container.querySelector<HTMLInputElement>("#stationary-weight")?.value,
    ).toBe("551");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("kcal");
  });

  it("hydrates shared URL query state without flashing search and preserves window.history.state on edits", async () => {
    const historyState = { from: "peloton-share" };
    window.history.replaceState(
      historyState,
      "",
      "/stationary-bike-calorie-calculator?mode=power&watts=200&min=60&eff=22",
    );
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <StationaryBikeCalorieCalculatorClient />
        </NextIntlClientProvider>,
      );
    });

    expect(replaceStateSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?mode=power&watts=200&min=60&eff=22");
    expect(
      container.querySelector('[data-testid="power-kj"]')?.textContent,
    ).toBe("720 kJ");

    await typeInto("stationary-watts", "220");
    expect(replaceStateSpy).toHaveBeenCalledWith(
      historyState,
      "",
      "/stationary-bike-calorie-calculator?mode=power&watts=220&min=60&eff=22",
    );
    replaceStateSpy.mockRestore();
  });

  it("gates ARIA validation on blur and clears errors immediately on edit", async () => {
    await renderCalculator();

    const weightInput = () =>
      container.querySelector<HTMLInputElement>("#stationary-weight")!;
    const weightError = () => container.querySelector("#stationary-weight-error");

    // Mid-typing invalid value must NOT show premature error or aria-invalid="true"
    await typeInto("stationary-weight", "10");
    expect(weightError()).toBeNull();
    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBe(
      "stationary-weight-hint",
    );

    // Blurring reveals aligned error and updates aria-invalid + aria-describedby
    await blurInput("stationary-weight");
    expect(weightError()?.textContent).toBe(
      en.stationaryBikeCalorieCalculator.client.fields.weight.errorKg,
    );
    expect(weightInput().getAttribute("aria-invalid")).toBe("true");
    expect(weightInput().getAttribute("aria-describedby")).toBe(
      "stationary-weight-hint stationary-weight-error",
    );

    // Re-typing clears visible error immediately
    await typeInto("stationary-weight", "75");
    expect(weightError()).toBeNull();
    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBe(
      "stationary-weight-hint",
    );
  });
});

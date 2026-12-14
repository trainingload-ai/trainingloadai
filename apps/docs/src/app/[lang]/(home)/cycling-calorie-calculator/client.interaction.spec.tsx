// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { CyclingCalorieCalculatorClient } from "./client";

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
  window.history.replaceState(null, "", `/cycling-calorie-calculator${search}`);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <CyclingCalorieCalculatorClient />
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

describe("CyclingCalorieCalculatorClient interactions", () => {
  it("renders prefilled non-empty default state (165 lbs, 60 min, 15 mph road bike)", async () => {
    await renderCalculator();

    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toBe("748 kcal");
    expect(
      container.querySelector('[data-testid="net-kcal"]')?.textContent,
    ).toBe("674 kcal");
    expect(
      container.querySelector('[data-testid="kcal-per-hour"]')?.textContent,
    ).toBe("748 kcal/hr");
    expect(
      container.querySelector('[data-testid="kcal-per-distance"]')?.textContent,
    ).toBe("50 kcal/mi");
    expect(
      container.querySelector('[data-testid="carbs-grams"]')?.textContent,
    ).toBe("~131 g");
  });

  it("converts weight and speed cleanly when toggling lbs/kg and mph/kmh", async () => {
    await renderCalculator();

    const kgButton = container.querySelector<HTMLButtonElement>("#weight-unit-kg")!;
    const kmhButton = container.querySelector<HTMLButtonElement>("#speed-unit-kmh")!;

    await act(async () => kgButton.click());
    expect(
      container.querySelector<HTMLInputElement>("#cycling-weight")?.value,
    ).toBe("74.8");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toBe("748 kcal");

    await act(async () => kmhButton.click());
    expect(
      container.querySelector<HTMLInputElement>("#cycling-speed")?.value,
    ).toBe("24.1");
    expect(
      container.querySelector('[data-testid="kcal-per-distance"]')?.textContent,
    ).toBe("31 kcal/km");
  });

  it("switches to Power Meter mode with keyboard arrow navigation and computes kJ & efficiency range", async () => {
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
    expect(
      container.querySelector('[data-testid="power-kj"]')?.textContent,
    ).toBe("648 kJ");
    expect(
      container.querySelector('[data-testid="power-kcal"]')?.textContent,
    ).toBe("645 kcal");
    expect(
      container.querySelector('[data-testid="power-range"]')?.textContent,
    ).toBe("620–704 kcal");
    expect(window.location.search).toBe("?mode=power&watts=180&min=60");
  });

  it("hydrates power meter URL query state without flashing search and preserves history.state on edits", async () => {
    const historyState = { from: "shared-link" };
    window.history.replaceState(
      historyState,
      "",
      "/cycling-calorie-calculator?mode=power&watts=200&min=90&eff=22",
    );
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <CyclingCalorieCalculatorClient />
        </NextIntlClientProvider>,
      );
    });

    // Hydration must not overwrite or briefly clear the shared URL query on frame 1
    expect(replaceStateSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?mode=power&watts=200&min=90&eff=22");

    expect(
      container.querySelector<HTMLInputElement>("#cycling-watts")?.value,
    ).toBe("200");
    expect(
      container.querySelector<HTMLInputElement>("#cycling-power-duration")?.value,
    ).toBe("90");
    // 200 W * 5400 s / 1000 = 1080 kJ; 1080 / (4.184 * 0.22) = 1173.3 kcal
    expect(
      container.querySelector('[data-testid="power-kj"]')?.textContent,
    ).toBe("1,080 kJ");
    expect(
      container.querySelector('[data-testid="power-kcal"]')?.textContent,
    ).toBe("1,173 kcal");

    await typeInto("cycling-watts", "250");
    expect(replaceStateSpy).toHaveBeenCalledWith(
      historyState,
      "",
      "/cycling-calorie-calculator?mode=power&watts=250&min=90&eff=22",
    );
    expect(window.location.search).toBe("?mode=power&watts=250&min=90&eff=22");
    replaceStateSpy.mockRestore();
  });

  it("clamps converted boundary values on unit toggle so the result card stays populated", async () => {
    await renderCalculator();

    const kmhButton =
      container.querySelector<HTMLButtonElement>("#speed-unit-kmh")!;
    const mphButton =
      container.querySelector<HTMLButtonElement>("#speed-unit-mph")!;
    const kgButton =
      container.querySelector<HTMLButtonElement>("#weight-unit-kg")!;
    const lbsButton =
      container.querySelector<HTMLButtonElement>("#weight-unit-lbs")!;

    // 3 mph -> 4.8 km/h clamps to 5 km/h (minimum valid km/h)
    await typeInto("cycling-speed", "3");
    await act(async () => kmhButton.click());
    expect(
      container.querySelector<HTMLInputElement>("#cycling-speed")?.value,
    ).toBe("5");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("kcal");

    // 35 mph -> 56.3 km/h clamps to 56 km/h (maximum valid km/h)
    await act(async () => mphButton.click());
    await typeInto("cycling-speed", "35");
    await act(async () => kmhButton.click());
    expect(
      container.querySelector<HTMLInputElement>("#cycling-speed")?.value,
    ).toBe("56");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("kcal");

    // 205 kg -> 452 lbs clamps to 450 lbs (maximum valid lbs)
    await act(async () => kgButton.click());
    await typeInto("cycling-weight", "205");
    await act(async () => lbsButton.click());
    expect(
      container.querySelector<HTMLInputElement>("#cycling-weight")?.value,
    ).toBe("450");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("kcal");
  });

  it("gates validation on blur and keeps aria-invalid synced with rendered errors", async () => {
    await renderCalculator();

    const weightInput = () =>
      container.querySelector<HTMLInputElement>("#cycling-weight")!;
    const weightError = () => container.querySelector("#cycling-weight-error");

    // Typing "1" mid-edit must not show premature error or aria-invalid="true"
    await typeInto("cycling-weight", "1");
    expect(weightError()).toBeNull();
    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBe(
      "cycling-weight-hint",
    );

    // Blurring an out-of-range value reveals the error and syncs aria-invalid + aria-describedby
    await blurInput("cycling-weight");
    expect(weightError()?.textContent).toBe(
      en.cyclingCalorieCalculator.client.fields.weight.errorLbs,
    );
    expect(weightInput().getAttribute("aria-invalid")).toBe("true");
    expect(weightInput().getAttribute("aria-describedby")).toBe(
      "cycling-weight-hint cycling-weight-error",
    );

    // Re-typing clears the error immediately until next blur
    await typeInto("cycling-weight", "170");
    expect(weightError()).toBeNull();
    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBe(
      "cycling-weight-hint",
    );
  });
});

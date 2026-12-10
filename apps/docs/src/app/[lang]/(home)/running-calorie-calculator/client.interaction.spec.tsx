// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { RunningCalorieClient } from "./client";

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

async function renderCalculator(
  search = "",
  historyState: unknown = { preserved: "router-state" },
) {
  window.history.replaceState(
    historyState,
    "",
    `/running-calorie-calculator${search}`,
  );
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <RunningCalorieClient />
      </NextIntlClientProvider>,
    );
  });
}

async function typeInto(id: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
  expect(input, `Missing input #${id}`).not.toBeNull();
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

async function clickTab(label: string) {
  const tabs = [
    ...container.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  ];
  const target = tabs.find((tab) => tab.textContent?.trim() === label);
  expect(target, `Missing tab "${label}"`).toBeDefined();
  await act(async () => {
    target!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0 }),
    );
    target!.click();
  });
}

async function clickButtonByText(text: string) {
  const buttons = [...container.querySelectorAll<HTMLButtonElement>("button")];
  const target = buttons.find((button) => button.textContent?.trim() === text);
  expect(target, `Missing button "${text}"`).toBeDefined();
  await act(async () => {
    target!.click();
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

describe("RunningCalorieClient interactions", () => {
  it("renders default prefilled 70 kg / 5K / 5:30/km calculation immediately without empty state", async () => {
    await renderCalculator();

    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("384");
    expect(
      container.querySelector('[data-testid="net-kcal"]')?.textContent,
    ).toContain("350");
    expect(
      container.querySelector('[data-testid="summary-duration"]')?.textContent,
    ).toBe("27:30");
    expect(
      container.querySelector('[data-testid="carbs-burned"]')?.textContent,
    ).toContain("67");
    expect(
      container.querySelector('[data-testid="fueling-headline"]')?.textContent,
    ).toContain("No mid-run gels");
    expect(window.location.search).toBe("");
  });

  it("applies Half Marathon and Marathon race presets and updates fueling guidance", async () => {
    await renderCalculator();

    await clickButtonByText("Half Marathon");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("1,619");
    expect(
      container.querySelector('[data-testid="carbs-burned"]')?.textContent,
    ).toContain("283");
    expect(
      container.querySelector('[data-testid="fueling-headline"]')?.textContent,
    ).toContain("60 g carbs/hr");

    await clickButtonByText("Marathon");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("3,238");
    expect(
      container.querySelector('[data-testid="net-kcal"]')?.textContent,
    ).toContain("2,954");
    expect(
      container.querySelector('[data-testid="fueling-headline"]')?.textContent,
    ).toContain("75 g carbs/hr");
    expect(window.location.search).toContain("d=42.195");
  });

  it("switches to Duration + Pace mode and applies incline grade and elevation gain", async () => {
    await renderCalculator();

    await clickTab("By Duration + Pace");
    expect(
      container.querySelector<HTMLInputElement>("#running-duration")?.value,
    ).toBe("30");
    expect(window.location.search).toContain("mode=duration");

    // 60 min at 5:00/km (70 kg) with 5% grade -> 1,103 gross kcal (1,102.5)
    await clickButtonByText("60 min");
    await typeInto("running-pace-min", "5");
    await typeInto("running-pace-sec", "00");
    await clickButtonByText("Hilly 5%");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("1,103");
    expect(
      container.querySelector('[data-testid="net-kcal"]')?.textContent,
    ).toContain("1,029");
    expect(
      container.querySelector('[data-testid="fueling-headline"]')?.textContent,
    ).toContain("30 g carbs/hr");

    // Switch terrain to Elevation gain -> auto-converts 5% over 12 km = 600 m
    const elevModeBtn = container.querySelector<HTMLButtonElement>(
      "#running-terrain-mode-elevation",
    )!;
    await act(async () => elevModeBtn.click());
    expect(
      container.querySelector<HTMLInputElement>("#running-elevation")?.value,
    ).toBe("600");
    expect(window.location.search).toContain("tm=elevation");
  });

  it("clamps extreme boundary values cleanly when toggling weight, distance, and pace units", async () => {
    await renderCalculator();

    // Extreme max kg (250) -> lbs clamps to 551 (valid, never invalid)
    await typeInto("running-weight", "250");
    const lbsBtn = container.querySelector<HTMLButtonElement>(
      "#running-weight-unit-lbs",
    )!;
    await act(async () => lbsBtn.click());
    expect(
      container.querySelector<HTMLInputElement>("#running-weight")?.value,
    ).toBe("551");
    expect(container.querySelector('[data-testid="gross-kcal"]')).not.toBeNull();

    // Extreme max km (250) -> mi clamps to 155 (valid, never invalid)
    await typeInto("running-distance", "250");
    const miBtn = container.querySelector<HTMLButtonElement>(
      "#running-distance-unit-mi",
    )!;
    await act(async () => miBtn.click());
    expect(
      container.querySelector<HTMLInputElement>("#running-distance")?.value,
    ).toBe("155");
    expect(container.querySelector('[data-testid="gross-kcal"]')).not.toBeNull();

    // Extreme slowest km pace (15:00/km) -> min/mi clamps to 24:00/mi (valid)
    await typeInto("running-pace-min", "15");
    await typeInto("running-pace-sec", "00");
    const paceMiBtn = container.querySelector<HTMLButtonElement>(
      "#running-pace-unit-mi",
    )!;
    await act(async () => paceMiBtn.click());
    expect(
      container.querySelector<HTMLInputElement>("#running-pace-min")?.value,
    ).toBe("24");
    expect(
      container.querySelector<HTMLInputElement>("#running-pace-sec")?.value,
    ).toBe("00");
    expect(container.querySelector('[data-testid="gross-kcal"]')).not.toBeNull();
  });

  it("hydrates query params without clearing URL on frame 1 and preserves window.history.state", async () => {
    const initialState = { nextRouterKey: "keep-me" };
    const replaceSpy = vi.spyOn(window.history, "replaceState");

    await renderCalculator("?w=155&wu=lbs&d=10&du=km&pm=5&ps=00", initialState);

    expect(
      container.querySelector<HTMLInputElement>("#running-weight")?.value,
    ).toBe("155");
    expect(
      container.querySelector<HTMLInputElement>("#running-distance")?.value,
    ).toBe("10");

    // Calls after the test helper's initial replaceState must never wipe the query string
    const callsAfterMount = replaceSpy.mock.calls.slice(1);
    for (const [stateArg, , url] of callsAfterMount) {
      expect(String(url)).not.toBe("/running-calorie-calculator");
      expect(stateArg).toEqual(initialState);
    }

    // Mutating state preserves window.history.state in replaceState
    await clickButtonByText("Hilly 5%");
    const lastCall = replaceSpy.mock.calls.at(-1)!;
    expect(lastCall[0]).toEqual(initialState);
    expect(String(lastCall[2])).toContain("g=5");
    replaceSpy.mockRestore();
  });

  it("gates validation on blur and keeps aria-invalid strictly synced with rendered errors", async () => {
    await renderCalculator();

    const weightInput = () =>
      container.querySelector<HTMLInputElement>("#running-weight")!;
    const weightError = () => container.querySelector("#running-weight-error");

    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBeNull();
    expect(weightError()).toBeNull();

    // Typing invalid value before blur must NOT set aria-invalid="true" or render error
    await typeInto("running-weight", "12");
    expect(weightError()).toBeNull();
    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBeNull();

    // Blur commits invalid value -> renders #running-weight-error and sets aria-invalid="true"
    await blurInput("running-weight");
    expect(weightError()?.textContent).toContain("30");
    expect(weightInput().getAttribute("aria-invalid")).toBe("true");
    expect(weightInput().getAttribute("aria-describedby")).toBe(
      "running-weight-error",
    );

    // Fixing value immediately clears error and restores valid calculation
    await typeInto("running-weight", "70");
    expect(weightError()).toBeNull();
    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBeNull();
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("384");
  });
});

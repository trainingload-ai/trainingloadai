// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { WalkingCalorieClient } from "./client";

const capture = vi.hoisted(() => vi.fn());
vi.mock("@/lib/posthog-client", () => ({
  isPostHogEnabled: () => true,
  capturePostHogEvent: capture,
}));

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
    `/walking-calorie-calculator${search}`,
  );
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <WalkingCalorieClient stepsCalculatorHref="/steps-to-miles-calculator" />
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

async function clickTab(label: string) {
  const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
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
  capture.mockClear();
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

describe("WalkingCalorieClient interactions", () => {
  it("attributes an instant result to walking and never to running pace", async () => {
    await renderCalculator();
    expect(capture.mock.calls.map(([name, props]) => [name, props.tool_id])).toEqual([
      ["tool_started", "walking_calorie_calculator"],
      ["tool_completed", "walking_calorie_calculator"],
    ]);
  });

  it("renders default prefilled Distance calculation immediately without empty state", async () => {
    await renderCalculator();

    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("239");
    expect(
      container.querySelector('[data-testid="net-kcal"]')?.textContent,
    ).toContain("170");
    expect(
      container.querySelector('[data-testid="estimated-duration"]')?.textContent,
    ).toContain("56 min");
    expect(
      container.querySelector('[data-testid="estimated-steps"]')?.textContent,
    ).toContain("6,706");
    expect(window.location.search).toBe("");
  });

  it("switches across Time and Steps tabs and updates URL query cleanly", async () => {
    await renderCalculator();

    await clickTab("Time");
    expect(
      container.querySelector<HTMLInputElement>("#walking-duration")?.value,
    ).toBe("45");
    expect(window.location.search).toContain("mode=time");

    await clickTab("Steps");
    expect(
      container.querySelector<HTMLInputElement>("#walking-steps")?.value,
    ).toBe("10000");
    // 10,000 steps (0.72m stride) at 3.2 mph for 155 lbs -> 356 gross, 253 net
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("356");
    expect(window.location.search).toContain("mode=steps");
  });

  it("applies incline grade presets and rucking backpack weight accurately", async () => {
    await renderCalculator();

    await clickButtonByText("Steep Uphill 8%");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("483");

    await clickButtonByText("20 lbs");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("546");
    expect(
      container.querySelector('[data-testid="net-kcal"]')?.textContent,
    ).toContain("468");
    expect(window.location.search).toContain("g=8");
    expect(window.location.search).toContain("pk=20");
  });

  it("hydrates query params without clearing window.location.search on frame 1 and converts lbs/kg", async () => {
    const replaceSpy = vi.spyOn(window.history, "replaceState");
    await renderCalculator("?mode=distance&w=150&d=3.0&sp=3.2&g=0&pk=0");
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("231");

    // Initial hydration must never flash-clear the shared query URL to bare path
    const callsAfterMount = replaceSpy.mock.calls.slice(1);
    for (const [, , url] of callsAfterMount) {
      expect(String(url)).not.toBe("/walking-calorie-calculator");
    }
    replaceSpy.mockRestore();

    const kgButton = container.querySelector<HTMLButtonElement>(
      "#walking-weight-unit-kg",
    )!;
    await act(async () => kgButton.click());
    expect(window.location.search).toContain("wu=kg");
    expect(
      container.querySelector<HTMLInputElement>("#walking-weight")?.value,
    ).toBe("68");
  });

  it("gates validation on blur and keeps aria-invalid strictly synced with rendered errors", async () => {
    await renderCalculator();

    const weightInput = () =>
      container.querySelector<HTMLInputElement>("#walking-weight")!;
    const weightError = () => container.querySelector("#walking-weight-error");

    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBeNull();
    expect(weightError()).toBeNull();

    // Typing an invalid intermediate value before blur must NOT flash error or set aria-invalid="true"
    await typeInto("walking-weight", "10");
    expect(weightError()).toBeNull();
    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBeNull();

    // After blur, error text renders and aria-invalid + aria-describedby synchronize
    await blurInput("walking-weight");
    expect(weightError()?.textContent).toContain("66");
    expect(weightInput().getAttribute("aria-invalid")).toBe("true");
    expect(weightInput().getAttribute("aria-describedby")).toBe(
      "walking-weight-error",
    );

    // Correcting the input clears the error state immediately
    await typeInto("walking-weight", "155");
    expect(weightError()).toBeNull();
    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBeNull();
    expect(
      container.querySelector('[data-testid="gross-kcal"]')?.textContent,
    ).toContain("239");
  });
});

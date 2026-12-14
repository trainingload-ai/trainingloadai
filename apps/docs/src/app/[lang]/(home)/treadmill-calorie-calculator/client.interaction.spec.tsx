// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { TreadmillCalorieClient } from "./client";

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
}

async function renderClient(search = "") {
  window.history.replaceState(null, "", `/treadmill-calorie-calculator${search}`);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <TreadmillCalorieClient />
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

async function choose(groupLabel: string, optionLabel: string) {
  const group = container.querySelector(`[aria-label="${groupLabel}"]`)!;
  const button = Array.from(
    group.querySelectorAll<HTMLButtonElement>("button"),
  ).find((btn) => btn.textContent === optionLabel)!;
  await act(async () => button.click());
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

describe("TreadmillCalorieClient interactions", () => {
  it("prefills the 12-3-30 workout at 70 kg and renders exact gross, net, and VO2 values", async () => {
    await renderClient();

    expect(
      container.querySelector('[data-testid="gross-calories-value"]')
        ?.textContent,
    ).toBe("304 kcal");
    expect(
      container.querySelector('[data-testid="net-calories-value"]')
        ?.textContent,
    ).toBe("267 kcal");
    expect(
      container.querySelector('[data-testid="vo2-value"]')?.textContent,
    ).toBe("28.9 ml/kg/min");

    const presetBtn = container.querySelector('[data-preset="12-3-30"]')!;
    expect(presetBtn.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("20%–35%");
    expect(
      container.querySelector('a[href="/treadmill-pace-calculator"]'),
    ).not.toBeNull();
  });

  it("applies presets and updates gross/net output and active state", async () => {
    await renderClient();

    const runPreset = container.querySelector<HTMLButtonElement>(
      '[data-preset="easy-5k-run"]',
    )!;
    await act(async () => runPreset.click());

    expect(runPreset.getAttribute("aria-pressed")).toBe("true");
    expect(
      container.querySelector<HTMLInputElement>("#treadmill-speed-input")?.value,
    ).toBe("6");
    expect(
      container.querySelector<HTMLInputElement>("#treadmill-incline-input")
        ?.value,
    ).toBe("1");
    expect(
      container.querySelector<HTMLInputElement>("#treadmill-duration-input")
        ?.value,
    ).toBe("31");
    // 6.0 mph @ 1% for 31 min at 70 kg -> VO2 37.135 -> Gross 403 kcal, Net 365 kcal
    expect(
      container.querySelector('[data-testid="gross-calories-value"]')
        ?.textContent,
    ).toBe("403 kcal");
    expect(
      container.querySelector('[data-testid="net-calories-value"]')
        ?.textContent,
    ).toBe("365 kcal");
  });

  it("preserves exact calories across kg/lbs and mph/km/h toggles", async () => {
    await renderClient();
    const initialGross = container.querySelector(
      '[data-testid="gross-calories-value"]',
    )?.textContent;
    const initialNet = container.querySelector(
      '[data-testid="net-calories-value"]',
    )?.textContent;

    await choose("Weight unit", "lbs");
    await choose("Speed unit", "km/h");

    expect(
      container.querySelector('[data-testid="gross-calories-value"]')
        ?.textContent,
    ).toBe(initialGross);
    expect(
      container.querySelector('[data-testid="net-calories-value"]')
        ?.textContent,
    ).toBe(initialNet);
  });

  it("supports manual Walk / Run mode override", async () => {
    await renderClient();
    await typeInto("treadmill-speed-input", "4.0");
    await typeInto("treadmill-incline-input", "0");

    // 4.0 mph in Auto -> Run equation
    const autoGross = container.querySelector(
      '[data-testid="gross-calories-value"]',
    )?.textContent;

    await choose("Walk or run equation mode", "Walk");
    const walkGross = container.querySelector(
      '[data-testid="gross-calories-value"]',
    )?.textContent;

    expect(walkGross).not.toBe(autoGross);
    expect(walkGross).toBe("149 kcal");
  });

  it("gates validation errors on blur and keeps aria-invalid synced with error elements", async () => {
    await renderClient();

    const weightInput = () =>
      container.querySelector<HTMLInputElement>("#treadmill-weight-input")!;
    const weightError = () => container.querySelector("#treadmill-weight-error");

    await typeInto("treadmill-weight-input", "5");
    expect(weightError()).toBeNull();
    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBeNull();

    await blurInput("treadmill-weight-input");
    expect(weightError()?.textContent).toBe(
      en.treadmillCalorieCalculator.client.errors.weight,
    );
    expect(weightInput().getAttribute("aria-invalid")).toBe("true");
    expect(weightInput().getAttribute("aria-describedby")).toBe(
      "treadmill-weight-error",
    );

    // Re-typing clears premature error state until next blur
    await typeInto("treadmill-weight-input", "75");
    expect(weightError()).toBeNull();
    expect(weightInput().getAttribute("aria-invalid")).toBe("false");
    expect(weightInput().getAttribute("aria-describedby")).toBeNull();
  });

  it("hydrates and serializes URL query parameters", async () => {
    await renderClient("?w=155&wu=lbs&s=6&inc=1&min=31&mode=run");

    expect(
      container.querySelector<HTMLInputElement>("#treadmill-weight-input")
        ?.value,
    ).toBe("155");
    expect(
      container.querySelector<HTMLInputElement>("#treadmill-speed-input")?.value,
    ).toBe("6");
    expect(
      container.querySelector('[data-testid="gross-calories-value"]')
        ?.textContent,
    ).toBe("405 kcal");

    await typeInto("treadmill-duration-input", "40");
    expect(window.location.search).toContain("min=40");
    expect(window.location.search).toContain("wu=lbs");
  });

  it("accepts exact advertised min and max bounds in both metric and imperial modes without erroring", async () => {
    await renderClient();

    const weightInput = () =>
      container.querySelector<HTMLInputElement>("#treadmill-weight-input")!;
    const speedInput = () =>
      container.querySelector<HTMLInputElement>("#treadmill-speed-input")!;
    const grossText = () =>
      container.querySelector('[data-testid="gross-calories-value"]')
        ?.textContent;

    // Metric weight bounds (kg): 30 to 250
    expect(weightInput().min).toBe("30");
    expect(weightInput().max).toBe("250");
    for (const bound of ["30", "250"]) {
      await typeInto("treadmill-weight-input", bound);
      await blurInput("treadmill-weight-input");
      expect(container.querySelector("#treadmill-weight-error")).toBeNull();
      expect(weightInput().getAttribute("aria-invalid")).toBe("false");
      expect(grossText()).toMatch(/\d+ kcal$/);
    }

    // Imperial weight bounds (lbs): 67 to 551
    await choose("Weight unit", "lbs");
    expect(weightInput().min).toBe("67");
    expect(weightInput().max).toBe("551");
    expect(en.treadmillCalorieCalculator.client.errors.weight).toContain(
      "67 to 551 lbs",
    );
    for (const bound of ["67", "551"]) {
      await typeInto("treadmill-weight-input", bound);
      await blurInput("treadmill-weight-input");
      expect(container.querySelector("#treadmill-weight-error")).toBeNull();
      expect(weightInput().getAttribute("aria-invalid")).toBe("false");
      expect(grossText()).toMatch(/\d+ kcal$/);
    }

    // Outside imperial weight bounds (66 / 552) should report validation error
    await typeInto("treadmill-weight-input", "66");
    await blurInput("treadmill-weight-input");
    expect(container.querySelector("#treadmill-weight-error")?.textContent).toBe(
      en.treadmillCalorieCalculator.client.errors.weight,
    );
    await typeInto("treadmill-weight-input", "552");
    await blurInput("treadmill-weight-input");
    expect(container.querySelector("#treadmill-weight-error")?.textContent).toBe(
      en.treadmillCalorieCalculator.client.errors.weight,
    );
    // Restore valid weight before testing speed bounds
    await typeInto("treadmill-weight-input", "155");
    await blurInput("treadmill-weight-input");

    // Imperial speed bounds (mph): 0.5 to 15.5
    expect(speedInput().min).toBe("0.5");
    expect(speedInput().max).toBe("15.5");
    for (const bound of ["0.5", "15.5"]) {
      await typeInto("treadmill-speed-input", bound);
      await blurInput("treadmill-speed-input");
      expect(container.querySelector("#treadmill-speed-error")).toBeNull();
      expect(speedInput().getAttribute("aria-invalid")).toBe("false");
      expect(grossText()).toMatch(/\d+ kcal$/);
    }

    // Metric speed bounds (km/h): 0.9 to 24.9
    await choose("Speed unit", "km/h");
    expect(speedInput().min).toBe("0.9");
    expect(speedInput().max).toBe("24.9");
    expect(en.treadmillCalorieCalculator.client.errors.speed).toContain(
      "0.9 to 24.9 km/h",
    );
    for (const bound of ["0.9", "24.9"]) {
      await typeInto("treadmill-speed-input", bound);
      await blurInput("treadmill-speed-input");
      expect(container.querySelector("#treadmill-speed-error")).toBeNull();
      expect(speedInput().getAttribute("aria-invalid")).toBe("false");
      expect(grossText()).toMatch(/\d+ kcal$/);
    }

    // Outside metric speed bounds (0.8 / 25.0) should report validation error
    await typeInto("treadmill-speed-input", "0.8");
    await blurInput("treadmill-speed-input");
    expect(container.querySelector("#treadmill-speed-error")?.textContent).toBe(
      en.treadmillCalorieCalculator.client.errors.speed,
    );
    await typeInto("treadmill-speed-input", "25.0");
    await blurInput("treadmill-speed-input");
    expect(container.querySelector("#treadmill-speed-error")?.textContent).toBe(
      en.treadmillCalorieCalculator.client.errors.speed,
    );
  });
});

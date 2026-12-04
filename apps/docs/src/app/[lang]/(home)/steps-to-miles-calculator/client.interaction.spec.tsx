// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StepsToMilesClient } from "./client";

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <StepsToMilesClient blog5kHref="/blog/how-many-miles-is-5000-steps" />,
    ),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function choose(group: string, label: string) {
  const scope = container.querySelector(`[aria-label="${group}"]`)!;
  const button = Array.from(
    scope.querySelectorAll<HTMLButtonElement>("button"),
  ).find((node) => node.textContent === label)!;
  await act(async () => button.click());
}

async function fill(id: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function metric(label: string) {
  return Array.from(container.querySelectorAll("span")).find(
    (node) => node.textContent === label,
  )!.nextElementSibling!.textContent;
}

async function reverse() {
  const group = container.querySelector('[aria-label="Conversion direction"]')!;
  await act(async () =>
    group.querySelectorAll<HTMLButtonElement>("button")[1].click(),
  );
}

it("converts a hidden measured step length when switching units", async () => {
  await choose("Height and step length unit", "cm");
  await choose("Step length source", "Custom");
  expect(metric("Distance (Miles)")).toBe("2.21 mi");
});

it("uses a measured 20 cm step and never substitutes height for an empty Custom input", async () => {
  await choose("Height and step length unit", "cm");
  await choose("Step length source", "Custom");
  await fill("custom-step-input", "20");
  expect(metric("Kilometers")).toBe("1.00 km");
  await fill("custom-step-input", "");
  expect(metric("Distance (Miles)")).toBe("—");
  expect(container.querySelector('[role="alert"]')).toBeNull();
  await act(async () =>
    container
      .querySelector<HTMLInputElement>("#custom-step-input")!
      .dispatchEvent(new FocusEvent("focusout", { bubbles: true })),
  );
  expect(
    container.querySelector("#custom-step-input")?.getAttribute("aria-invalid"),
  ).toBe("true");
});

it("keeps the same physical target when switching miles and kilometers", async () => {
  await reverse();
  await fill("distance-input", "1");
  const steps = metric("Estimated Steps");
  await choose("Distance unit", "km");
  expect(metric("Estimated Steps")).toBe(steps);
});

it("does not display a positive target as zero after a unit change", async () => {
  await reverse();
  await fill("distance-input", "0.001");
  const steps = metric("Estimated Steps");
  await choose("Distance unit", "km");
  expect(
    Number(container.querySelector<HTMLInputElement>("#distance-input")!.value),
  ).toBeGreaterThan(0);
  expect(metric("Estimated Steps")).toBe(steps);
});

it("preserves height and weight through display unit changes", async () => {
  await choose("Height and step length unit", "cm");
  await fill("height-cm-input", "171.2");
  const distance = metric("Distance (Miles)");
  const calories = metric("Calories Burned");
  await choose("Height and step length unit", "ft / in");
  expect(metric("Distance (Miles)")).toBe(distance);
  await choose("Weight unit", "kg");
  expect(metric("Calories Burned")).toBe(calories);
});

it("retains the calculation when changing conversion direction", async () => {
  await fill("steps-count-input", "10000");
  await reverse();
  expect(metric("Estimated Steps")).toBe("10,000");
});

it("sets native weight constraints for kilograms", async () => {
  await choose("Weight unit", "kg");
  await fill("weight-input", "50");
  expect(
    container.querySelector<HTMLInputElement>("#weight-input")!.validity.valid,
  ).toBe(true);
});

it.each([20, 250])(
  "keeps the %s cm measured-step boundary editable after conversion",
  async (centimeters) => {
    await choose("Height and step length unit", "cm");
    await choose("Step length source", "Custom");
    await fill("custom-step-input", String(centimeters));
    await choose("Height and step length unit", "ft / in");
    const input =
      container.querySelector<HTMLInputElement>("#custom-step-input")!;
    expect(input.validity.valid).toBe(true);
    await fill("custom-step-input", input.value);
    expect(metric("Distance (Miles)")).not.toBe("—");
  },
);

it.each([120, 240])(
  "keeps the %s cm height boundary editable after conversion",
  async (centimeters) => {
    await choose("Height and step length unit", "cm");
    await fill("height-cm-input", String(centimeters));
    await choose("Height and step length unit", "ft / in");
    const input =
      container.querySelector<HTMLInputElement>("#height-in-input")!;
    expect(input.validity.valid).toBe(true);
    await fill("height-in-input", input.value);
    expect(metric("Distance (Miles)")).not.toBe("—");
  },
);

it.each([30, 250])(
  "keeps the %s kg weight boundary editable after conversion",
  async (kilograms) => {
    await choose("Weight unit", "kg");
    await fill("weight-input", String(kilograms));
    await choose("Weight unit", "lbs");
    const input = container.querySelector<HTMLInputElement>("#weight-input")!;
    expect(input.validity.valid).toBe(true);
    await fill("weight-input", input.value);
    expect(metric("Calories Burned")).not.toBe("—");
  },
);

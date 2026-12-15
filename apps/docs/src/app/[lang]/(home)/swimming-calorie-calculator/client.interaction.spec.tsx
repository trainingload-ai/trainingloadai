// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { SwimmingCalorieCalculatorClient } from "./client";
import {
  defaults,
  evaluateSwim,
  readSwimInputs,
  swimSearch,
} from "./swim-inputs";

let root: Root;
let container: HTMLDivElement;
const route = "/swimming-calorie-calculator";
const historyState = { key: "preserved" };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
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

async function render(search = "") {
  window.history.replaceState(historyState, "", route + search);
  await act(async () =>
    root.render(
      <NextIntlClientProvider
        locale="en"
        messages={{
          swimmingCalorieCalculator: {
            client: en.swimmingCalorieCalculator.client,
          },
        }}
        timeZone="UTC"
      >
        <SwimmingCalorieCalculatorClient />
      </NextIntlClientProvider>,
    ),
  );
}
const field = (name: string) =>
  container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
async function type(name: string, value: string) {
  const el = field(name);
  await act(async () => {
    el.focus();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function click(label: string) {
  const button = Array.from(container.querySelectorAll("button")).find(
    (el) => el.textContent === label,
  )!;
  await act(async () => {
    button.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0 }),
    );
    button.click();
  });
}
describe("swim inputs", () => {
  it("renders the default, switches to pool laps, and resets the URL without losing history state", async () => {
    await render();
    expect(window.location.search).toBe("");
    expect(container.textContent).toContain("320 kcal");
    expect(field("minutes").value).toBe("45");
    await click("By Laps / Pool Distance");
    expect(container.textContent).toContain("1,500 m · 60 lengths · 30 min");
    expect(container.textContent).toContain("213 kcal");
    expect(container.textContent).toContain("176 kcal");
    expect(container.textContent).toContain("14.2 kcal");
    expect(container.textContent).toContain("3.6 kcal");
    await click("Distance");
    expect(field("amount").value).toBe("1500");
    await click("25 yd");
    expect(container.textContent).toContain("Pace per 100 yd");
    expect(container.textContent).toContain("Per 100 yd");
    expect(window.location.search).toContain("distance=1500");
    await click("Reset");
    expect(window.location.search).toBe("");
    expect(window.history.state).toEqual(historyState);
  });
  it("restores a shared pool, pace, stroke and weight before synchronizing edits", async () => {
    await render(
      "?mode=laps&pool=50m&lengths=30&pace=1%3A45&stroke=butterfly&unit=lbs&weight=160&utm_source=test#calculator",
    );
    expect(field("weight").value).toBe("160");
    expect(field("pace").value).toBe("1:45");
    expect(container.textContent).toContain("13.8 MET");
    expect(container.textContent).toContain("26.25 min");
    await type("amount", "40");
    expect(window.location.search).toContain("lengths=40");
    expect(window.location.search).toContain("utm_source=test");
    expect(window.location.hash).toBe("#calculator");
    expect(window.history.state).toEqual(historyState);
  });
  it("uses identical numeric bounds for conversion, error text and native range validation", async () => {
    await render();
    await type("weight", "29");
    expect(field("weight").getAttribute("aria-invalid")).toBe("false");
    await act(async () => field("weight").blur());
    expect(field("weight").getAttribute("aria-invalid")).toBe("true");
    expect(
      document.getElementById(field("weight").getAttribute("aria-describedby")!)
        ?.textContent,
    ).toContain("30 to 250 kg");
    await click("lb");
    const weight = field("weight");
    expect(weight.min).toBe(String(30 / 0.45359237));
    expect(weight.max).toBe(String(250 / 0.45359237));
    expect(weight.value).toBe(weight.min);
    expect(weight.checkValidity()).toBe(true);
    await type("weight", "555");
    await act(async () => weight.blur());
    expect(container.textContent).toContain(
      weight.min + " to " + weight.max + " lb",
    );
    await click("kg");
    expect(weight.value).toBe("250");
    expect(weight.getAttribute("aria-invalid")).toBe("false");
    expect(weight.hasAttribute("aria-describedby")).toBe(false);
    await click("lb");
    expect(weight.value).toBe(weight.max);
  });
  it.each([
    ["minutes", "481"],
    ["amount", "1.5"],
    ["pace", "1:65"],
  ])("waits for blur to announce invalid %s", async (name, value) => {
    await render(name === "minutes" ? "" : "?mode=laps");
    await type(name, value);
    const el = field(name);
    expect(el.getAttribute("aria-invalid")).toBe("false");
    await act(async () => el.blur());
    expect(el.getAttribute("aria-invalid")).toBe("true");
    expect(el.getAttribute("aria-describedby")).toContain("-error");
    expect(container.querySelector('[aria-live="polite"]')).toBeTruthy();
    await type(name, name === "pace" ? "2:00" : "60");
    expect(el.getAttribute("aria-invalid")).toBe("false");
    expect(el.getAttribute("aria-describedby") ?? "").not.toContain("-error");
  });
  it("guards metric distance, pace, duration, URL defaults and invalid combinations", () => {
    const swim = { ...defaults, mode: "laps", measure: "distance" } as const;
    for (const value of ["0", "481", ""])
      expect(evaluateSwim({ ...defaults, minutes: value }).result).toBeNull();
    for (const value of ["1", "480"])
      expect(evaluateSwim({ ...defaults, minutes: value }).result).toBeTruthy();
    for (const value of ["24", "20001"])
      expect(evaluateSwim({ ...swim, amount: value }).invalid.amount).toBe(
        true,
      );
    for (const value of ["0:49", "6:01", "361", "1:60", "0:5"])
      expect(
        evaluateSwim({ ...swim, amount: "500", pace: value }).result,
      ).toBeNull();
    for (const value of ["0:50", "360", "6:00"])
      expect(
        evaluateSwim({ ...swim, amount: "500", pace: value }).result,
      ).toBeTruthy();
    expect(
      evaluateSwim({ ...swim, amount: "25", pace: "4:00" }).result?.durationMin,
    ).toBe(1);
    expect(
      evaluateSwim({ ...swim, amount: "20000", pace: "2:00" }).result
        ?.durationMin,
    ).toBe(400);
    expect(
      evaluateSwim({ ...swim, amount: "20000", pace: "6:00" }).durationError,
    ).toBe(true);
    expect(
      readSwimInputs(
        new URLSearchParams("stroke=constructor&pool=__proto__&minutes=0"),
      ),
    ).toEqual(defaults);
    expect(swimSearch(defaults, "?mode=laps&lengths=100")).toBe("");
  });
});

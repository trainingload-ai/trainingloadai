// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { HrvBaseline } from "./HrvBaseline";

const copy = en.hrvNumbersByAge.checker;
let root: Root;
const input = (name: string) =>
  document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
const result = () => document.querySelector('[role="status"]')!.textContent;

function enter(name: string, value: string) {
  const field = input(name);
  act(() => {
    field.focus();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={en}>
        <HrvBaseline />
      </NextIntlClientProvider>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it("labels the example and compares only matching readings", () => {
  expect(result()).toContain("-9.4%");
  expect(result()).toContain("37.9");
  for (const control of document.querySelectorAll("input,select")) {
    expect((control as HTMLInputElement).labels?.length).toBe(1);
  }
  act(() => input("matched").click());
  expect(result()).not.toContain("%");
  expect(result()).toContain(copy.noMatch);
  enter("baseline", "");
  expect(result()).toContain(copy.noBaseline);
  expect(input("baseline").required).toBe(false);
});

it.each([
  ["age", "35.5", copy.ageError],
  ["today", "", copy.readingError],
  ["baseline", "251", copy.baselineError],
])("shows an associated %s error only on blur", (name, bad, error) => {
  enter(name, bad);
  const field = input(name);
  expect(field.getAttribute("aria-invalid")).toBe("false");
  expect(result()).not.toContain("%");
  act(() => field.blur());
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(
    document.getElementById(field.getAttribute("aria-describedby")!)
      ?.textContent,
  ).toBe(error);
  enter(name, "30");
  expect(field.getAttribute("aria-invalid")).toBe("false");
  expect(field.hasAttribute("aria-describedby")).toBe(false);
});

it.each([
  ["sdnn", copy.sdnnNote],
  ["wearable", copy.wearableNote],
])(
  "clears readings on switching to %s and suppresses ECG comparisons",
  (method, note) => {
    const select = document.querySelector("select")!;
    act(() => {
      select.value = method;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(input("today").value).toBe("");
    expect(input("baseline").value).toBe("");
    enter("today", "58");
    enter("baseline", "50");
    expect(result()).toContain(note);
    expect(result()).not.toContain("37.9");
    expect(result()).not.toContain("%");
    act(() => input("matched").click());
    expect(result()).toContain("+16%");
    expect(location.search).toBe("");
    act(() => document.querySelector("button")!.click());
    expect(result()).toContain("-9.4%");
  },
);

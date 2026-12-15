// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

function overwriteSameText(name: string, text: string) {
  const field = input(name);
  const original = field.value;
  act(() => {
    field.focus();
    field.setSelectionRange(original.length - text.length, original.length);
  });
  expect(input("matched").checked).toBe(true);
  act(() => {
    field.setRangeText(text);
    field.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: text,
      }),
    );
  });
  expect(field.value).toBe(original);
  expect(input("matched").checked).toBe(false);
  expect(result()).toContain(copy.noMatch);
  expect(result()).not.toContain("%");
  expect(result()).not.toMatch(/[+-]\d+(?:\.\d+)? ms/);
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
  expect(
    document.querySelector('[role="status"]')?.getAttribute("aria-atomic"),
  ).toBe("true");
  expect(result()).toContain("-9.4%");
  expect(result()).toContain("37.9");
  for (const control of document.querySelectorAll("input,select")) {
    expect((control as HTMLInputElement).labels?.length).toBe(1);
  }
  act(() => input("matched").click());
  enter("today", "60");
  enter("today", "58");
  expect(input("matched").checked).toBe(false);
  expect(result()).not.toContain("%");
  expect(result()).toContain(copy.noMatch);
  enter("baseline", "");
  expect(result()).toContain(copy.noBaseline);
  expect(input("baseline").required).toBe(false);
});

describe.each(["initial", "restored"])("%s example", (start) => {
  it.each([
    ["today", "58"],
    ["baseline", "64"],
    ["today", "8"],
    ["baseline", "4"],
  ])("requires confirmation after overwriting %s with %s", (name, text) => {
    if (start === "restored") {
      enter("today", "42");
      act(() => document.querySelector("button")!.click());
    }
    expect(input("age").value).toBe("35");
    overwriteSameText(name, text);
    act(() => input("matched").click());
    expect(result()).toContain("-9.4%");
    expect(result()).toContain("-6 ms");
  });
});

it.each([
  ["today", "5"],
  ["baseline", "6"],
])("revokes manual confirmation after identical input in %s", (name, text) => {
  enter("today", "5");
  enter("baseline", "6");
  act(() => input("matched").click());
  expect(result()).toContain("-16.7%");
  enter("age", "64");
  expect(input("matched").checked).toBe(true);
  expect(result()).toContain("-16.7%");
  overwriteSameText(name, text);
  act(() => input("matched").click());
  expect(result()).toContain("-16.7%");
  expect(result()).toContain("-1 ms");
});

it.each(["initial", "restored"])(
  "does not reconfirm retyped readings from the %s example",
  (start) => {
    if (start === "restored") {
      enter("today", "42");
      act(() => document.querySelector("button")!.click());
    }
    const checkbox = input("matched");
    expect(checkbox.checked).toBe(true);
    expect(result()).toContain("-9.4%");
    enter("age", "64");
    expect(checkbox.checked).toBe(true);
    expect(result()).toContain("-9.4%");
    enter("today", "");
    expect(checkbox.checked).toBe(false);
    expect(result()).not.toContain("%");
    enter("baseline", "");
    enter("today", "58");
    for (const value of ["63", "64", "64.0"]) {
      enter("baseline", value);
      expect(checkbox.checked, value).toBe(false);
      expect(result(), value).toContain(copy.noMatch);
      expect(result(), value).not.toContain("%");
      expect(result(), value).not.toContain("-6 ms");
    }
    act(() => checkbox.click());
    expect(result()).toContain("-9.4%");
    expect(result()).toContain("-6 ms");
    enter("today", "");
    expect(checkbox.checked).toBe(false);
    expect(result()).not.toContain("%");
    enter("baseline", "");
    enter("today", "60");
    enter("baseline", "50");
    expect(checkbox.checked).toBe(false);
    expect(result()).toContain(copy.noMatch);
    expect(result()).not.toContain("%");
  },
);

it.each([
  ["today", "60"],
  ["baseline", "64.0"],
])(
  "requires fresh confirmation when replacing %s in a confirmed pair",
  (name, value) => {
    enter("baseline", "50");
    act(() => input("matched").click());
    expect(result()).toContain("+16%");
    enter(name, value);
    expect(input("matched").checked).toBe(false);
    expect(result()).toContain(copy.noMatch);
    expect(result()).not.toContain("%");
    expect(result()).not.toContain("+8 ms");
  },
);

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
  if (!input("matched").checked) act(() => input("matched").click());
  expect(result()).toContain(copy.invalid);
  expect(result()).not.toContain("%");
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
    enter("today", "60");
    act(() => input("matched").click());
    expect(result()).toContain("-6.3%");
    const select = document.querySelector("select")!;
    act(() => {
      select.value = method;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(input("today").value).toBe("");
    expect(input("baseline").value).toBe("");
    expect(input("matched").checked).toBe(false);
    enter("today", "58");
    enter("baseline", "50");
    expect(result()).toContain(note);
    expect(result()).not.toContain("37.9");
    expect(result()).not.toContain("%");
    act(() => input("matched").click());
    expect(result()).toContain("+16%");
    expect(location.search).toBe("");
    act(() => document.querySelector("button")!.click());
    expect(select.value).toBe("ecg");
    expect(input("matched").checked).toBe(true);
    expect(result()).toContain("-9.4%");
  },
);

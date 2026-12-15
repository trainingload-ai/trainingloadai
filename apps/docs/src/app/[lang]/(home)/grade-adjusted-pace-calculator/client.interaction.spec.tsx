// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { GradePaceClient } from "./client";

let root: Root;
let box: HTMLDivElement;
const copy = en.gradeAdjustedPaceCalculator.calculator;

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
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <GradePaceClient />
      </NextIntlClientProvider>,
    ),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

function field(name: string) {
  return box.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
}
function output() {
  return box.querySelector('[role="tabpanel"][data-state="active"]')!
    .textContent;
}
async function choose(text: string) {
  const button = Array.from(box.querySelectorAll("button")).find(
    (item) => item.textContent === text,
  )!;
  await act(async () => {
    button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    button.click();
  });
}
async function type(name: string, value: string) {
  const input = field(name);
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("changes units and models without recomputing from a rounded display", async () => {
  expect(output()).toContain("4:31/km");
  expect(output()).toContain("4:23/km");
  expect(output()).toContain("1.33×");
  await choose(copy.mi);
  expect(output()).toContain("7:16/mi");
  expect(field("pace").value).toBe("9:39");
  await choose(copy.km);
  await choose(copy.minetti);
  expect(output()).toContain(copy.result.hill + "4:23/km");
  expect(field("pace").value).toBe("6:00");
  await choose(copy.flat);
  expect(output()).toContain("6:20/km");
  await choose(copy.course);
  expect(output()).toContain("24.3 km");
  expect(output()).toContain("1:31:10");
  await choose(copy.trail);
  expect(output()).toContain("25.1 km");
  await choose(copy.hill);
  expect(output()).toContain(copy.result.hill + "4:23/km");
});

it("removes stale results immediately, then describes errors on blur", async () => {
  await type("grade", "");
  expect(output()).toContain(copy.result.empty);
  expect(field("grade").getAttribute("aria-invalid")).toBe("false");
  await act(async () => field("grade").blur());
  expect(field("grade").getAttribute("aria-invalid")).toBe("true");
  const error = field("grade").getAttribute("aria-describedby")!;
  expect(document.getElementById(error)?.textContent).toBe(copy.errors.grade);
  await type("grade", "-6%");
  expect(field("grade").getAttribute("aria-invalid")).toBe("false");
  expect(output()).toContain("6:40/km");
  await choose(copy.elevation);
  await type("rise", "-60");
  expect(output()).toContain("6:40/km");
  await type("run", "100");
  await act(async () => field("run").blur());
  expect(output()).toContain(copy.result.empty);
  expect(box.textContent).toContain(copy.errors.steep);
});

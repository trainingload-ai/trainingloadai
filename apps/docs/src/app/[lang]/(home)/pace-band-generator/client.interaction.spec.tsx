// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import messages from "@trainingloadai/messages/docs/en.json";
import { PaceBandGenerator } from "./client";

const copy = messages.paceBandGenerator.tool;
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
async function render(search = "") {
  window.history.replaceState(null, "", "/pace-band-generator" + search);
  await act(async () => root.render(<PaceBandGenerator copy={copy} />));
}
function button(label: string) {
  return [...container.querySelectorAll("button")].find(
    (el) => el.textContent === label,
  )!;
}
async function setInput(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
it("shows field feedback only after blur and never exports stale targets", async () => {
  await render();
  const goal = container.querySelector<HTMLInputElement>("#pace-goal")!;
  goal.focus();
  await setInput(goal, "1:00");
  expect(goal.getAttribute("aria-invalid")).toBe("false");
  expect(button(copy.print).disabled).toBe(true);
  expect(button(copy.download).disabled).toBe(true);
  expect(button(copy.share).disabled).toBe(true);
  await act(async () => goal.blur());
  expect(goal.getAttribute("aria-invalid")).toBe("true");
  expect(goal.getAttribute("aria-describedby")).toContain(
    container.querySelector('[role="alert"]')!.id,
  );
  await setInput(goal, "3:12:00");
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.querySelector("tbody tr:last-child td")?.textContent).toBe(
    "3:12:00",
  );
  expect(button(copy.print).disabled).toBe(false);
});

it("restores all 200 markers, offers a copy fallback, then loads a sub target", async () => {
  await render(
    "?race=custom&km=200&goal=50:00:00&interval=km&title=A%2BB&split=8&cushion=30",
  );
  expect(container.querySelectorAll("table")).toHaveLength(5);
  expect(container.querySelectorAll("tbody tr")).toHaveLength(200);
  expect(
    [...container.querySelectorAll("tbody tr")].at(-1)?.textContent,
  ).toContain("49:59:30");
  await act(async () => button(copy.share).click());
  const link = container.querySelector<HTMLInputElement>("input[readonly]")!;
  expect(new URL(link.value).searchParams.get("title")).toBe("A+B");
  await act(async () => button(copy.presets[0]).click());
  expect(container.querySelector("tbody tr:last-child td")?.textContent).toBe(
    "2:54:59",
  );
  expect(container.querySelector("input[readonly]")).toBeNull();
  expect(document.activeElement).toBe(container.querySelector("select"));
});

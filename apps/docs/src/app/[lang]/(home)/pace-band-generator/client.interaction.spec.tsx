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
  expect(document.activeElement).toBe(container.querySelector("#pace-race"));
});

it.each([
  ["16.1", "1:20:30", "mi", 11, "10", "1:20:28"],
  ["10.000001", "50:00", "km", 11, "10", "50:00"],
  ["10.000001", "50:00", "2km", 6, "10", "50:00"],
  ["10.000001", "50:00", "both", 3, "10", "50:00"],
  ["16.09344", "1:20:30", "mi", 10, "9", "1:12:27"],
  ["43", "3:35:00", "km", 43, "42", "3:30:00"],
  ["43.000001", "3:35:00", "km", 44, "43", "3:35:00"],
] as const)(
  "identifies the finish exactly once for %s km in %s (%s)",
  async (km, goal, interval, count, previous, elapsed) => {
    await render(
      `?race=custom&km=${km}&goal=${goal}&interval=${interval}&split=0`,
    );
    const headers = [
      ...container.querySelectorAll('tbody th[scope="row"]'),
    ].map((th) => th.textContent!);
    const clocks = [...container.querySelectorAll("tbody td:last-child")].map(
      (td) => td.textContent,
    );
    expect(container.querySelectorAll("table")).toHaveLength(
      Math.ceil(count / 43),
    );
    expect(headers).toHaveLength(count);
    expect(headers.at(-2)).toBe(previous);
    expect(clocks.slice(-2)).toEqual([elapsed, goal]);
    expect(headers.filter((label) => label.includes(copy.band.finish))).toEqual(
      [headers.at(-1)],
    );
    expect(new Set(headers).size).toBe(count);
    expect(
      container.querySelector("table")?.previousElementSibling?.textContent,
    ).toContain(km + " " + copy.band.km);
  },
);

it("prefills cleanly from standardized ?distance&time&unit&strategy handoff query params", async () => {
  await render("?distance=half&time=1:50:00&unit=km&strategy=-1.5");
  expect(container.querySelector<HTMLInputElement>("#pace-goal")?.value).toBe(
    "1:50:00",
  );
  expect(container.querySelector("tbody tr:last-child td")?.textContent).toBe(
    "1:50:00",
  );
  expect(container.querySelectorAll("tbody tr")).toHaveLength(22);
});

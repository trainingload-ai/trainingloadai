// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { PaceConversionClient } from "./client";

vi.mock("@/lib/analytics", () => ({ trackMarketingEvent: vi.fn() }));

it("renders the complete conversion chart and default results in server HTML", () => {
  const html = renderToStaticMarkup(<PaceConversionClient />);
  const doc = new DOMParser().parseFromString(html, "text/html");
  expect(doc.querySelectorAll("tbody tr")).toHaveLength(143);
  expect(doc.querySelector("#conversion-km")?.getAttribute("value")).toBe(
    "5:00",
  );
  expect(doc.querySelector("#conversion-mi")?.getAttribute("value")).toBe(
    "8:03",
  );
  expect(doc.querySelector("dl")?.textContent).toContain("3:30:59");
});

it("preserves edited values, clears invalid results, filters rows and restores the selected preset", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const field = (unit: string) =>
    container.querySelector<HTMLInputElement>(`#conversion-${unit}`)!;
  const setInput = async (unit: string, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(field(unit), value);
      field(unit).dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  try {
    await act(async () => root.render(<PaceConversionClient />));
    await setInput("mi", "8:00");
    expect(field("mi").value).toBe("8:00");
    expect(field("km").value).toBe("4:58");
    expect(container.querySelector("dl")?.textContent).toContain("24:51");
    await setInput("mph", "7.5000");
    expect(field("mph").value).toBe("7.5000");
    expect(field("mi").value).toBe("8:00");
    await setInput("mph", "0");
    expect(field("mph").getAttribute("aria-invalid")).toBe("true");
    expect(field("km").value).toBe("");
    expect(
      container.querySelector('a[href*="running-pace-calculator?"]'),
    ).toBeNull();
    const select =
      container.querySelector<HTMLSelectElement>("#conversion-range")!;
    await act(async () => {
      select.value = "fast";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelectorAll("tbody tr").length).toBeLessThan(143);
    const preset = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "5:30 /km",
    )!;
    await act(async () => preset.click());
    expect(select.value).toBe("all");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(143);
    expect(field("km").value).toBe("5:30");
    expect(field("mi").value).toBe("8:51");
    expect(
      container.querySelector('tr[data-current="true"]')?.textContent,
    ).toContain("5:30");
    await setInput("km", "");
    expect(field("km").hasAttribute("aria-invalid")).toBe(false);
    expect(field("mi").value).toBe("");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("locates the newly selected mile preset inside the chart without scrolling to the previous pace", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let frame: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frame = callback;
    return 1;
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<PaceConversionClient />));
    await act(async () =>
      [...container.querySelectorAll("button")]
        .find((button) => button.textContent === "10:00 /mi")!
        .click(),
    );
    const wrapper = container.querySelector<HTMLDivElement>('[role="region"]')!;
    const selectedRow = container.querySelector<HTMLTableRowElement>(
      'tr[data-current="true"]',
    )!;
    expect(selectedRow.children[1].textContent).toBe("10:00");
    vi.spyOn(wrapper, "getBoundingClientRect").mockReturnValue({
      top: 100,
    } as DOMRect);
    vi.spyOn(selectedRow, "getBoundingClientRect").mockReturnValue({
      top: 500,
    } as DOMRect);
    expect(frame).toBeDefined();
    await act(async () => frame!(0));
    expect(wrapper.scrollTop).toBe(320);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { StepsToMilesWidget } from "./StepsToMilesWidget";

it("retains the 5,000 step guide default and pre-renders a fixed 10,000 step estimate", () => {
  const original = renderToStaticMarkup(
    <StepsToMilesWidget defaultSteps={5000} />,
  );
  const fixed = renderToStaticMarkup(<StepsToMilesWidget fixedSteps={10000} />);
  expect(original).toContain('value="5000"');
  expect(original).toContain("2.19 mi");
  expect(fixed).toContain("4.64 mi");
  expect(fixed).toContain("7.46 km");
  expect(fixed).not.toContain('name="steps"');
});

it("uses measured step length and weight, and reports an invalid weight only after blur", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  document.body.appendChild(node);
  const root = createRoot(node);
  const field = (name: string) =>
    node.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const change = async (name: string, value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(field(name), value);
      field(name).dispatchEvent(new Event("input", { bubbles: true }));
    });
  try {
    await act(async () =>
      root.render(<StepsToMilesWidget fixedSteps={10000} />),
    );
    await change("length", "80");
    expect(node.querySelector("dl")?.textContent).toContain("8.00 km");
    await change("weight", "0");
    expect(field("weight").getAttribute("aria-invalid")).not.toBe("true");
    await act(async () =>
      field("weight").dispatchEvent(
        new FocusEvent("focusout", { bubbles: true }),
      ),
    );
    expect(field("weight").getAttribute("aria-invalid")).toBe("true");
    await change("height", "175");
    expect(field("weight").getAttribute("aria-invalid")).toBe("true");
    expect(node.querySelector("dl")?.textContent).not.toContain("NaN");
    await change("weight", "70");
    expect(field("weight").getAttribute("aria-invalid")).not.toBe("true");
    expect(node.querySelector("dl")?.textContent).toContain("8.00 km");
  } finally {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { SweatSodiumCalculator } from "./SweatSodiumCalculator";

let root: Root;
let container: HTMLDivElement;

async function renderCalculator() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <SweatSodiumCalculator />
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

async function clickButtonByText(textSubstring: string) {
  const button = Array.from(
    container.querySelectorAll<HTMLButtonElement>("button"),
  ).find((btn) => btn.textContent?.includes(textSubstring))!;
  expect(button, `Expected button containing "${textSubstring}"`).toBeTruthy();
  await act(async () => {
    button.click();
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("SweatSodiumCalculator interactions", () => {
  it("prefills Mode A default (90 min / Warm / Average / Average) with non-empty targets", async () => {
    await renderCalculator();

    expect(
      container.querySelector('[data-testid="estimated-sodium-loss"]')
        ?.textContent,
    ).toBe("~1,045 mg Na/hr");
    expect(
      container.querySelector('[data-testid="recommended-sodium-target"]')
        ?.textContent,
    ).toBe("500–750 mg Na/hr");
    expect(
      container.querySelector('[data-testid="recommended-fluid-target"]')
        ?.textContent,
    ).toBe("550–750 mL/hr");
    expect(
      container.querySelector('[data-testid="total-run-sodium-target"]')
        ?.textContent,
    ).toBe("750–1,125 mg Na");
    expect(container.textContent).toContain("hyponatremia");
  });

  it("updates Mode A estimates when selecting Hot, Heavy, and Salty options", async () => {
    await renderCalculator();

    await clickButtonByText("Hot (>28°C");
    await clickButtonByText("Heavy (~2.00 L/h)");
    await clickButtonByText("Salty (1,500 mg/L)");

    expect(
      container.querySelector('[data-testid="estimated-sodium-loss"]')
        ?.textContent,
    ).toBe("~3,000 mg Na/hr");
    expect(
      container.querySelector('[data-testid="recommended-sodium-target"]')
        ?.textContent,
    ).toBe("1,000–1,200 mg Na/hr");
    expect(
      container.querySelector('[data-testid="recommended-fluid-target"]')
        ?.textContent,
    ).toBe("700–900 mL/hr");
  });

  it("gates validation errors until blur and syncs aria-invalid and aria-describedby cleanly", async () => {
    await renderCalculator();

    const durationInput = container.querySelector<HTMLInputElement>(
      "#sweat-quick-duration",
    )!;
    expect(durationInput.getAttribute("aria-invalid")).toBe("false");
    expect(durationInput.getAttribute("aria-describedby")).toBe(
      "sweat-quick-duration-hint",
    );

    await typeInto("sweat-quick-duration", "5");
    // Before blur, error should not be prematurely flagged
    expect(durationInput.getAttribute("aria-invalid")).toBe("false");
    expect(container.querySelector("#sweat-quick-duration-error")).toBeNull();

    await blurInput("sweat-quick-duration");
    expect(durationInput.getAttribute("aria-invalid")).toBe("true");
    expect(durationInput.getAttribute("aria-describedby")).toContain(
      "sweat-quick-duration-error",
    );
    expect(
      container.querySelector("#sweat-quick-duration-error")?.textContent,
    ).toContain("15");

    // Fixing value clears aria-invalid and unlinks error immediately
    await typeInto("sweat-quick-duration", "120");
    expect(durationInput.getAttribute("aria-invalid")).toBe("false");
    expect(durationInput.getAttribute("aria-describedby")).toBe(
      "sweat-quick-duration-hint",
    );
    expect(container.querySelector("#sweat-quick-duration-error")).toBeNull();
  });

  it("switches to Mode B via tabs, converts Metric to Imperial, and warns on non-positive sweat rate", async () => {
    await renderCalculator();

    await clickButtonByText("Exact Weigh-In Test");
    expect(
      container
        .querySelector("#sweat-tab-weigh-in")
        ?.getAttribute("aria-selected"),
    ).toBe("true");

    // Default weigh-in: 70.0 -> 68.9 kg + 500 mL over 90 min -> 1,013 mg Na/hr
    expect(
      container.querySelector('[data-testid="estimated-sodium-loss"]')
        ?.textContent,
    ).toBe("~1,013 mg Na/hr");

    // Switch to Imperial and confirm conversion
    await clickButtonByText("Imperial (lbs / fl oz)");
    const preWeightInput =
      container.querySelector<HTMLInputElement>("#sweat-pre-weight")!;
    expect(Number(preWeightInput.value)).toBeCloseTo(154.3, 1);

    // Switch back to Metric and trigger negative sweat rate warning
    await clickButtonByText("Metric (kg / mL)");
    await typeInto("sweat-pre-weight", "70.0");
    await typeInto("sweat-post-weight", "71.0");
    await typeInto("sweat-fluid-consumed", "300");

    const alert = container.querySelector(
      '[data-testid="non-positive-sweat-warning"]',
    );
    expect(alert?.getAttribute("role")).toBe("alert");
    expect(alert?.textContent).toContain("hyponatremia");
  });
});

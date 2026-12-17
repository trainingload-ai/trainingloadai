// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { CooperTestCalculatorClient } from "./client";

let root: Root;
let container: HTMLDivElement;

function stubBrowserGlobals() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
}

async function renderCalculator(search = "") {
  window.history.replaceState(null, "", `/cooper-test-calculator${search}`);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <CooperTestCalculatorClient />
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

async function selectValue(id: string, value: string) {
  const trigger = container.querySelector<HTMLButtonElement>(`#${id}`)!;
  await act(async () => {
    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  });
  const option = document.querySelector<HTMLElement>(
    `[role="option"][data-value="${value}"]`,
  )!;
  await act(async () => {
    option.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    option.click();
  });
}

async function blurInput(id: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    input.focus();
    input.blur();
  });
}

beforeEach(() => {
  stubBrowserGlobals();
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

describe("CooperTestCalculatorClient interactions", () => {
  it("renders prefilled default 12-Minute Run result immediately with clean default URL and active norm highlight", async () => {
    await renderCalculator();

    expect(window.location.search).toBe("");
    expect(
      container.querySelector('[data-testid="cooper-12min-vo2"]')?.textContent,
    ).toContain("42.4");
    expect(
      container.querySelector('[data-testid="cooper-12min-rating"]')
        ?.textContent,
    ).toBe("Good");
    expect(
      container.querySelector('[data-testid="cooper-12min-pace"]')?.textContent,
    ).toBe("5:00/km");
    expect(
      container.querySelector('[data-testid="cooper-12min-mas"]')?.textContent,
    ).toBe("12.0 km/h");
    expect(
      container.querySelector('[data-testid="cooper-12min-lap"]')?.textContent,
    ).toBe("2:00 / lap");
    expect(
      container.querySelector('[data-testid="cooper-12min-eq-5k"]')
        ?.textContent,
    ).toBe("26:10");
    expect(
      container.querySelector('[data-testid="cooper-12min-eq-10k"]')
        ?.textContent,
    ).toBe("54:19");
    expect(
      container
        .querySelector('[data-testid="cooper-12min-predictor-link"]')
        ?.getAttribute("href"),
    ).toBe("/race-time-predictor?mode=race&race=custom&unit=km&d=2.4&m=12&s=0");

    // Male 30-39 norm row is highlighted by default
    expect(
      container
        .querySelector('[data-norm-row="male-30-39"]')
        ?.getAttribute("data-highlight"),
    ).toBe("true");
    expect(
      container
        .querySelector('[data-norm-row="female-30-39"]')
        ?.getAttribute("data-highlight"),
    ).toBeNull();
  });

  it("auto-clamps distance cleanly across m/km/mi/laps without invalid state and updates norm highlight on sex/age change", async () => {
    await renderCalculator();

    // Enter maximum edge 4500 m and toggle across mi -> laps -> km -> m
    await typeInto("cooper-12min-distance", "4500");
    await selectValue("cooper-12min-unit", "mi");
    const distInput = () =>
      container.querySelector<HTMLInputElement>("#cooper-12min-distance")!;
    expect(distInput().value).toBe("2.79");
    expect(distInput().getAttribute("min")).toBe("0.5");
    expect(distInput().getAttribute("max")).toBe("2.79");
    expect(
      container.querySelector('[data-testid="cooper-12min-result"]'),
    ).not.toBeNull();

    await selectValue("cooper-12min-unit", "laps");
    expect(distInput().getAttribute("min")).toBe("2");
    expect(distInput().getAttribute("max")).toBe("11.25");
    expect(
      container.querySelector('[data-testid="cooper-12min-result"]'),
    ).not.toBeNull();

    // Switch Sex to Female and Age to 42 -> highlights female-40-49
    const femaleBtn = [
      ...container.querySelectorAll<HTMLButtonElement>("button"),
    ].find((btn) => btn.textContent?.trim() === "Female")!;
    await act(async () => femaleBtn.click());
    await typeInto("cooper-12min-age", "42");

    expect(
      container
        .querySelector('[data-norm-row="female-40-49"]')
        ?.getAttribute("data-highlight"),
    ).toBe("true");
    expect(
      container
        .querySelector('[data-norm-row="male-30-39"]')
        ?.getAttribute("data-highlight"),
    ).toBeNull();
  });

  it("switches across all 3 tabs via keyboard ArrowRight and computes Target VO2max and 1.5-Mile Run accurately", async () => {
    await renderCalculator();

    const tablist = container.querySelector<HTMLDivElement>('[role="tablist"]')!;
    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(tabs).toHaveLength(3);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");

    // ArrowRight -> Tab 2 (Target VO2max -> Distance)
    await act(async () => {
      tablist.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    expect(
      container.querySelector('[data-testid="cooper-target-distance"]')
        ?.textContent,
    ).toBe("2,741 m");
    expect(
      container.querySelector('[data-testid="cooper-target-laps"]')
        ?.textContent,
    ).toBe("6.85 laps");
    expect(
      container.querySelector('[data-testid="cooper-target-pace"]')
        ?.textContent,
    ).toBe("4:23/km");
    expect(window.location.search).toContain("mode=target");

    // ArrowRight -> Tab 3 (Cooper 1.5-Mile Run)
    await act(async () => {
      tablist.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    expect(tabs[2].getAttribute("aria-selected")).toBe("true");
    expect(
      container.querySelector('[data-testid="cooper-mile15-vo2"]')?.textContent,
    ).toContain("43.8");
    expect(
      container.querySelector('[data-testid="cooper-mile15-pace"]')
        ?.textContent,
    ).toBe("4:58/km");
    expect(
      container.querySelector('[data-testid="cooper-mile15-rating"]')
        ?.textContent,
    ).toBe("Good");
    expect(window.location.search).toContain("mode=mile15");
  });

  it("hydrates shared URL query without first-frame flash and preserves window.history.state on edits", async () => {
    const historyState = { from: "cooper-share-link" };
    const sharedSearch = "?mode=mile15&time=10%3A30&sex=female&age=42";
    window.history.replaceState(
      historyState,
      "",
      `/cooper-test-calculator${sharedSearch}`,
    );
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <CooperTestCalculatorClient />
        </NextIntlClientProvider>,
      );
    });

    expect(replaceStateSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe(sharedSearch);
    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(tabs[2].getAttribute("aria-selected")).toBe("true");

    await typeInto("cooper-mile15-age", "45");
    expect(replaceStateSpy).toHaveBeenCalledWith(
      historyState,
      "",
      expect.stringContaining("age=45"),
    );
    replaceStateSpy.mockRestore();
  });

  it("gates distance, age, and 1.5-mile time validation on blur and syncs aria-invalid + aria-describedby", async () => {
    await renderCalculator();

    const distInput = () =>
      container.querySelector<HTMLInputElement>("#cooper-12min-distance")!;
    const distError = () => container.querySelector("#cooper-12min-distance-error");

    // Mid-edit invalid value must not show error prematurely
    await typeInto("cooper-12min-distance", "500");
    expect(distError()).toBeNull();
    expect(distInput().getAttribute("aria-invalid")).toBe("false");
    expect(distInput().getAttribute("aria-describedby")).toBe(
      "cooper-12min-distance-hint",
    );

    // Blur commits invalid distance and updates ARIA attributes
    await blurInput("cooper-12min-distance");
    expect(distError()?.textContent).toContain("800");
    expect(distError()?.textContent).toContain("4500");
    expect(distInput().getAttribute("aria-invalid")).toBe("true");
    expect(distInput().getAttribute("aria-describedby")).toBe(
      "cooper-12min-distance-hint cooper-12min-distance-error",
    );

    // Valid value immediately clears error and resets aria-invalid="false"
    await typeInto("cooper-12min-distance", "2600");
    expect(distError()).toBeNull();
    expect(distInput().getAttribute("aria-invalid")).toBe("false");
    expect(distInput().getAttribute("aria-describedby")).toBe(
      "cooper-12min-distance-hint",
    );

    // Age blur-gated check
    const ageInput = () =>
      container.querySelector<HTMLInputElement>("#cooper-12min-age")!;
    const ageError = () => container.querySelector("#cooper-12min-age-error");
    await typeInto("cooper-12min-age", "10");
    expect(ageError()).toBeNull();
    expect(ageInput().getAttribute("aria-invalid")).toBe("false");

    await blurInput("cooper-12min-age");
    expect(ageError()?.textContent).toContain("13");
    expect(ageInput().getAttribute("aria-invalid")).toBe("true");
  });
});

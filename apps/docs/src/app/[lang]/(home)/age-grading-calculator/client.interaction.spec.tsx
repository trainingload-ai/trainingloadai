// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { AgeGradingCalculatorClient } from "./client";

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
  window.history.replaceState(null, "", `/age-grading-calculator${search}`);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <AgeGradingCalculatorClient />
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

describe("AgeGradingCalculatorClient interactions", () => {
  it("renders prefilled default Single Runner result (Male / Age 45 / 5K / 22:00) immediately", async () => {
    await renderCalculator();

    expect(
      container.querySelector('[data-testid="single-score-percent"]')
        ?.textContent,
    ).toBe("63.6%");
    expect(
      container.querySelector('[data-testid="single-level-badge"]')
        ?.textContent,
    ).toBe("Local Class · 60%–69.9%");
    expect(
      container.querySelector('[data-testid="single-equivalent-time"]')
        ?.textContent,
    ).toBe("20:08");
    expect(
      container.querySelector('[data-testid="single-open-standard"]')
        ?.textContent,
    ).toBe("12:49");
    expect(
      container.querySelector('[data-testid="single-age-factor"]')?.textContent,
    ).toBe("0.9154");
    expect(
      container.querySelector('[data-testid="single-vdot"]')?.textContent,
    ).toBe("44.5");
    expect(
      container
        .querySelector('[data-testid="single-vdot-link"]')
        ?.getAttribute("href"),
    ).toBe("/vdot-calculator?d=5000&t=1320&unit=km");
    expect(
      container
        .querySelector('[data-testid="single-predictor-link"]')
        ?.getAttribute("href"),
    ).toBe("/race-time-predictor?mode=race&race=5k&unit=km&m=22&s=0");
    // Switch gender to Female and verify score recalculates using Female 5K standard (14:19)
    const femaleBtn = [
      ...container.querySelectorAll<HTMLButtonElement>("button"),
    ].find((btn) => btn.textContent?.trim() === "Female")!;
    await act(async () => femaleBtn.click());
    expect(
      container.querySelector('[data-testid="single-open-standard"]')
        ?.textContent,
    ).toBe("14:19");
    expect(window.location.search).toContain("g=female");
  });

  it("supports HH:MM:SS marathon inputs and updates URL query cleanly", async () => {
    await renderCalculator();

    await selectValue("age-grading-single-distance", "marathon");
    await typeInto("age-grading-single-time", "3:15:00");

    expect(
      container.querySelector('[data-testid="single-open-standard"]')
        ?.textContent,
    ).toBe("2:00:35");
    expect(
      container.querySelector('[data-testid="single-score-percent"]')
        ?.textContent,
    ).toMatch(/^\d+\.\d%$/);
    expect(window.location.search).toBe("?g=male&age=45&d=marathon&t=3%3A15%3A00");
  });

  it("switches to Compare Two Runners via keyboard arrow key and computes winner + delta", async () => {
    await renderCalculator();

    const tablist = container.querySelector<HTMLDivElement>('[role="tablist"]')!;
    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(tabs).toHaveLength(2);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[1].getAttribute("aria-selected")).toBe("false");

    await act(async () => {
      tablist.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });

    expect(tabs[0].getAttribute("aria-selected")).toBe("false");
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");

    // Default Compare: Runner A (Female 52, 5K 25:30) beats Runner B (Male 28, 10K 44:00)
    expect(
      container.querySelector('[data-testid="compare-verdict"]')?.textContent,
    ).toContain("Runner A has the higher WMA age-graded score");
    expect(
      container
        .querySelector('[data-testid="compare-card-runnerA"]')
        ?.getAttribute("data-winner"),
    ).toBe("true");
    expect(window.location.search).toContain("mode=compare");

    // Make Runner B much faster so Runner B becomes the winner
    await typeInto("age-grading-runnerB-time", "33:00");
    expect(
      container.querySelector('[data-testid="compare-verdict"]')?.textContent,
    ).toContain("Runner B has the higher WMA age-graded score");
    expect(
      container
        .querySelector('[data-testid="compare-card-runnerB"]')
        ?.getAttribute("data-winner"),
    ).toBe("true");
  });

  it("hydrates shared URL query without first-frame flash and preserves history.state on edits", async () => {
    const historyState = { from: "shared-compare-link" };
    const sharedSearch =
      "?mode=compare&ga=female&aa=52&da=5k&ta=25%3A30&gb=male&ab=28&db=10k&tb=44%3A00";
    window.history.replaceState(
      historyState,
      "",
      `/age-grading-calculator${sharedSearch}`,
    );
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <AgeGradingCalculatorClient />
        </NextIntlClientProvider>,
      );
    });

    // Zero first-frame search flash: replaceState must not be called on mount
    expect(replaceStateSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe(sharedSearch);
    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");

    // Subsequent edit preserves window.history.state
    await typeInto("age-grading-runnerA-age", "55");
    expect(replaceStateSpy).toHaveBeenCalledWith(
      historyState,
      "",
      expect.stringContaining("aa=55"),
    );
    replaceStateSpy.mockRestore();
  });

  it("gates age & time validation on blur and keeps aria-invalid strictly synced with rendered errors", async () => {
    await renderCalculator();

    const ageInput = () =>
      container.querySelector<HTMLInputElement>("#age-grading-single-age")!;
    const ageError = () =>
      container.querySelector("#age-grading-single-age-error");
    const timeInput = () =>
      container.querySelector<HTMLInputElement>("#age-grading-single-time")!;
    const timeError = () =>
      container.querySelector("#age-grading-single-time-error");

    // Typing invalid age "5" mid-edit must not show premature error or aria-invalid="true"
    await typeInto("age-grading-single-age", "5");
    expect(ageError()).toBeNull();
    expect(ageInput().getAttribute("aria-invalid")).toBe("false");
    expect(ageInput().getAttribute("aria-describedby")).toBe(
      "age-grading-single-age-hint",
    );

    // Blurring commits invalid age and syncs aria-invalid + aria-describedby + rendered error text
    await blurInput("age-grading-single-age");
    expect(ageError()?.textContent).toContain(
      en.ageGradingCalculator.client.fields.age.error,
    );
    expect(ageInput().getAttribute("aria-invalid")).toBe("true");
    expect(ageInput().getAttribute("aria-describedby")).toBe(
      "age-grading-single-age-hint age-grading-single-age-error",
    );

    // Correcting age clears the error immediately
    await typeInto("age-grading-single-age", "45");
    expect(ageError()).toBeNull();
    expect(ageInput().getAttribute("aria-invalid")).toBe("false");
    expect(ageInput().getAttribute("aria-describedby")).toBe(
      "age-grading-single-age-hint",
    );

    // Time faster than 80% of WR (Male 5K min valid = 10:16, so 10:00 is out of bounds)
    await typeInto("age-grading-single-time", "10:00");
    expect(timeError()).toBeNull();
    expect(timeInput().getAttribute("aria-invalid")).toBe("false");

    await blurInput("age-grading-single-time");
    expect(timeError()?.textContent).toContain("10:16");
    expect(timeInput().getAttribute("aria-invalid")).toBe("true");
    expect(timeInput().getAttribute("aria-describedby")).toBe(
      "age-grading-single-time-hint age-grading-single-time-error",
    );
  });
});

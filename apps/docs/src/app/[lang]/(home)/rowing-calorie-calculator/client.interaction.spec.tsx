// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { RowingCalorieCalculatorClient } from "./client";

let root: Root;
let container: HTMLDivElement;

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("RowingCalorieCalculatorClient interaction", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    if (typeof window.localStorage?.clear === "function") {
      window.localStorage.clear();
    }
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it("computes live defaults (441 / 458 kcal), switches to Monitor Cal/hr with hint, and fills split from SSR table click", async () => {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <RowingCalorieCalculatorClient />
        </NextIntlClientProvider>,
      );
    });

    expect(
      container.querySelector('[data-testid="personal-kcal"]')?.textContent,
    ).toContain("441");
    expect(
      container.querySelector('[data-testid="monitor-kcal"]')?.textContent,
    ).toContain("458");

    // Click 2:00 / 500m row -> 481 personal / 499 monitor
    const row200Btn = container.querySelector<HTMLButtonElement>(
      'tr[data-split-row="2:00"] button',
    );
    expect(row200Btn).not.toBeNull();
    await act(async () => {
      row200Btn!.click();
    });
    expect(
      container.querySelector('[data-testid="personal-kcal"]')?.textContent,
    ).toContain("481");
    expect(
      container.querySelector('[data-testid="monitor-kcal"]')?.textContent,
    ).toContain("499");

    // Switch to Monitor Cal/hr mode and enter 916.73 -> 441 / 458 without double +300
    const monitorRadio = [...container.querySelectorAll('[role="radio"]')].find(
      (el) => el.textContent?.includes("Monitor Cal/hr"),
    ) as HTMLButtonElement;
    expect(monitorRadio).toBeDefined();
    await act(async () => {
      monitorRadio.click();
    });

    expect(container.textContent).toContain(
      "Enter your session average Cal/hr—not total calories or last stroke.",
    );

    const monitorInput = container.querySelector<HTMLInputElement>(
      'input[name="monitorCalPerHr"]',
    )!;
    await act(async () => {
      setInputValue(monitorInput, "916.73");
    });

    expect(
      container.querySelector('[data-testid="personal-kcal"]')?.textContent,
    ).toContain("441");
    expect(
      container.querySelector('[data-testid="monitor-kcal"]')?.textContent,
    ).toContain("458");

    // Clearing optional weight shows guidance while keeping monitor readout
    const weightInput = container.querySelector<HTMLInputElement>(
      'input[name="bodyWeight"]',
    )!;
    await act(async () => {
      setInputValue(weightInput, "");
    });
    expect(container.textContent).toContain(
      "Add body weight for personalized burn",
    );
    expect(
      container.querySelector('[data-testid="monitor-kcal"]')?.textContent,
    ).toContain("458");
  });
});

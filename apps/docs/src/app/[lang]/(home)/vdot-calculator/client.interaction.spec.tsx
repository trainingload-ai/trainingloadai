// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { VdotCalculatorClient } from "./client";
import { emptyVdotInputs, readVdotInputs, type VdotShareInputs } from "./share-inputs";

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  );
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function mount(initialInputs: VdotShareInputs = emptyVdotInputs()) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    container,
    async render() {
      await act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
            <VdotCalculatorClient initialInputs={initialInputs} methods={null} />
          </NextIntlClientProvider>,
        );
      });
    },
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
      history.replaceState(null, "", "/");
      vi.unstubAllGlobals();
    },
  };
}

describe("VDOT calculator interactions", () => {
  it("renders a clean empty state without fabricated results, dual time forms, or disabled export actions", async () => {
    const app = mount();
    try {
      await app.render();
      expect(app.container.querySelector("#calculator")).toBeTruthy();
      expect(app.container.querySelector("#result")).toBeTruthy();
      expect(app.container.querySelector("#paces")).toBeTruthy();
      expect(app.container.querySelector("#equivalents")).toBeTruthy();

      // Single time entry slot active by default (H/M/S inputs shown, clock input hidden).
      expect(app.container.querySelector("#vdot-time-hours")).toBeTruthy();
      expect(app.container.querySelector("#vdot-time-minutes")).toBeTruthy();
      expect(app.container.querySelector("#vdot-time-seconds")).toBeTruthy();
      expect(app.container.querySelector("#vdot-clock")).toBeNull();

      // No em-dash scorecard grid or disabled print/share actions in empty state.
      expect(app.container.querySelector('[data-slot="tool-result-actions"]')).toBeNull();
      expect(window.location.search).toBe("");

      // 5K example CTA populates 5K 25:00 -> VDOT 38.3, pace 5:00.
      const exampleBtn = Array.from(
        app.container.querySelectorAll<HTMLButtonElement>("button"),
      ).find((button) => button.textContent?.includes("Try the 5K example"));
      expect(exampleBtn).toBeTruthy();
      await act(async () => exampleBtn!.click());

      const resultText = app.container.querySelector("#result")?.textContent ?? "";
      expect(resultText).toContain("38.3");
      expect(resultText).toContain("5:00");
      expect(app.container.querySelectorAll("#paces li")).toHaveLength(5);
      expect(app.container.querySelector('[data-slot="tool-result-actions"]')).toBeTruthy();
      expect(window.location.search).toContain("d=5000");
      expect(window.location.search).toContain("t=1500");
      expect(window.location.search).toContain("example=1");
    } finally {
      await app.unmount();
    }
  });

  it("supports switching time modes, 5K 20:00, decimal seconds, clearing, validation errors, and km/mi conversion", async () => {
    const app = mount();
    try {
      await app.render();

      // Switch to direct time entry mode -> H/M/S inputs replaced by single clock input.
      const toggleBtn = Array.from(
        app.container.querySelectorAll<HTMLButtonElement>("button"),
      ).find((button) => button.textContent?.includes("Or type a time"));
      expect(toggleBtn).toBeTruthy();
      await act(async () => toggleBtn!.click());

      expect(app.container.querySelector("#vdot-time-minutes")).toBeNull();
      const clockInput = app.container.querySelector<HTMLInputElement>("#vdot-clock");
      expect(clockInput).toBeTruthy();

      // Enter 5K 20:00 -> VDOT 49.8, pace 4:00 min/km.
      await act(async () => setInputValue(clockInput!, "20:00"));
      let resultText = app.container.querySelector("#result")?.textContent ?? "";
      expect(resultText).toContain("49.8");
      expect(resultText).toContain("4:00");

      // Switch to mi -> pace converts to 6:26 min/mi while preserving 5K 20:00.
      const miRadio = Array.from(
        app.container.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
      ).find((button) => button.textContent?.trim() === "mi");
      expect(miRadio).toBeTruthy();
      await act(async () => miRadio!.click());
      resultText = app.container.querySelector("#result")?.textContent ?? "";
      expect(resultText).toContain("49.8");
      expect(resultText).toContain("6:26");
      expect(resultText).toContain("min/mi");

      // Enter decimal seconds 19:56.4 -> valid result and preserved when toggling back to H/M/S.
      await act(async () => setInputValue(clockInput!, "19:56.4"));
      expect(app.container.querySelector("#result")?.textContent).toContain("50.0");
      await act(async () => toggleBtn!.click());
      expect(
        app.container.querySelector<HTMLInputElement>("#vdot-time-minutes")?.value,
      ).toBe("19");
      expect(
        app.container.querySelector<HTMLInputElement>("#vdot-time-seconds")?.value,
      ).toBe("56.4");

      // Switch back to direct clock, enter invalid text -> inline error, then clear -> empty state.
      await act(async () => toggleBtn!.click());
      const clockAgain = app.container.querySelector<HTMLInputElement>("#vdot-clock")!;
      await act(async () => setInputValue(clockAgain, "invalid"));
      expect(app.container.querySelector("#vdot-clock-error")).toBeTruthy();

      await act(async () => setInputValue(clockAgain, ""));
      expect(app.container.querySelector("#vdot-clock-error")).toBeNull();
      expect(app.container.querySelector('[data-slot="tool-result-actions"]')).toBeNull();
      expect(window.location.search).toBe("");
    } finally {
      await app.unmount();
    }
  });

  it("prefills from URL query parameters and validates custom distance", async () => {
    const app = mount(readVdotInputs({ d: "5000", t: "1200", unit: "km" }));
    try {
      await app.render();
      expect(app.container.querySelector("#result")?.textContent).toContain("49.8");
      expect(
        app.container.querySelector<HTMLInputElement>("#vdot-time-minutes")?.value,
      ).toBe("20");
      expect(
        app.container.querySelector<HTMLInputElement>("#vdot-time-seconds")?.value,
      ).toBe("00");

      // Select Custom distance -> shows custom distance input and validates invalid input.
      const customBtn = Array.from(
        app.container.querySelectorAll<HTMLButtonElement>('[data-slot="toggle-group-item"]'),
      ).find((button) => button.textContent?.trim() === "Custom");
      expect(customBtn).toBeTruthy();
      await act(async () => customBtn!.click());

      const customInput = app.container.querySelector<HTMLInputElement>(
        "#vdot-custom-distance",
      );
      expect(customInput).toBeTruthy();
      await act(async () => setInputValue(customInput!, "0"));
      expect(app.container.querySelector("#vdot-custom-distance-error")).toBeTruthy();
    } finally {
      await app.unmount();
    }
  });
});

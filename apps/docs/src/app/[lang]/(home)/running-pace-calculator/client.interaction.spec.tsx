// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import {
  DEFAULT_PACE_CALCULATOR,
  parsePaceCalculatorQuery,
} from "@/lib/running-pace";
import { RunningPaceCalculatorClient } from "./client";

function mount(initialInputs = DEFAULT_PACE_CALCULATOR) {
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
            <RunningPaceCalculatorClient
              lang="en"
              initialInputs={initialInputs}
            />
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

describe("running pace calculator interactions", () => {
  it("renders zero native selects, zero Calculate buttons, default Splits tab, and 4-unit conversion strip", async () => {
    const app = mount();
    try {
      await app.render();
      expect(app.container.querySelectorAll("select")).toHaveLength(0);
      const buttons = Array.from(app.container.querySelectorAll("button"));
      expect(
        buttons.find((btn) => btn.textContent?.trim() === "Calculate"),
      ).toBeUndefined();
      // Default Splits tab is active immediately with Half Marathon 1:50:00 prefilled.
      expect(
        app.container.querySelector("#splits tbody tr:last-child td:last-child")
          ?.textContent,
      ).toBe("1:50:00");
      // All 4 speed/pace units rendered simultaneously.
      const resultText = app.container.querySelector("#result")?.textContent ?? "";
      expect(resultText).toContain("5:13");
      expect(resultText).toContain("8:23");
      expect(resultText).toContain("11.51");
      expect(resultText).toContain("7.15");
      // Direct handoff link to /pace-band-generator with standardized query contract.
      const bandLink = app.container.querySelector<HTMLAnchorElement>(
        'a[href^="/pace-band-generator?"]',
      );
      expect(bandLink).toBeTruthy();
      const bandParams = new URL(bandLink!.href, "https://example.test")
        .searchParams;
      expect(bandParams.get("distance")).toBe("half");
      expect(bandParams.get("time")).toBe("1:50:00");
      expect(bandParams.get("unit")).toBe("km");
      expect(bandParams.get("strategy")).toBe("0");
    } finally {
      await app.unmount();
    }
  });

  it("preserves the finish time when numeric pace inputs update during unit changes", async () => {
    const app = mount(
      parsePaceCalculatorQuery("?solve=time&race=marathon&pm=12&ps=00"),
    );
    try {
      await app.render();
      const finishTime = () =>
        new URL(
          app.container.querySelector<HTMLAnchorElement>(
            'a[href*="vdot-calculator?"]',
          )!.href,
        ).searchParams.get("t");
      const initialTime = finishTime();
      for (const unit of ["min/mile", "min/km", "min/mile"]) {
        const radio = Array.from(
          app.container.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
        ).find((button) => button.textContent === unit)!;
        await act(async () => radio.click());
        expect(finishTime()).toBe(initialTime);
        expect(
          app.container.querySelector<HTMLInputElement>("#pace-paceMinutes")
            ?.value,
        ).toBe(unit === "min/mile" ? "19" : "12");
      }
    } finally {
      await app.unmount();
    }
  });

  it("recalculates instantaneously across 3 modes, distance pills, split steps, and negative split strategies", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const app = mount();
    try {
      await app.render();
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });

      const radio = (label: string) =>
        Array.from(
          app.container.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
        ).find((el) => el.textContent?.trim() === label)!;

      // Switch distance pill to 10K -> instant recalculation (10K in 1:50:00 -> 11:00 /km)
      await act(async () => radio("10K").click());
      expect(app.container.querySelector("#result")?.textContent).toContain(
        "11:00",
      );

      // Switch to 5 km split interval & -3% Strong Negative
      await act(async () => radio("Every 5 km").click());
      expect(app.container.querySelectorAll("#splits tbody tr")).toHaveLength(2);
      await act(async () => radio("Strong Negative (-3%)").click());
      expect(
        app.container.querySelector("#splits tbody tr:last-child td:last-child")
          ?.textContent,
      ).toBe("1:50:00");

      // Copy Splits Table copies aligned plaintext and announces feedback
      const copyBtn = Array.from(
        app.container.querySelectorAll<HTMLButtonElement>("button"),
      ).find((el) => el.textContent?.includes("Copy Splits"))!;
      await act(async () => copyBtn.click());
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText.mock.calls[0][0]).toContain("10K · 1:50:00");
      expect(writeText.mock.calls[0][0]).toContain("5 km");

      // Switch to Calculate Distance mode -> instant calculation
      await act(async () => radio("Distance").click());
      expect(app.container.querySelector("#pace-hours")).toBeTruthy();
      expect(app.container.querySelector("#pace-paceMinutes")).toBeTruthy();
      expect(app.container.querySelector("#result")?.textContent).toContain(
        "10 km",
      );
    } finally {
      await app.unmount();
    }
  });
});

// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { parsePaceCalculatorQuery } from "@/lib/running-pace";
import { RunningPaceCalculatorClient } from "./client";

it("preserves the finish time when controlled selects update during unit changes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    const initialInputs = parsePaceCalculatorQuery(
      "?solve=time&race=marathon&pm=12&ps=00",
    );
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <RunningPaceCalculatorClient lang="en" initialInputs={initialInputs} />
        </NextIntlClientProvider>,
      );
    });
    const finishTime = () => new URL(
      container.querySelector<HTMLAnchorElement>('a[href*="vdot-calculator?"]')!.href,
    ).searchParams.get("t");
    const initialTime = finishTime();
    for (const unit of ["min/mile", "min/km", "min/mile"]) {
      const radio = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
        .find((button) => button.textContent === unit)!;
      await act(async () => radio.click());
      expect(finishTime()).toBe(initialTime);
      expect(container.querySelector("#pace-paceMinutes")?.textContent).toBe(
        unit === "min/mile" ? "19 min" : "12 min",
      );
    }
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

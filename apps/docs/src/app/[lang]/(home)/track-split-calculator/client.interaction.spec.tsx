// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { TrackSplitCalculatorClient } from "./client";

let root: Root;
let container: HTMLDivElement;

describe("TrackSplitCalculatorClient interaction", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    window.history.replaceState(null, "", "/track-split-calculator");
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it("renders default 5000m/20:00 Lane 1 splits, switches to Lane 4 (1:41.4 / 11.84 laps), and loads pace from SSR table click", async () => {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <TrackSplitCalculatorClient />
        </NextIntlClientProvider>,
      );
    });

    expect(
      container.querySelector('[data-testid="primary-lap"]')?.textContent,
    ).toBe("1:36.0");
    expect(
      container.querySelector('[data-testid="split-200"]')?.textContent,
    ).toBe("48.0s");
    expect(
      container.querySelector('[data-testid="split-100"]')?.textContent,
    ).toBe("24.0s");
    expect(
      container.querySelector('[data-testid="total-laps"]')?.textContent,
    ).toBe("12.50");

    // Switch to Lane 4 (422.37m) -> 1:41.4 / lap and 11.84 laps
    const lane4Btn = [...container.querySelectorAll('[role="radio"]')].find(
      (el) => el.textContent?.trim() === "L4",
    ) as HTMLButtonElement;
    expect(lane4Btn).toBeDefined();
    await act(async () => {
      lane4Btn.click();
    });

    expect(
      container.querySelector('[data-testid="primary-lap"]')?.textContent,
    ).toBe("1:41.4");
    expect(
      container.querySelector('[data-testid="total-laps"]')?.textContent,
    ).toBe("11.84");
    expect(container.textContent).toContain("+5.4s");

    // Switch back to Lane 1 and click 3:00/km SSR table row -> 400m = 1:12.0
    const lane1Btn = [...container.querySelectorAll('[role="radio"]')].find(
      (el) => el.textContent?.trim() === "L1",
    ) as HTMLButtonElement;
    await act(async () => {
      lane1Btn.click();
    });

    const row300Btn = container.querySelector<HTMLButtonElement>(
      'tr[data-pace-row="3:00"] button',
    );
    expect(row300Btn).not.toBeNull();
    await act(async () => {
      row300Btn!.click();
    });

    expect(
      container.querySelector('[data-testid="primary-lap"]')?.textContent,
    ).toBe("1:12.0");
  });
});

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "@trainingloadai/messages/docs/en.json";
import { MARATHON_TARGET_CONFIGS } from "@/lib/marathon-target-paces";
import { MarathonTargetClient, type MarathonTargetClientUi } from "./client";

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
}

describe("MarathonTargetClient interaction (3-45)", () => {
  beforeEach(() => {
    stubBrowserGlobals();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it("displays 1:53:30 halfway time when Negative Split is selected and toggles mile/km tables", async () => {
    const targetCopy = enMessages.marathonTargetPace.targets["3-45"];
    const ui: MarathonTargetClientUi = {
      summary: enMessages.marathonTargetPace.ui.summary,
      splits: enMessages.marathonTargetPace.ui.splits,
      paceBand: enMessages.marathonTargetPace.ui.paceBand,
    };

    await act(async () => {
      root.render(
        <MarathonTargetClient
          config={MARATHON_TARGET_CONFIGS["3-45"]}
          targetCopy={{
            shortLabel: targetCopy.shortLabel,
            roundingNoteTitle: targetCopy.roundingNoteTitle,
            roundingNoteBody: targetCopy.roundingNoteBody,
          }}
          ui={ui}
        />,
      );
    });

    const summary = container.querySelector("dl")!;
    expect(summary.textContent).toContain("1:52:30");

    // Both mile and km tables exist in SSR/initial DOM; mile is visible, km is hidden
    const regions = [...container.querySelectorAll('[role="region"]')];
    expect(regions).toHaveLength(2);
    expect(regions[0].hasAttribute("hidden")).toBe(false);
    expect(regions[1].hasAttribute("hidden")).toBe(true);

    // Click Negative Split option (1:53:30 / 1:51:20)
    const buttons = [...container.querySelectorAll("button")];
    const negativeBtn = buttons.find((b) =>
      b.textContent?.includes("Negative (1:53:30 / 1:51:20)"),
    );
    expect(negativeBtn).toBeDefined();

    await act(async () => {
      negativeBtn!.click();
    });

    expect(summary.textContent).toContain("1:53:30");

    // Toggle to Kilometers (1-42.2)
    const kmBtn = buttons.find((b) =>
      b.textContent?.includes("Kilometers (1–42.2)"),
    );
    expect(kmBtn).toBeDefined();

    await act(async () => {
      kmBtn!.click();
    });

    expect(regions[0].hasAttribute("hidden")).toBe(true);
    expect(regions[1].hasAttribute("hidden")).toBe(false);
    expect(regions[1].textContent).toContain("3:44:50");
  });
});

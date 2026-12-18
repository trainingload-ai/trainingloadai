// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "@trainingloadai/messages/docs/en.json";
import { MARATHON_TARGET_CONFIGS } from "@/lib/marathon-target-paces";
import {
  getHalfMarathonTargetPageSpec,
  type HalfMarathonTargetUiCopy,
} from "@/lib/race-target-paces";
import {
  HalfMarathonTargetClient,
  MarathonTargetClient,
  type MarathonTargetClientUi,
} from "./client";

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

  it("displays 1:28:15 halfway time for 2-55 when Negative Split is selected and toggles mile/km tables", async () => {
    const targetCopy = enMessages.marathonTargetPace.targets["2-55"];
    const ui: MarathonTargetClientUi = {
      summary: enMessages.marathonTargetPace.ui.summary,
      splits: enMessages.marathonTargetPace.ui.splits,
      paceBand: enMessages.marathonTargetPace.ui.paceBand,
    };

    await act(async () => {
      root.render(
        <MarathonTargetClient
          config={MARATHON_TARGET_CONFIGS["2-55"]}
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
    expect(summary.textContent).toContain("1:27:30");

    // Both mile and km tables exist in SSR/initial DOM; mile is visible, km is hidden
    const regions = [...container.querySelectorAll('[role="region"]')];
    expect(regions).toHaveLength(2);
    expect(regions[0].hasAttribute("hidden")).toBe(false);
    expect(regions[1].hasAttribute("hidden")).toBe(true);

    // Click Negative Split option (1:28:15 / 1:26:35)
    const buttons = [...container.querySelectorAll("button")];
    const negativeBtn = buttons.find((b) =>
      b.textContent?.includes("Negative (1:28:15 / 1:26:35)"),
    );
    expect(negativeBtn).toBeDefined();

    await act(async () => {
      negativeBtn!.click();
    });

    expect(summary.textContent).toContain("1:28:15");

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
    expect(regions[1].textContent).toContain("2:54:50");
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

  it("updates HalfMarathonTargetClient (1-45) 10K summary to 50:15 on Negative Split and toggles mile/km tables", async () => {
    const spec = getHalfMarathonTargetPageSpec("1-45")!;
    const pageCopy = enMessages.paceChartHalfMarathon145.page;
    const rawUi = enMessages.paceChartTargets;
    const ui: HalfMarathonTargetUiCopy = {
      summaryAriaLabel: rawUi.summary.ariaLabel,
      avgPacePerMile: rawUi.summary.avgPacePerMile,
      avgPacePerKm: rawUi.summary.avgPacePerKm,
      perMileSuffix: rawUi.summary.perMileSuffix,
      perKmSuffix: rawUi.summary.perKmSuffix,
      speedAndVdotTemplate: rawUi.summary.speedAndVdot,
      checkpointsAria: "1:45 Half Marathon key checkpoint comparison",
      checkpointsCaption: "1:45 Half Marathon key checkpoints",
      colCheckpoint: rawUi.checkpoints.colCheckpoint,
      colEven: "Even (1:45:00)",
      colNegative: "Negative (1:44:50)",
      colBuffer: "GPS Buffer (1:44:47)",
      checkpointLabels: {
        "5k": rawUi.checkpoints.labels["5k"],
        "10k": rawUi.checkpoints.labels["10k"],
        "15k": rawUi.checkpoints.labels["15k"],
        "20k": rawUi.checkpoints.labels["20k"],
        finish21k: rawUi.checkpoints.labels.finish21k,
      },
      splitsSectionTitle: "1:45 Half Marathon Split Chart",
      unitLabel: rawUi.splits.unitLabel,
      strategyLabel: rawUi.splits.strategyLabel,
      strategyEvenChip: "Even (1:45:00)",
      strategyNegativeChip: "Negative (50:15 / 54:35)",
      strategyBufferChip: "GPS Buffer (1:44:47)",
      strategyEvenLabel: rawUi.splits.strategyEvenLabel,
      strategyNegativeLabel: "Negative split (50:15 / 54:35)",
      strategyBufferLabel: "Buffer preset (1:44:47)",
      tableAriaMile: "1:45 Half Marathon mile split chart",
      tableAriaKm: "1:45 Half Marathon kilometer split chart",
      tableCaptionMile: rawUi.splits.tableCaptionMile,
      tableCaptionKm: rawUi.splits.tableCaptionKm,
      colMile: rawUi.splits.colMile,
      colKilometer: rawUi.splits.colKilometer,
      colSegmentPace: rawUi.splits.colSegmentPace,
      colSegmentTime: rawUi.splits.colSegmentTime,
      colCumulativeElapsed: rawUi.splits.colCumulativeElapsed,
      colSplitCheckpoint: rawUi.splits.colCheckpoint,
      mileRowTemplate: rawUi.splits.mileRowLabel,
      kmRowTemplate: rawUi.splits.kmRowLabel,
      finishMileRowLabel: "13.11 mi (Finish)",
      finishKmRowLabel: "21.10 km (Finish)",
      pacePerMileUnit: rawUi.splits.pacePerMileUnit,
      pacePerKmUnit: rawUi.splits.pacePerKmUnit,
      avgPacePerMileTemplate: rawUi.splits.avgPacePerMile,
      avgPacePerKmTemplate: rawUi.splits.avgPacePerKm,
      unitMiles: rawUi.splits.unitMiles,
      unitKilometers: rawUi.splits.unitKilometers,
      emptyCell: rawUi.splits.emptyCell,
      tagLabels: {
        finish: rawUi.splits.tags.finish,
        "5k": rawUi.splits.tags["5k"],
        "10k": rawUi.splits.tags["10k"],
        "15k": rawUi.splits.tags["15k"],
        "20k": rawUi.splits.tags["20k"],
        "5mi": rawUi.splits.tags["5mi"],
        "10mi": rawUi.splits.tags["10mi"],
      },
      paceBandSectionTitle: "Printable 1:45 Half Pace Band (PNG & PDF)",
      paceBandLeadTemplate: rawUi.paceBand.sectionLead,
      paceBandMetaTemplate: rawUi.paceBand.metaSummary,
      downloadPng: "Download 1:45 Half Band PNG",
      printBand: "Print 1:45 Half Wristband",
      bandTitleTemplate: rawUi.paceBand.bandTitle,
      bandCheckpointMile: rawUi.paceBand.checkpointMile,
      bandCheckpointKm: rawUi.paceBand.checkpointKm,
      bandSplit: rawUi.paceBand.split,
      bandElapsed: rawUi.paceBand.elapsed,
      bandFinish: rawUi.paceBand.finish,
      bandCutLine: rawUi.paceBand.cutLine,
      checkpointCardCaption: "1:45 Half Marathon Checkpoint Card",
      pngButton: rawUi.paceBand.pngButton,
    };

    await act(async () => {
      root.render(
        <HalfMarathonTargetClient
          spec={spec}
          content={{
            shortLabel: pageCopy.shortLabel,
            bandLabel: pageCopy.bandLabel,
            milesToggleLabel: pageCopy.milesToggleLabel,
            kmToggleLabel: pageCopy.kmToggleLabel,
            splitSectionLead: pageCopy.splitSectionLead,
            summaryThirdLabel: pageCopy.summaryThirdLabel,
            quickChartAlt: pageCopy.quickChartAlt,
            roundingNoteTitle: pageCopy.roundingNoteTitle,
            roundingNoteBody: pageCopy.roundingNoteBody,
          }}
          ui={ui}
        />,
      );
    });

    const summary = container.querySelector("dl")!;
    expect(summary.textContent).toContain("49:46");
    expect(summary.textContent).toContain("8:00.6");
    expect(summary.textContent).toContain("4:58.6");

    // 3 regions: checkpoints comparison table + mile splits (visible) + km splits (hidden)
    const regions = [...container.querySelectorAll('[role="region"]')];
    expect(regions).toHaveLength(3);
    expect(regions[1].hasAttribute("hidden")).toBe(false);
    expect(regions[2].hasAttribute("hidden")).toBe(true);

    // Click Negative Split (50:15 / 54:35)
    const buttons = [...container.querySelectorAll("button")];
    const negativeBtn = buttons.find((b) =>
      b.textContent?.includes("Negative (50:15 / 54:35)"),
    );
    expect(negativeBtn).toBeDefined();

    await act(async () => {
      negativeBtn!.click();
    });

    expect(summary.textContent).toContain("50:15");
    expect(container.textContent).toContain("1:44:50");

    // Toggle to Kilometers (1-21.1)
    const kmBtn = buttons.find((b) =>
      b.textContent?.includes("Kilometers (1–21.1)"),
    );
    expect(kmBtn).toBeDefined();

    await act(async () => {
      kmBtn!.click();
    });

    expect(regions[1].hasAttribute("hidden")).toBe(true);
    expect(regions[2].hasAttribute("hidden")).toBe(false);
    expect(regions[2].textContent).toContain("50:15");
    expect(regions[2].textContent).toContain("1:44:50");
  });
});

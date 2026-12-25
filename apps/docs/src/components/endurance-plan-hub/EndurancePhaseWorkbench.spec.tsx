// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { endurancePlanHubSlugs } from "@/lib/endurance-plan-hubs";
import { i18n } from "@/lib/i18n";
import { EndurancePhaseWorkbench } from "./EndurancePhaseWorkbench";
import { getPhaseTimelineCopy } from "./phase-coach-notes";
import { getHubUiMicroCopy, getSportProfile } from "./sport-profile";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CYCLING_ROWS: ReadonlyArray<readonly [string, string, string]> = [
  ["Weeks 1–4", "Base", "Endurance riding and first FTP check."],
  ["Weeks 5–9", "Build", "Sweet-spot and threshold work."],
  ["Weeks 10–13", "Peak", "Race-specific climbing and tempo blocks."],
  ["Weeks 14–16", "Taper", "Cut volume and recover TSB."],
];

const SWIM_ROWS: ReadonlyArray<readonly [string, string, string]> = [
  ["Weeks 1–4", "Aerobic base", "Easy aerobic swimming."],
  ["Weeks 3–8", "Technique", "Drill and kick beside aerobic work."],
  ["Weeks 5–12", "CSS sets", "One CSS threshold set most weeks."],
  ["Weeks 10–16", "Race prep", "Open-water or pace-specific work."],
];

describe("EndurancePhaseWorkbench", () => {
  it("provides native per-phase coach adjustment notes for all 4 sports across all 10 locales", () => {
    for (const slug of endurancePlanHubSlugs) {
      const enCopy = getPhaseTimelineCopy(slug, "en");
      for (const lang of i18n.languages) {
        const copy = getPhaseTimelineCopy(slug, lang);
        expect(copy.notes).toHaveLength(4);
        if (lang !== "en") {
          expect(copy.notes[0].suggestion).not.toBe(enCopy.notes[0].suggestion);
        }
        for (const note of copy.notes) {
          expect(note.trigger.length).toBeGreaterThan(0);
          expect(note.suggestion.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("renders sequential timeline with in-place coach note switching, expand-all, and reset", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const profile = getSportProfile("cycling-training-plan");
    const timelineCopy = getPhaseTimelineCopy("cycling-training-plan", "en");

    await act(async () => {
      root.render(
        <EndurancePhaseWorkbench
          previewRows={CYCLING_ROWS}
          weeksSummary="12–16 week framework"
          levelSummary="Base fitness"
          volumeSummary="3–5 rides/week"
          raceSplits={profile.raceSplits}
          metricAnchors={profile.metricAnchors}
          timelineMode="sequential"
          ui={getHubUiMicroCopy("en")}
          timelineCopy={timelineCopy}
        />,
      );
    });

    const nodes = container.querySelectorAll("[data-phase-node]");
    expect(nodes).toHaveLength(4);
    // Phase 0 opens by default so a concrete coach adjustment is visible right away
    expect(nodes[0].getAttribute("data-active")).toBe("true");
    expect(container.querySelectorAll("[data-phase-coach-note]")).toHaveLength(1);
    expect(
      container.querySelector('[data-phase-coach-note="0"]')?.textContent,
    ).toContain(timelineCopy.notes[0].suggestion);

    // Click last phase (Taper) -> opens in-place directly inside node 3
    const lastTrigger = nodes[3].querySelector("button") as HTMLButtonElement;
    await act(async () => {
      lastTrigger.click();
    });

    expect(nodes[3].getAttribute("data-active")).toBe("true");
    expect(
      container.querySelector('[data-phase-coach-note="3"]')?.textContent,
    ).toContain(timelineCopy.notes[3].suggestion);

    // Expand all shows all 4 coach notes at once
    const expandAllBtn = container.querySelector(
      '[data-timeline-expand-all="true"]',
    ) as HTMLButtonElement;
    await act(async () => {
      expandAllBtn.click();
    });
    expect(container.querySelectorAll("[data-phase-coach-note]")).toHaveLength(4);

    // Reset restores single-focus Phase 0
    const resetBtn = container.querySelector(
      '[data-timeline-reset="true"]',
    ) as HTMLButtonElement;
    await act(async () => {
      resetBtn.click();
    });
    expect(container.querySelectorAll("[data-phase-coach-note]")).toHaveLength(1);
    expect(nodes[0].getAttribute("data-active")).toBe("true");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("renders overlapping swim timeline tracks accurately", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const profile = getSportProfile("swim-training-plan");
    const timelineCopy = getPhaseTimelineCopy("swim-training-plan", "zh");

    await act(async () => {
      root.render(
        <EndurancePhaseWorkbench
          previewRows={SWIM_ROWS}
          weeksSummary="12–16 周"
          levelSummary="有连续游基础"
          volumeSummary="每周 2–4 次"
          raceSplits={profile.raceSplits}
          metricAnchors={profile.metricAnchors}
          timelineMode="overlapping"
          ui={getHubUiMicroCopy("zh")}
          timelineCopy={timelineCopy}
        />,
      );
    });

    const rootEl = container.querySelector("[data-phase-workbench]");
    expect(rootEl?.getAttribute("data-timeline-mode")).toBe("overlapping");
    expect(container.querySelectorAll("[data-phase-node]")).toHaveLength(4);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});

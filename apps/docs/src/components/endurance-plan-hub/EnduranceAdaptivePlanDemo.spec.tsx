// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { endurancePlanHubSlugs } from "@/lib/endurance-plan-hubs";
import { i18n } from "@/lib/i18n";
import { EnduranceAdaptivePlanDemo } from "./EnduranceAdaptivePlanDemo";
import { getAdaptivePlanDemoCopy } from "./adaptive-plan-demo";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("EnduranceAdaptivePlanDemo", () => {
  it("provides native localized demo copy with consistent counts and shared goals across all 10 locales", () => {
    for (const slug of endurancePlanHubSlugs) {
      const enDemo = getAdaptivePlanDemoCopy(slug, "en");
      for (const lang of i18n.languages) {
        const copy = getAdaptivePlanDemoCopy(slug, lang);
        expect(copy.sharedGoal.length).toBeGreaterThan(0);
        expect(copy.seeDemoCta.length).toBeGreaterThan(0);
        expect(copy.changeToggle.length).toBeGreaterThan(0);
        expect(copy.profiles).toHaveLength(2);
        expect(copy.profiles[0].label).not.toBe(copy.profiles[1].label);

        if (lang !== "en") {
          expect(copy.sharedGoal).not.toBe(enDemo.sharedGoal);
          expect(copy.changeToggle).not.toBe(enDemo.changeToggle);
          expect(copy.profiles[0].coachReason).not.toBe(
            enDemo.profiles[0].coachReason,
          );
        }

        // Cycling 3 vs 5 rides and Swim 3 vs 4 swims match their full weekly day counts exactly
        if (slug === "cycling-training-plan") {
          expect(copy.profiles[0].days).toHaveLength(3);
          expect(copy.profiles[1].days).toHaveLength(5);
        }
        if (slug === "swim-training-plan") {
          expect(copy.profiles[0].days).toHaveLength(3);
          expect(copy.profiles[1].days).toHaveLength(4);
        }

        for (const profile of copy.profiles) {
          expect(profile.scheduleScope.length).toBeGreaterThan(0);
          expect(profile.changeHeadline.length).toBeGreaterThan(0);
          expect(profile.baselineSummary.length).toBeGreaterThan(0);
          expect(profile.days.some((d) => Boolean(d.changed))).toBe(true);
        }
      }
    }
  });

  it("renders change summary above schedule, switches availability tiers and baseline, and resets cleanly", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const demo = getAdaptivePlanDemoCopy("cycling-training-plan", "zh");
    const href =
      "https://app.trainingload.ai/zh/plans/create?source=cycling-training-plan&sport=cycling&placement=adaptive_demo";

    await act(async () => {
      root.render(
        <EnduranceAdaptivePlanDemo
          slug="cycling-training-plan"
          lang="zh"
          demo={demo}
          appCreateHref={href}
          viewPhasesLabel="查看阶段参考"
        />,
      );
    });

    const rootEl = container.querySelector("[data-adaptive-plan-demo]")!;
    const summaryEl = container.querySelector('[data-demo-summary="true"]')!;
    const scheduleEl = container.querySelector('[data-demo-schedule="true"]')!;

    // Summary must precede the full schedule in DOM order so mobile users see the change & rationale immediately
    expect(
      summaryEl.compareDocumentPosition(scheduleEl) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    expect(rootEl.getAttribute("data-profile-id")).toBe("steady");
    expect(rootEl.getAttribute("data-change-active")).toBe("true");
    expect(container.querySelectorAll("article")).toHaveLength(3);
    expect(container.querySelectorAll('[data-changed="true"]')).toHaveLength(1);
    expect(summaryEl.textContent).toContain(demo.profiles[0].changeHeadline);
    expect(summaryEl.textContent).toContain(demo.profiles[0].coachReason);
    expect(summaryEl.textContent).toContain(demo.pendingBadge);

    const resetBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.includes(demo.resetLabel),
    ) as HTMLButtonElement;
    expect(resetBtn.disabled).toBe(true);

    // Switch to 5-day cycling profile -> exact 5 days rendered with updated headline/rationale
    const profile2Btn = container.querySelector(
      '[data-demo-profile-btn="ambitious"]',
    ) as HTMLButtonElement;
    await act(async () => {
      profile2Btn.click();
    });

    expect(rootEl.getAttribute("data-profile-id")).toBe("ambitious");
    expect(container.querySelectorAll("article")).toHaveLength(5);
    expect(summaryEl.textContent).toContain(demo.profiles[1].changeHeadline);
    expect(summaryEl.textContent).toContain(demo.profiles[1].coachReason);
    expect(resetBtn.disabled).toBe(false);

    // Toggle to Original plan
    const baselineBtn = container.querySelector(
      '[data-demo-mode-btn="baseline"]',
    ) as HTMLButtonElement;
    await act(async () => {
      baselineBtn.click();
    });

    expect(rootEl.getAttribute("data-change-active")).toBe("false");
    expect(container.querySelectorAll('[data-changed="true"]')).toHaveLength(0);
    expect(summaryEl.textContent).toContain(demo.profiles[1].baselineSummary);
    expect(summaryEl.textContent).not.toContain(demo.pendingBadge);
    expect(container.textContent).not.toContain("实际骑成高强度团骑");

    // Reset restores default (steady 3-day + changed active)
    await act(async () => {
      resetBtn.click();
    });

    expect(rootEl.getAttribute("data-profile-id")).toBe("steady");
    expect(rootEl.getAttribute("data-change-active")).toBe("true");
    expect(container.querySelectorAll("article")).toHaveLength(3);
    expect(resetBtn.disabled).toBe(true);

    const links = Array.from(container.querySelectorAll("a"));
    expect(links[0]?.getAttribute("href")).toBe(href);
    expect(links[1]?.getAttribute("href")).toBe("#phases");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});

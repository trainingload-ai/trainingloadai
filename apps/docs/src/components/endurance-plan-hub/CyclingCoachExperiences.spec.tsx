// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/lib/i18n";
import { CyclingCoachCalendarAnimation } from "./CyclingCoachCalendarAnimation";
import { CyclingMcpAndPhases } from "./CyclingMcpAndPhases";
import { getCyclingAnimationCopy } from "./cycling-coach-animation-data";
import {
  CYCLING_MCP_WALL_CLIENTS,
  getCyclingBenefits,
  getCyclingMcpCopy,
} from "./cycling-mcp-data";
import { getPhaseTimelineCopy } from "./phase-coach-notes";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mockMatchMedia(reduced: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reduced : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("CyclingCoachCalendarAnimation & CyclingMcpAndPhases", () => {
  it("provides native animation, rider benefits, and MCP copy across all 10 locales", () => {
    const enAnim = getCyclingAnimationCopy("en");
    const enMcp = getCyclingMcpCopy("en");
    const enBenefits = getCyclingBenefits("en");

    for (const lang of i18n.languages) {
      const anim = getCyclingAnimationCopy(lang);
      const mcp = getCyclingMcpCopy(lang);
      const benefits = getCyclingBenefits(lang);
      expect(anim.scenarios).toHaveLength(2);
      expect(anim.stageLabels).toHaveLength(5);
      expect(benefits).toHaveLength(3);
      expect(mcp.question.length).toBeGreaterThan(8);
      expect(mcp.answer.length).toBeGreaterThan(8);
      expect(mcp.plannedLabel.length).toBeGreaterThan(2);
      expect(mcp.actualLabel.length).toBeGreaterThan(2);
      if (lang !== "en") {
        expect(anim.scenarios[0].stageMessage[2]).not.toBe(
          enAnim.scenarios[0].stageMessage[2],
        );
        expect(mcp.title).not.toBe(enMcp.title);
        expect(benefits[0].title).not.toBe(enBenefits[0].title);
      }
    }
  });

  it("auto-advances without pause/replay or demo footer chrome, switches scenarios, and keeps rest day free of ride bars", async () => {
    vi.useFakeTimers();
    mockMatchMedia(false);

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const copy = getCyclingAnimationCopy("zh");

    await act(async () => {
      root.render(<CyclingCoachCalendarAnimation copy={copy} />);
    });

    const el = container.querySelector("[data-cycling-coach-animation]")!;
    expect(el.getAttribute("data-anim-stage")).toBe("0");
    expect(el.getAttribute("data-anim-playing")).toBe("true");

    // Pause, replay, and footer CTA/disclaimer chrome must be completely removed
    expect(container.querySelector('[data-anim-play-toggle="true"]')).toBeNull();
    expect(container.querySelector('[data-anim-replay="true"]')).toBeNull();
    expect(container.querySelector('a[href="#phases"]')).toBeNull();
    expect(container.textContent).not.toContain("演示流程");
    expect(container.textContent).not.toContain("去应用中生成我的计划");

    // Advance Stage 0 -> 1 -> 2 -> 3 -> 4
    await act(async () => {
      vi.advanceTimersByTime(3250);
    });
    expect(el.getAttribute("data-anim-stage")).toBe("1");
    expect(
      container.querySelector('[data-day-id="wed"]')?.getAttribute("data-day-state"),
    ).toBe("actual");

    await act(async () => {
      vi.advanceTimersByTime(3650);
    });
    expect(el.getAttribute("data-anim-stage")).toBe("2");
    expect(
      container.querySelector('[data-day-id="thu"]')?.getAttribute("data-day-state"),
    ).toBe("draft");

    await act(async () => {
      vi.advanceTimersByTime(4650);
    });
    expect(el.getAttribute("data-anim-stage")).toBe("3");

    await act(async () => {
      vi.advanceTimersByTime(2650);
    });
    expect(el.getAttribute("data-anim-stage")).toBe("4");
    expect(
      container.querySelector('[data-day-id="thu"]')?.getAttribute("data-day-state"),
    ).toBe("confirmed");

    // Switch scenario to busy-week and verify Rest day has NO intensity bars in draft & confirmed states
    const busyTab = container.querySelector(
      '[data-anim-scenario-btn="busy-week"]',
    ) as HTMLButtonElement;
    await act(async () => {
      busyTab.click();
    });
    expect(el.getAttribute("data-scenario-id")).toBe("busy-week");
    expect(el.getAttribute("data-anim-playing")).toBe("true");

    const stage2Btn = container.querySelector(
      '[data-anim-stage-btn="2"]',
    ) as HTMLButtonElement;
    await act(async () => {
      stage2Btn.click();
    });

    const thuDraftTile = container.querySelector('[data-day-id="thu"]')!;
    expect(thuDraftTile.getAttribute("data-is-rest")).toBe("true");
    expect(thuDraftTile.querySelector('[data-rest-no-bars="true"]')).not.toBeNull();
    expect(thuDraftTile.querySelector("svg[viewBox='0 0 80 22']")).toBeNull();

    // Clicking the demo Confirm button advances immediately to Stage 4 and updates schedule caption honestly
    const confirmBtn = container.querySelector(
      '[data-demo-confirm-btn="true"]',
    ) as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });
    expect(el.getAttribute("data-anim-stage")).toBe("4");
    expect(
      container.querySelector('[data-schedule-caption="true"]')?.textContent,
    ).toContain("调整后 2 堂骑行");
    expect(
      container
        .querySelector('[data-day-id="thu"]')
        ?.querySelector("svg[viewBox='0 0 80 22']"),
    ).toBeNull();

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("renders static readable proposal state under prefers-reduced-motion", async () => {
    mockMatchMedia(true);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <CyclingCoachCalendarAnimation copy={getCyclingAnimationCopy("zh")} />,
      );
    });

    const el = container.querySelector("[data-cycling-coach-animation]")!;
    expect(el.getAttribute("data-anim-stage")).toBe("2");
    expect(el.getAttribute("data-anim-playing")).toBe("false");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("renders the 10-client MCP brand wall with DSH & WorkBuddy last, removes read-only shield/tabs, and expands all 4 phases directly", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const mcpCopy = getCyclingMcpCopy("zh");
    const timelineCopy = getPhaseTimelineCopy("cycling-training-plan", "zh");

    await act(async () => {
      root.render(
        <CyclingMcpAndPhases
          lang="zh"
          mcpCopy={mcpCopy}
          mcpHref="/zh/features/mcp"
          phaseTitle="12–16 周骑行阶段参考"
          phaseSubtitle="阶段参考说明"
          previewRows={[
            ["第 1–4 周", "基础", "耐力基础说明"],
            ["第 5–9 周", "强化", "甜区阈值说明"],
            ["第 10–13 周", "峰值", "专项长骑说明"],
            ["第 14–16 周", "减量", "赛前减量说明"],
          ]}
          weeksSummary="12–16 周参考周期"
          levelSummary="有骑行基础"
          volumeSummary="每周 3–5 次"
          metricAnchors={["FTP / CP", "TSS", "CTL · ATL · TSB"]}
          timelineCopy={timelineCopy}
        />,
      );
    });

    // Right wall uses 3/4/3 rows with all 10 verified clients in exact order (DSH, WorkBuddy last)
    const wallRows = Array.from(
      container.querySelectorAll("[data-mcp-client-wall] ul[data-row-size]"),
    );
    expect(wallRows.map((ul) => Number(ul.getAttribute("data-row-size")))).toEqual([
      3, 4, 3,
    ]);
    const wallLinks = Array.from(
      container.querySelectorAll<HTMLAnchorElement>("[data-mcp-wall-client]"),
    );
    expect(wallLinks.map((a) => a.getAttribute("data-mcp-wall-client"))).toEqual(
      CYCLING_MCP_WALL_CLIENTS.map((c) => c.id),
    );
    expect(wallLinks.slice(-2).map((a) => a.getAttribute("data-mcp-wall-client"))).toEqual([
      "dsh",
      "workbuddy",
    ]);
    for (const a of wallLinks) {
      expect(a.getAttribute("href")).toMatch(/^\/zh\/features\/mcp/);
      expect(a.getAttribute("aria-label")).toBeTruthy();
    }

    // No panel helper copy, no left 3-tab selector, no old Q&A meta labels, and no red-boxed read-only shield footer
    expect(container.querySelector('[role="tablist"]')).toBeNull();
    expect(container.textContent).not.toContain("默认只读取训练记录与日历");
    expect(container.textContent).not.toContain("支持你常用的 AI 客户端");
    expect(container.textContent).not.toContain("点选任意客户端");
    expect(container.textContent).not.toContain("你这样问");
    expect(container.textContent).not.toContain("你的 AI 助手");

    // Quiet micro-conversation + shared-scale Wednesday intensity comparison present
    const conv = container.querySelector('[data-mcp-conversation="true"]');
    expect(conv).not.toBeNull();
    expect(conv?.textContent).toContain(mcpCopy.question);
    expect(conv?.textContent).toContain(mcpCopy.answer);
    const compare = container.querySelector('[data-mcp-intensity-compare="true"]');
    expect(compare).not.toBeNull();
    expect(compare?.querySelectorAll("svg")).toHaveLength(2);
    expect(compare?.textContent).toContain(mcpCopy.plannedLabel);
    expect(compare?.textContent).toContain(mcpCopy.actualLabel);

    // Localized MCP primary CTA link still present
    const mcpLink = container.querySelector('a[href="/zh/features/mcp"]');
    expect(mcpLink?.textContent).toContain(mcpCopy.connectCta);

    // #phases is always expanded directly (no <details>, all 4 phase cards + notes visible, no buttons/repeated confirm cue)
    const phasesSection = container.querySelector(
      'section#phases[data-cycling-phases-expanded="true"]',
    );
    expect(phasesSection).not.toBeNull();
    expect(container.querySelector("details#phases")).toBeNull();
    expect(container.querySelectorAll("[data-cycling-phase-card]")).toHaveLength(4);
    expect(container.querySelectorAll("[data-phase-coach-note]")).toHaveLength(4);
    expect(phasesSection?.querySelectorAll("button")).toHaveLength(0);
    expect(phasesSection?.textContent).not.toContain("只看当前阶段");
    expect(phasesSection?.textContent).not.toContain("还原");
    expect(phasesSection?.textContent).not.toContain("应用内提出建议，经你确认后才会更新日历");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});

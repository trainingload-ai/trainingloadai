import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildPhaseTracks,
  filterAthleteMethodItems,
  getHeroBadgeLabel,
  getHubUiMicroCopy,
  getSportProfile,
  parseWeekRange,
  segmentCjkHeroPhrases,
} from "./sport-profile";
import {
  endurancePlanHubSlugs,
  type EndurancePlanHub,
} from "@/lib/endurance-plan-hubs";
import { i18n } from "@/lib/i18n";

function readHubPage(locale: string, slug: (typeof endurancePlanHubSlugs)[number]) {
  const json = JSON.parse(
    readFileSync(
      new URL(
        `../../../../../packages/messages/docs/${locale}.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  );
  return json.endurancePlanHubs.pages[slug] as EndurancePlanHub;
}

describe("endurance-plan-hub sport-profile", () => {
  it("parses localized week ranges across Latin and CJK formats", () => {
    expect(parseWeekRange("Weeks 1–4")).toEqual({ start: 1, end: 4 });
    expect(parseWeekRange("Wochen 5–9")).toEqual({ start: 5, end: 9 });
    expect(parseWeekRange("第 10–13 周")).toEqual({ start: 10, end: 13 });
    expect(parseWeekRange("1〜4週")).toEqual({ start: 1, end: 4 });
    expect(parseWeekRange("14–16주차")).toEqual({ start: 14, end: 16 });
    expect(parseWeekRange("Overview")).toBeNull();
  });

  it("segments zh and zh-hant H1 titles into natural phrases without mutating textContent", () => {
    for (const locale of ["zh", "zh-hant"] as const) {
      for (const slug of endurancePlanHubSlugs) {
        const page = readHubPage(locale, slug);
        const chunks = segmentCjkHeroPhrases(page.title, locale);
        expect(chunks).not.toBeNull();
        expect(chunks!.join("")).toBe(page.title);
      }
    }

    const zhCycling = segmentCjkHeroPhrases(
      readHubPage("zh", "cycling-training-plan").title,
      "zh",
    )!;
    expect(zhCycling).toContain("按每周能骑几天");
    expect(zhCycling).toContain("动态调整的");
    expect(zhCycling).toContain("骑行训练计划");

    const zhHant703 = segmentCjkHeroPhrases(
      readHubPage("zh-hant", "ironman-70-3-training-plan").title,
      "zh-hant",
    )!;
    expect(zhHant703).toContain("依三項基礎");
    expect(zhHant703).toContain("與體能");
    expect(zhHant703.some((c) => c.includes("半程鐵人／70.3"))).toBe(true);
    expect(zhHant703).toContain("訓練計畫");

    expect(segmentCjkHeroPhrases("Cycling training plan", "en")).toBeNull();
  });

  it("filters author-facing meta-instructions while keeping athlete training bullets", () => {
    expect(
      filterAthleteMethodItems([
        "Use the CSS calculator for two timed distances.",
        "Keep easy swimming clearly slower than CSS.",
        "Do not publish invented daily yardage tables on this page.",
      ]),
    ).toEqual([
      "Use the CSS calculator for two timed distances.",
      "Keep easy swimming clearly slower than CSS.",
    ]);

    expect(
      filterAthleteMethodItems([
        "本页不编造逐日 TSS 表。",
        "有活动文件时用 FTP 计算器估一下。",
      ]),
    ).toEqual(["有活动文件时用 FTP 计算器估一下。"]);

    expect(
      filterAthleteMethodItems([
        "Use the training load calculator for a short CTL/ATL/TSB what-if.",
      ]),
    ).toEqual([
      "Use the training load calculator for a short CTL/ATL/TSB what-if.",
    ]);
  });

  it("builds concise sport badges from existing localized sport labels", () => {
    expect(
      getHeroBadgeLabel(readHubPage("zh", "cycling-training-plan")),
    ).toBe("骑行");
    expect(
      getHeroBadgeLabel(readHubPage("zh", "ironman-70-3-training-plan")),
    ).toBe("铁人三项 · 70.3");
    expect(
      getHeroBadgeLabel(readHubPage("zh-hant", "ironman-70-3-training-plan")),
    ).toBe("鐵人三項 · 70.3");
    expect(
      getHeroBadgeLabel(readHubPage("en", "swim-training-plan")),
    ).toBe("Swimming");
  });

  it("detects sequential cycling phases vs overlapping swim phases from real previewRows", () => {
    const cycling = buildPhaseTracks([
      ["Weeks 1–4", "Base", "Base work"],
      ["Weeks 5–9", "Build", "Build work"],
      ["Weeks 10–13", "Peak", "Peak work"],
      ["Weeks 14–16", "Taper", "Taper work"],
    ]);
    expect(cycling.totalWeeks).toBe(16);
    expect(cycling.hasOverlaps).toBe(false);
    expect(cycling.tracks[0]).toMatchObject({ leftPct: 0, widthPct: 25 });
    expect(cycling.tracks[3].leftPct + cycling.tracks[3].widthPct).toBeCloseTo(
      100,
      5,
    );

    const swim = buildPhaseTracks([
      ["Weeks 1–4", "Aerobic base", "Aerobic work"],
      ["Weeks 3–8", "Technique", "Technique work"],
      ["Weeks 5–12", "CSS sets", "CSS work"],
      ["Weeks 10–16", "Race prep", "Race work"],
    ]);
    expect(swim.totalWeeks).toBe(16);
    expect(swim.hasOverlaps).toBe(true);
    expect(swim.tracks[1].leftPct).toBeCloseTo((2 / 16) * 100, 5);
    expect(swim.tracks[1].widthPct).toBeCloseTo((6 / 16) * 100, 5);
  });

  it("falls back cleanly without NaN when week labels are unparseable or empty", () => {
    expect(buildPhaseTracks([])).toEqual({
      totalWeeks: 0,
      hasOverlaps: false,
      tracks: [],
    });

    const fallback = buildPhaseTracks([
      ["Phase A", "Base", "Base work"],
      ["Phase B", "Build", "Build work"],
    ]);
    expect(fallback.hasOverlaps).toBe(false);
    expect(fallback.tracks.map((t) => t.widthPct)).toEqual([50, 50]);
  });

  it("provides distinct sport profiles for all four hub slugs and UI copy for all supported locales", () => {
    for (const slug of endurancePlanHubSlugs) {
      const profile = getSportProfile(slug);
      expect(profile.metricAnchors.length).toBeGreaterThanOrEqual(2);
      expect(profile.surfaceOrder).toHaveLength(3);
    }

    expect(getSportProfile("ironman-70-3-training-plan").raceTotalLabel).toBe(
      "113 km",
    );
    expect(
      getSportProfile("olympic-triathlon-training-plan").raceTotalLabel,
    ).toBe("51.5 km");
    expect(getSportProfile("swim-training-plan").timelineMode).toBe(
      "overlapping",
    );
    expect(getSportProfile("swim-training-plan").surfaceOrder[0]).toBe(
      "analysis",
    );
    expect(getSportProfile("swim-training-plan").surfaceOrder).toEqual([
      "analysis",
      "calendar",
      "coach",
    ]);

    for (const lang of i18n.languages) {
      const copy = getHubUiMicroCopy(lang);
      expect(copy.allPhasesLabel.length).toBeGreaterThan(0);
      expect(copy.surfaceLabels.calendar.length).toBeGreaterThan(0);
      expect(copy.zoomPreviewLabel.length).toBeGreaterThan(0);
      expect(copy.heroDestinationNote.length).toBeGreaterThan(0);
    }
  });
});

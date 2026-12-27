import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import {
  BILINGUAL_EN_JA_PATHS,
  BILINGUAL_EN_ZH_PATHS,
  ENGLISH_ONLY_INDEXED_PATHS,
} from "@/lib/locale-url";
import { isIndexableSitemapUrl } from "@/lib/public-html-url";

vi.mock("@/lib/source", () => ({
  source: {
    getPage: () => undefined,
    generateParams: () => [],
  },
}));

vi.mock("@/lib/blog-source", () => ({
  blogSource: { getPage: () => undefined },
  blogAlternatesForSlug: () => ({}),
  blogIndexAlternates: () => ({}),
  generateNativeBlogParams: () => [],
  getNativeBlogLanguages: () => [],
  getNativeBlogPages: () => [],
}));

import sitemap from "./sitemap";

describe("sitemap", () => {
  it("is regenerated daily and includes the reported RPE route", async () => {
    const source = await readFile(
      new URL("./sitemap.ts", import.meta.url),
      "utf8",
    );

    expect(source).toContain("export const revalidate = 86_400");
    expect(source).toContain('"/rpe-scale"');
    expect(source).toContain('"/running-pace-calculator"');
    expect(source).toContain('"/race-time-predictor"');
    expect(source).toContain('"/tss-calculator"');
    expect(source).toContain('"/training-load-calculator"');
    expect(source).toContain('"/zone-2-heart-rate-calculator"');
    expect(source).toContain('"/brick-workout"');
    expect(source).toContain('"/olympic-triathlon-training-plan"');
    expect(source).toContain('"/swim-training-plan"');
    expect(source).toContain('"/css-calculator"');
    expect(source).toContain('"/alternatives"');
    expect(source).toContain('"/workout-editor"');
    expect(source).toContain('"/ai-marathon-training-plan"');
    expect(source).toContain('"/ai-half-marathon-training-plan"');
    expect(source).toContain('"/cycling-training-plan"');
    expect(source).toContain('"/ironman-70-3-training-plan"');
    expect(source).toContain('"/rpe-scale": "2026-08-28"');
    expect(source).toContain("const deduped = new Map");
    expect(source).toContain("isIndexableSitemapUrl");
    expect(source).toContain("for (const lang of seoIndexedLanguagesForPath(pathname))");
    expect(source).not.toContain(
      "Couch to 5K is the first landing page with complete copy in every locale",
    );
  });

  it("does not emit public .md/.mdx locs or junk markdown paths", async () => {
    const source = await readFile(
      new URL("./sitemap.ts", import.meta.url),
      "utf8",
    );

    expect(source).not.toContain("`/pricing.md`");
    expect(source).not.toContain("`/tools.md`");
    expect(source).not.toMatch(/url:\s*`\$\{siteUrl\}\/pricing\.md`/);
    expect(source).not.toMatch(/url:\s*`\$\{siteUrl\}\/tools\.md`/);
    expect(source).not.toMatch(/url:\s*`[^`]*\.(md|mdx)`/);

    const junk = [
      "https://www.trainingload.ai/pricing.md",
      "https://www.trainingload.ai/tools.md",
      "https://www.trainingload.ai/es/docs/guide/effective-vo2max-for-endurance.mdx",
      "https://www.trainingload.ai/ko/docs/planning/manual-workout-editor.mdx",
    ];
    for (const url of junk) {
      expect(isIndexableSitemapUrl(url)).toBe(false);
    }

    expect(
      isIndexableSitemapUrl("https://www.trainingload.ai/pricing"),
    ).toBe(true);
    expect(isIndexableSitemapUrl("https://www.trainingload.ai/tools")).toBe(
      true,
    );
    expect(
      isIndexableSitemapUrl("https://www.trainingload.ai/5k-training-plan"),
    ).toBe(true);
    expect(
      isIndexableSitemapUrl("https://www.trainingload.ai/ai-training-plan"),
    ).toBe(true);
    expect(
      isIndexableSitemapUrl(
        "https://www.trainingload.ai/ai-marathon-training-plan",
      ),
    ).toBe(true);
    expect(
      isIndexableSitemapUrl(
        "https://www.trainingload.ai/ai-half-marathon-training-plan",
      ),
    ).toBe(true);
    expect(
      isIndexableSitemapUrl(
        "https://www.trainingload.ai/running-pace-calculator",
      ),
    ).toBe(true);
    expect(
      isIndexableSitemapUrl(
        "https://www.trainingload.ai/race-time-predictor",
      ),
    ).toBe(true);
    expect(
      isIndexableSitemapUrl("https://www.trainingload.ai/tss-calculator"),
    ).toBe(true);
    expect(
      isIndexableSitemapUrl(
        "https://www.trainingload.ai/training-load-calculator",
      ),
    ).toBe(true);
    expect(
      isIndexableSitemapUrl(
        "https://www.trainingload.ai/zh/training-load-calculator",
      ),
    ).toBe(true);
    expect(
      isIndexableSitemapUrl(
        "https://www.trainingload.ai/zh/running-pace-calculator",
      ),
    ).toBe(true);
    expect(
      isIndexableSitemapUrl(
        "https://www.trainingload.ai/zh/race-time-predictor",
      ),
    ).toBe(true);
    expect(
      isIndexableSitemapUrl(
        "https://www.trainingload.ai/blog/what-are-ctl-atl-tsb",
      ),
    ).toBe(true);
  });

  it("excludes secondary locales and keeps primary and English-only paths", async () => {
    const entries = await sitemap();
    const urls = entries.map((entry) => entry.url);
    const secondaryLocalePattern =
      /^https:\/\/www\.trainingload\.ai\/(?:ko|de|fr|es|it|pt-BR)(?:\/|$)/;

    expect(urls.filter((url) => secondaryLocalePattern.test(url))).toEqual([]);

    for (const path of [
      "/",
      "/tools",
      "/converter",
      "/tcx-to-fit",
      "/gpx-to-fit",
      "/fit-to-tcx",
      "/fit-course-converter",
      "/fit-file-viewer",
    ]) {
      const normalized = path === "/" ? "" : path;
      expect(urls).toContain(`https://www.trainingload.ai${normalized || "/"}`);
      expect(urls).toContain(`https://www.trainingload.ai/zh${normalized}`);
      expect(urls).toContain(`https://www.trainingload.ai/ja${normalized}`);
      expect(urls).toContain(
        `https://www.trainingload.ai/zh-hant${normalized}`,
      );

      const enEntry = entries.find(
        (entry) =>
          entry.url === `https://www.trainingload.ai${normalized || "/"}`,
      );
      expect(Object.keys(enEntry?.alternates?.languages ?? {})).toEqual([
        "en",
        "zh-Hans",
        "ja",
        "zh-Hant",
        "x-default",
      ]);
    }

    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(
      "/pace-charts/half-marathon/1-45",
    );
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(
      "/pace-charts/half-marathon/2-00",
    );

    for (const path of ENGLISH_ONLY_INDEXED_PATHS) {
      expect(urls).toContain(`https://www.trainingload.ai${path}`);
      for (const locale of ["zh", "ja", "zh-hant", "de", "es", "fr", "it", "ko", "pt-BR"]) {
        expect(urls).not.toContain(
          `https://www.trainingload.ai/${locale}${path}`,
        );
      }
    }

    const halfMarathon145 = entries.find(
      (entry) =>
        entry.url ===
        "https://www.trainingload.ai/pace-charts/half-marathon/1-45",
    );
    expect(halfMarathon145).toBeDefined();
    expect(halfMarathon145?.priority).toBe(0.8);
    expect(halfMarathon145?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/pace-charts/half-marathon/1-45",
      "x-default": "https://www.trainingload.ai/pace-charts/half-marathon/1-45",
    });
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/pace-charts/half-marathon/1-45"),
      ),
    ).toBe(false);

    const marathon255 = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/pace-charts/marathon/2-55",
    );
    expect(marathon255).toBeDefined();
    expect(marathon255?.priority).toBe(0.8);
    expect(marathon255?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/pace-charts/marathon/2-55",
      "x-default": "https://www.trainingload.ai/pace-charts/marathon/2-55",
    });
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/pace-charts/marathon/2-55"),
      ),
    ).toBe(false);

    const marathon345 = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/pace-charts/marathon/3-45",
    );
    expect(marathon345).toBeDefined();
    expect(marathon345?.priority).toBe(0.8);
    expect(marathon345?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/pace-charts/marathon/3-45",
      "x-default": "https://www.trainingload.ai/pace-charts/marathon/3-45",
    });
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/pace-charts/marathon/3-45"),
      ),
    ).toBe(false);

    expect(BILINGUAL_EN_JA_PATHS).toEqual([
      "/pace-charts/marathon",
      "/pace-charts/marathon/3-00",
      "/pace-charts/marathon/3-30",
      "/pace-charts/marathon/4-00",
      "/running-times/5k",
      "/running-times/10k",
      "/running-times/half-marathon",
      "/running-times/marathon",
      "/fit-to-csv",
      "/steps-to-miles-calculator",
      "/walking-calorie-calculator",
      "/running-calorie-calculator",
      "/features/mcp/garmin",
    ]);

    for (const path of BILINGUAL_EN_JA_PATHS) {
      const enUrl = `https://www.trainingload.ai${path}`;
      const jaUrl = `https://www.trainingload.ai/ja${path}`;
      const expectedAlternates = {
        en: enUrl,
        ja: jaUrl,
        "x-default": enUrl,
      };
      const expectedPriority = path.startsWith("/features/mcp/") ? 0.86 : 0.8;
      const enEntry = entries.find((entry) => entry.url === enUrl);
      const jaEntry = entries.find((entry) => entry.url === jaUrl);
      expect(enEntry).toBeDefined();
      expect(jaEntry).toBeDefined();
      expect(enEntry?.priority).toBe(expectedPriority);
      expect(jaEntry?.priority).toBe(expectedPriority);
      expect(enEntry?.alternates?.languages).toEqual(expectedAlternates);
      expect(jaEntry?.alternates?.languages).toEqual(expectedAlternates);
      for (const blocked of [
        "zh",
        "zh-hant",
        "de",
        "es",
        "fr",
        "it",
        "ko",
        "pt-BR",
      ]) {
        expect(urls).not.toContain(
          `https://www.trainingload.ai/${blocked}${path}`,
        );
      }
    }

    // Only the 4 marathon pilot URLs have /ja/pace-charts/* entries in sitemap.
    const jaPaceChartUrls = urls
      .filter((url) => url.includes("/ja/pace-charts"))
      .sort();
    expect(jaPaceChartUrls).toEqual([
      "https://www.trainingload.ai/ja/pace-charts/marathon",
      "https://www.trainingload.ai/ja/pace-charts/marathon/3-00",
      "https://www.trainingload.ai/ja/pace-charts/marathon/3-30",
      "https://www.trainingload.ai/ja/pace-charts/marathon/4-00",
    ]);

    expect(BILINGUAL_EN_ZH_PATHS).toEqual(["/features/mcp/deepseek"]);
    for (const path of BILINGUAL_EN_ZH_PATHS) {
      const enUrl = `https://www.trainingload.ai${path}`;
      const zhUrl = `https://www.trainingload.ai/zh${path}`;
      const expectedAlternates = {
        en: enUrl,
        "zh-Hans": zhUrl,
        "x-default": enUrl,
      };
      const enEntry = entries.find((entry) => entry.url === enUrl);
      const zhEntry = entries.find((entry) => entry.url === zhUrl);
      expect(enEntry).toBeDefined();
      expect(zhEntry).toBeDefined();
      expect(enEntry?.priority).toBe(0.86);
      expect(zhEntry?.priority).toBe(0.86);
      expect(enEntry?.alternates?.languages).toEqual(expectedAlternates);
      expect(zhEntry?.alternates?.languages).toEqual(expectedAlternates);
      for (const blocked of [
        "ja",
        "zh-hant",
        "de",
        "es",
        "fr",
        "it",
        "ko",
        "pt-BR",
      ]) {
        expect(urls).not.toContain(
          `https://www.trainingload.ai/${blocked}${path}`,
        );
      }
    }

    const walkingEntry = entries.find(
      (entry) =>
        entry.url ===
        "https://www.trainingload.ai/walking-calorie-calculator",
    );
    expect(walkingEntry).toBeDefined();
    expect(Object.keys(walkingEntry?.alternates?.languages ?? {})).toEqual([
      "en",
      "ja",
      "x-default",
    ]);

    const runningCalorieEntry = entries.find(
      (entry) =>
        entry.url ===
        "https://www.trainingload.ai/running-calorie-calculator",
    );
    expect(runningCalorieEntry).toBeDefined();
    expect(runningCalorieEntry?.priority).toBe(0.8);
    expect(
      Object.keys(runningCalorieEntry?.alternates?.languages ?? {}),
    ).toEqual(["en", "ja", "x-default"]);
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/running-calorie-calculator"),
      ),
    ).toBe(false);

    const oneMileEntry = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/running-times/1-mile",
    );
    expect(oneMileEntry).toBeDefined();
    expect(Object.keys(oneMileEntry?.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);

    const threeKEntry = entries.find(
      (entry) => entry.url === "https://www.trainingload.ai/running-times/3k",
    );
    expect(threeKEntry).toBeDefined();
    expect(threeKEntry?.priority).toBe(0.8);
    expect(threeKEntry?.lastModified).toEqual(
      new Date("2026-12-15T00:00:00.000Z"),
    );
    expect(Object.keys(threeKEntry?.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
    expect(
      entries.some((entry) => entry.url.endsWith("/zh/running-times/3k")),
    ).toBe(false);

    const threeMileEntry = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/running-times/3-mile",
    );
    expect(threeMileEntry).toBeDefined();
    expect(threeMileEntry?.priority).toBe(0.8);
    expect(threeMileEntry?.lastModified).toEqual(
      new Date("2026-12-15T00:00:00.000Z"),
    );
    expect(Object.keys(threeMileEntry?.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
    expect(
      entries.some((entry) => entry.url.endsWith("/zh/running-times/3-mile")),
    ).toBe(false);

    const fiveKEntry = entries.find(
      (entry) => entry.url === "https://www.trainingload.ai/running-times/5k",
    );
    expect(fiveKEntry).toBeDefined();
    expect(Object.keys(fiveKEntry?.alternates?.languages ?? {})).toEqual([
      "en",
      "ja",
      "x-default",
    ]);
    expect(
      entries.some((entry) => entry.url.endsWith("/zh/running-times/5k")),
    ).toBe(false);

    const tenKEntry = entries.find(
      (entry) => entry.url === "https://www.trainingload.ai/running-times/10k",
    );
    expect(tenKEntry).toBeDefined();
    expect(Object.keys(tenKEntry?.alternates?.languages ?? {})).toEqual([
      "en",
      "ja",
      "x-default",
    ]);
    expect(
      entries.some((entry) => entry.url.endsWith("/zh/running-times/10k")),
    ).toBe(false);

    const marathonStandardsEntry = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/running-times/marathon",
    );
    expect(marathonStandardsEntry).toBeDefined();
    expect(marathonStandardsEntry?.priority).toBe(0.8);
    expect(
      Object.keys(marathonStandardsEntry?.alternates?.languages ?? {}),
    ).toEqual(["en", "ja", "x-default"]);
    expect(
      entries.some((entry) => entry.url.endsWith("/zh/running-times/marathon")),
    ).toBe(false);

    const garminEntry = entries.find(
      (entry) =>
        entry.url ===
        "https://www.trainingload.ai/docs/guide/garmin-connect-alternative-for-training-load",
    );
    expect(garminEntry).toBeDefined();
    expect(garminEntry?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/docs/guide/garmin-connect-alternative-for-training-load",
      "x-default":
        "https://www.trainingload.ai/docs/guide/garmin-connect-alternative-for-training-load",
    });
    expect(
      entries.some((entry) =>
        entry.url.endsWith(
          "/zh/docs/guide/garmin-connect-alternative-for-training-load",
        ),
      ),
    ).toBe(false);

    const stravaEntry = entries.find(
      (entry) =>
        entry.url ===
        "https://www.trainingload.ai/docs/guide/strava-alternative-for-training-load",
    );
    expect(stravaEntry).toBeDefined();
    expect(stravaEntry?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/docs/guide/strava-alternative-for-training-load",
      "x-default":
        "https://www.trainingload.ai/docs/guide/strava-alternative-for-training-load",
    });
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/docs/guide/strava-alternative-for-training-load"),
      ),
    ).toBe(false);

    const chatgptClaudeEntry = entries.find(
      (entry) =>
        entry.url ===
        "https://www.trainingload.ai/docs/guide/chatgpt-and-claude-alternative-for-training-load",
    );
    expect(chatgptClaudeEntry).toBeDefined();
    expect(chatgptClaudeEntry?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/docs/guide/chatgpt-and-claude-alternative-for-training-load",
      "x-default":
        "https://www.trainingload.ai/docs/guide/chatgpt-and-claude-alternative-for-training-load",
    });
    expect(
      entries.some((entry) =>
        entry.url.endsWith(
          "/zh/docs/guide/chatgpt-and-claude-alternative-for-training-load",
        ),
      ),
    ).toBe(false);

    const gradePaceUrl = "https://www.trainingload.ai/grade-adjusted-pace-calculator";
    const hillPages = entries.filter(({ url }) => url.endsWith("/grade-adjusted-pace-calculator"));
    expect(hillPages).toHaveLength(1);
    expect(hillPages[0]).toMatchObject({ url: gradePaceUrl, priority: 0.8 });
    expect(hillPages[0].alternates?.languages).toEqual({
      en: gradePaceUrl,
      "x-default": gradePaceUrl,
    });

    const altitudePaceEntry = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/altitude-pace-calculator",
    );
    expect(altitudePaceEntry).toBeDefined();
    expect(altitudePaceEntry?.priority).toBe(0.8);
    expect(Object.keys(altitudePaceEntry?.alternates?.languages ?? {})).toEqual(
      ["en", "x-default"],
    );
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/altitude-pace-calculator"),
      ),
    ).toBe(false);

    const heatPaceEntry = entries.find(
      (entry) =>
        entry.url ===
        "https://www.trainingload.ai/heat-adjusted-pace-calculator",
    );
    expect(heatPaceEntry).toBeDefined();
    expect(heatPaceEntry?.priority).toBe(0.8);
    expect(Object.keys(heatPaceEntry?.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/heat-adjusted-pace-calculator"),
      ),
    ).toBe(false);

    const halfMarathonEntry = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/running-times/half-marathon",
    );
    expect(halfMarathonEntry).toBeDefined();
    expect(halfMarathonEntry?.priority).toBe(0.8);
    expect(Object.keys(halfMarathonEntry?.alternates?.languages ?? {})).toEqual(
      ["en", "ja", "x-default"],
    );
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/running-times/half-marathon"),
      ),
    ).toBe(false);

    const wattsPerKgEntry = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/watts-per-kg-calculator",
    );
    expect(wattsPerKgEntry).toBeDefined();
    expect(wattsPerKgEntry?.priority).toBe(0.8);
    expect(Object.keys(wattsPerKgEntry?.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/watts-per-kg-calculator"),
      ),
    ).toBe(false);

    const combineGpxEntry = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/combine-gpx-files",
    );
    expect(combineGpxEntry).toBeDefined();
    expect(combineGpxEntry?.priority).toBe(0.8);
    expect(combineGpxEntry?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/combine-gpx-files",
      "x-default": "https://www.trainingload.ai/combine-gpx-files",
    });
    expect(
      entries.some((entry) => entry.url.endsWith("/zh/combine-gpx-files")),
    ).toBe(false);

    const ironmanEntry = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/ironman-training-plan",
    );
    expect(ironmanEntry).toBeDefined();
    expect(ironmanEntry?.priority).toBe(0.88);
    expect(ironmanEntry?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/ironman-training-plan",
      "x-default": "https://www.trainingload.ai/ironman-training-plan",
    });
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/ironman-training-plan"),
      ),
    ).toBe(false);

    const fitRepairEntry = entries.find(
      (entry) => entry.url === "https://www.trainingload.ai/fit-file-repair",
    );
    expect(fitRepairEntry).toBeDefined();
    expect(fitRepairEntry?.priority).toBe(0.8);
    expect(fitRepairEntry?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/fit-file-repair",
      "x-default": "https://www.trainingload.ai/fit-file-repair",
    });
    expect(
      entries.some((entry) => entry.url.endsWith("/zh/fit-file-repair")),
    ).toBe(false);

    const triathlonPlanEntry = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/triathlon-training-plan",
    );
    expect(triathlonPlanEntry).toBeDefined();
    expect(triathlonPlanEntry?.priority).toBe(0.9);
    expect(
      Object.keys(triathlonPlanEntry?.alternates?.languages ?? {}),
    ).toEqual(["en", "x-default"]);
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/triathlon-training-plan"),
      ),
    ).toBe(false);

    const runningElectrolytesEntry = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/blog/running-electrolytes",
    );
    expect(runningElectrolytesEntry).toBeDefined();
    expect(runningElectrolytesEntry?.priority).toBe(0.7);
    expect(runningElectrolytesEntry?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/blog/running-electrolytes",
      "x-default": "https://www.trainingload.ai/blog/running-electrolytes",
    });
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/blog/running-electrolytes"),
      ),
    ).toBe(false);

    const cooperTestEntry = entries.find(
      (entry) =>
        entry.url === "https://www.trainingload.ai/cooper-test-calculator",
    );
    expect(cooperTestEntry).toBeDefined();
    expect(cooperTestEntry?.priority).toBe(0.8);
    expect(cooperTestEntry?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/cooper-test-calculator",
      "x-default": "https://www.trainingload.ai/cooper-test-calculator",
    });
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/cooper-test-calculator"),
      ),
    ).toBe(false);

    const swimUrl = "https://www.trainingload.ai/swimming-calorie-calculator";
    expect(
      entries.filter((entry) => entry.url.endsWith("/swimming-calorie-calculator")),
    ).toEqual([
      expect.objectContaining({
        url: swimUrl,
        priority: 0.8,
        lastModified: new Date("2026-12-15T00:00:00Z"),
        alternates: { languages: { en: swimUrl, "x-default": swimUrl } },
      }),
    ]);

    const stationaryBikeEntry = entries.find(
      (entry) =>
        entry.url ===
        "https://www.trainingload.ai/stationary-bike-calorie-calculator",
    );
    expect(stationaryBikeEntry).toBeDefined();
    expect(stationaryBikeEntry?.priority).toBe(0.8);
    expect(stationaryBikeEntry?.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/stationary-bike-calorie-calculator",
      "x-default":
        "https://www.trainingload.ai/stationary-bike-calorie-calculator",
    });
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/stationary-bike-calorie-calculator"),
      ),
    ).toBe(false);

    for (const path of [
      "/rowing-calorie-calculator",
      "/hiking-calorie-calculator",
      "/pace-charts/marathon/3-15",
      "/pace-charts/marathon/3-25",
      "/pace-charts/marathon/4-30",
      "/pace-charts/half-marathon/1-30",
      "/pace-charts/half-marathon/1-40",
      "/running-times/1k",
      "/running-times/1-5-mile",
      "/running-times/2-mile",
      "/running-times/5-mile",
      "/running-times/10-mile",
      "/track-split-calculator",
      "/carb-loading-calculator",
      "/race-weight-calculator",
      "/sweat-rate-calculator",
    ]) {
      const fullUrl = `https://www.trainingload.ai${path}`;
      const found = entries.find((entry) => entry.url === fullUrl);
      expect(found).toBeDefined();
      expect(found?.priority).toBe(0.8);
      expect(found?.alternates?.languages).toEqual({
        en: fullUrl,
        "x-default": fullUrl,
      });
      expect(entries.some((entry) => entry.url.endsWith(`/zh${path}`))).toBe(
        false,
      );
      expect(entries.some((entry) => entry.url.endsWith(`/ja${path}`))).toBe(
        false,
      );
    }

    for (const mcpPath of ["/features/mcp/coros", "/features/mcp/wahoo"]) {
      const fullUrl = `https://www.trainingload.ai${mcpPath}`;
      const found = entries.find((entry) => entry.url === fullUrl);
      expect(found).toBeDefined();
      expect(found?.priority).toBe(0.86);
      expect(found?.alternates?.languages).toEqual({
        en: fullUrl,
        "x-default": fullUrl,
      });
      expect(entries.some((entry) => entry.url.endsWith(`/zh${mcpPath}`))).toBe(
        false,
      );
      expect(entries.some((entry) => entry.url.endsWith(`/ja${mcpPath}`))).toBe(
        false,
      );
    }

    const runningFormDrillsUrl =
      "https://www.trainingload.ai/blog/running-form-drills";
    const runningFormDrillsEntry = entries.find(
      (entry) => entry.url === runningFormDrillsUrl,
    );
    expect(runningFormDrillsEntry).toBeDefined();
    expect(runningFormDrillsEntry?.priority).toBe(0.7);
    expect(runningFormDrillsEntry?.alternates?.languages).toEqual({
      en: runningFormDrillsUrl,
      "x-default": runningFormDrillsUrl,
    });
    expect(
      entries.some((entry) =>
        entry.url.endsWith("/zh/blog/running-form-drills"),
      ),
    ).toBe(false);

    for (const [batch9Path, expectedPriority] of [
      ["/blog/whoop-vs-garmin", 0.7],
      ["/blog/best-fitness-mcp-servers", 0.7],
      ["/trust", 0.6],
    ] as const) {
      const fullUrl = `https://www.trainingload.ai${batch9Path}`;
      const found = entries.find((entry) => entry.url === fullUrl);
      expect(found, `missing sitemap entry for ${batch9Path}`).toBeDefined();
      expect(found?.priority).toBe(expectedPriority);
      expect(found?.lastModified).toEqual(
        new Date("2026-12-26T00:00:00.000Z"),
      );
      expect(found?.alternates?.languages).toEqual({
        en: fullUrl,
        "x-default": fullUrl,
      });
      for (const locale of [
        "zh",
        "zh-hant",
        "ja",
        "de",
        "es",
        "fr",
        "it",
        "ko",
        "pt-BR",
      ]) {
        expect(
          entries.some((entry) => entry.url.endsWith(`/${locale}${batch9Path}`)),
        ).toBe(false);
      }
    }
    expect(
      entries.some((entry) =>
        entry.url.includes("/docs/guide/best-fitness-mcp-servers"),
      ),
    ).toBe(false);

    for (const [batch10Path, expectedPriority] of [
      ["/docs/mcp/prompts", 0.8],
      ["/blog/coros-vs-garmin", 0.7],
      ["/blog/garmin-connect-plus-alternatives", 0.7],
    ] as const) {
      const fullUrl = `https://www.trainingload.ai${batch10Path}`;
      const found = entries.find((entry) => entry.url === fullUrl);
      expect(found, `missing sitemap entry for ${batch10Path}`).toBeDefined();
      expect(found?.priority).toBe(expectedPriority);
      expect(found?.lastModified).toEqual(
        new Date("2026-12-27T00:00:00.000Z"),
      );
      expect(found?.alternates?.languages).toEqual({
        en: fullUrl,
        "x-default": fullUrl,
      });
      for (const locale of [
        "zh",
        "zh-hant",
        "ja",
        "de",
        "es",
        "fr",
        "it",
        "ko",
        "pt-BR",
      ]) {
        expect(
          entries.some((entry) =>
            entry.url.endsWith(`/${locale}${batch10Path}`),
          ),
        ).toBe(false);
      }
    }
  });
});

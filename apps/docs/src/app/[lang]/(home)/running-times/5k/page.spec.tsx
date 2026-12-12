import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { ENGLISH_ONLY_INDEXED_PATHS } from "@/lib/locale-url";
import { isPaceChartSlug } from "@/lib/pace-charts";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import RunningTimesFiveKPage, { generateMetadata } from "./page";

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref.startsWith("/blog/")) {
    const slug = cleanHref.replace("/blog/", "");
    return existsSync(resolve(process.cwd(), `content/blog/en/${slug}.mdx`));
  }
  const paceChartMatch = /^\/pace-charts\/([^/]+)$/.exec(cleanHref);
  if (paceChartMatch) {
    return (
      isPaceChartSlug(paceChartMatch[1]) &&
      existsSync(
        resolve(
          process.cwd(),
          "src/app/[lang]/(home)/pace-charts/[distance]/page.tsx",
        ),
      )
    );
  }
  return existsSync(
    resolve(process.cwd(), `src/app/[lang]/(home)${cleanHref}/page.tsx`),
  );
}

describe("/running-times/5k page & SEO contract", () => {
  const pageSource = readFileSync(
    new URL("./page.tsx", import.meta.url),
    "utf8",
  );
  const componentSource = readFileSync(
    resolve(process.cwd(), "src/components/calculators/RunningStandards.tsx"),
    "utf8",
  );
  const engineSource = readFileSync(
    resolve(process.cwd(), "src/lib/running-standards.ts"),
    "utf8",
  );
  const dataSource = readFileSync(
    resolve(process.cwd(), "src/lib/running-standards-data.ts"),
    "utf8",
  );
  const copy = en.runningStandards.distances["5k"];

  it("locks TDK, H1, and chart alt in packages/messages/docs/en.json within seo-metadata limits", () => {
    expect(copy.metadata.title).toBe(
      "Average 5K Time by Age & Gender — What Is a Good 5K Time?",
    );
    expect(copy.metadata.description).toBe(
      "How long does it take to run a 5K? Check average, good, and fast 5K times by age & gender (Beginner to Elite), plus instant percentile, pace & VDOT calculator.",
    );
    expect(copy.hero.h1).toBe(
      "Average 5K Time by Age & Gender (Good & Fast 5K Standards)",
    );
    expect(copy.standardsSection.chartAlt).toBe(
      "Average 5K run time chart by age and gender from beginner to elite",
    );

    const titleUnits = seoDisplayUnits(copy.metadata.title);
    const descUnits = seoDisplayUnits(copy.metadata.description);
    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);

    const optimized = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: copy.metadata.title,
      description: copy.metadata.description,
    });
    expect(optimized.title).toBe(copy.metadata.title);
    expect(optimized.description).toBe(copy.metadata.description);

    // Do not cannibalize /pace-charts/5k or /5k-training-plan primary keywords
    const lowerKeywords = copy.metadata.keywords.map((k) => k.toLowerCase());
    expect(lowerKeywords).not.toContain("5k pace chart");
    expect(lowerKeywords).not.toContain("5k training plan");
  });

  it("enforces English-only indexing, returns notFound for non-EN locales, and renders full SSR HTML + @graph JSON-LD", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/running-times/5k");
    expect(pageSource).toContain('if (lang !== "en") notFound();');

    for (const nonEn of ["zh", "ja", "de"]) {
      const props = { params: Promise.resolve({ lang: nonEn }) };
      await expect(generateMetadata(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
      await expect(RunningTimesFiveKPage(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
    }

    const metadata = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(metadata.alternates?.canonical).toBe(
      "https://www.trainingload.ai/running-times/5k",
    );
    expect(
      Object.keys(metadata.alternates?.languages ?? {}),
    ).toEqual(["en", "x-default"]);

    const element = await RunningTimesFiveKPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider
        locale="en"
        timeZone="UTC"
        messages={{ runningStandards: en.runningStandards }}
      >
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(
      "Average 5K Time by Age &amp; Gender (Good &amp; Fast 5K Standards)",
    );
    expect(html).toContain(
      "How Long Does It Take to Run a 5K? (Walk vs. Jog vs. Race)",
    );
    expect(html).toContain("5K Time Standards by Age &amp; Gender");
    expect(html).toContain("Male 5K Times by Age (15–70+)");
    expect(html).toContain("Female 5K Times by Age (15–70+)");
    expect(html).toContain(
      "What Is Considered a Good or Fast 5K Time? (Sub-30, Sub-25, Sub-20)",
    );
    expect(html).toContain("Next Step: Target Pace &amp; 5K Training Plan");
    expect(html).toContain("Frequently Asked Questions");

    // Milestone mini-table SSR rows & pace-chart deep links
    expect(html).toContain('data-milestone-row="sub30"');
    expect(html).toContain('data-milestone-row="sub25"');
    expect(html).toContain('data-milestone-row="sub22"');
    expect(html).toContain('data-milestone-row="sub20"');
    expect(html).toContain('data-milestone-row="sub18"');
    expect(html).toContain('href="/pace-charts/5k?target=1800"');
    expect(html).toContain('href="/pace-charts/5k?target=1200"');

    // Verify single @graph JSON-LD with WebPage, WebApplication, FAQPage (5 Q&As), BreadcrumbList (no non-existent /running-times)
    const ldMatches = [
      ...html.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(ldMatches).toHaveLength(1);
    const graph = JSON.parse(ldMatches[0][1])["@graph"] as Array<
      Record<string, unknown>
    >;
    const types = graph.map((node) => node["@type"]);
    expect(types).toEqual([
      "WebPage",
      "WebApplication",
      "FAQPage",
      "BreadcrumbList",
    ]);
    const faqNode = graph.find((node) => node["@type"] === "FAQPage");
    expect(faqNode?.mainEntity).toHaveLength(5);
    const breadcrumbNode = graph.find(
      (node) => node["@type"] === "BreadcrumbList",
    );
    const breadcrumbItems = breadcrumbNode?.itemListElement as Array<{
      item: string;
    }>;
    expect(breadcrumbItems.map((i) => i.item)).toEqual([
      "https://www.trainingload.ai/",
      "https://www.trainingload.ai/tools",
      "https://www.trainingload.ai/running-times/5k",
    ]);
  });

  it("verifies complete 5-way sibling links, zero broken internal links, and zero hardcoded prose in TS/TSX", () => {
    for (const sibling of [
      "/running-times/1-mile",
      "/running-times/10k",
      "/running-times/half-marathon",
      "/running-times/marathon",
      "/age-grading-calculator",
    ]) {
      expect(copy.related.items.some((item) => item.href === sibling)).toBe(
        true,
      );
    }

    for (const item of copy.related.items) {
      expect(routeExistsOnDisk(item.href)).toBe(true);
    }
    for (const card of copy.nextStepSection.cards) {
      expect(routeExistsOnDisk(card.href)).toBe(true);
    }

    expect(engineSource).not.toContain("Average 5K Time");
    expect(dataSource).not.toContain("Average 5K Time");
    expect(pageSource).not.toContain("Average 5K Time");
    expect(componentSource).not.toContain("Average 5K Time");
    expect(pageSource).not.toContain("Frequently Asked Questions");
    expect(componentSource).not.toContain("Frequently Asked Questions");
  });

  it("ships both the 1200x900 chart PNG and OG image on disk", () => {
    const chartPath = resolve(
      process.cwd(),
      "public/images/charts/average-5k-time-by-age-chart.png",
    );
    expect(existsSync(chartPath)).toBe(true);
    const pngHeader = readFileSync(chartPath).subarray(16, 24);
    expect(pngHeader.readUInt32BE(0)).toBe(1200);
    expect(pngHeader.readUInt32BE(4)).toBe(900);

    expect(
      existsSync(resolve(process.cwd(), "public/og/running-times-5k.png")),
    ).toBe(true);
  });
});

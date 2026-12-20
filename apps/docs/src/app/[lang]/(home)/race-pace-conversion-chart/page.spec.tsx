import "@/i18n/mock-server-translations";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { seoDisplayUnits } from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import PaceConversionPage, { generateMetadata } from "./page";

describe("/race-pace-conversion-chart lossless ultra expansion", () => {
  it("preserves exact existing Title and H1 while expanding description <= 156 chars with 50K & 100K (62.14 mi)", async () => {
    const meta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(meta.title).toBe(
      "Race Pace Conversion Chart — min/km to min/mile & Speed (PDF)",
    );
    expect(typeof meta.description).toBe("string");
    expect(meta.description).toContain("50K & 100K (62.14 mi)");
    expect(seoDisplayUnits(String(meta.description))).toBeLessThanOrEqual(156);
    expect(seoDisplayUnits(String(meta.description))).toBeGreaterThanOrEqual(
      140,
    );

    for (const nonEn of ["zh", "ja"]) {
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: nonEn }) }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    }
  });

  it("renders ultra race rows, 100K pace table, standard FAQPage JSON-LD with ultra FAQs, and cross-links", async () => {
    const element = await PaceConversionPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(
      ">Race Pace Conversion Chart: min/km to min/mile</h1>",
    );

    // 4 ultra distance rows
    expect(html).toContain(">50K</th>");
    expect(html).toContain(">31.07</td>");
    expect(html).toContain(">50 Miles</th>");
    expect(html).toContain(">80.47</td>");
    expect(html).toContain(">100K</th>");
    expect(html).toContain(">62.14</td>");
    expect(html).toContain(">100 Miles</th>");
    expect(html).toContain(">160.93</td>");

    // 100K finish-time paces
    expect(html).toContain("Ultra &amp; 100K Distance Conversion (50K, 100K &amp; 100 Miles)");
    expect(html).toContain("62.137 miles (62.14 mi)");
    expect(html).toContain("6:00 /km");
    expect(html).toContain("9:39 /mi");
    expect(html).toContain("7:12 /km");
    expect(html).toContain("11:35 /mi");
    expect(html).toContain("9:00 /km");
    expect(html).toContain("14:29 /mi");
    expect(html).toContain("14:24 /km");
    expect(html).toContain("23:10 /mi");

    // Cross-links to GAP & hiking calorie calculator
    expect(html).toContain('href="/grade-adjusted-pace-calculator"');
    expect(html).toContain('href="/hiking-calorie-calculator"');

    // Single @graph JSON-LD with FAQPage including the 2 ultra FAQs
    const scriptMatches = [
      ...html.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(scriptMatches).toHaveLength(1);
    const graph = JSON.parse(scriptMatches[0][1])["@graph"] as Array<{
      "@type": string | string[];
      mainEntity?: Array<{
        "@type"?: string;
        name?: string;
        acceptedAnswer?: { "@type"?: string; text?: string };
      }>;
    }>;
    const faqNode = graph.find((node) => node["@type"] === "FAQPage");
    expect(faqNode?.mainEntity).toHaveLength(8);
    const faqQuestions = faqNode?.mainEntity?.map((q) => q.name) ?? [];
    expect(faqQuestions).toContain("How many miles is a 100K race?");
    expect(faqQuestions).toContain("How many miles is a 50K ultramarathon?");
    for (const item of faqNode?.mainEntity ?? []) {
      expect(item["@type"]).toBe("Question");
      expect(item.acceptedAnswer?.["@type"]).toBe("Answer");
      expect(item.acceptedAnswer?.text).toBeTruthy();
    }
  });
});

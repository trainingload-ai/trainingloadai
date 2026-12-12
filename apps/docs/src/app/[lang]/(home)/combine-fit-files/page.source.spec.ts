import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import "@/i18n/mock-server-translations";
import enMessages from "../../../../../../../packages/messages/docs/en.json";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";
import {
  COMBINE_FIT_PATH,
  COMBINE_FIT_RELATED_ROUTES,
} from "@/lib/fit-combiner";
import { generateMetadata } from "./page";

const HOME_APP_DIR = path.resolve(process.cwd(), "src/app/[lang]/(home)");
const combineCopy = enMessages.combineFitFiles;

describe("/combine-fit-files SEO, i18n messages, schema, and link contract", () => {
  it("stores TDK, H1, FAQs, and UI copy in packages/messages/docs/en.json within SEO length limits", () => {
    const titleUnits = seoDisplayUnits(combineCopy.metadata.title);
    const descUnits = seoDisplayUnits(combineCopy.metadata.description);

    expect(combineCopy.page.title).toBe("Combine FIT Files Online");
    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);
    expect(combineCopy.page.faq.length).toBeGreaterThanOrEqual(5);
  });

  it("is registered as English-only indexed with clean canonical and no non-EN hreflang", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(COMBINE_FIT_PATH);

    const enMeta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(enMeta.title).toBe(combineCopy.metadata.title);
    expect(enMeta.description).toBe(combineCopy.metadata.description);
    expect(enMeta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/combine-fit-files",
    );
    expect(enMeta.alternates?.languages).toEqual(
      absoluteAlternatesForPath("https://www.trainingload.ai", COMBINE_FIT_PATH),
    );
    expect(Object.keys(enMeta.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
    expect(enMeta.robots).toEqual(robotsForPublicPath("en", COMBINE_FIT_PATH));

    const zhMeta = await generateMetadata({
      params: Promise.resolve({ lang: "zh" }),
    });
    expect(zhMeta.robots).toMatchObject({
      index: false,
      follow: true,
      googleBot: { index: false, follow: true },
    });
    expect(zhMeta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/combine-fit-files",
    );
  });

  it("loads copy via next-intl, renders single H1 + JSON-LD schemas, and lazy-loads the FIT combiner", () => {
    const pageSource = readFileSync(
      new URL("./page.tsx", import.meta.url),
      "utf8",
    );
    const clientSource = readFileSync(
      new URL("./client.tsx", import.meta.url),
      "utf8",
    );

    const h1Matches = pageSource.match(/<h1\b/g) ?? [];
    expect(h1Matches).toHaveLength(1);
    expect(pageSource).toContain('namespace: "combineFitFiles"');
    expect(pageSource).not.toContain(combineCopy.metadata.title);
    expect(pageSource).not.toContain(combineCopy.page.faq[0].question);
    expect(pageSource).toContain("<JsonLd data={structuredData} />");
    expect(pageSource).toContain('"SoftwareApplication"');
    expect(pageSource).toContain("faqPageSchema(");
    expect(pageSource).toContain("normalizeSchemaFaqItems(faqs)");
    expect(pageSource).toContain("breadcrumbSchema(");

    // Client loads all UI copy from next-intl and keeps @garmin/fitsdk out of initial bundle
    expect(clientSource).toContain('useTranslations("combineFitFiles.client")');
    expect(clientSource).not.toContain('from "@garmin/fitsdk"');
    expect(clientSource).toContain('import("@/lib/fit-combiner")');
    expect(existsSync(new URL("./copy.ts", import.meta.url))).toBe(false);
  });

  it("links only to verified existing routes in apps/docs and avoids deferred non-existent pages", () => {
    const pageSource = readFileSync(
      new URL("./page.tsx", import.meta.url),
      "utf8",
    );
    const serializedMessages = JSON.stringify(combineCopy);

    for (const [href, labelKey] of COMBINE_FIT_RELATED_ROUTES) {
      const slug = href.replace(/^\//, "");
      const routePage = path.join(HOME_APP_DIR, slug, "page.tsx");
      expect(existsSync(routePage)).toBe(true);
      expect(combineCopy.page.related[labelKey]).toBeTruthy();
    }

    expect(
      COMBINE_FIT_RELATED_ROUTES.some(([href]) => href === "/fit-to-csv"),
    ).toBe(true);
    expect(
      COMBINE_FIT_RELATED_ROUTES.some(([href]) => href === "/combine-gpx-files"),
    ).toBe(true);

    for (const deferred of ["/fit-file-repair"]) {
      expect(pageSource).not.toContain(deferred);
      expect(serializedMessages).not.toContain(deferred);
    }
  });
});

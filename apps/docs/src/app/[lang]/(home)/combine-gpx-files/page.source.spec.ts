import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import "@/i18n/mock-server-translations";
import enMessages from "../../../../../../../packages/messages/docs/en.json";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";
import {
  COMBINE_GPX_OG_IMAGE,
  COMBINE_GPX_PATH,
  COMBINE_GPX_RELATED_ROUTES,
} from "@/lib/gpx-combiner";

const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}));

import CombineGpxFilesPage, { generateMetadata } from "./page";

const HOME_APP_DIR = path.resolve(process.cwd(), "src/app/[lang]/(home)");
const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const combineCopy = enMessages.combineGpxFiles;

describe("/combine-gpx-files SEO, i18n messages, schema, OG asset, and link contract", () => {
  it("stores TDK, H1, FAQs, and UI copy in en.json within SEO length limits with zero truncation", () => {
    const titleUnits = seoDisplayUnits(combineCopy.metadata.title);
    const descUnits = seoDisplayUnits(combineCopy.metadata.description);

    expect(combineCopy.page.title).toBe("Combine & Merge GPX Files Online");
    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);

    const optimized = optimizeSeoText({
      locale: "en",
      context: "converter",
      title: combineCopy.metadata.title,
      description: combineCopy.metadata.description,
      optimizeShortDescription: false,
    });
    expect(optimized.title).toBe(combineCopy.metadata.title);
    expect(optimized.description).toBe(combineCopy.metadata.description);
    expect(combineCopy.page.faq).toHaveLength(5);
  });

  it("is registered as English-only indexed, enforces notFound() on non-EN, and emits clean canonical/hreflang", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(COMBINE_GPX_PATH);

    const enMeta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(enMeta.title).toBe(combineCopy.metadata.title);
    expect(enMeta.description).toBe(combineCopy.metadata.description);
    expect(enMeta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/combine-gpx-files",
    );
    expect(enMeta.alternates?.languages).toEqual(
      absoluteAlternatesForPath("https://www.trainingload.ai", COMBINE_GPX_PATH),
    );
    expect(Object.keys(enMeta.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
    expect(enMeta.robots).toEqual(robotsForPublicPath("en", COMBINE_GPX_PATH));

    // Static OG image must exist under public/og/
    const ogFile = path.join(PUBLIC_DIR, COMBINE_GPX_OG_IMAGE.replace(/^\//, ""));
    expect(existsSync(ogFile)).toBe(true);

    // Non-EN locales must call notFound() in both generateMetadata and default page export
    for (const locale of ["zh", "ja", "de"]) {
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: locale }) }),
      ).rejects.toThrow("NEXT_NOT_FOUND");
      await expect(
        CombineGpxFilesPage({ params: Promise.resolve({ lang: locale }) }),
      ).rejects.toThrow("NEXT_NOT_FOUND");
    }
  });

  it("loads copy via next-intl, renders single H1 + single @graph JSON-LD, and avoids hardcoded prose", () => {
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
    expect(pageSource).toContain('namespace: "combineGpxFiles"');
    expect(pageSource).not.toContain(combineCopy.metadata.title);
    expect(pageSource).not.toContain(combineCopy.page.faq[0].question);
    expect(pageSource).toContain("<JsonLd data={structuredData} />");
    expect(pageSource).toContain("schemaGraph(");
    expect(pageSource).toContain('"SoftwareApplication"');
    expect(pageSource).toContain("faqPageSchema(");
    expect(pageSource).toContain("normalizeSchemaFaqItems(faqs)");
    expect(pageSource).toContain("breadcrumbSchema(");

    expect(clientSource).toContain('useTranslations("combineGpxFiles.client")');
    expect(clientSource).toContain('href="/gpx-to-fit"');
    expect(existsSync(new URL("./copy.ts", import.meta.url))).toBe(false);
  });

  it("links only to verified existing routes in apps/docs and avoids deferred non-existent pages", () => {
    const pageSource = readFileSync(
      new URL("./page.tsx", import.meta.url),
      "utf8",
    );
    const serializedMessages = JSON.stringify(combineCopy);

    for (const [href, labelKey] of COMBINE_GPX_RELATED_ROUTES) {
      const slug = href.replace(/^\//, "");
      const routePage = path.join(HOME_APP_DIR, slug, "page.tsx");
      expect(existsSync(routePage)).toBe(true);
      expect(combineCopy.page.related[labelKey]).toBeTruthy();
    }

    expect(
      COMBINE_GPX_RELATED_ROUTES.some(([href]) => href === "/combine-fit-files"),
    ).toBe(true);
    expect(
      COMBINE_GPX_RELATED_ROUTES.some(([href]) => href === "/gpx-to-fit"),
    ).toBe(true);
    expect(
      COMBINE_GPX_RELATED_ROUTES.some(([href]) => href === "/fit-to-gpx"),
    ).toBe(true);
    expect(
      COMBINE_GPX_RELATED_ROUTES.some(
        ([href]) => href === "/fit-course-converter",
      ),
    ).toBe(true);
    expect(
      COMBINE_GPX_RELATED_ROUTES.some(([href]) => href === "/converter"),
    ).toBe(true);
    expect(
      COMBINE_GPX_RELATED_ROUTES.some(([href]) => href === "/tools"),
    ).toBe(true);

    // /fit-file-repair does not exist on origin/main yet
    expect(pageSource).not.toContain("/fit-file-repair");
    expect(serializedMessages).not.toContain("/fit-file-repair");
  });
});

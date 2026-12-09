import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  FIT_TO_CSV_FAQS,
  FIT_TO_CSV_FIELD_REFERENCE,
  FIT_TO_CSV_RELATED_LINKS,
  FIT_TO_CSV_SEO,
} from "@/lib/fit-to-csv-content";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import { ENGLISH_ONLY_INDEXED_PATHS } from "@/lib/locale-url";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";
import { generateMetadata } from "./page";

const homeDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("/fit-to-csv page SEO, schema, and link contracts", () => {
  const pageSource = readFileSync(
    new URL("./page.tsx", import.meta.url),
    "utf8",
  );
  const clientSource = readFileSync(
    new URL("./client.tsx", import.meta.url),
    "utf8",
  );

  it("satisfies English-only indexing policy and SEO title/description length limits", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/fit-to-csv");

    const titleUnits = seoDisplayUnits(FIT_TO_CSV_SEO.title);
    const descUnits = seoDisplayUnits(FIT_TO_CSV_SEO.description);
    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);

    const enMeta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(enMeta.title).toBe(FIT_TO_CSV_SEO.title);
    expect(enMeta.description).toBe(FIT_TO_CSV_SEO.description);
    expect(enMeta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/fit-to-csv",
    );
    expect(Object.keys(enMeta.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
    expect(enMeta.robots).toMatchObject({
      index: true,
      follow: true,
      googleBot: { index: true, follow: true },
    });

    for (const nonEnLocale of ["zh", "ja", "zh-hant", "de", "es", "fr", "ko"]) {
      const meta = await generateMetadata({
        params: Promise.resolve({ lang: nonEnLocale }),
      });
      expect(meta.alternates?.canonical).toBe(
        "https://www.trainingload.ai/fit-to-csv",
      );
      expect(meta.robots).toMatchObject({
        index: false,
        follow: true,
        googleBot: { index: false, follow: true },
      });
    }
  });

  it("renders a single H1, required SSR sections, and synced JSON-LD schema types", () => {
    const h1Matches = `${pageSource}\n${clientSource}`.match(/<h1\b/g) ?? [];
    expect(h1Matches).toHaveLength(1);

    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).toContain('"@type": "SoftwareApplication"');
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).toContain("normalizeSchemaFaqItems(FIT_TO_CSV_FAQS)");
    expect(pageSource).toContain("breadcrumbSchema");
    expect(pageSource).toContain("What Data Is Exported From a Garmin .FIT File?");
    expect(pageSource).toContain(
      "How to Convert FIT to CSV for Excel, Google Sheets, or Python",
    );
    expect(pageSource).toContain("Frequently Asked Questions");

    expect(FIT_TO_CSV_FAQS).toHaveLength(5);
    const fieldNames = FIT_TO_CSV_FIELD_REFERENCE.map((item) => item.field);
    for (const required of [
      "timestamp",
      "heart_rate",
      "power",
      "cadence",
      "speed",
      "distance",
      "altitude",
      "position_lat / position_long",
      "temperature",
    ]) {
      expect(fieldNames).toContain(required);
    }
  });

  it("registers /fit-to-csv in llms-catalog and verifies every internal link target exists", () => {
    expect(llmFreeToolPages.some((item) => item.path === "/fit-to-csv")).toBe(
      true,
    );

    const internalTargets = new Set<string>([
      ...FIT_TO_CSV_RELATED_LINKS.map((link) => link.href),
      "/fit-file-viewer",
      "/free-ai-workout-review",
      "/tools",
    ]);

    for (const route of internalTargets) {
      const clean = route.replace(/^\/+/, "");
      const candidate = path.join(homeDir, clean, "page.tsx");
      expect(existsSync(candidate), `Missing route page for ${route}`).toBe(
        true,
      );
    }
  });
});

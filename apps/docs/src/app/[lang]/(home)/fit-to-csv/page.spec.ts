import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import { ENGLISH_ONLY_INDEXED_PATHS } from "@/lib/locale-url";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";

function lookup(root: unknown, keyPath: string): unknown {
  return keyPath.split(".").reduce<unknown>((current, segment) => {
    if (current && typeof current === "object" && segment in current) {
      return (current as Record<string, unknown>)[segment];
    }
    return undefined;
  }, root);
}

vi.mock("next-intl/server", () => ({
  getTranslations: async ({ namespace }: { locale: string; namespace: string }) => {
    const scope = lookup(en, namespace);
    const t = ((key: string) => String(lookup(scope, key))) as ((
      key: string,
    ) => string) & { raw: (key: string) => unknown };
    t.raw = (key: string) => lookup(scope, key);
    return t;
  },
}));

import { generateMetadata } from "./page";

const homeDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

describe("/fit-to-csv page SEO, messages, schema, and link contracts", () => {
  const pageSource = readFileSync(
    new URL("./page.tsx", import.meta.url),
    "utf8",
  );
  const clientSource = readFileSync(
    new URL("./client.tsx", import.meta.url),
    "utf8",
  );
  const layoutSource = readFileSync(
    new URL("./layout.tsx", import.meta.url),
    "utf8",
  );

  it("keeps all TDK, H1, field reference, and FAQ copy in packages/messages/docs/en.json with valid SEO lengths", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/fit-to-csv");
    expect(layoutSource).toContain('"fitToCsv"');
    expect(pageSource).toContain('namespace: "fitToCsv"');
    expect(clientSource).toContain('useTranslations("fitToCsv")');

    const titleUnits = seoDisplayUnits(en.fitToCsv.metadata.title);
    const descUnits = seoDisplayUnits(en.fitToCsv.metadata.description);
    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);

    const enMeta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(enMeta.title).toBe(en.fitToCsv.metadata.title);
    expect(enMeta.description).toBe(en.fitToCsv.metadata.description);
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
    expect(pageSource).toContain("<TopographicPageHero");
    const h1Matches = `${pageSource}\n${clientSource}`.match(/<h1\b/g) ?? [];
    expect(h1Matches).toHaveLength(0);

    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).toContain('"@type": "SoftwareApplication"');
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).toContain("normalizeSchemaFaqItems(page.faq)");
    expect(pageSource).toContain("breadcrumbSchema");

    expect(en.fitToCsv.page.title).toBe("FIT to CSV Converter");
    expect(en.fitToCsv.page.exportedFields.title).toBe(
      "What Data Is Exported From a Garmin .FIT File?",
    );
    expect(en.fitToCsv.page.howTo.title).toBe(
      "How to Convert Garmin FIT to CSV for Excel, Google Sheets, or Python",
    );
    expect(en.fitToCsv.page.faqTitle).toBe("Frequently Asked Questions");
    expect(en.fitToCsv.page.faq).toHaveLength(5);

    const fieldNames = en.fitToCsv.page.exportedFields.items.map(
      (item) => item.field,
    );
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

    expect(
      en.fitToCsv.page.related.some(
        (link) => link.href === "/combine-fit-files",
      ),
    ).toBe(true);

    const internalTargets = new Set<string>([
      ...en.fitToCsv.page.related.map((link) => link.href),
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

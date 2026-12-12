import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import "@/i18n/mock-server-translations";
import enMessages from "../../../../../../../packages/messages/docs/en.json";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";
import {
  FIT_REPAIR_OG_IMAGE,
  FIT_REPAIR_PATH,
  FIT_REPAIR_RELATED_ROUTES,
} from "@/lib/fit-repair";

const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}));

import FitFileRepairPage, { generateMetadata } from "./page";

const HOME_APP_DIR = path.resolve(process.cwd(), "src/app/[lang]/(home)");
const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const repairCopy = enMessages.fitFileRepair;

describe("/fit-file-repair SEO, i18n messages, schema, and link contract", () => {
  it("stores TDK, H1, troubleshooting rows, FAQs, and UI copy in packages/messages/docs/en.json within SEO length limits", () => {
    const titleUnits = seoDisplayUnits(repairCopy.metadata.title);
    const descUnits = seoDisplayUnits(repairCopy.metadata.description);

    expect(repairCopy.page.title).toBe("Free Online FIT File Repair Tool");
    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);
    expect(repairCopy.page.howItWorksSteps).toHaveLength(3);
    expect(repairCopy.page.commonErrorsRows.length).toBeGreaterThanOrEqual(5);
    expect(repairCopy.page.faq).toHaveLength(5);
  });

  it("enforces English-only indexing with clean canonical, static OG image, and notFound() on non-EN locales", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(FIT_REPAIR_PATH);
    expect(llmFreeToolPages.some((p) => p.path === FIT_REPAIR_PATH)).toBe(true);
    expect(existsSync(path.join(PUBLIC_DIR, FIT_REPAIR_OG_IMAGE))).toBe(true);

    const enMeta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(enMeta.title).toBe(repairCopy.metadata.title);
    expect(enMeta.description).toBe(repairCopy.metadata.description);
    expect(enMeta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/fit-file-repair",
    );
    expect(enMeta.alternates?.languages).toEqual(
      absoluteAlternatesForPath("https://www.trainingload.ai", FIT_REPAIR_PATH),
    );
    expect(Object.keys(enMeta.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
    expect(enMeta.robots).toEqual(robotsForPublicPath("en", FIT_REPAIR_PATH));

    for (const nonEnLocale of ["zh", "ja", "zh-hant", "de", "es", "fr"]) {
      await expect(
        generateMetadata({
          params: Promise.resolve({ lang: nonEnLocale }),
        }),
      ).rejects.toThrow("NEXT_NOT_FOUND");

      await expect(
        FitFileRepairPage({
          params: Promise.resolve({ lang: nonEnLocale }),
        }),
      ).rejects.toThrow("NEXT_NOT_FOUND");
    }
  });

  it("loads copy via next-intl, renders single H1 + single @graph JSON-LD, and lazy-loads fit-repair", () => {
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
    const libSource = readFileSync(
      path.resolve(process.cwd(), "src/lib/fit-repair.ts"),
      "utf8",
    );

    const h1Matches = `${pageSource}\n${clientSource}`.match(/<h1\b/g) ?? [];
    expect(h1Matches).toHaveLength(1);

    expect(pageSource).toContain('namespace: "fitFileRepair"');
    expect(pageSource).not.toContain(repairCopy.metadata.title);
    expect(pageSource).not.toContain(repairCopy.page.faq[0].question);
    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).toContain("schemaGraph([");
    expect(pageSource).toContain("webPageSchema(");
    expect(pageSource).toContain('"SoftwareApplication"');
    expect(pageSource).toContain("faqPageSchema(");
    expect(pageSource).toContain("normalizeSchemaFaqItems(faqs)");
    expect(pageSource).toContain("breadcrumbSchema(");

    expect(layoutSource).toContain('"fitFileRepair.client"');
    expect(clientSource).toContain('useTranslations("fitFileRepair.client")');
    expect(clientSource).not.toContain('from "@garmin/fitsdk"');
    expect(clientSource).toContain('import("@/lib/fit-repair")');
    expect(existsSync(new URL("./copy.ts", import.meta.url))).toBe(false);

    // Pure FIT logic module must not contain hardcoded user-facing prose errors
    expect(libSource).not.toMatch(/new Error\(["'][A-Z][a-z]+ /);
  });

  it("links only to verified existing routes and avoids non-existent /combine-gpx-files", () => {
    const pageSource = readFileSync(
      new URL("./page.tsx", import.meta.url),
      "utf8",
    );
    const serializedMessages = JSON.stringify(repairCopy);

    for (const [href, labelKey] of FIT_REPAIR_RELATED_ROUTES) {
      const slug = href.replace(/^\//, "");
      const routePage = path.join(HOME_APP_DIR, slug, "page.tsx");
      expect(existsSync(routePage), `Missing route page for ${href}`).toBe(
        true,
      );
      expect(repairCopy.page.related[labelKey]).toBeTruthy();
    }

    for (const required of [
      "/combine-fit-files",
      "/fit-to-csv",
      "/fit-file-viewer",
      "/tcx-to-fit",
      "/free-ai-workout-review",
      "/tools",
    ]) {
      expect(
        FIT_REPAIR_RELATED_ROUTES.some(([href]) => href === required),
      ).toBe(true);
    }

    expect(pageSource).not.toContain("/combine-gpx-files");
    expect(serializedMessages).not.toContain("/combine-gpx-files");
  });

  it("guards all non-EN reciprocal links in multilingual pages so /zh/fit-file-repair is never emitted", () => {
    const converterRelated = readFileSync(
      path.resolve(process.cwd(), "src/components/ConverterRelatedTools.tsx"),
      "utf8",
    );
    const viewerClient = readFileSync(
      path.join(HOME_APP_DIR, "fit-file-viewer/client.tsx"),
      "utf8",
    );
    const toolsPage = readFileSync(
      path.join(HOME_APP_DIR, "tools/page.tsx"),
      "utf8",
    );
    const freeReviewClient = readFileSync(
      path.join(HOME_APP_DIR, "free-ai-workout-review/client.tsx"),
      "utf8",
    );

    for (const [label, source] of [
      ["ConverterRelatedTools.tsx", converterRelated],
      ["fit-file-viewer/client.tsx", viewerClient],
      ["tools/page.tsx", toolsPage],
      ["free-ai-workout-review/client.tsx", freeReviewClient],
    ]) {
      expect(source, `${label} must link /fit-file-repair`).toContain(
        '"/fit-file-repair"',
      );
      expect(
        source,
        `${label} must NEVER wrap /fit-file-repair in withLocalePath`,
      ).not.toContain('withLocalePath(lang, "/fit-file-repair")');
      expect(source, `${label} must guard EN-only links with lang === "en"`).toContain(
        'lang === "en"',
      );
    }
  });
});

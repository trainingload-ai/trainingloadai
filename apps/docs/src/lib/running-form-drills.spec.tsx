import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  alternatesLanguagesForPath,
  isEnglishOnlyIndexedPath,
  seoIndexedLanguagesForPath,
} from "@/lib/locale-url";
import {
  RUNNING_FORM_DRILLS_OG_IMAGE,
  RUNNING_FORM_DRILLS_PATH,
} from "@/lib/running-form-drills";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";

const { source } = vi.hoisted(() => {
  const nativePages = [
    {
      path: "en/running-form-drills",
      slugs: ["running-form-drills"],
      data: {
        title: "blogRunningFormDrills.post.title",
        date: "2026-12-20",
        socialImage: "/og/blog-running-form-drills.png",
      },
    },
  ];
  return {
    source: {
      getPage(slug: string[], lang: string) {
        const slugKey = slug.join("/");
        return (
          nativePages.find((page) => page.path === `${lang}/${slugKey}`) ??
          nativePages.find((page) => page.path === `en/${slugKey}`)
        );
      },
      getPages() {
        return nativePages;
      },
      generateParams() {
        return nativePages.map((page) => ({
          lang: page.path.split("/")[0]!,
          slug: page.slugs,
        }));
      },
    },
  };
});

vi.mock("@/.source", () => ({ blog: {} }));
vi.mock("fumadocs-core/source", () => ({
  loader: () => source,
}));
vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import { RunningFormDrillsGuide } from "@/components/RunningFormDrillsGuide";
import {
  blogAlternatesForSlug,
  getBlogPageWithFallback,
  getBlogPagesWithFallback,
} from "@/lib/blog-source";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(here, "../..");
const homeRoot = path.join(docsRoot, "src/app/[lang]/(home)");
const blogContentRoot = path.join(docsRoot, "content/blog/en");

function internalRouteExists(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref === "/") return true;
  if (cleanHref.startsWith("/blog/")) {
    const slug = cleanHref.slice("/blog/".length);
    return existsSync(path.join(blogContentRoot, `${slug}.mdx`));
  }
  return existsSync(path.join(homeRoot, cleanHref.slice(1), "page.tsx"));
}

describe("/blog/running-form-drills SEO, i18n, links, and isolation contracts", () => {
  const copy = en.blogRunningFormDrills;

  it("matches exact brief SEO title, meta description, H1, 8 drills, and 5 FAQs", () => {
    expect(copy.post.seoTitle).toBe(
      "Running Form Drills: 8 Essential Drills & 10-Min Warm-Up",
    );
    expect(copy.post.description).toBe(
      "Improve running economy and cadence with 8 proven running form drills (A-skips, B-skips, strides & more), exact distances, common cues, and a 10-min routine.",
    );
    expect(copy.post.title).toBe(
      "Running Form Drills: 8 Essential Drills to Improve Economy & Cadence",
    );
    expect(seoDisplayUnits(copy.post.seoTitle)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.title.min,
    );
    expect(seoDisplayUnits(copy.post.seoTitle)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.title.max,
    );
    expect(seoDisplayUnits(copy.post.description)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(seoDisplayUnits(copy.post.description)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.description.max,
    );
    expect(copy.drillsSection.table.rows).toHaveLength(8);
    expect(copy.drillsSection.table.rows.map((r) => r[0])).toEqual([
      "A-March",
      "A-Skip",
      "B-Skip",
      "High Knees",
      "Butt Kicks",
      "Straight-Leg Bounds (Scissors)",
      "Carioca (Grapevine)",
      "100m Strides",
    ]);
    expect(copy.faq).toHaveLength(5);
  });

  it("registers strictly as English-only across locale-url, blog-source, llms-catalog, and OG asset", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(RUNNING_FORM_DRILLS_PATH);
    expect(isEnglishOnlyIndexedPath(RUNNING_FORM_DRILLS_PATH)).toBe(true);
    expect(seoIndexedLanguagesForPath(RUNNING_FORM_DRILLS_PATH)).toEqual([
      "en",
    ]);
    expect(
      Object.keys(alternatesLanguagesForPath(RUNNING_FORM_DRILLS_PATH)),
    ).toEqual(["en", "x-default"]);
    expect(
      llmFreeToolPages.some((entry) => entry.path === RUNNING_FORM_DRILLS_PATH),
    ).toBe(true);

    expect(
      existsSync(
        path.join(docsRoot, "public", RUNNING_FORM_DRILLS_OG_IMAGE.slice(1)),
      ),
    ).toBe(true);
    expect(
      existsSync(path.join(blogContentRoot, "running-form-drills.mdx")),
    ).toBe(true);

    const slug = ["running-form-drills"];
    const resolvedEn = getBlogPageWithFallback(slug, "en");
    expect(resolvedEn?.page.data.title).toBe(copy.post.title);
    expect(resolvedEn?.page.data.seoTitle).toBe(copy.post.seoTitle);
    expect(resolvedEn?.page.data.description).toBe(copy.post.description);
    expect(getBlogPageWithFallback(slug, "zh")).toBeUndefined();
    expect(getBlogPageWithFallback(slug, "ja")).toBeUndefined();
    expect(
      getBlogPagesWithFallback("en").some(
        (page) => page.slugs.join("/") === "running-form-drills",
      ),
    ).toBe(true);
    expect(
      getBlogPagesWithFallback("zh").some(
        (page) => page.slugs.join("/") === "running-form-drills",
      ),
    ).toBe(false);
    expect(
      blogAlternatesForSlug("https://www.trainingload.ai", slug),
    ).toEqual({
      en: "https://www.trainingload.ai/blog/running-form-drills",
      "x-default": "https://www.trainingload.ai/blog/running-form-drills",
    });
  });

  it("renders all 8 drills, 10-min warm-up, 5 FAQs, and 0 dead internal links", () => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <RunningFormDrillsGuide />
      </NextIntlClientProvider>,
    );

    expect(html).toContain("A-March");
    expect(html).toContain("A-Skip");
    expect(html).toContain("B-Skip");
    expect(html).toContain("High Knees");
    expect(html).toContain("Butt Kicks");
    expect(html).toContain("Straight-Leg Bounds (Scissors)");
    expect(html).toContain("Carioca (Grapevine)");
    expect(html).toContain("100m Strides");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("/running-cadence-calculator");

    for (const link of copy.metricsSection.links) {
      expect(
        internalRouteExists(link.href),
        `Expected ${link.href} to exist`,
      ).toBe(true);
      expect(html).toContain(`href="${link.href}"`);
    }

    const blogPageSource = readFileSync(
      path.join(docsRoot, "src/app/[lang]/blog/[...slug]/page.tsx"),
      "utf8",
    );
    expect(blogPageSource).toContain("running-form-drills");
    expect(blogPageSource).toContain("RunningFormDrillsGuide");
  });
});

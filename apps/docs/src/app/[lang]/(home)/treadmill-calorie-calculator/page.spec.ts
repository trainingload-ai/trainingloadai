import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { isValidElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { TrackedLink } from "@/components/TrackedLink";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  isEnglishOnlyIndexedPath,
  robotsForPublicPath,
  seoIndexedLanguagesForPath,
} from "@/lib/locale-url";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";
import {
  TREADMILL_CALORIE_CHART_IMAGE,
  TREADMILL_CALORIE_OG_IMAGE,
  TREADMILL_CALORIE_PATH,
  TREADMILL_CALORIE_RELATED_HREFS,
} from "@/lib/treadmill-calorie";
import TreadmillPaceCalculatorPage from "../treadmill-pace-calculator/page";

function collectTrackedLinkHrefs(
  node: ReactNode,
  out: Array<{ href: string; trackedHref?: unknown }> = [],
) {
  if (Array.isArray(node)) {
    for (const child of node) collectTrackedLinkHrefs(child, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  const props = node.props as {
    href?: unknown;
    eventProperties?: { href?: unknown };
    children?: ReactNode;
  };
  if (node.type === TrackedLink && typeof props.href === "string") {
    out.push({
      href: props.href,
      trackedHref: props.eventProperties?.href,
    });
  }
  if (props.children !== undefined) {
    collectTrackedLinkHrefs(props.children, out);
  }
  return out;
}

const docsRoot = path.resolve(import.meta.dirname, "../../../../..");

describe("/treadmill-calorie-calculator SEO, i18n, and link contracts", () => {
  it("keeps metadata title and description in en.json within SEO snippet limits", () => {
    const meta = en.treadmillCalorieCalculator.metadata;
    expect(seoDisplayUnits(meta.title)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.title.min,
    );
    expect(seoDisplayUnits(meta.title)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.title.max,
    );
    expect(seoDisplayUnits(meta.description)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(seoDisplayUnits(meta.description)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.description.max,
    );
    expect(en.treadmillCalorieCalculator.page.title).toBe(
      "Treadmill Calorie Calculator (Speed & Incline)",
    );
    expect(en.treadmillCalorieCalculator.page.faq).toHaveLength(5);
  });

  it("registers the route as strictly English-only indexed and listed in llms-catalog", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(TREADMILL_CALORIE_PATH);
    expect(seoIndexedLanguagesForPath(TREADMILL_CALORIE_PATH)).toEqual(["en"]);
    expect(robotsForPublicPath("en", TREADMILL_CALORIE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", TREADMILL_CALORIE_PATH)).toMatchObject({
      index: false,
      follow: true,
    });
    expect(
      llmFreeToolPages.some((tool) => tool.path === TREADMILL_CALORIE_PATH),
    ).toBe(true);
  });

  it("verifies static chart PNG, OG image, and every internal link target exist", () => {
    expect(
      existsSync(path.join(docsRoot, "public", TREADMILL_CALORIE_CHART_IMAGE)),
    ).toBe(true);
    expect(
      existsSync(path.join(docsRoot, "public", TREADMILL_CALORIE_OG_IMAGE)),
    ).toBe(true);

    expect(
      TREADMILL_CALORIE_RELATED_HREFS.some(
        (item) => item.href === "/walking-calorie-calculator",
      ),
    ).toBe(true);
    expect(
      TREADMILL_CALORIE_RELATED_HREFS.some(
        (item) => item.href === "/cycling-calorie-calculator",
      ),
    ).toBe(true);
    expect(
      TREADMILL_CALORIE_RELATED_HREFS.some(
        (item) => item.href === "/running-calorie-calculator",
      ),
    ).toBe(true);

    for (const { href } of TREADMILL_CALORIE_RELATED_HREFS) {
      const slug = href.replace(/^\//, "");
      const targetPage = path.join(
        docsRoot,
        "src/app/[lang]/(home)",
        slug,
        "page.tsx",
      );
      expect(existsSync(targetPage), `Expected ${href} to exist`).toBe(true);
    }

    const pacePageSource = readFileSync(
      path.join(
        docsRoot,
        "src/app/[lang]/(home)/treadmill-pace-calculator/page.tsx",
      ),
      "utf8",
    );
    expect(pacePageSource).toContain('"/treadmill-calorie-calculator"');
  });

  it("uses next-intl translations in page.tsx and client.tsx and emits JSON-LD without raw next/script", () => {
    const pageSource = readFileSync(
      path.join(import.meta.dirname, "page.tsx"),
      "utf8",
    );
    const clientSource = readFileSync(
      path.join(import.meta.dirname, "client.tsx"),
      "utf8",
    );

    expect(pageSource).toContain('if (lang !== "en") notFound()');
    expect(pageSource).toContain("getTranslations");
    expect(pageSource).toContain("normalizeSchemaFaqItems");
    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).not.toContain('from "next/script"');
    expect(clientSource).toContain(
      'useTranslations("treadmillCalorieCalculator.client")',
    );
  });

  it("links /zh/treadmill-pace-calculator to unprefixed /treadmill-calorie-calculator (and other English-only paths)", async () => {
    const zhTree = await TreadmillPaceCalculatorPage({
      params: Promise.resolve({ lang: "zh" }),
    });
    const zhLinks = collectTrackedLinkHrefs(zhTree);
    const zhHrefs = zhLinks.map((link) => link.href);

    expect(zhHrefs).toContain(TREADMILL_CALORIE_PATH);
    expect(zhHrefs).not.toContain(`/zh${TREADMILL_CALORIE_PATH}`);

    const calorieLink = zhLinks.find(
      (link) => link.href === TREADMILL_CALORIE_PATH,
    );
    expect(calorieLink?.trackedHref).toBe(TREADMILL_CALORIE_PATH);

    for (const link of zhLinks) {
      if (link.href.startsWith("/zh/")) {
        const stripped = link.href.slice("/zh".length);
        expect(isEnglishOnlyIndexedPath(stripped)).toBe(false);
      }
    }

    // Localized calculators still keep the /zh prefix
    expect(zhHrefs).toContain("/zh/running-pace-calculator");
    expect(zhHrefs).toContain("/zh/vdot-calculator");
  });
});

import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import zh from "@trainingloadai/messages/docs/zh.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import {
  ALTITUDE_PACE_CHART_IMAGE,
  ALTITUDE_PACE_OG_IMAGE,
  ALTITUDE_PACE_PATH,
  ALTITUDE_PACE_RELATED_HREFS,
} from "@/lib/altitude-pace";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  robotsForPublicPath,
  seoIndexedLanguagesForPath,
} from "@/lib/locale-url";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import ToolsPage from "../tools/page";
import AltitudePaceCalculatorPage, { generateMetadata } from "./page";

const docsRoot = path.resolve(import.meta.dirname, "../../../../..");

function verifyRouteExists(href: string): boolean {
  if (href.startsWith("/docs/")) {
    const slug = href.slice("/docs/".length);
    return (
      existsSync(path.join(docsRoot, "content/docs/en", `${slug}.mdx`)) ||
      existsSync(path.join(docsRoot, "content/docs/en", slug, "index.mdx"))
    );
  }
  if (href.startsWith("/blog/")) {
    const slug = href.slice("/blog/".length);
    return existsSync(path.join(docsRoot, "content/blog/en", `${slug}.mdx`));
  }
  if (href.startsWith("/pace-charts/")) {
    return existsSync(
      path.join(
        docsRoot,
        "src/app/[lang]/(home)/pace-charts/[distance]/page.tsx",
      ),
    );
  }
  const slug = href.replace(/^\//, "");
  return existsSync(
    path.join(docsRoot, "src/app/[lang]/(home)", slug, "page.tsx"),
  );
}

describe("/altitude-pace-calculator SEO, i18n, style, and non-EN guard contracts", () => {
  it("keeps metadata title and description within SEO snippet limits with zero truncation and hits all target keywords", async () => {
    const meta = en.altitudePaceCalculator.metadata;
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

    const optimized = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: meta.title,
      description: meta.description,
    });
    expect(optimized.title).toBe(meta.title);
    expect(optimized.description).toBe(meta.description);

    const generated = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(generated.title).toBe(meta.title);
    expect(generated.description).toBe(meta.description);
    expect(generated.alternates?.canonical).toBe(
      "https://www.trainingload.ai/altitude-pace-calculator",
    );
    expect(
      Object.keys(generated.alternates?.languages ?? {}),
    ).toEqual(["en", "x-default"]);

    expect(en.altitudePaceCalculator.page.title).toBe(
      "Altitude Pace Calculator (Elevation & Sea-Level Race Converter)",
    );
    expect(en.altitudePaceCalculator.page.faq).toHaveLength(5);

    const pageCorpus = JSON.stringify(
      en.altitudePaceCalculator.page,
    ).toLowerCase();
    for (const kw of [
      "altitude pace calculator",
      "altitude running pace calculator",
      "convert race time to sea level",
      "elevation pace calculator",
      "how much does altitude slow down running",
    ]) {
      expect(pageCorpus).toContain(kw);
    }
  });

  it("registers the route as strictly English-only indexed and listed in llms-catalog", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(ALTITUDE_PACE_PATH);
    expect(seoIndexedLanguagesForPath(ALTITUDE_PACE_PATH)).toEqual(["en"]);
    expect(robotsForPublicPath("en", ALTITUDE_PACE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", ALTITUDE_PACE_PATH)).toMatchObject({
      index: false,
      follow: true,
    });
    expect(
      llmFreeToolPages.some((tool) => tool.path === ALTITUDE_PACE_PATH),
    ).toBe(true);
  });

  it("verifies static chart PNG, OG image, and every outbound internal link target exist on disk", () => {
    expect(
      existsSync(path.join(docsRoot, "public", ALTITUDE_PACE_CHART_IMAGE)),
    ).toBe(true);
    expect(
      existsSync(path.join(docsRoot, "public", ALTITUDE_PACE_OG_IMAGE)),
    ).toBe(true);

    const hrefs = ALTITUDE_PACE_RELATED_HREFS.map((item) => item.href);
    expect(hrefs).toEqual([
      "/heat-adjusted-pace-calculator",
      "/running-pace-calculator",
      "/vdot-calculator",
      "/race-time-predictor",
      "/vo2-max-calculator",
      "/docs/metrics/pace/grade-adjusted-pace",
      "/pace-charts/marathon",
      "/tools",
    ]);

    for (const href of hrefs) {
      expect(verifyRouteExists(href), `Expected ${href} to exist`).toBe(true);
    }
  });

  it("enforces i18n, single @graph JSON-LD without next/script, and CSS specificity guardrails", async () => {
    const pageSource = readFileSync(
      path.join(import.meta.dirname, "page.tsx"),
      "utf8",
    );
    const clientSource = readFileSync(
      path.join(import.meta.dirname, "client.tsx"),
      "utf8",
    );
    const cssSource = readFileSync(
      path.join(import.meta.dirname, "altitude-pace-calculator.module.css"),
      "utf8",
    );

    expect(pageSource).toContain('if (lang !== "en") notFound()');
    expect(pageSource).toContain("getTranslations");
    expect(pageSource).toContain("normalizeSchemaFaqItems");
    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).not.toContain('from "next/script"');
    expect(clientSource).toContain(
      'useTranslations("altitudePaceCalculator.client")',
    );
    expect(clientSource).toContain("useLayoutEffect");
    expect(clientSource).toContain(
      "window.history.replaceState(window.history.state",
    );

    // Table zebra and hover rules exclude highlighted/warning rows
    expect(cssSource).toContain(
      ":nth-child(even):not(.highlightRow):not(.warningRow)",
    );
    expect(cssSource).toContain(":not(.highlightRow):not(.warningRow):hover");

    // SSR render produces single H1 and 10-row slowdown table
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await AltitudePaceCalculatorPage({
          params: Promise.resolve({ lang: "en" }),
        })}
      </NextIntlClientProvider>,
    );
    const h1Matches = html.match(/<h1\b/g) ?? [];
    expect(h1Matches).toHaveLength(1);
    expect(html).toContain("5,000 ft (1,524 m)");
    expect(html).toContain("10,000 ft (3,048 m)");
    expect(html).toContain("FAQPage");
    expect(html).toContain("WebApplication");
    expect(html).toContain("BreadcrumbList");
  });

  it("renders /altitude-pace-calculator on EN /tools and NEVER leaks it into non-EN /tools renders", async () => {
    const enToolsHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await ToolsPage({ params: Promise.resolve({ lang: "en" }) })}
      </NextIntlClientProvider>,
    );
    expect(enToolsHtml).toContain('href="/altitude-pace-calculator"');

    for (const [locale, messages] of [
      ["zh", zh],
      ["ja", ja],
    ] as const) {
      const html = renderToStaticMarkup(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
          {await ToolsPage({ params: Promise.resolve({ lang: locale }) })}
        </NextIntlClientProvider>,
      );
      expect(html).not.toContain("altitude-pace-calculator");
    }
  });
});

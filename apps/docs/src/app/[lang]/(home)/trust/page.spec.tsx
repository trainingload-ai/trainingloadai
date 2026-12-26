import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { i18n } from "@/lib/i18n";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  ENGLISH_ONLY_ROUTES,
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";

const NOT_FOUND_ERROR = new Error("NEXT_NOT_FOUND");
const notFoundMock = vi.fn(() => {
  throw NOT_FOUND_ERROR;
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({
    locale,
    namespace,
  }: {
    locale: string;
    namespace: string;
  }) =>
    createTranslator({
      locale,
      namespace,
      messages: en as Record<string, unknown>,
      onError: (error) => {
        throw error;
      },
    }),
}));

import TrustPage, { generateMetadata, generateStaticParams } from "./page";

const ROUTE_PATH = "/trust";
const NON_EN_LOCALES = i18n.languages.filter(
  (lang) => lang !== i18n.defaultLanguage,
);

function internalRouteExistsOnDisk(rawHref: string): boolean {
  const cleanHref = rawHref.split("#")[0]?.split("?")[0] ?? "";
  if (cleanHref.startsWith("/docs")) {
    const rel = cleanHref.replace(/^\/docs\/?/, "");
    if (!rel) return existsSync(resolve(process.cwd(), "content/docs/en/index.mdx"));
    return (
      existsSync(resolve(process.cwd(), `content/docs/en/${rel}.mdx`)) ||
      existsSync(resolve(process.cwd(), `content/docs/en/${rel}/index.mdx`))
    );
  }
  if (cleanHref.startsWith("/blog/")) {
    const rel = cleanHref.replace(/^\/blog\//, "");
    return existsSync(resolve(process.cwd(), `content/blog/en/${rel}.mdx`));
  }
  if (cleanHref.startsWith("/features/mcp/")) {
    return existsSync(
      resolve(process.cwd(), "src/app/[lang]/(home)/features/mcp/[client]/page.tsx"),
    );
  }
  return existsSync(
    resolve(process.cwd(), `src/app/[lang]/(home)${cleanHref}/page.tsx`),
  );
}

function extractJsonLd(html: string) {
  const matches = [
    ...html.matchAll(
      /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
    ),
  ];
  return matches.map((match) => JSON.parse(match[1]!));
}

afterEach(() => {
  notFoundMock.mockClear();
});

describe("/trust English-only page contract", () => {
  it("enforces strict English-only route registration, static params, and 404 on all 9 non-English locales", async () => {
    expect(ENGLISH_ONLY_ROUTES).toContain(ROUTE_PATH);
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(ROUTE_PATH);
    expect(generateStaticParams()).toEqual([{ lang: "en" }]);

    expect(robotsForPublicPath("en", ROUTE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(
      absoluteAlternatesForPath("https://www.trainingload.ai", ROUTE_PATH),
    ).toEqual({
      en: "https://www.trainingload.ai/trust",
      "x-default": "https://www.trainingload.ai/trust",
    });

    for (const locale of NON_EN_LOCALES) {
      await expect(
        TrustPage({ params: Promise.resolve({ lang: locale }) }),
      ).rejects.toThrow(NOT_FOUND_ERROR);
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: locale }) }),
      ).rejects.toThrow(NOT_FOUND_ERROR);
    }
    expect(notFoundMock).toHaveBeenCalledTimes(NON_EN_LOCALES.length * 2);
  });

  it("emits exact TDK, canonical, en+x-default hreflang, and zero fabricated claims", async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });

    expect(metadata.title).toBe(
      "Trust & Security — Data Privacy at TrainingLoad.ai",
    );
    expect(metadata.description).toBe(
      "How TrainingLoad.ai protects your Garmin, Apple Health, Strava, and training data: open-source AGPL-3.0 code, local desktop mode, OAuth 2.1, and zero AI training.",
    );
    expect(metadata.alternates).toEqual({
      canonical: "https://www.trainingload.ai/trust",
      languages: {
        en: "https://www.trainingload.ai/trust",
        "x-default": "https://www.trainingload.ai/trust",
      },
    });
    expect(metadata.robots).toMatchObject({ index: true, follow: true });

    const html = renderToStaticMarkup(
      await TrustPage({ params: Promise.resolve({ lang: "en" }) }),
    );

    expect(html).toContain("<h1");
    expect(html).toContain("Trust, Privacy &amp; Security at TrainingLoad.ai");
    expect(html).toContain("data-shared-hero=\"topographic\"");
    // Zero green-dot hero badge; standard accessible breadcrumb trail instead
    expect(html).not.toContain('data-hero-badge="true"');
    expect(html).toContain('aria-label="Breadcrumbs"');
    expect(html).toContain('aria-current="page"');
    // Closing CTA band has exactly one primary button while GitHub repo remains in #resources
    const ctaBandSection = html.split('aria-labelledby="trust-cta"')[1] ?? "";
    const ctaLinks = ctaBandSection.match(/<a\b/g) ?? [];
    expect(ctaLinks).toHaveLength(1);
    expect(ctaBandSection).toContain('href="/features/mcp"');
    expect(html).toContain("https://github.com/trainingload-ai/trainingloadai");
    expect(html).toContain("AGPL-3.0");
    expect(html).toContain("https://api.trainingload.ai/mcp");
    expect(html).toContain("trainingloadai");
    expect(html).toContain("training:read");
    expect(html).toContain("activities:read");
    expect(html).toContain("plans:read");
    expect(html).toContain("health:read");

    // 5 collapsible native <details> FAQ items with no headings inside <summary>
    const detailsMatches = html.match(/<details\b/g) ?? [];
    expect(detailsMatches).toHaveLength(5);
    const summaryMatches = [
      ...html.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>/gi),
    ];
    expect(summaryMatches).toHaveLength(5);
    for (const match of summaryMatches) {
      expect(match[1]).not.toMatch(/<h[1-6]\b/i);
    }
    expect(html).not.toMatch(/<select\b/i);
    expect(html).not.toContain("●");

    // JSON-LD: WebPage + BreadcrumbList + FAQPage (5 Qs)
    const schemas = extractJsonLd(html);
    expect(schemas).toHaveLength(1);
    const graph = schemas[0]["@graph"] as Array<Record<string, unknown>>;
    const webPage = graph.find((node) => node["@type"] === "WebPage");
    const breadcrumb = graph.find((node) => node["@type"] === "BreadcrumbList");
    const faq = graph.find((node) => node["@type"] === "FAQPage");

    expect(webPage).toMatchObject({
      "@type": "WebPage",
      url: "https://www.trainingload.ai/trust",
      inLanguage: "en",
    });
    expect(breadcrumb?.itemListElement).toEqual([
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: "https://www.trainingload.ai/",
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Trust & Security",
        item: "https://www.trainingload.ai/trust",
      },
    ]);
    const faqEntities = (faq?.mainEntity as Array<{ name: string }>) ?? [];
    expect(faqEntities.map((item) => item.name)).toEqual([
      "Does TrainingLoad.ai use my Garmin or Apple Health data to train AI models?",
      "Can Claude or ChatGPT change my training calendar without asking me?",
      "Can I use TrainingLoad.ai without storing my workout data in the cloud?",
      "How does TrainingLoad.ai handle Apple Health privacy?",
      "How can I verify TrainingLoad.ai's security practices or delete my data?",
    ]);

    // Zero-fabrication, brand casing & anti-slop guard across HTML + metadata + JSON-LD
    const combinedText = `${JSON.stringify(metadata)}\n${html}`;
    expect(combinedText).not.toMatch(/\bSOC\s*2\b/i);
    expect(combinedText).not.toMatch(/\bISO\s*27001\b/i);
    expect(combinedText).not.toMatch(/\bHIPAA\b/i);
    expect(combinedText).not.toMatch(/\bCASA\b/i);
    expect(combinedText).not.toMatch(/\bMCP\s*v4\b|\bv4\b/i);
    expect(combinedText).not.toMatch(/\bBeta\b/i);
    expect(combinedText).not.toContain("Trainingload.ai");
    expect(combinedText.replace(/GitHub/g, "")).not.toMatch(/\bHub\b/i);

    // Every internal link exists on disk
    const internalHrefs = [
      ...new Set(
        [...html.matchAll(/href="(\/[^"]+)"/g)].map((match) => match[1]!),
      ),
    ];
    expect(internalHrefs).toContain("/docs/mcp/security");
    expect(internalHrefs).toContain("/docs/guide/athlete-memory-and-ai-privacy");
    expect(internalHrefs).toContain("/docs/self-host/self-host-vs-cloud");
    expect(internalHrefs).toContain("/privacy");
    expect(internalHrefs).toContain("/terms-and-conditions");
    for (const href of internalHrefs) {
      expect(internalRouteExistsOnDisk(href), `broken link: ${href}`).toBe(true);
    }

    // Verify 100% i18n: page.tsx does not hardcode visible section titles or FAQs
    const source = readFileSync(
      new URL("./page.tsx", import.meta.url),
      "utf8",
    );
    expect(source).not.toContain("Four Core Privacy Commitments");
    expect(source).not.toContain("OAuth 2.1 & MCP Permission Model");
  });
});

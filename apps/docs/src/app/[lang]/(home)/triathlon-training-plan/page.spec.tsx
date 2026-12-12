import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import zh from "@trainingloadai/messages/docs/zh.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import de from "@trainingloadai/messages/docs/de.json";
import { llmProductPages } from "@/lib/llms-catalog";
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
import {
  TRIATHLON_PLAN_OG_IMAGE,
  TRIATHLON_PLAN_PATH,
  TRIATHLON_PLAN_RELATED_HREFS,
} from "@/lib/triathlon-plan-hub";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/navigation")>();
  return {
    ...actual,
    notFound: () => {
      throw new Error("NEXT_NOT_FOUND");
    },
  };
});

import BrickWorkoutPage from "../brick-workout/page";
import Ironman703TrainingPlanPage from "../ironman-70-3-training-plan/page";
import OlympicTriathlonTrainingPlanPage from "../olympic-triathlon-training-plan/page";
import PlanCollectionPage from "../plan/page";
import TriathlonTrainingPlanPage, { generateMetadata } from "./page";

const docsRoot = path.resolve(import.meta.dirname, "../../../../..");

function verifyRouteExists(href: string): boolean {
  if (href === "/") return true;
  if (href.startsWith("#")) return true;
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
  const slug = href.replace(/^\//, "");
  return existsSync(
    path.join(docsRoot, "src/app/[lang]/(home)", slug, "page.tsx"),
  );
}

describe("/triathlon-training-plan SEO, i18n, style, and non-EN guard contracts", () => {
  it("keeps metadata title and description within SEO snippet limits with zero truncation and hits target keywords", async () => {
    const meta = en.triathlonTrainingPlan.metadata;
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
      context: "plan",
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
      "https://www.trainingload.ai/triathlon-training-plan",
    );
    expect(Object.keys(generated.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);

    expect(en.triathlonTrainingPlan.page.title).toBe(
      "Triathlon Training Plans & Programs (Sprint to Ironman 140.6)",
    );
    expect(en.triathlonTrainingPlan.page.faq).toHaveLength(5);

    const corpus = JSON.stringify(en.triathlonTrainingPlan.page).toLowerCase();
    for (const kw of [
      "triathlon training plan",
      "triathlon training program",
      "triathlon training plans",
      "beginner triathlon training plan",
      "12 week sprint triathlon plan",
    ]) {
      expect(corpus).toContain(kw);
    }

    // Non-EN locales return notFound() in both metadata and page
    for (const locale of ["zh", "ja", "de"]) {
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: locale }) }),
      ).rejects.toThrow("NEXT_NOT_FOUND");
      await expect(
        TriathlonTrainingPlanPage({
          params: Promise.resolve({ lang: locale }),
        }),
      ).rejects.toThrow("NEXT_NOT_FOUND");
    }
  });

  it("registers the route as strictly English-only indexed and listed in llms-catalog", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(TRIATHLON_PLAN_PATH);
    expect(seoIndexedLanguagesForPath(TRIATHLON_PLAN_PATH)).toEqual(["en"]);
    expect(robotsForPublicPath("en", TRIATHLON_PLAN_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", TRIATHLON_PLAN_PATH)).toMatchObject({
      index: false,
      follow: true,
    });
    expect(
      llmProductPages.some((item) => item.path === TRIATHLON_PLAN_PATH),
    ).toBe(true);
    expect(
      existsSync(path.join(docsRoot, "public", TRIATHLON_PLAN_OG_IMAGE)),
    ).toBe(true);
  });

  it("renders single H1, 4-distance table, Mon-Sun Sprint table, single @graph JSON-LD, and zero 404 internal links", async () => {
    const pageSource = readFileSync(
      path.join(import.meta.dirname, "page.tsx"),
      "utf8",
    );
    const clientSource = readFileSync(
      path.join(import.meta.dirname, "client.tsx"),
      "utf8",
    );
    const cssSource = readFileSync(
      path.join(import.meta.dirname, "triathlon-training-plan.module.css"),
      "utf8",
    );

    expect(pageSource).toContain('if (lang !== "en") notFound()');
    expect(pageSource).toContain("getTranslations");
    expect(pageSource).toContain("normalizeSchemaFaqItems");
    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).not.toContain('from "next/script"');
    expect(clientSource).toContain(
      'useTranslations("triathlonTrainingPlan.client")',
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

    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await TriathlonTrainingPlanPage({
          params: Promise.resolve({ lang: "en" }),
        })}
      </NextIntlClientProvider>,
    );

    const h1Matches = html.match(/<h1\b/g) ?? [];
    expect(h1Matches).toHaveLength(1);
    expect(html).toContain(
      "Compare All 4 Triathlon Distances &amp; Training Requirements",
    );
    expect(html).toContain(
      "How to Balance Swim, Bike &amp; Run Volume Each Week",
    );
    expect(html).toContain(
      "Beginner 8-Week Sprint Triathlon Training Program (Sample Week)",
    );
    expect(html).toContain(
      "Brick Workouts, Zone 2 &amp; Training Load (CTL/TSB) for Triathletes",
    );
    expect(html).toContain("Frequently Asked Questions");
    expect(html).toContain("FAQPage");
    expect(html).toContain("WebApplication");
    expect(html).toContain("BreadcrumbList");

    // Verify all 7 days of the Sprint sample week are SSR-rendered
    for (const day of [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]) {
      expect(html).toContain(day);
    }

    // Verify /ironman-training-plan (now live on main) IS linked and unmerged deferred blog route is NOT linked
    expect(html).toContain('href="/ironman-training-plan"');
    expect(html).not.toContain("/blog/running-electrolytes");

    // Verify EVERY rendered internal href resolves to an existing route
    const hrefMatches = [...html.matchAll(/href="([^"]+)"/g)].map(
      (match) => match[1],
    );
    const internalHrefs = hrefMatches.filter(
      (href) => href.startsWith("/") && !href.startsWith("//"),
    );
    expect(internalHrefs.length).toBeGreaterThanOrEqual(
      TRIATHLON_PLAN_RELATED_HREFS.length,
    );
    for (const href of internalHrefs) {
      expect(verifyRouteExists(href), `Expected ${href} to exist`).toBe(true);
    }
  });

  it("renders EN-only reciprocal links on triathlon cluster pages and NEVER leaks /triathlon-training-plan into non-EN renders", async () => {
    const pages = [
      {
        name: "olympic-triathlon-training-plan",
        render: (lang: string) =>
          OlympicTriathlonTrainingPlanPage({
            params: Promise.resolve({ lang }),
          }),
      },
      {
        name: "ironman-70-3-training-plan",
        render: (lang: string) =>
          Ironman703TrainingPlanPage({
            params: Promise.resolve({ lang }),
          }),
      },
      {
        name: "brick-workout",
        render: (lang: string) =>
          BrickWorkoutPage({
            params: Promise.resolve({ lang }),
          }),
      },
      {
        name: "plan",
        render: (lang: string) =>
          PlanCollectionPage({
            params: Promise.resolve({ lang }),
          }),
      },
    ];

    for (const entry of pages) {
      const enHtml = renderToStaticMarkup(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          {await entry.render("en")}
        </NextIntlClientProvider>,
      );
      expect(
        enHtml,
        `Expected EN ${entry.name} to link /triathlon-training-plan`,
      ).toContain('href="/triathlon-training-plan"');

      for (const [locale, messages] of [
        ["zh", zh],
        ["ja", ja],
        ["de", de],
      ] as const) {
        const nonEnHtml = renderToStaticMarkup(
          <NextIntlClientProvider
            locale={locale}
            messages={messages}
            timeZone="UTC"
          >
            {await entry.render(locale)}
          </NextIntlClientProvider>,
        );
        expect(
          nonEnHtml,
          `Expected ${locale} ${entry.name} NOT to leak /triathlon-training-plan`,
        ).not.toMatch(/href="[^"]*\/triathlon-training-plan(?:["?#]|$)/);
      }
    }
  });
});

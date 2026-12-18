import "@/i18n/mock-server-translations";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import zh from "@trainingloadai/messages/docs/zh.json";
import zhHant from "@trainingloadai/messages/docs/zh-hant.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import de from "@trainingloadai/messages/docs/de.json";
import PlanCollectionPage, { generateMetadata } from "./page";

const ALL_RUNNING_ROUTES = [
  "/couch-to-5k-training-plan",
  "/5k-training-plan",
  "/5k-training-plan/intermediate",
  "/10k-training-plan",
  "/10k-training-plan/improve",
  "/10k-training-plan/target",
  "/half-marathon-training-plan",
  "/half-marathon-training-plan/improve",
  "/half-marathon-training-plan/target",
  "/marathon-training-plan",
  "/marathon-training-plan/improve",
  "/marathon-training-plan/target",
] as const;

const ALL_HUB_ROUTES = [
  "/cycling-training-plan",
  "/ironman-70-3-training-plan",
  "/olympic-triathlon-training-plan",
  "/swim-training-plan",
] as const;

describe("PlanCollectionPage (/plan) visual & SEO contract", () => {
  it("preserves metadata, JSON-LD, all 12 running plans, 4 hubs, RPE link, and collapsed SSR comparison table", async () => {
    const metaEn = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(metaEn.title).toContain("Free Running Training Plans");
    expect(metaEn.description).toContain("12 free official running training plans");

    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await PlanCollectionPage({ params: Promise.resolve({ lang: "en" }) })}
      </NextIntlClientProvider>,
    );

    expect(html).toContain(en.runningPlanPages.collection.title);
    expect(html).toContain('data-testid="plan-jump-strip"');
    expect(html).toContain('data-testid="plan-compare-table-details"');
    // Collapsible comparison table must start closed (no open attribute) while keeping full <table> in SSR DOM.
    expect(html).toMatch(/<details[^>]*data-testid="plan-compare-table-details"(?![^>]*\sopen(?:=|\s|>))[^>]*>/);
    expect(html).toContain("<table");
    expect(html).toContain("/rpe-scale");
    expect(html).toContain('href="/triathlon-training-plan"');

    // Structured data schemas preserved
    expect(html).toContain('"@type":"CollectionPage"');
    expect(html).toContain('"@type":"ItemList"');
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).toContain('"@type":"FAQPage"');

    // All 12 running plan routes and 4 endurance hub routes intact
    for (const route of ALL_RUNNING_ROUTES) {
      expect(html).toContain(`href="${route}"`);
    }
    for (const route of ALL_HUB_ROUTES) {
      expect(html).toContain(`href="${route}"`);
    }

    // Preserved 01-05 distance group sections
    for (const groupId of [
      "plan-group-FOUNDATION",
      "plan-group-5K",
      "plan-group-10K",
      "plan-group-HALF_MARATHON",
      "plan-group-MARATHON",
    ]) {
      expect(html).toContain(`id="${groupId}"`);
    }
  });

  it.each([
    ["zh", zh, "/zh"],
    ["zh-hant", zhHant, "/zh-hant"],
    ["ja", ja, "/ja"],
    ["de", de, "/de"],
  ] as const)(
    "renders %s with zero forbidden 中枢/中樞 copy and zero English-only triathlon link leakage",
    async (locale, messages, prefix) => {
      const html = renderToStaticMarkup(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
          {await PlanCollectionPage({ params: Promise.resolve({ lang: locale }) })}
        </NextIntlClientProvider>,
      );

      expect(html).not.toMatch(/中枢|中樞/);
      expect(html).not.toMatch(/href="[^"]*\/triathlon-training-plan(?:["?#]|$)/);
      expect(html).toContain(`href="${prefix}/rpe-scale"`);
      for (const route of ALL_RUNNING_ROUTES) {
        expect(html).toContain(`href="${prefix}${route}"`);
      }
      for (const route of ALL_HUB_ROUTES) {
        expect(html).toContain(`href="${prefix}${route}"`);
      }
      expect(html).toContain(messages.runningPlanPages.collection.title);
      expect(html).toContain("<table");
    },
  );
});

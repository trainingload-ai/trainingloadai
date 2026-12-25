import "@/i18n/mock-server-translations";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import zh from "@trainingloadai/messages/docs/zh.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import de from "@trainingloadai/messages/docs/de.json";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import { seoIndexedLanguagesForPath } from "@/lib/locale-url";
import Page, { generateMetadata, generateStaticParams } from "./page";
import Css from "../css-calculator/page";
import Swim from "../swim-training-plan/page";
import Tools from "../tools/page";
import Triathlon from "../triathlon-training-plan/page";
import Ironman from "../ironman-training-plan/page";
import Running from "../running-calorie-calculator/page";
import Cycling from "../cycling-calorie-calculator/page";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

const route = "/swimming-calorie-calculator";
const url = "https://www.trainingload.ai" + route;
const params = (lang: string) => ({ params: Promise.resolve({ lang }) });
const messages = { en, zh, ja, de };
async function render(page: typeof Page, lang: keyof typeof messages = "en") {
  let body = await page(params(lang));
  while (
    body &&
    typeof body === "object" &&
    "type" in body &&
    typeof body.type === "function" &&
    body.type.constructor.name === "AsyncFunction"
  ) {
    body = await (body.type as (props: unknown) => Promise<typeof body>)(
      body.props,
    );
  }
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={lang}
      messages={messages[lang]}
      timeZone="UTC"
    >
      {body}
    </NextIntlClientProvider>,
  );
}
describe("swimming calculator landing page", () => {
  it("keeps English snippets intact and limits canonical and alternates to English", async () => {
    const metadata = await generateMetadata(params("en"));
    expect(metadata.title).toBe(
      "Swimming Calorie Calculator — Calories Burned by Stroke/Laps",
    );
    expect(metadata.description).toBe(
      "Calculate calories burned swimming by stroke (freestyle, breaststroke, backstroke, butterfly), pool laps, distance, and body weight. Free MET-based calculator.",
    );
    for (const key of ["title", "description"] as const) {
      const size = seoDisplayUnits(String(metadata[key]));
      expect(size).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS[key].min);
      expect(size).toBeLessThanOrEqual(SEO_METADATA_LIMITS[key].max);
    }
    expect(metadata.alternates).toEqual({
      canonical: url,
      languages: { en: url, "x-default": url },
    });
    expect(generateStaticParams()).toEqual([{ lang: "en" }]);
    expect(seoIndexedLanguagesForPath(route)).toEqual(["en"]);
    expect(llmFreeToolPages.some((p) => p.path === route)).toBe(true);
  });
  it.each(["zh", "de", "ja"])(
    "blocks metadata, page and inbound links in %s",
    async (lang) => {
      await expect(generateMetadata(params(lang))).rejects.toThrow("404");
      await expect(Page(params(lang))).rejects.toThrow("404");
      for (const page of [Tools, Swim, Css]) {
        expect(await render(page, lang as keyof typeof messages)).not.toContain(
          route,
        );
      }
    },
  );
  it("server-renders the calculation, tables, five FAQs and a single schema graph", async () => {
    const html = await render(Page);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(
      "Swimming Calorie Calculator (Calories Burned Swimming by Stroke &amp; Laps)",
    );
    expect(html.match(/<table\b/g)).toHaveLength(2);
    expect(
      html
        .match(/<tbody>(.*?)<\/tbody>/g)
        ?.map((body) => body.match(/<tr\b/g)?.length),
    ).toEqual([21, 4]);
    for (const value of [
      "320 kcal",
      "265 kcal",
      "426 kcal/hr",
      "7.1 kcal/min",
      "5.8 MET",
    ])
      expect(html).toContain(value);
    expect(html.match(/application\/ld\+json/g)).toHaveLength(1);
    const graph = JSON.parse(html.match(/<script[^>]+>(.*?)<\/script>/)![1])[
      "@graph"
    ];
    expect(graph.map((node: { "@type": string }) => node["@type"])).toEqual([
      "WebPage",
      "WebApplication",
      "BreadcrumbList",
      "FAQPage",
    ]);
    const questions = en.swimmingCalorieCalculator.page.faq.items;
    expect(graph[3].mainEntity).toHaveLength(5);
    questions.forEach(({ question, answer }, i) => {
      expect(graph[3].mainEntity[i]).toMatchObject({
        name: question,
        acceptedAnswer: { text: answer },
      });
      expect(html).toContain("<h3>" + question + "</h3>");
    });
    expect(
      html.match(/href="\/stationary-bike-calorie-calculator"/g),
    ).toHaveLength(1);
    for (const slug of [
      "css-calculator",
      "swim-training-plan",
      "triathlon-training-plan",
      "ironman-training-plan",
      "running-calorie-calculator",
      "cycling-calorie-calculator",
      "walking-calorie-calculator",
      "treadmill-calorie-calculator",
      "tools",
    ]) {
      expect(html).toContain(`href="/${slug}"`);
    }
  });
  it("receives links from the English training pages and calculator hub", async () => {
    for (const page of [
      Tools,
      Css,
      Swim,
      Triathlon,
      Ironman,
      Running,
      Cycling,
    ]) {
      expect(await render(page), page.name).toContain(`href="${route}"`);
    }
  });
});

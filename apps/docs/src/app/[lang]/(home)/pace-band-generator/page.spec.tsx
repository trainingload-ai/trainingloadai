import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import messages from "@trainingloadai/messages/docs/en.json";
import { i18n } from "@/lib/i18n";
import { localizedPageUrls } from "@/lib/llms-catalog";
import Page, { generateMetadata, generateStaticParams } from "./page";

const copy = messages.paceBandGenerator;
const url = "https://www.trainingload.ai/pace-band-generator";
const props = (lang: string) => ({ params: Promise.resolve({ lang }) });

it("publishes only the English generator", async () => {
  expect(generateStaticParams()).toEqual([{ lang: "en" }]);
  const meta = await generateMetadata(props("en"));
  expect(meta.title).toEqual(copy.metadata.title);
  expect(meta.description).toEqual(copy.metadata.description);
  expect(meta.alternates).toEqual({
    canonical: url,
    languages: { en: url, "x-default": url },
  });
  expect(meta.robots).toMatchObject({ index: true, follow: true });
  expect(
    localizedPageUrls("https://www.trainingload.ai", "/pace-band-generator"),
  ).toEqual([{ lang: "en", url }]);
  for (const locale of i18n.languages.filter((lang) => lang !== "en")) {
    await expect(Page(props(locale))).rejects.toThrow(
      "NEXT_HTTP_ERROR_FALLBACK;404",
    );
    await expect(generateMetadata(props(locale))).rejects.toThrow(
      "NEXT_HTTP_ERROR_FALLBACK;404",
    );
  }
});

it("renders the default band, target links, and visible answers in one graph before hydration", async () => {
  const html = renderToStaticMarkup(await Page(props("en")));
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  expect(html).toContain(copy.h1.replace("&", "&amp;"));
  expect(html).toContain("8:10");
  expect(html).toContain("1:46:03");
  expect(html).toContain("3:30:00");
  expect(html.match(/scope="row"/g)).toHaveLength(27);
  const scripts = [
    ...html.matchAll(
      /<script[^>]+type="application\/ld\+json"[^>]*>(.*?)<\/script>/g,
    ),
  ];
  expect(scripts).toHaveLength(1);
  const nodes = JSON.parse(scripts[0][1])["@graph"];
  expect(nodes.map((node: Record<string, string>) => node["@type"])).toEqual([
    "WebPage",
    "WebApplication",
    "BreadcrumbList",
    "FAQPage",
  ]);
  expect(nodes[3].mainEntity).toHaveLength(5);
  for (const [index, { question, answer }] of copy.faqs.entries()) {
    expect(nodes[3].mainEntity[index]).toMatchObject({
      name: question,
      acceptedAnswer: { text: answer },
    });
    expect(html.replace(/<script.*?<\/script>/g, "")).toContain(question);
  }
  for (const path of [
    "pace-charts",
    "pace-charts/marathon",
    "pace-charts/half-marathon",
    "pace-charts/marathon/2-55",
    "pace-charts/marathon/3-00",
    "pace-charts/marathon/3-30",
    "pace-charts/marathon/3-45",
    "pace-charts/marathon/4-00",
    "pace-charts/half-marathon/1-45",
    "pace-charts/half-marathon/2-00",
    "running-pace-calculator",
    "race-time-predictor",
    "marathon-training-plan",
    "blog/running-electrolytes",
    "tools",
  ])
    expect(html).toContain('href="/' + path + '"');
});

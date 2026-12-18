// @vitest-environment jsdom

import "@/i18n/mock-server-translations";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { expect, it } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { GradePaceLink } from "@/components/GradePaceLink";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import { optimizeSeoText } from "@/lib/seo-metadata";
import GradePacePage, { generateMetadata, generateStaticParams } from "./page";

const path = "/grade-adjusted-pace-calculator";
const url = "https://www.trainingload.ai" + path;
const props = (lang: string) => ({ params: Promise.resolve({ lang }) });

it("exposes one English canonical and skips localized links and routes", async () => {
  const meta = await generateMetadata(props("en"));
  const { title, description } = en.gradeAdjustedPaceCalculator.metadata;
  expect(
    optimizeSeoText({
      locale: "en",
      context: "calculator",
      title,
      description,
    }),
  ).toEqual({ title, description });
  expect(meta).toMatchObject({
    title,
    description,
    alternates: { canonical: url },
  });
  expect(meta.alternates?.languages).toEqual({ en: url, "x-default": url });
  expect(generateStaticParams()).toEqual([{ lang: "en" }]);
  expect(llmFreeToolPages.filter((page) => page.path === path)).toHaveLength(1);
  for (const lang of ["ja", "de", "zh"]) {
    await expect(GradePacePage(props(lang))).rejects.toThrow(/404/);
    await expect(generateMetadata(props(lang))).rejects.toThrow(/404/);
    expect(
      renderToStaticMarkup(<GradePaceLink lang={lang} className="" />),
    ).toBe("");
  }
  expect(
    renderToStaticMarkup(<GradePaceLink lang="en" className="" />),
  ).toContain(path);
});

it("renders the answers, independent km/mi examples and matching FAQ graph in static HTML", async () => {
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      {await GradePacePage(props("en"))}
    </NextIntlClientProvider>,
  );
  const page = new DOMParser().parseFromString(html, "text/html");
  expect(page.querySelectorAll("h1")).toHaveLength(1);
  expect(page.querySelector('[role="status"]')?.textContent).toContain(
    "4:31/km",
  );
  const rows = page.querySelectorAll<HTMLTableRowElement>("tbody tr");
  expect(rows).toHaveLength(12);
  expect(Array.from(rows[4].cells, (c) => c.textContent)).toEqual([
    "0%",
    "1.0000×",
    "5:00",
    "8:00",
    "1.0000×",
    "5:00",
    "8:00",
  ]);
  expect(Array.from(rows[7].cells, (c) => c.textContent).slice(0, 4)).toEqual([
    "+6%",
    "1.3300×",
    "3:46",
    "6:01",
  ]);
  expect(page.querySelectorAll("details")).toHaveLength(5);
  const scripts = page.querySelectorAll('script[type="application/ld+json"]');
  expect(scripts).toHaveLength(1);
  const graph = JSON.parse(scripts[0].textContent!)["@graph"];
  expect(graph.map((node: Record<string, string>) => node["@type"])).toEqual([
    "WebPage",
    "WebApplication",
    "BreadcrumbList",
    "FAQPage",
  ]);
  expect(
    graph[3].mainEntity.map((item: { name: string }) => item.name),
  ).toEqual(en.gradeAdjustedPaceCalculator.page.faq.map((f) => f.question));
  for (const href of [
    "/docs/metrics/pace/grade-adjusted-pace",
    "/altitude-pace-calculator",
    "/heat-adjusted-pace-calculator",
  ])
    expect(page.querySelector(`a[href="${href}"]`)).toBeTruthy();
});

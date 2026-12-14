import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { ToolFaqItem, ToolFaqList } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import {
  AGE_GRADING_CHART_IMAGE,
  AGE_GRADING_OG_IMAGE,
  AGE_GRADING_PATH,
  buildQuickAgeReferenceRows,
  buildScoreTierChartRows,
  formatClockDuration,
} from "@/lib/age-grading";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeFaqItems,
  normalizeFeatureList,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import { AgeGradingCalculatorClient, PrintAgeGradingChart } from "./client";
import styles from "./age-grading-calculator.module.css";

type RelatedToolItem = {
  href: string;
  label: string;
};

const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const PAGE_URL = `${SITE_URL}${AGE_GRADING_PATH}`;
const TOOL_ID = "age_grading_calculator";

const scoreTierRows = buildScoreTierChartRows();
const quickAgeRows = buildQuickAgeReferenceRows();

export function generateStaticParams() {
  return [{ lang: "en" }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const t = await getTranslations({
    locale: "en",
    namespace: "ageGradingCalculator.metadata",
  });
  const keywordsRaw = t.raw("keywords");
  const keywords = Array.isArray(keywordsRaw)
    ? keywordsRaw.filter((k): k is string => typeof k === "string")
    : undefined;

  const seo = optimizeSeoText({
    locale: "en",
    context: "calculator",
    title: t("title"),
    description: t("description"),
  });
  const ogTitle = t("openGraph.title");
  const ogDescription = t("openGraph.description");
  const ogImageAlt = t("openGraph.imageAlt");
  const ogImageUrl = `${SITE_URL}${AGE_GRADING_OG_IMAGE}`;

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, AGE_GRADING_PATH),
    alternates: {
      canonical: PAGE_URL,
      languages: absoluteAlternatesForPath(SITE_URL, AGE_GRADING_PATH),
    },
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      type: "website",
      locale: openGraphLocale("en"),
      url: PAGE_URL,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: ogImageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description: ogDescription,
      images: [ogImageUrl],
    },
  };
}

export default async function AgeGradingCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const tJsonLd = await getTranslations({
    locale: "en",
    namespace: "ageGradingCalculator.jsonLd",
  });
  const tPage = await getTranslations({
    locale: "en",
    namespace: "ageGradingCalculator.page",
  });

  const faqItems = normalizeFaqItems(tPage.raw("faq.items"));
  const relatedItems = (tPage.raw("related.items") as RelatedToolItem[]) ?? [];

  const h1 = tPage("h1");
  const appId = schemaId(PAGE_URL, "app");
  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(PAGE_URL, "webpage"),
      url: PAGE_URL,
      name: h1,
      description: tJsonLd("description"),
      lang: "en",
      mainEntityId: appId,
      primaryImageUrl: `${SITE_URL}${AGE_GRADING_CHART_IMAGE}`,
    }),
    webApplicationSchema({
      id: appId,
      url: PAGE_URL,
      name: h1,
      description: tJsonLd("description"),
      applicationCategory: tJsonLd("applicationCategory"),
      featureList: normalizeFeatureList(tJsonLd.raw("featureList")),
    }),
    breadcrumbSchema({
      id: schemaId(PAGE_URL, "breadcrumb"),
      items: [
        { name: tJsonLd("breadcrumb.home"), item: `${SITE_URL}/` },
        { name: tJsonLd("breadcrumb.tools"), item: `${SITE_URL}/tools` },
        { name: tJsonLd("breadcrumb.current"), item: PAGE_URL },
      ],
    }),
    faqPageSchema({
      id: schemaId(PAGE_URL, "faq"),
      mainEntity: normalizeSchemaFaqItems(faqItems),
    }),
  ]);

  return (
    <div className={styles.page} lang="en">
      <JsonLd id="age-grading-structured-data" data={jsonLd} />

      <div className={styles.shell}>
        <header className={styles.header}>
          <nav
            className={styles.breadcrumb}
            aria-label={tPage("breadcrumbAria")}
          >
            <Link href="/">{tJsonLd("breadcrumb.home")}</Link>
            <span aria-hidden="true">/</span>
            <Link href="/tools">{tJsonLd("breadcrumb.tools")}</Link>
            <span aria-hidden="true">/</span>
            <span>{tJsonLd("breadcrumb.current")}</span>
          </nav>

          <h1 className={styles.heroTitle}>{h1}</h1>

          <p className={styles.heroSubtitle}>
            {tPage("subtitleBefore")}
            <strong>{tPage("subtitleHighlight")}</strong>
            {tPage("subtitleAfter")}
          </p>

          <nav
            className={styles.jumpLinks}
            aria-label={tPage("jumpLinksAria")}
          >
            <a href="#calculator">{tPage("jumpLinks.calculator")}</a>
            <a href="#score-chart">{tPage("jumpLinks.scoreChart")}</a>
            <a href="#formula">{tPage("jumpLinks.formula")}</a>
            <a href="#age-reference">{tPage("jumpLinks.ageReference")}</a>
            <a href="#faq">{tPage("jumpLinks.faq")}</a>
            <a href="#related">{tPage("jumpLinks.related")}</a>
          </nav>
        </header>

        <AgeGradingCalculatorClient />

        <section id="score-chart" className={styles.section}>
          <h2 id="score-chart-heading" className={styles.sectionTitle}>
            {tPage("scoreChart.title")}
          </h2>
          <p className={styles.sectionIntro}>{tPage("scoreChart.intro")}</p>

          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="score-chart-heading"
          >
            <table className={styles.table} data-testid="score-tier-table">
              <caption className="sr-only">
                {tPage("scoreChart.caption")}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{tPage("scoreChart.columns.percent")}</th>
                  <th scope="col" className={styles.textCol}>
                    {tPage("scoreChart.columns.level")}
                  </th>
                  <th scope="col" className={styles.textCol}>
                    {tPage("scoreChart.columns.meaning")}
                  </th>
                  <th scope="col">{tPage("scoreChart.columns.male5k")}</th>
                  <th scope="col">{tPage("scoreChart.columns.female5k")}</th>
                  <th scope="col">{tPage("scoreChart.columns.male10k")}</th>
                  <th scope="col">{tPage("scoreChart.columns.female10k")}</th>
                  <th scope="col">{tPage("scoreChart.columns.maleHalf")}</th>
                  <th scope="col">{tPage("scoreChart.columns.femaleHalf")}</th>
                  <th scope="col">
                    {tPage("scoreChart.columns.maleMarathon")}
                  </th>
                  <th scope="col">
                    {tPage("scoreChart.columns.femaleMarathon")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {scoreTierRows.map((row) => (
                  <tr
                    key={row.level}
                    data-tier-row={row.level}
                    data-highlight={
                      row.level === "regional_class" ? "true" : undefined
                    }
                  >
                    <th scope="row">
                      {tPage(`scoreChart.levels.${row.level}.range`)}
                    </th>
                    <td className={styles.levelCell}>
                      {tPage(`scoreChart.levels.${row.level}.label`)}
                    </td>
                    <td className={styles.meaningCell}>
                      {tPage(`scoreChart.levels.${row.level}.meaning`)}
                    </td>
                    <td>{formatClockDuration(row.male5kSec)}</td>
                    <td>{formatClockDuration(row.female5kSec)}</td>
                    <td>{formatClockDuration(row.male10kSec)}</td>
                    <td>{formatClockDuration(row.female10kSec)}</td>
                    <td>{formatClockDuration(row.maleHalfSec)}</td>
                    <td>{formatClockDuration(row.femaleHalfSec)}</td>
                    <td>{formatClockDuration(row.maleMarathonSec)}</td>
                    <td>{formatClockDuration(row.femaleMarathonSec)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.note}>{tPage("scoreChart.note")}</p>
        </section>

        <section id="formula" className={styles.section}>
          <h2 className={styles.sectionTitle}>
            {tPage("formulaSection.title")}
          </h2>
          <p className={styles.sectionIntro}>
            {tPage("formulaSection.intro")}
          </p>

          <div className={styles.formulaGrid}>
            <article className={styles.formulaCard}>
              <h3>{tPage("formulaSection.cards.core.title")}</h3>
              <p>{tPage("formulaSection.cards.core.body")}</p>
              <div className={styles.formulaBlock}>
                <div>{tPage("formulaSection.cards.core.eq1")}</div>
                <div>{tPage("formulaSection.cards.core.eq2")}</div>
                <div>{tPage("formulaSection.cards.core.eq3")}</div>
              </div>
            </article>

            <article className={styles.formulaCard}>
              <h3>{tPage("formulaSection.cards.worked.title")}</h3>
              <p>{tPage("formulaSection.cards.worked.body")}</p>
              <div className={styles.formulaBlock}>
                <div>{tPage("formulaSection.cards.worked.eq1")}</div>
                <div>{tPage("formulaSection.cards.worked.eq2")}</div>
                <div>{tPage("formulaSection.cards.worked.eq3")}</div>
              </div>
            </article>
          </div>

          <p className={styles.note}>
            {tPage("formulaSection.footnoteBefore")}
            <Link href="/running-times/5k" className={styles.inlineLink}>
              {tPage("formulaSection.footnote5kLink")}
            </Link>
            {tPage("formulaSection.footnoteMid")}
            <Link href="/running-times/10k" className={styles.inlineLink}>
              {tPage("formulaSection.footnote10kLink")}
            </Link>
            {tPage("formulaSection.footnoteAfter")}
          </p>
        </section>

        <section id="age-reference" className={styles.section}>
          <div className={styles.sectionHeading}>
            <h2 id="quick-ref-heading" className={styles.sectionTitle}>
              {tPage("quickRefSection.title")}
            </h2>
            <div className={styles.actions}>
              <TrackedLink
                className={styles.textLink}
                href={AGE_GRADING_CHART_IMAGE}
                download
                eventName="tool_exported"
                eventProperties={{
                  tool_id: TOOL_ID,
                  output_format: "png",
                }}
              >
                {tPage("quickRefSection.downloadPng")}
              </TrackedLink>
              <PrintAgeGradingChart />
            </div>
          </div>

          <p className={styles.sectionIntro}>
            {tPage("quickRefSection.intro")}
          </p>

          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="quick-ref-heading"
          >
            <table className={styles.table} data-testid="quick-age-table">
              <caption className="sr-only">
                {tPage("quickRefSection.caption")}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{tPage("quickRefSection.columns.age")}</th>
                  <th scope="col">
                    {tPage("quickRefSection.columns.male5k")}
                  </th>
                  <th scope="col">
                    {tPage("quickRefSection.columns.female5k")}
                  </th>
                  <th scope="col">
                    {tPage("quickRefSection.columns.maleMarathon")}
                  </th>
                  <th scope="col">
                    {tPage("quickRefSection.columns.femaleMarathon")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {quickAgeRows.map((row) => (
                  <tr
                    key={row.age}
                    data-age-row={row.age}
                    data-highlight={row.age === 45 ? "true" : undefined}
                  >
                    <th scope="row">{row.age}</th>
                    <td>
                      {formatClockDuration(row.male5k70Sec)}
                      <span className={styles.cellSub}>
                        {tPage("quickRefSection.factorMeta", {
                          factor: row.male5kFactor.toFixed(4),
                        })}
                      </span>
                    </td>
                    <td>
                      {formatClockDuration(row.female5k70Sec)}
                      <span className={styles.cellSub}>
                        {tPage("quickRefSection.factorMeta", {
                          factor: row.female5kFactor.toFixed(4),
                        })}
                      </span>
                    </td>
                    <td>
                      {formatClockDuration(row.maleMarathon70Sec)}
                      <span className={styles.cellSub}>
                        {tPage("quickRefSection.factorMeta", {
                          factor: row.maleMarathonFactor.toFixed(4),
                        })}
                      </span>
                    </td>
                    <td>
                      {formatClockDuration(row.femaleMarathon70Sec)}
                      <span className={styles.cellSub}>
                        {tPage("quickRefSection.factorMeta", {
                          factor: row.femaleMarathonFactor.toFixed(4),
                        })}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <figure className={styles.chartFigure}>
            <Image
              src={AGE_GRADING_CHART_IMAGE}
              width={1200}
              height={900}
              loading="lazy"
              sizes="(max-width: 820px) 100vw, 780px"
              alt={tPage("quickRefSection.chartAlt")}
              className={styles.chartImage}
            />
            <figcaption className={styles.chartCaption}>
              {tPage("quickRefSection.chartCaption")}
            </figcaption>
          </figure>
        </section>

        <section id="faq" className={styles.section}>
          <h2 className={styles.sectionTitle}>{tPage("faq.title")}</h2>
          <ToolFaqList>
            {faqItems.map((item, index) => (
              <ToolFaqItem
                key={item.question}
                open={index < 2}
                question={item.question}
              >
                <p>{item.answer}</p>
              </ToolFaqItem>
            ))}
          </ToolFaqList>
        </section>

        <section id="related" className={styles.section}>
          <h2 className={styles.sectionTitle}>{tPage("related.title")}</h2>
          <div className={styles.relatedGrid}>
            {relatedItems.map((item) => (
              <TrackedLink
                key={item.href}
                href={item.href}
                className={styles.relatedLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  href: item.href,
                  location: "age_grading_related",
                  label: item.label,
                }}
              >
                <span>{item.label}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </TrackedLink>
            ))}
          </div>
        </section>
      </div>

      <CalculatorPromo
        lang="en"
        namespace="toolExperience.plans.promo"
        variant="fitness"
      />
    </div>
  );
}

import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { TrackedLink } from "@/components/TrackedLink";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeFeatureList,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import {
  REFERENCE_WEIGHTS_KG,
  STATIONARY_BIKE_CALORIE_PATH,
  STATIONARY_BIKE_CHART_IMAGE,
  STATIONARY_BIKE_OG_IMAGE,
  buildStationaryBikeChartRows,
  kgToRoundedLbs,
} from "@/lib/stationary-bike-calories";
import {
  PrintStationaryBikeChart,
  StationaryBikeCalorieCalculatorClient,
} from "./client";
import styles from "./stationary-bike-calorie-calculator.module.css";

type StationaryFaqItem = {
  question: string;
  answer: string;
  linkHref?: string;
  linkLabel?: string;
};

type RelatedToolItem = {
  href: string;
  label: string;
};

type BikeComparisonCard = {
  id: string;
  title: string;
  metRange: string;
  kcal45: string;
  muscles: string;
  summary: string;
};

const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const PAGE_URL = `${SITE_URL}${STATIONARY_BIKE_CALORIE_PATH}`;
const TOOL_ID = "stationary_bike_calorie_calculator";
const chartRows = buildStationaryBikeChartRows();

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
    namespace: "stationaryBikeCalorieCalculator.metadata",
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
  const ogImageUrl = `${SITE_URL}${STATIONARY_BIKE_OG_IMAGE}`;

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, STATIONARY_BIKE_CALORIE_PATH),
    alternates: {
      canonical: PAGE_URL,
      languages: absoluteAlternatesForPath(
        SITE_URL,
        STATIONARY_BIKE_CALORIE_PATH,
      ),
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

export default async function StationaryBikeCalorieCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const tJsonLd = await getTranslations({
    locale: "en",
    namespace: "stationaryBikeCalorieCalculator.jsonLd",
  });
  const tPage = await getTranslations({
    locale: "en",
    namespace: "stationaryBikeCalorieCalculator.page",
  });

  const faqs = (tPage.raw("faq.items") as StationaryFaqItem[]) ?? [];
  const relatedTools = (tPage.raw("related.items") as RelatedToolItem[]) ?? [];
  const bikeComparisonCards =
    (tPage.raw("bikeComparison.cards") as BikeComparisonCard[]) ?? [];

  const h1 = tPage("title");
  const appId = schemaId(PAGE_URL, "app");
  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(PAGE_URL, "webpage"),
      url: PAGE_URL,
      name: h1,
      description: tJsonLd("description"),
      lang: "en",
      mainEntityId: appId,
      primaryImageUrl: `${SITE_URL}${STATIONARY_BIKE_CHART_IMAGE}`,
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
      mainEntity: normalizeSchemaFaqItems(faqs),
    }),
  ]);

  return (
    <div className={styles.page} lang="en">
      <JsonLd id="stationary-bike-calorie-structured-data" data={jsonLd} />

      <div className={styles.shell}>
        <header className={styles.header}>
          <nav
            className={styles.breadcrumb}
            aria-label={tPage("breadcrumbLabel")}
          >
            <Link href="/">{tJsonLd("breadcrumb.home")}</Link>
            <span aria-hidden="true">/</span>
            <Link href="/tools">{tJsonLd("breadcrumb.tools")}</Link>
            <span aria-hidden="true">/</span>
            <span>{tJsonLd("breadcrumb.current")}</span>
          </nav>
          <h1>{h1}</h1>
          <p>
            {tPage("subtitleBefore")}
            <strong>{tPage("subtitleHighlight")}</strong>
            {tPage("subtitleAfter")}
          </p>
          <nav
            className={styles.jumpLinks}
            aria-label={tPage("jumpLinksLabel")}
          >
            <a href="#calculator">{tPage("jumpLinks.calculator")}</a>
            <a href="#calorie-chart">{tPage("jumpLinks.chart")}</a>
            <a href="#formulas">{tPage("jumpLinks.formulas")}</a>
            <a href="#bike-comparison">{tPage("jumpLinks.bikeTypes")}</a>
            <a href="#printable-chart">{tPage("jumpLinks.printable")}</a>
            <a href="#faq">{tPage("jumpLinks.faq")}</a>
          </nav>
        </header>

        <StationaryBikeCalorieCalculatorClient />

        <section id="calorie-chart" className={styles.section}>
          <h2 id="stationary-bike-chart-title">{tPage("chart.title")}</h2>
          <p>
            {tPage("chart.leadBefore")}
            <strong>{tPage("chart.leadHighlight")}</strong>
            {tPage("chart.leadAfter")}
          </p>

          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="stationary-bike-chart-title"
          >
            <table className={styles.table}>
              <caption className="sr-only">{tPage("chart.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{tPage("chart.columns.profile")}</th>
                  <th scope="col">{tPage("chart.columns.met")}</th>
                  <th scope="col">{tPage("chart.columns.duration")}</th>
                  {REFERENCE_WEIGHTS_KG.map((kg) => (
                    <th key={kg} scope="col">
                      {tPage("chart.columns.weight", {
                        kg,
                        lbs: kgToRoundedLbs(kg),
                      })}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {chartRows.map((row) => (
                  <tr
                    key={row.id}
                    data-row-id={row.id}
                    data-highlight={row.highlight ? "true" : undefined}
                  >
                    <th scope="row">
                      {tPage(`chart.rows.${row.tierId}.label`)}
                      <span className={styles.rowMeta}>
                        {tPage(`chart.rows.${row.tierId}.detail`)}
                      </span>
                    </th>
                    <td>{row.met.toFixed(1)}</td>
                    <td>
                      {tPage("chart.durationCell", { min: row.durationMin })}
                    </td>
                    {REFERENCE_WEIGHTS_KG.map((kg) => (
                      <td key={kg}>
                        {tPage("chart.cellKcal", {
                          kcal: row.kcalByWeightKg[kg].toLocaleString("en-US"),
                        })}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className={styles.note}>
            {tPage("chart.noteBefore")}
            <a href="#calculator">{tPage("chart.noteLink")}</a>
            {tPage("chart.noteAfter")}
            <Link href="/cycling-calorie-calculator">
              {tPage("chart.outdoorLink")}
            </Link>
            {tPage("chart.outdoorAfter")}
          </p>
        </section>

        <section id="formulas" className={styles.section}>
          <h2>{tPage("formulas.title")}</h2>
          <p>{tPage("formulas.lead")}</p>

          <div className={styles.formulaGrid}>
            <article className={styles.formulaCard}>
              <h3>{tPage("formulas.metCard.title")}</h3>
              <p>{tPage("formulas.metCard.intro")}</p>
              <div className={styles.formulaBlock}>
                <div>{tPage("formulas.metCard.grossFormula")}</div>
                <div>{tPage("formulas.metCard.netFormula")}</div>
              </div>
              <p>{tPage("formulas.metCard.note")}</p>
            </article>

            <article className={styles.formulaCard}>
              <h3>{tPage("formulas.powerCard.title")}</h3>
              <p>{tPage("formulas.powerCard.intro")}</p>
              <div className={styles.formulaBlock}>
                <div>{tPage("formulas.powerCard.kjFormula")}</div>
                <div>{tPage("formulas.powerCard.activeFormula")}</div>
                <div>{tPage("formulas.powerCard.grossFormula")}</div>
              </div>
              <p>{tPage("formulas.powerCard.explanation")}</p>
              <div className={styles.consoleNotice}>
                <strong className={styles.consoleNoticeTitle}>
                  {tPage("formulas.powerCard.consoleTitle")}
                </strong>
                <p className={styles.consoleNoticeBody}>
                  {tPage("formulas.powerCard.consoleBody")}
                </p>
              </div>
              <p>
                {tPage("formulas.powerCard.ctaBefore")}
                <Link href="/ftp-calculator">
                  {tPage("formulas.powerCard.ctaFtp")}
                </Link>
                {tPage("formulas.powerCard.ctaMid")}
                <Link href="/power-zones-calculator">
                  {tPage("formulas.powerCard.ctaZones")}
                </Link>
                {tPage("formulas.powerCard.ctaAfter")}
              </p>
            </article>
          </div>
        </section>

        <section id="bike-comparison" className={styles.section}>
          <h2>{tPage("bikeComparison.title")}</h2>
          <p>{tPage("bikeComparison.lead")}</p>
          <div className={styles.comparisonGrid}>
            {bikeComparisonCards.map((card) => (
              <article key={card.id} className={styles.comparisonCard}>
                <h3>{card.title}</h3>
                <div className={styles.comparisonStats}>
                  <span className={styles.statChip}>{card.metRange}</span>
                  <span className={styles.statChip}>{card.kcal45}</span>
                </div>
                <p className={styles.muscleNote}>{card.muscles}</p>
                <p>{card.summary}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="printable-chart" className={styles.section}>
          <div className={styles.sectionHeading}>
            <h2>{tPage("printable.title")}</h2>
            <div className={styles.actions}>
              <TrackedLink
                className={styles.textLink}
                href={STATIONARY_BIKE_CHART_IMAGE}
                download
                eventName="tool_exported"
                eventProperties={{
                  tool_id: TOOL_ID,
                  output_format: "png",
                }}
              >
                {tPage("printable.downloadPng")}
              </TrackedLink>
              <PrintStationaryBikeChart />
            </div>
          </div>
          <p>{tPage("printable.lead")}</p>
          <figure className={styles.chartFigure}>
            <Image
              src={STATIONARY_BIKE_CHART_IMAGE}
              width={1200}
              height={900}
              loading="lazy"
              sizes="(max-width: 780px) 100vw, 780px"
              alt={tPage("printable.imageAlt")}
              className={styles.chartImage}
            />
            <figcaption>{tPage("printable.figcaption")}</figcaption>
          </figure>
        </section>

        <section id="faq" className={styles.section}>
          <h2>{tPage("faq.title")}</h2>
          <div className={styles.faqGrid}>
            {faqs.map((item) => (
              <div key={item.question} className={styles.faqItem}>
                <h3>{item.question}</h3>
                <p>{item.answer}</p>
                {item.linkHref && item.linkLabel ? (
                  <Link href={item.linkHref}>{item.linkLabel} →</Link>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        <section id="related" className={styles.section}>
          <h2>{tPage("related.title")}</h2>
          <div className={styles.relatedGrid}>
            {relatedTools.map(({ href, label }) => (
              <TrackedLink
                key={href}
                href={href}
                className={styles.relatedLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  location: "stationary_bike_calorie_related",
                  href,
                  label,
                }}
              >
                <span>{label}</span>
                <span aria-hidden="true">→</span>
              </TrackedLink>
            ))}
          </div>
        </section>
      </div>

      <div className={styles.printSheet} aria-hidden="true">
        <p className={styles.printSheetTitle}>
          {tPage("printable.printSheet.title")}
        </p>
        <p>{tPage("printable.printSheet.subtitle")}</p>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{tPage("chart.columns.profile")}</th>
              <th scope="col">{tPage("chart.columns.met")}</th>
              <th scope="col">{tPage("chart.columns.duration")}</th>
              {REFERENCE_WEIGHTS_KG.map((kg) => (
                <th key={kg} scope="col">
                  {tPage("chart.columns.weightShort", { kg })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {chartRows.map((row) => (
              <tr
                key={row.id}
                data-highlight={row.highlight ? "true" : undefined}
              >
                <th scope="row">{tPage(`chart.rows.${row.tierId}.label`)}</th>
                <td>{row.met.toFixed(1)}</td>
                <td>
                  {tPage("chart.durationCell", { min: row.durationMin })}
                </td>
                {REFERENCE_WEIGHTS_KG.map((kg) => (
                  <td key={kg}>
                    {tPage("chart.cellKcal", {
                      kcal: row.kcalByWeightKg[kg].toLocaleString("en-US"),
                    })}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          {tPage("printable.printSheet.footerLine1")}
          <br />
          {tPage("printable.printSheet.footerLine2")}
          <br />
          {tPage("printable.printSheet.footerLine3")}
        </p>
      </div>

      <CalculatorPromo
        lang="en"
        toolId="power_zones_calculator"
        namespace="powerZonesCalculator.page.promo"
        variant="load"
      />
    </div>
  );
}

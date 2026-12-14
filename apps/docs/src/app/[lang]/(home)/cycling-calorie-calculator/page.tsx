import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { TrackedLink } from "@/components/TrackedLink";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { KG_PER_LB } from "@/lib/calorie-calculator";
import {
  CYCLING_CALORIE_CHART_IMAGE,
  CYCLING_CALORIE_OG_IMAGE,
  CYCLING_CALORIE_PATH,
  MTB_GENERAL_TRAIL_MET,
  REFERENCE_WEIGHTS_LBS,
  ROAD_BIKE_MET_BANDS,
  STATIONARY_BIKE_METS,
  buildCyclingCalorieChartRows,
} from "@/lib/cycling-calories";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  breadcrumbSchema,
  faqPageSchema,
  howToSchema,
  normalizeFeatureList,
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import { CyclingCalorieCalculatorClient, PrintCalorieChart } from "./client";
import styles from "./cycling-calorie-calculator.module.css";

type CyclingFaqItem = {
  question: string;
  answer: string;
  linkHref?: string;
  linkLabel?: string;
};

type RelatedToolItem = {
  href: string;
  label: string;
};

type HowToStepItem = {
  name: string;
  text: string;
};

const siteUrl = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const pageUrl = `${siteUrl}${CYCLING_CALORIE_PATH}`;
const chartRows = buildCyclingCalorieChartRows();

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
    namespace: "cyclingCalorieCalculator.metadata",
  });
  const keywordsRaw = t.raw("keywords");
  const keywords = Array.isArray(keywordsRaw)
    ? keywordsRaw.filter((k): k is string => typeof k === "string")
    : undefined;
  const title = t("title");
  const description = t("description");
  const ogTitle = t("openGraph.title");
  const ogDescription = t("openGraph.description");
  const ogImageAlt = t("openGraph.imageAlt");
  const ogImageUrl = `${siteUrl}${CYCLING_CALORIE_OG_IMAGE}`;

  return {
    title,
    description,
    keywords,
    robots: robotsForPublicPath(lang, CYCLING_CALORIE_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, CYCLING_CALORIE_PATH),
    },
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      type: "website",
      url: pageUrl,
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

export default async function CyclingCalorieCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const tJsonLd = await getTranslations({
    locale: "en",
    namespace: "cyclingCalorieCalculator.jsonLd",
  });
  const tPage = await getTranslations({
    locale: "en",
    namespace: "cyclingCalorieCalculator.page",
  });

  const faqs = (tPage.raw("faq.items") as CyclingFaqItem[]) ?? [];
  const relatedTools = (tPage.raw("related.items") as RelatedToolItem[]) ?? [];
  const howToSteps = (tJsonLd.raw("howTo.steps") as HowToStepItem[]) ?? [];

  const h1 = tPage("title");
  const appId = schemaId(pageUrl, "app");
  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: h1,
      description: tJsonLd("description"),
      lang: "en",
      mainEntityId: appId,
      primaryImageUrl: `${siteUrl}${CYCLING_CALORIE_CHART_IMAGE}`,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: h1,
      description: tJsonLd("description"),
      applicationCategory: tJsonLd("applicationCategory"),
      featureList: normalizeFeatureList(tJsonLd.raw("featureList")),
    }),
    howToSchema({
      id: schemaId(pageUrl, "howto"),
      name: tJsonLd("howTo.name"),
      description: tJsonLd("howTo.description"),
      steps: howToSteps,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: tJsonLd("breadcrumb.home"), item: `${siteUrl}/` },
        { name: tJsonLd("breadcrumb.tools"), item: `${siteUrl}/tools` },
        { name: tJsonLd("breadcrumb.current"), item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(faqs),
    }),
  ]);

  return (
    <div className={styles.page} lang="en">
      <JsonLd id="cycling-calorie-structured-data" data={jsonLd} />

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
            <a href="#printable-chart">{tPage("jumpLinks.printable")}</a>
            <a href="#faq">{tPage("jumpLinks.faq")}</a>
          </nav>
        </header>

        <CyclingCalorieCalculatorClient />

        <section id="calorie-chart" className={styles.section}>
          <h2 id="cycling-calorie-chart-title">{tPage("chart.title")}</h2>
          <p>
            {tPage("chart.leadBefore")}
            <strong>{tPage("chart.leadHighlight")}</strong>
            {tPage("chart.leadAfter")}
          </p>

          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="cycling-calorie-chart-title"
          >
            <table className={styles.table}>
              <caption className="sr-only">{tPage("chart.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{tPage("chart.columns.intensity")}</th>
                  <th scope="col">{tPage("chart.columns.met")}</th>
                  {REFERENCE_WEIGHTS_LBS.map((lbs) => (
                    <th key={lbs} scope="col">
                      {tPage("chart.columns.weight", {
                        lbs,
                        kg: Math.round(lbs * KG_PER_LB),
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
                      {tPage(`chart.rows.${row.id}.label`)}
                      <span className={styles.rowMeta}>
                        {tPage(`chart.rows.${row.id}.detail`)}
                      </span>
                    </th>
                    <td>{row.met.toFixed(1)}</td>
                    {REFERENCE_WEIGHTS_LBS.map((lbs) => (
                      <td key={lbs}>
                        {tPage("chart.cellKcal", {
                          kcal: row.kcalByWeightLbs[lbs].toLocaleString("en-US"),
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
              <ul className={styles.metMiniList}>
                {ROAD_BIKE_MET_BANDS.map((band) => (
                  <li key={band.id}>
                    <span>
                      {tPage(`formulas.metCard.roadBands.${band.id}`)}
                    </span>
                    <strong>
                      {tPage("formulas.metCard.metValue", {
                        met: band.met.toFixed(1),
                      })}
                    </strong>
                  </li>
                ))}
                <li>
                  <span>{tPage("formulas.metCard.mtbRow")}</span>
                  <strong>
                    {tPage("formulas.metCard.metValue", {
                      met: MTB_GENERAL_TRAIL_MET.toFixed(1),
                    })}
                  </strong>
                </li>
                <li>
                  <span>{tPage("formulas.metCard.stationaryRow")}</span>
                  <strong>
                    {tPage("formulas.metCard.stationaryValues", {
                      light: STATIONARY_BIKE_METS.light.toFixed(1),
                      moderate: STATIONARY_BIKE_METS.moderate.toFixed(1),
                      vigorous: STATIONARY_BIKE_METS.vigorous.toFixed(1),
                    })}
                  </strong>
                </li>
              </ul>
            </article>

            <article className={styles.formulaCard}>
              <h3>{tPage("formulas.powerCard.title")}</h3>
              <p>{tPage("formulas.powerCard.intro")}</p>
              <div className={styles.formulaBlock}>
                <div>{tPage("formulas.powerCard.kjFormula")}</div>
                <div>{tPage("formulas.powerCard.kcalFormula")}</div>
              </div>
              <p>
                {tPage("formulas.powerCard.explanationBefore")}
                <strong>{tPage("formulas.powerCard.explanationUnit")}</strong>
                {tPage("formulas.powerCard.explanationMid1")}
                <strong>{tPage("formulas.powerCard.explanationEff")}</strong>
                {tPage("formulas.powerCard.explanationMid2")}
                <code>{tPage("formulas.powerCard.explanationMath")}</code>
                {tPage("formulas.powerCard.explanationMid3")}
                <strong>{tPage("formulas.powerCard.explanationRule")}</strong>
                {tPage("formulas.powerCard.explanationAfter")}
              </p>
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

        <section id="printable-chart" className={styles.section}>
          <div className={styles.sectionHeading}>
            <h2>{tPage("printable.title")}</h2>
            <div className={styles.actions}>
              <TrackedLink
                className={styles.textLink}
                href={CYCLING_CALORIE_CHART_IMAGE}
                download
                eventName="tool_exported"
                eventProperties={{
                  tool_id: "cycling_calorie_calculator",
                  output_format: "png",
                }}
              >
                {tPage("printable.downloadPng")}
              </TrackedLink>
              <PrintCalorieChart />
            </div>
          </div>
          <p>{tPage("printable.lead")}</p>
          <figure className={styles.chartFigure}>
            <Image
              src={CYCLING_CALORIE_CHART_IMAGE}
              width={1200}
              height={900}
              loading="lazy"
              sizes="(max-width: 780px) 100vw, 760px"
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
                  tool_id: "cycling_calorie_calculator",
                  location: "cycling_calorie_related",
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

      <div
        className={styles.printSheet}
        aria-hidden="true"
      >
        <p className={styles.printSheetTitle}>
          {tPage("printable.printSheet.title")}
        </p>
        <p>{tPage("printable.printSheet.subtitle")}</p>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{tPage("chart.columns.intensity")}</th>
              <th scope="col">{tPage("chart.columns.met")}</th>
              {REFERENCE_WEIGHTS_LBS.map((lbs) => (
                <th key={lbs} scope="col">
                  {tPage("chart.columns.weightShort", { lbs })}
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
                <th scope="row">{tPage(`chart.rows.${row.id}.label`)}</th>
                <td>{row.met.toFixed(1)}</td>
                {REFERENCE_WEIGHTS_LBS.map((lbs) => (
                  <td key={lbs}>
                    {tPage("chart.cellKcal", {
                      kcal: row.kcalByWeightLbs[lbs].toLocaleString("en-US"),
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

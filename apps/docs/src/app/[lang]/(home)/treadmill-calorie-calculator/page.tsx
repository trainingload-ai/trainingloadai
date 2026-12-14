import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { Button } from "@/components/ui/button";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeFaqItems,
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import {
  TREADMILL_CALORIE_CHART_IMAGE,
  TREADMILL_CALORIE_CHART_INCLINES,
  TREADMILL_CALORIE_OG_IMAGE,
  TREADMILL_CALORIE_PATH,
  TREADMILL_CALORIE_RELATED_HREFS,
  buildTreadmillCalorieChartRows,
} from "@/lib/treadmill-calorie";
import { PrintChartButton, TreadmillCalorieClient } from "./client";
import styles from "./treadmill-calorie-calculator.module.css";

function getSiteUrl() {
  return (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
}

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

  const tMeta = await getTranslations({
    locale: "en",
    namespace: "treadmillCalorieCalculator.metadata",
  });
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${TREADMILL_CALORIE_PATH}`;
  const ogImageUrl = `${siteUrl}${TREADMILL_CALORIE_OG_IMAGE}`;
  const keywordsRaw = tMeta.raw("keywords");
  const keywords = Array.isArray(keywordsRaw)
    ? keywordsRaw.filter((item): item is string => typeof item === "string")
    : undefined;
  const seo = optimizeSeoText({
    locale: "en",
    context: "calculator",
    title: tMeta("title"),
    description: tMeta("description"),
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, TREADMILL_CALORIE_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, TREADMILL_CALORIE_PATH),
    },
    openGraph: {
      title: tMeta("openGraph.title"),
      description: tMeta("openGraph.description"),
      type: "website",
      url: pageUrl,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: tMeta("openGraph.imageAlt"),
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: tMeta("openGraph.title"),
      description: tMeta("openGraph.description"),
      images: [ogImageUrl],
    },
  };
}

export default async function TreadmillCalorieCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const tMeta = await getTranslations({
    locale: "en",
    namespace: "treadmillCalorieCalculator.metadata",
  });
  const tSchema = await getTranslations({
    locale: "en",
    namespace: "treadmillCalorieCalculator.schema",
  });
  const tPage = await getTranslations({
    locale: "en",
    namespace: "treadmillCalorieCalculator.page",
  });

  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${TREADMILL_CALORIE_PATH}`;
  const appId = schemaId(pageUrl, "app");

  const rawFeatureList = tSchema.raw("featureList");
  const featureList = Array.isArray(rawFeatureList)
    ? rawFeatureList.filter((item): item is string => typeof item === "string")
    : undefined;
  const faqs = normalizeFaqItems(tPage.raw("faq"));
  const displayAccuracyItems = tPage.raw("displayAccuracy.items") as Array<{
    title: string;
    body: string;
  }>;
  const chartRows = buildTreadmillCalorieChartRows();

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: tPage("title"),
      description: tMeta("description"),
      lang: "en",
      mainEntityId: appId,
      primaryImageUrl: `${siteUrl}${TREADMILL_CALORIE_CHART_IMAGE}`,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: tPage("title"),
      applicationCategory: "HealthApplication",
      description: tMeta("description"),
      featureList,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: tPage("breadcrumb.home"), item: `${siteUrl}/` },
        { name: tPage("breadcrumb.tools"), item: `${siteUrl}/tools` },
        { name: tPage("breadcrumb.current"), item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(faqs),
    }),
  ]);

  return (
    <div className={styles.page} lang="en">
      <JsonLd id="treadmill-calorie-structured-data" data={jsonLd} />

      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav
              aria-label={tPage("breadcrumb.ariaLabel")}
              className={styles.breadcrumb}
            >
              <Link href="/">{tPage("breadcrumb.home")}</Link>
              <span aria-hidden="true">/</span>
              <Link href="/tools">{tPage("breadcrumb.tools")}</Link>
              <span aria-hidden="true">/</span>
              <span>{tPage("breadcrumb.current")}</span>
            </nav>
            <h1 className={styles.heroTitle}>{tPage("title")}</h1>
            <p className={styles.heroSubtitle}>{tPage("subtitle")}</p>
          </header>

          <TreadmillCalorieClient />

          <section
            id="calorie-chart"
            className={styles.section}
            aria-labelledby="treadmill-calorie-chart-title"
          >
            <h2
              id="treadmill-calorie-chart-title"
              className={styles.sectionTitle}
            >
              {tPage("chart.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("chart.lead")}</p>

            <div
              className={styles.tableWrap}
              role="region"
              tabIndex={0}
              aria-labelledby="treadmill-calorie-chart-title"
            >
              <table className={styles.table}>
                <caption className="sr-only">{tPage("chart.caption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("chart.colSpeed")}</th>
                    <th scope="col">{tPage("chart.colMode")}</th>
                    {TREADMILL_CALORIE_CHART_INCLINES.map((incline) => (
                      <th key={incline} scope="col">
                        {tPage("chart.colIncline", { incline })}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {chartRows.map((row) => (
                    <tr
                      key={row.id}
                      className={
                        row.isTwelveThreeThirtyRow
                          ? styles.highlightRow
                          : undefined
                      }
                    >
                      <th scope="row">
                        {tPage("chart.speedPair", {
                          mph: row.speedMph.toFixed(1),
                          kph: row.speedKph.toFixed(1),
                        })}
                        <span className={styles.speedCellMeta}>
                          {tPage(`chart.rowLabels.${row.id}`)}
                        </span>
                      </th>
                      <td>
                        {row.gait === "walk"
                          ? tPage("chart.modeWalk")
                          : tPage("chart.modeRun")}
                        {row.isTwelveThreeThirtyRow ? (
                          <span className={styles.rowBadge}>
                            {tPage("chart.badge12330")}
                          </span>
                        ) : null}
                      </td>
                      {row.caloriesByIncline.map((cell) => (
                        <td
                          key={`${row.id}-${cell.inclinePct}`}
                          className={
                            cell.isTwelveThreeThirtyCell
                              ? styles.highlightCell
                              : undefined
                          }
                        >
                          {cell.grossKcal} {tPage("chart.kcalSuffix")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <figure className={styles.chartFigure}>
              <Image
                src={TREADMILL_CALORIE_CHART_IMAGE}
                alt={tPage("chart.pngAlt")}
                width={1200}
                height={900}
                unoptimized
                loading="lazy"
                className={styles.chartImage}
              />
              <div className={styles.chartFigureActions}>
                <figcaption className={styles.sectionLead}>
                  {tPage("chart.pngCaption")}
                </figcaption>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={
                      <TrackedLink
                        href={TREADMILL_CALORIE_CHART_IMAGE}
                        download="treadmill-incline-calorie-chart.png"
                        eventName="tool_exported"
                        eventProperties={{
                          tool_id: "treadmill_calorie_calculator",
                          output_format: "png",
                        }}
                      />
                    }
                  >
                    <Download
                      className="size-4 shrink-0"
                      aria-hidden="true"
                    />
                    {tPage("chart.downloadPng")}
                  </Button>
                  <PrintChartButton label={tPage("chart.printChart")} />
                </div>
              </div>
            </figure>
          </section>

          <section
            id="acsm-formula"
            className={styles.section}
            aria-labelledby="treadmill-formula-title"
          >
            <h2 id="treadmill-formula-title" className={styles.sectionTitle}>
              {tPage("formula.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("formula.lead")}</p>
            <div className={styles.formulaGrid}>
              <article className={styles.guideCard}>
                <h3>{tPage("formula.walkTitle")}</h3>
                <code className={styles.equationCode}>
                  {tPage("formula.walkEquation")}
                </code>
                <p>{tPage("formula.walkBody")}</p>
              </article>
              <article className={styles.guideCard}>
                <h3>{tPage("formula.runTitle")}</h3>
                <code className={styles.equationCode}>
                  {tPage("formula.runEquation")}
                </code>
                <p>{tPage("formula.runBody")}</p>
              </article>
              <article className={styles.guideCard}>
                <h3>{tPage("formula.conversionTitle")}</h3>
                <code className={styles.equationCode}>
                  {tPage("formula.conversionEquation")}
                </code>
                <p>{tPage("formula.conversionBody")}</p>
              </article>
            </div>
          </section>

          <section
            id="gross-vs-net"
            className={styles.section}
            aria-labelledby="treadmill-display-accuracy-title"
          >
            <h2
              id="treadmill-display-accuracy-title"
              className={styles.sectionTitle}
            >
              {tPage("displayAccuracy.title")}
            </h2>
            <p className={styles.sectionLead}>
              {tPage("displayAccuracy.lead")}
            </p>
            <div className={styles.formulaGrid}>
              {displayAccuracyItems.map((item) => (
                <article key={item.title} className={styles.guideCard}>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
          </section>

          <section
            id="faq"
            className={styles.section}
            aria-labelledby="treadmill-calorie-faq-title"
          >
            <h2
              id="treadmill-calorie-faq-title"
              className={styles.sectionTitle}
            >
              {tPage("faqTitle")}
            </h2>
            <div className={styles.faqTwoCol}>
              {faqs.map((item) => (
                <ToolFaqItem
                  key={item.question}
                  question={
                    <h3 className={styles.faqQuestionHeading}>
                      {item.question}
                    </h3>
                  }
                >
                  <p>{item.answer}</p>
                </ToolFaqItem>
              ))}
            </div>
          </section>

          <section
            id="related"
            className={styles.section}
            aria-labelledby="treadmill-calorie-related-title"
          >
            <h2
              id="treadmill-calorie-related-title"
              className={styles.sectionTitle}
            >
              {tPage("related.title")}
            </h2>
            <div className={styles.relatedGrid}>
              {TREADMILL_CALORIE_RELATED_HREFS.map(({ key, href }) => {
                const label = tPage(`related.items.${key}`);
                return (
                  <TrackedLink
                    key={href}
                    href={href}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href,
                      label,
                      location: "treadmill_calorie_related",
                    }}
                    className={styles.relatedCard}
                  >
                    <span>{label}</span>
                    <span aria-hidden="true">→</span>
                  </TrackedLink>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      <CalculatorPromo
        lang="en"
        toolId="running_pace_calculator"
        namespace="treadmillCalorieCalculator.page.promo"
        variant="recording"
      />
    </div>
  );
}

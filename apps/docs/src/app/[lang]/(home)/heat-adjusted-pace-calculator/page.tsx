import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Download } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { GradePaceLink } from "@/components/GradePaceLink";
import { JsonLd } from "@/components/JsonLd";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { Button } from "@/components/ui/button";
import {
  HEAT_ADJUSTED_PACE_CHART_IMAGE,
  HEAT_ADJUSTED_PACE_OG_IMAGE,
  HEAT_ADJUSTED_PACE_PATH,
  HEAT_ADJUSTED_PACE_RELATED_HREFS,
  buildHeatPaceChartRows,
  type HeatPaceChartRow,
} from "@/lib/heat-adjusted-pace";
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
import { HeatAdjustedPaceClient, PrintChartButton } from "./client";
import styles from "./heat-adjusted-pace-calculator.module.css";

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
    namespace: "heatAdjustedPaceCalculator.metadata",
  });
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${HEAT_ADJUSTED_PACE_PATH}`;
  const ogImageUrl = `${siteUrl}${HEAT_ADJUSTED_PACE_OG_IMAGE}`;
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
    robots: robotsForPublicPath(lang, HEAT_ADJUSTED_PACE_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, HEAT_ADJUSTED_PACE_PATH),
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

function formatBandLabel(
  row: HeatPaceChartRow,
  tPage: Awaited<ReturnType<typeof getTranslations>>,
): string {
  if (row.lowIndexF == null) {
    return tPage("chart.leBand", { high: String(row.highIndexF) });
  }
  if (row.isOpenEndedUpper) {
    return tPage("chart.openUpperBand", {
      low: String(row.lowIndexF + 1),
      high: String(row.highIndexF),
    });
  }
  return tPage("chart.rangeBand", {
    low: String(row.lowIndexF + 1),
    high: String(row.highIndexF),
  });
}

function formatSlowdownLabel(
  row: HeatPaceChartRow,
  tPage: Awaited<ReturnType<typeof getTranslations>>,
): string {
  if (row.lowIndexF == null) {
    return tPage("chart.pctSingle", { value: row.maxSlowdownPct.toFixed(1) });
  }
  if (row.isOpenEndedUpper) {
    return tPage("chart.pctRangePlus", {
      low: row.minSlowdownPct.toFixed(1),
      high: row.maxSlowdownPct.toFixed(1),
    });
  }
  return tPage("chart.pctRange", {
    low: row.minSlowdownPct.toFixed(1),
    high: row.maxSlowdownPct.toFixed(1),
  });
}

function formatAdjustedPaceLabel(
  row: HeatPaceChartRow,
  unit: "mi" | "km",
  tPage: Awaited<ReturnType<typeof getTranslations>>,
): string {
  const low = unit === "mi" ? row.adjusted8MinMiLow : row.adjusted5MinKmLow;
  const high = unit === "mi" ? row.adjusted8MinMiHigh : row.adjusted5MinKmHigh;
  if (row.lowIndexF == null || low === high) {
    return tPage(unit === "mi" ? "chart.paceSingleMi" : "chart.paceSingleKm", {
      pace: high,
    });
  }
  if (row.isOpenEndedUpper) {
    return tPage(
      unit === "mi" ? "chart.paceRangePlusMi" : "chart.paceRangePlusKm",
      { low, high },
    );
  }
  return tPage(unit === "mi" ? "chart.paceRangeMi" : "chart.paceRangeKm", {
    low,
    high,
  });
}

export default async function HeatAdjustedPaceCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const tMeta = await getTranslations({
    locale: "en",
    namespace: "heatAdjustedPaceCalculator.metadata",
  });
  const tSchema = await getTranslations({
    locale: "en",
    namespace: "heatAdjustedPaceCalculator.schema",
  });
  const tPage = await getTranslations({
    locale: "en",
    namespace: "heatAdjustedPaceCalculator.page",
  });
  const tIntro = await getTranslations({
    locale: "en",
    namespace: "toolIntro",
  });

  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${HEAT_ADJUSTED_PACE_PATH}`;
  const appId = schemaId(pageUrl, "app");

  const rawFeatureList = tSchema.raw("featureList");
  const featureList = Array.isArray(rawFeatureList)
    ? rawFeatureList.filter((item): item is string => typeof item === "string")
    : undefined;
  const faqs = normalizeFaqItems(tPage.raw("faq"));
  const dewPointCards = tPage.raw("dewPoint.cards") as Array<{
    title: string;
    equation?: string;
    body: string;
  }>;
  const pacingCards = tPage.raw("pacing.cards") as Array<{
    title: string;
    body: string;
    linkHrLabel?: string;
    linkRpeLabel?: string;
  }>;
  const chartRows = buildHeatPaceChartRows();

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: tPage("title"),
      description: tMeta("description"),
      lang: "en",
      mainEntityId: appId,
      primaryImageUrl: `${siteUrl}${HEAT_ADJUSTED_PACE_CHART_IMAGE}`,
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
      <JsonLd id="heat-adjusted-pace-structured-data" data={jsonLd} />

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
            <ToolIntroToggle
              align="center"
              className={styles.heroSubtitle}
              expandLabel={tIntro("expand")}
              collapseLabel={tIntro("collapse")}
            >
              {tPage("subtitle")}
            </ToolIntroToggle>
          </header>

          <HeatAdjustedPaceClient />

          <section
            id="temp-dew-point-chart"
            className={styles.section}
            aria-labelledby="heat-pace-chart-title"
          >
            <h2 id="heat-pace-chart-title" className={styles.sectionTitle}>
              {tPage("chart.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("chart.lead")}</p>

            <div
              className={styles.tableWrap}
              role="region"
              tabIndex={0}
              aria-labelledby="heat-pace-chart-title"
            >
              <table className={styles.table}>
                <caption className="sr-only">{tPage("chart.caption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("chart.colCombined")}</th>
                    <th scope="col">{tPage("chart.colSlowdown")}</th>
                    <th scope="col">{tPage("chart.colPaceMi")}</th>
                    <th scope="col">{tPage("chart.colPaceKm")}</th>
                    <th scope="col">{tPage("chart.colSafety")}</th>
                  </tr>
                </thead>
                <tbody>
                  {chartRows.map((row) => (
                    <tr
                      key={row.id}
                      className={
                        row.isWarningRow
                          ? styles.warningRow
                          : row.isDefaultExampleRow
                            ? styles.highlightRow
                            : undefined
                      }
                    >
                      <th scope="row">
                        {formatBandLabel(row, tPage)}
                        {row.isDefaultExampleRow ? (
                          <span className={styles.rowBadge}>
                            {tPage("chart.defaultBadge")}
                          </span>
                        ) : null}
                        {row.isWarningRow ? (
                          <span
                            className={`${styles.rowBadge} ${styles.rowBadgeCaution}`}
                          >
                            {tPage("chart.extremeBadge")}
                          </span>
                        ) : null}
                      </th>
                      <td className={styles.strongCell}>
                        {formatSlowdownLabel(row, tPage)}
                      </td>
                      <td>{formatAdjustedPaceLabel(row, "mi", tPage)}</td>
                      <td>{formatAdjustedPaceLabel(row, "km", tPage)}</td>
                      <td>{tPage(`chart.safetyNotes.${row.id}`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <figure className={styles.chartFigure}>
              <Image
                src={HEAT_ADJUSTED_PACE_CHART_IMAGE}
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
                        href={HEAT_ADJUSTED_PACE_CHART_IMAGE}
                        download="heat-dew-point-running-pace-chart.png"
                        eventName="tool_exported"
                        eventProperties={{
                          tool_id: "running_pace_calculator",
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
            id="dew-point-vs-humidity"
            className={styles.section}
            aria-labelledby="heat-dew-point-title"
          >
            <h2 id="heat-dew-point-title" className={styles.sectionTitle}>
              {tPage("dewPoint.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("dewPoint.lead")}</p>
            <div className={styles.cardGrid}>
              {dewPointCards.map((card) => (
                <article key={card.title} className={styles.guideCard}>
                  <h3>{card.title}</h3>
                  {card.equation ? (
                    <code className={styles.equationCode}>{card.equation}</code>
                  ) : null}
                  <p>{card.body}</p>
                </article>
              ))}
            </div>
          </section>

          <section
            id="pacing-hot-weather"
            className={styles.section}
            aria-labelledby="heat-pacing-title"
          >
            <h2 id="heat-pacing-title" className={styles.sectionTitle}>
              {tPage("pacing.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("pacing.lead")}</p>
            <div className={styles.cardGrid}>
              {pacingCards.map((card) => (
                <article key={card.title} className={styles.guideCard}>
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                  {card.linkHrLabel || card.linkRpeLabel ? (
                    <div className={styles.guideCardLinks}>
                      {card.linkHrLabel ? (
                        <TrackedLink
                          href="/heart-rate-zones-calculator"
                          eventName="related_tool_clicked"
                          eventProperties={{
                            href: "/heart-rate-zones-calculator",
                            label: card.linkHrLabel,
                            location: "heat_adjusted_pace_guide",
                          }}
                          className={styles.inlineActionLink}
                        >
                          <span>{card.linkHrLabel}</span>
                          <ArrowRight
                            className="size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        </TrackedLink>
                      ) : null}
                      {card.linkRpeLabel ? (
                        <TrackedLink
                          href="/rpe-scale"
                          eventName="related_tool_clicked"
                          eventProperties={{
                            href: "/rpe-scale",
                            label: card.linkRpeLabel,
                            location: "heat_adjusted_pace_guide",
                          }}
                          className={styles.inlineActionLink}
                        >
                          <span>{card.linkRpeLabel}</span>
                          <ArrowRight
                            className="size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        </TrackedLink>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          </section>

          <section
            id="faq"
            className={styles.section}
            aria-labelledby="heat-pace-faq-title"
          >
            <h2 id="heat-pace-faq-title" className={styles.sectionTitle}>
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
            aria-labelledby="heat-pace-related-title"
          >
            <h2 id="heat-pace-related-title" className={styles.sectionTitle}>
              {tPage("related.title")}
            </h2>
            <div className={styles.relatedGrid}>
              <GradePaceLink lang={lang} className={styles.relatedCard} />
              {HEAT_ADJUSTED_PACE_RELATED_HREFS.map(({ key, href }) => {
                const label = tPage(`related.items.${key}`);
                return (
                  <TrackedLink
                    key={href}
                    href={href}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href,
                      label,
                      location: "heat_adjusted_pace_related",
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
        namespace="heatAdjustedPaceCalculator.page.promo"
        variant="recording"
      />
    </div>
  );
}

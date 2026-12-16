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
  ALTITUDE_PACE_CHART_IMAGE,
  ALTITUDE_PACE_OG_IMAGE,
  ALTITUDE_PACE_PATH,
  ALTITUDE_PACE_RELATED_HREFS,
  buildAltitudePaceChartRows,
} from "@/lib/altitude-pace";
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
import { AltitudePaceClient, PrintChartButton } from "./client";
import styles from "./altitude-pace-calculator.module.css";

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
    namespace: "altitudePaceCalculator.metadata",
  });
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${ALTITUDE_PACE_PATH}`;
  const ogImageUrl = `${siteUrl}${ALTITUDE_PACE_OG_IMAGE}`;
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
    robots: robotsForPublicPath(lang, ALTITUDE_PACE_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, ALTITUDE_PACE_PATH),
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

export default async function AltitudePaceCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const tMeta = await getTranslations({
    locale: "en",
    namespace: "altitudePaceCalculator.metadata",
  });
  const tSchema = await getTranslations({
    locale: "en",
    namespace: "altitudePaceCalculator.schema",
  });
  const tPage = await getTranslations({
    locale: "en",
    namespace: "altitudePaceCalculator.page",
  });
  const tIntro = await getTranslations({
    locale: "en",
    namespace: "toolIntro",
  });

  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${ALTITUDE_PACE_PATH}`;
  const appId = schemaId(pageUrl, "app");

  const rawFeatureList = tSchema.raw("featureList");
  const featureList = Array.isArray(rawFeatureList)
    ? rawFeatureList.filter((item): item is string => typeof item === "string")
    : undefined;
  const faqs = normalizeFaqItems(tPage.raw("faq"));
  const scienceCards = tPage.raw("science.cards") as Array<{
    title: string;
    equation?: string;
    body: string;
    linkGapLabel?: string;
    linkHeatLabel?: string;
  }>;
  const acclimationCards = tPage.raw("acclimation.cards") as Array<{
    title: string;
    body: string;
  }>;
  const chartRows = buildAltitudePaceChartRows();

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: tPage("title"),
      description: tMeta("description"),
      lang: "en",
      mainEntityId: appId,
      primaryImageUrl: `${siteUrl}${ALTITUDE_PACE_CHART_IMAGE}`,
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
      <JsonLd id="altitude-pace-structured-data" data={jsonLd} />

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

          <AltitudePaceClient />

          <section
            id="altitude-slowdown-chart"
            className={styles.section}
            aria-labelledby="altitude-pace-chart-title"
          >
            <h2 id="altitude-pace-chart-title" className={styles.sectionTitle}>
              {tPage("chart.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("chart.lead")}</p>

            <div
              className={styles.tableWrap}
              role="region"
              tabIndex={0}
              aria-labelledby="altitude-pace-chart-title"
            >
              <table className={styles.table}>
                <caption className="sr-only">{tPage("chart.caption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("chart.colElevation")}</th>
                    <th scope="col">{tPage("chart.colVo2")}</th>
                    <th scope="col">{tPage("chart.colSlowdownUnacc")}</th>
                    <th scope="col">{tPage("chart.colSlowdownAcc")}</th>
                    <th scope="col">{tPage("chart.colPaceMi")}</th>
                    <th scope="col">{tPage("chart.colPaceKm")}</th>
                    <th scope="col">{tPage("chart.colCities")}</th>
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
                        {tPage("chart.elevationCell", {
                          ft: row.elevationFt.toLocaleString("en-US"),
                          m: row.elevationM.toLocaleString("en-US"),
                        })}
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
                      <td>
                        {tPage("chart.pctValue", {
                          value: row.vo2Pct.toFixed(1),
                        })}
                      </td>
                      <td className={styles.strongCell}>
                        {tPage("chart.slowdownValue", {
                          value: row.slowdownUnacclimatedPct.toFixed(1),
                        })}
                      </td>
                      <td>
                        {tPage("chart.slowdownValue", {
                          value: row.slowdownAcclimatedPct.toFixed(1),
                        })}
                      </td>
                      <td>
                        {tPage("chart.paceMi", {
                          pace: row.adjusted8MinMiUnacclimated,
                        })}
                      </td>
                      <td>
                        {tPage("chart.paceKm", {
                          pace: row.adjusted5MinKmUnacclimated,
                        })}
                      </td>
                      <td>{tPage(`chart.cities.${row.id}`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <figure className={styles.chartFigure}>
              <Image
                src={ALTITUDE_PACE_CHART_IMAGE}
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
                        href={ALTITUDE_PACE_CHART_IMAGE}
                        download="altitude-running-pace-slowdown-chart.png"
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
            id="altitude-science"
            className={styles.section}
            aria-labelledby="altitude-science-title"
          >
            <h2 id="altitude-science-title" className={styles.sectionTitle}>
              {tPage("science.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("science.lead")}</p>
            <div className={styles.cardGrid}>
              {scienceCards.map((card) => (
                <article key={card.title} className={styles.guideCard}>
                  <h3>{card.title}</h3>
                  {card.equation ? (
                    <code className={styles.equationCode}>{card.equation}</code>
                  ) : null}
                  <p>{card.body}</p>
                  {card.linkGapLabel || card.linkHeatLabel ? (
                    <div className={styles.guideCardLinks}>
                      {card.linkGapLabel ? (
                        <TrackedLink
                          href="/docs/metrics/pace/grade-adjusted-pace"
                          eventName="related_tool_clicked"
                          eventProperties={{
                            href: "/docs/metrics/pace/grade-adjusted-pace",
                            label: card.linkGapLabel,
                            location: "altitude_pace_science",
                          }}
                          className={styles.inlineActionLink}
                        >
                          <span>{card.linkGapLabel}</span>
                          <ArrowRight
                            className="size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        </TrackedLink>
                      ) : null}
                      {card.linkHeatLabel ? (
                        <TrackedLink
                          href="/heat-adjusted-pace-calculator"
                          eventName="related_tool_clicked"
                          eventProperties={{
                            href: "/heat-adjusted-pace-calculator",
                            label: card.linkHeatLabel,
                            location: "altitude_pace_science",
                          }}
                          className={styles.inlineActionLink}
                        >
                          <span>{card.linkHeatLabel}</span>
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
            id="acclimation-timeline"
            className={styles.section}
            aria-labelledby="altitude-acclimation-title"
          >
            <h2 id="altitude-acclimation-title" className={styles.sectionTitle}>
              {tPage("acclimation.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("acclimation.lead")}</p>
            <div className={styles.cardGrid}>
              {acclimationCards.map((card) => (
                <article key={card.title} className={styles.guideCard}>
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                </article>
              ))}
            </div>
          </section>

          <section
            id="faq"
            className={styles.section}
            aria-labelledby="altitude-pace-faq-title"
          >
            <h2 id="altitude-pace-faq-title" className={styles.sectionTitle}>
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
            aria-labelledby="altitude-pace-related-title"
          >
            <h2 id="altitude-pace-related-title" className={styles.sectionTitle}>
              {tPage("related.title")}
            </h2>
            <div className={styles.relatedGrid}>
              <GradePaceLink lang={lang} className={styles.relatedCard} />
              {ALTITUDE_PACE_RELATED_HREFS.map(({ key, href }) => {
                const label = tPage(`related.items.${key}`);
                return (
                  <TrackedLink
                    key={href}
                    href={href}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href,
                      label,
                      location: "altitude_pace_related",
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
        namespace="altitudePaceCalculator.page.promo"
        variant="recording"
      />
    </div>
  );
}

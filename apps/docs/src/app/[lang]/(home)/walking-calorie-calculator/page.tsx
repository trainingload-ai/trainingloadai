import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { JsonLd } from "@/components/JsonLd";
import { ScrollableRegion } from "@/components/ScrollableRegion";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  isLocaleAllowedForPath,
  robotsForPublicPath,
  withLocalePath,
} from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeFaqItems,
  normalizeFeatureList,
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import {
  REFERENCE_WEIGHTS_LBS,
  WALKING_CALORIE_CHART_IMAGE,
  WALKING_CALORIE_OG_IMAGE,
  WALKING_CALORIE_PATH,
  buildInclineRuckingComparison,
  buildWalkingCalorieReferenceTable,
  buildWalkingVsRunningComparison,
  lbsToKg,
} from "@/lib/walking-calories";
import { WalkingCalorieClient } from "./client";
import styles from "./walking-calorie-calculator.module.css";

const REFERENCE_ROWS = buildWalkingCalorieReferenceTable();
const INCLINE_RUCKING_ROWS = buildInclineRuckingComparison();
const WALKING_VS_RUNNING_ROWS = buildWalkingVsRunningComparison();

type FactorCard = {
  title: string;
  body: string;
};

type RelatedLinkItem = {
  href: string;
  label: string;
};

function getSiteUrl() {
  return (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
}

function formatTableDuration(
  minutes: number,
  tClient: (key: string, values?: Record<string, string | number>) => string,
): string {
  const rounded = Math.round(minutes);
  if (rounded < 60) return tClient("durationMinutesOnly", { minutes: rounded });
  const hours = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return rem === 0
    ? tClient("durationHoursOnly", { hours })
    : tClient("durationHoursMinutes", { hours, minutes: rem });
}

export function generateStaticParams() {
  return [{ lang: "en" }, { lang: "ja" }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocaleAllowedForPath(lang, WALKING_CALORIE_PATH)) notFound();

  const siteUrl = getSiteUrl();
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, WALKING_CALORIE_PATH);
  const ogImageUrl = `${siteUrl}${WALKING_CALORIE_OG_IMAGE}`;
  const tMeta = await getTranslations({
    locale: lang,
    namespace: "walkingCalorieCalculator.metadata",
  });
  const keywordsRaw = tMeta.raw("keywords");
  const keywords = Array.isArray(keywordsRaw)
    ? keywordsRaw.filter((item): item is string => typeof item === "string")
    : undefined;
  const seo = optimizeSeoText({
    locale: lang,
    context: "calculator",
    title: tMeta("title"),
    description: tMeta("description"),
    optimizeShortDescription: false,
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, WALKING_CALORIE_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, WALKING_CALORIE_PATH),
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      url: pageUrl,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: tMeta("ogAlt"),
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
      images: [ogImageUrl],
    },
  };
}

export default async function WalkingCalorieCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLocaleAllowedForPath(lang, WALKING_CALORIE_PATH)) notFound();
  setRequestLocale(lang);

  const siteUrl = getSiteUrl();
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, WALKING_CALORIE_PATH);
  const appId = schemaId(pageUrl, "app");
  const homeHref = withLocalePath(lang, "/");
  const toolsHref = withLocalePath(lang, "/tools");
  const stepsCalculatorHref = withLocalePath(
    lang,
    "/steps-to-miles-calculator",
  );
  const paceCalculatorHref = withLocalePath(lang, "/running-pace-calculator");

  const tMeta = await getTranslations({
    locale: lang,
    namespace: "walkingCalorieCalculator.metadata",
  });
  const tPage = await getTranslations({
    locale: lang,
    namespace: "walkingCalorieCalculator.page",
  });
  const tClient = await getTranslations({
    locale: lang,
    namespace: "walkingCalorieCalculator.client",
  });

  const faqs = normalizeFaqItems(tPage.raw("faqSection.items"));
  const schemaFaqs = normalizeSchemaFaqItems(faqs);
  const featureList = normalizeFeatureList(tPage.raw("schema.featureList"));
  const factorCardsRaw = tPage.raw("factorsSection.cards");
  const factorCards: FactorCard[] = Array.isArray(factorCardsRaw)
    ? factorCardsRaw.filter(
        (card): card is FactorCard =>
          Boolean(card) &&
          typeof card === "object" &&
          typeof (card as FactorCard).title === "string" &&
          typeof (card as FactorCard).body === "string",
      )
    : [];
  const relatedRaw = tPage.raw("relatedSection.links");
  const relatedLinks: RelatedLinkItem[] = Array.isArray(relatedRaw)
    ? relatedRaw.filter(
        (item): item is RelatedLinkItem =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as RelatedLinkItem).href === "string" &&
          typeof (item as RelatedLinkItem).label === "string",
      )
    : [];

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: tPage("h1"),
      description: tMeta("description"),
      lang,
      mainEntityId: appId,
      primaryImageUrl: `${siteUrl}${WALKING_CALORIE_CHART_IMAGE}`,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: tPage("h1"),
      applicationCategory: "HealthApplication",
      description: tMeta("description"),
      featureList,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        {
          name: tPage("breadcrumb.home"),
          item: absoluteLocalizedUrl(siteUrl, lang, "/"),
        },
        {
          name: tPage("breadcrumb.tools"),
          item: absoluteLocalizedUrl(siteUrl, lang, "/tools"),
        },
        { name: tPage("breadcrumb.current"), item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: schemaFaqs,
    }),
  ]);

  return (
    <div className={styles.page} lang={lang}>
      <JsonLd id="walking-calorie-structured-data" data={jsonLd} />
      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav
              aria-label={tPage("breadcrumb.ariaLabel")}
              className={styles.breadcrumb}
            >
              <Link href={homeHref}>{tPage("breadcrumb.home")}</Link>
              <span aria-hidden="true">/</span>
              <Link href={toolsHref}>{tPage("breadcrumb.tools")}</Link>
              <span aria-hidden="true">/</span>
              <span>{tPage("breadcrumb.current")}</span>
            </nav>
            <h1 className={styles.heroTitle}>{tPage("h1")}</h1>
            <p className={styles.heroSubtitle}>{tPage("subtitle")}</p>
            <nav
              aria-label={tPage("jumpLinks.ariaLabel")}
              className={styles.jumpLinks}
            >
              <a href="#calculator">{tPage("jumpLinks.calculator")}</a>
              <a href="#calorie-chart">{tPage("jumpLinks.chart")}</a>
              <a href="#factors">{tPage("jumpLinks.factors")}</a>
              <a href="#walking-vs-running">{tPage("jumpLinks.comparison")}</a>
              <a href="#faq">{tPage("jumpLinks.faq")}</a>
            </nav>
          </header>

          <WalkingCalorieClient
            stepsCalculatorHref={stepsCalculatorHref}
            unitSystem={lang === "ja" ? "metric" : "imperial"}
          />

          <section
            id="calorie-chart"
            className={styles.section}
            aria-labelledby="calorie-chart-heading"
          >
            <div className={styles.sectionHeading}>
              <h2 id="calorie-chart-heading" className={styles.sectionTitle}>
                {tPage("chartSection.title")}
              </h2>
              <p className={styles.sectionLead}>{tPage("chartSection.lead")}</p>
            </div>

            <ScrollableRegion
              label={tPage("chartSection.tableAriaLabel")}
              className={styles.tableWrap}
            >
              <table className={styles.table}>
                <caption>{tPage("chartSection.tableCaption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("chartSection.colActivity")}</th>
                    <th scope="col">{tPage("chartSection.colDetail")}</th>
                    {REFERENCE_WEIGHTS_LBS.map((weightLbs) => (
                      <th key={weightLbs} scope="col">
                        {tPage("chartSection.colWeight", {
                          weight: weightLbs,
                          kg: Math.round(lbsToKg(weightLbs)),
                        })}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {REFERENCE_ROWS.map((row) => (
                    <tr
                      key={row.id}
                      className={row.highlight ? styles.highlightRow : undefined}
                    >
                      <th scope="row">
                        {tPage(`chartSection.rows.${row.id}`)}
                      </th>
                      <td>
                        {tPage("chartSection.detailFormat", {
                          duration: formatTableDuration(
                            row.durationMinutes,
                            tClient,
                          ),
                          miles: row.distanceMiles.toFixed(1),
                          km: row.distanceKm.toFixed(1),
                        })}
                      </td>
                      {row.cells.map((cell) => (
                        <td key={cell.weightLbs}>
                          <div className={styles.cellStack}>
                            <span className={styles.cellGross}>
                              {tPage("chartSection.cellGross", {
                                gross: cell.grossKcal,
                              })}
                            </span>
                            <span className={styles.cellNet}>
                              {tPage("chartSection.cellNet", {
                                net: cell.netKcal,
                              })}
                            </span>
                          </div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableRegion>

            <div className={styles.chartCard}>
              <div className={styles.chartCardHead}>
                <h3 className={styles.chartCardTitle}>
                  {tPage("chartSection.pngHeading")}
                </h3>
                <div className={styles.resultActions}>
                  <TrackedLink
                    href={WALKING_CALORIE_CHART_IMAGE}
                    download
                    eventName="tool_exported"
                    eventProperties={{
                      tool_id: "running_pace_calculator",
                      output_format: "png",
                      action: "walking_calorie_chart_png",
                    }}
                    className={styles.actionButton}
                  >
                    {tPage("chartSection.downloadPng")} ↓
                  </TrackedLink>
                </div>
              </div>
              <figure className={styles.chartImageFrame}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={WALKING_CALORIE_CHART_IMAGE}
                  alt={tPage("chartSection.pngAlt")}
                  width={1200}
                  height={900}
                  loading="lazy"
                  className={styles.chartImage}
                />
              </figure>
              <p className={styles.chartCaption}>
                {tPage("chartSection.pngCaption")}
              </p>
            </div>
          </section>

          <section
            id="factors"
            className={styles.section}
            aria-labelledby="factors-heading"
          >
            <div className={styles.sectionHeading}>
              <h2 id="factors-heading" className={styles.sectionTitle}>
                {tPage("factorsSection.title")}
              </h2>
              <p className={styles.sectionLead}>
                {tPage("factorsSection.lead")}
              </p>
            </div>

            <div className={styles.factorGrid}>
              {factorCards.map((card) => (
                <article key={card.title} className={styles.factorCard}>
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                </article>
              ))}
            </div>

            <div className={styles.formulaBox}>
              <h3>{tPage("factorsSection.formulaHeading")}</h3>
              <code className={styles.formulaCode}>
                {tPage("factorsSection.formulaCode")}
              </code>
              <p>{tPage("factorsSection.formulaBody")}</p>
            </div>

            <h3 className={styles.subSectionTitle}>
              {tPage("factorsSection.comparisonHeading")}
            </h3>
            <ScrollableRegion
              label={tPage("factorsSection.comparisonTableAriaLabel")}
              className={styles.tableWrap}
            >
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">{tPage("factorsSection.colScenario")}</th>
                    <th scope="col">{tPage("factorsSection.colGross")}</th>
                    <th scope="col">{tPage("factorsSection.colNet")}</th>
                    <th scope="col">{tPage("factorsSection.colVsFlat")}</th>
                  </tr>
                </thead>
                <tbody>
                  {INCLINE_RUCKING_ROWS.map((row) => (
                    <tr
                      key={row.id}
                      className={
                        row.id === "steep_no_pack" || row.id === "steep_ruck_20"
                          ? styles.highlightRow
                          : undefined
                      }
                    >
                      <th scope="row">
                        {tPage(`factorsSection.scenarios.${row.id}`)}
                      </th>
                      <td>
                        {tPage("chartSection.cellGross", {
                          gross: row.grossKcal,
                        })}
                      </td>
                      <td>
                        {tPage("chartSection.cellGross", {
                          gross: row.netKcal,
                        })}
                      </td>
                      <td>
                        {row.percentDeltaVsFlat === 0
                          ? tPage("factorsSection.baselineLabel")
                          : tPage("factorsSection.deltaFormat", {
                              percent: row.percentDeltaVsFlat,
                            })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableRegion>
          </section>

          <section
            id="walking-vs-running"
            className={styles.section}
            aria-labelledby="vs-running-heading"
          >
            <div className={styles.sectionHeading}>
              <h2 id="vs-running-heading" className={styles.sectionTitle}>
                {tPage("vsRunningSection.title")}
              </h2>
              <p className={styles.sectionLead}>
                {tPage("vsRunningSection.lead")}
              </p>
            </div>

            <ScrollableRegion
              label={tPage("vsRunningSection.tableAriaLabel")}
              className={styles.tableWrap}
            >
              <table className={styles.table}>
                <caption>{tPage("vsRunningSection.tableCaption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("vsRunningSection.colWeight")}</th>
                    <th scope="col">{tPage("vsRunningSection.colWalkGross")}</th>
                    <th scope="col">{tPage("vsRunningSection.colWalkNet")}</th>
                    <th scope="col">{tPage("vsRunningSection.colRunGross")}</th>
                    <th scope="col">{tPage("vsRunningSection.colRunNet")}</th>
                    <th scope="col">{tPage("vsRunningSection.colRatio")}</th>
                  </tr>
                </thead>
                <tbody>
                  {WALKING_VS_RUNNING_ROWS.map((row) => (
                    <tr key={row.weightLbs}>
                      <th scope="row">
                        {tPage("chartSection.colWeight", {
                          weight: row.weightLbs,
                          kg: row.weightKg,
                        })}
                      </th>
                      <td>
                        {tPage("chartSection.cellGross", {
                          gross: row.walkGrossPerMile,
                        })}
                      </td>
                      <td>
                        {tPage("chartSection.cellGross", {
                          gross: row.walkNetPerMile,
                        })}
                      </td>
                      <td>
                        {tPage("chartSection.cellGross", {
                          gross: row.runGrossPerMile,
                        })}
                      </td>
                      <td>
                        {tPage("chartSection.cellGross", {
                          gross: row.runNetPerMile,
                        })}
                      </td>
                      <td>
                        {tPage("vsRunningSection.ratioFormat", {
                          ratio: row.grossRatio.toFixed(2),
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableRegion>

            <p className={styles.sectionLead}>
              {tPage("vsRunningSection.summary")}
            </p>
            <TrackedLink
              href={paceCalculatorHref}
              eventName="related_tool_clicked"
              eventProperties={{
                href: paceCalculatorHref,
                location: "walking_vs_running_cta",
              }}
              className={styles.inlineLink}
            >
              {tPage("vsRunningSection.paceLinkLabel")}{" "}
              <span aria-hidden="true">→</span>
            </TrackedLink>
          </section>

          <section
            id="faq"
            className={styles.section}
            aria-labelledby="faq-heading"
          >
            <h2 id="faq-heading" className={styles.sectionTitle}>
              {tPage("faqSection.title")}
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
            aria-labelledby="related-heading"
          >
            <h2 id="related-heading" className={styles.sectionTitle}>
              {tPage("relatedSection.title")}
            </h2>
            <div className={styles.relatedGrid}>
              {relatedLinks.map((item) => (
                <TrackedLink
                  key={item.href}
                  href={item.href}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    href: item.href,
                    label: item.label,
                    location: "walking_calorie_related",
                  }}
                  className={styles.relatedCard}
                >
                  <span>{item.label}</span>
                  <span aria-hidden="true">→</span>
                </TrackedLink>
              ))}
            </div>
            <TrackedLink
              href={toolsHref}
              eventName="related_tool_clicked"
              eventProperties={{
                href: toolsHref,
                location: "walking_calorie_all_tools",
              }}
              className={styles.inlineLink}
            >
              {tPage("relatedSection.allTools")}{" "}
              <span aria-hidden="true">→</span>
            </TrackedLink>
          </section>
        </div>
      </div>

      <CalculatorPromo
        lang={lang}
        toolId="running_pace_calculator"
        namespace="walkingCalorieCalculator.page.promo"
        variant="recording"
      />
    </div>
  );
}

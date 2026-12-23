import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { JsonLd } from "@/components/JsonLd";
import { ScrollableRegion } from "@/components/ScrollableRegion";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  isLocaleAllowedForPath,
  robotsForPublicPath,
  withLocalePath,
} from "@/lib/locale-url";
import {
  REFERENCE_WEIGHTS_LBS,
  RUNNING_CALORIE_CHART_IMAGE,
  RUNNING_CALORIE_OG_IMAGE,
  RUNNING_CALORIE_PATH,
  buildPaceComparisonTable,
  buildRunningCalorieReferenceTable,
  buildRunningFuelingTable,
  formatDurationClock,
  formatPaceMMSS,
  lbsToKg,
} from "@/lib/running-calories";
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
import { RunningCalorieClient } from "./client";
import styles from "./running-calorie-calculator.module.css";

const REFERENCE_ROWS = buildRunningCalorieReferenceTable();
const PACE_COMPARISON_ROWS = buildPaceComparisonTable();
const FUELING_ROWS = buildRunningFuelingTable();

type InfoCard = {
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

function parseInfoCards(raw: unknown): InfoCard[] {
  return Array.isArray(raw)
    ? raw.filter(
        (card): card is InfoCard =>
          Boolean(card) &&
          typeof card === "object" &&
          typeof (card as InfoCard).title === "string" &&
          typeof (card as InfoCard).body === "string",
      )
    : [];
}

function formatGelsValue(gels: number): string {
  return Number.isInteger(gels) ? String(gels) : gels.toFixed(1);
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
  if (!isLocaleAllowedForPath(lang, RUNNING_CALORIE_PATH)) notFound();

  const siteUrl = getSiteUrl();
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, RUNNING_CALORIE_PATH);
  const ogImageUrl = `${siteUrl}${RUNNING_CALORIE_OG_IMAGE}`;
  const tMeta = await getTranslations({
    locale: lang,
    namespace: "runningCalorieCalculator.metadata",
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
    robots: robotsForPublicPath(lang, RUNNING_CALORIE_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, RUNNING_CALORIE_PATH),
    },
    openGraph: {
      title: tMeta("ogTitle"),
      description: tMeta("ogDescription"),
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
      title: tMeta("ogTitle"),
      description: tMeta("ogDescription"),
      images: [ogImageUrl],
    },
  };
}

export default async function RunningCalorieCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLocaleAllowedForPath(lang, RUNNING_CALORIE_PATH)) notFound();
  setRequestLocale(lang);

  const siteUrl = getSiteUrl();
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, RUNNING_CALORIE_PATH);
  const appId = schemaId(pageUrl, "app");
  const homeHref = withLocalePath(lang, "/");
  const toolsHref = withLocalePath(lang, "/tools");
  const paceCalcHref = withLocalePath(lang, "/running-pace-calculator");
  const marathonChartHref = withLocalePath(lang, "/pace-charts/marathon");
  const fuelingGuideHref =
    lang === "ja"
      ? withLocalePath(lang, "/running-times/marathon")
      : "/blog/what-to-eat-before-running";

  const tMeta = await getTranslations({
    locale: lang,
    namespace: "runningCalorieCalculator.metadata",
  });
  const tPage = await getTranslations({
    locale: lang,
    namespace: "runningCalorieCalculator.page",
  });
  const tClient = await getTranslations({
    locale: lang,
    namespace: "runningCalorieCalculator.client",
  });
  const tIntro = await getTranslations({
    locale: lang,
    namespace: "toolIntro",
  });

  const faqs = normalizeFaqItems(tPage.raw("faqSection.items"));
  const schemaFaqs = normalizeSchemaFaqItems(faqs);
  const featureList = normalizeFeatureList(tPage.raw("schema.featureList"));
  const paceCards = parseInfoCards(tPage.raw("paceSection.cards"));
  const fuelingCards = parseInfoCards(tPage.raw("fuelingSection.cards"));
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
      primaryImageUrl: `${siteUrl}${RUNNING_CALORIE_CHART_IMAGE}`,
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
      <JsonLd id="running-calorie-structured-data" data={jsonLd} />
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
            <ToolIntroToggle
              align="center"
              className={styles.heroSubtitle}
              expandLabel={tIntro("expand")}
              collapseLabel={tIntro("collapse")}
            >
              {tPage("subtitle")}
            </ToolIntroToggle>
          </header>

          <RunningCalorieClient lang={lang} />

          {/* H2: Distance Calorie Chart */}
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
                    <th scope="col">{tPage("chartSection.colDistance")}</th>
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
                          duration: formatDurationClock(row.durationMinutes),
                          miles: row.distanceMiles.toFixed(
                            row.distanceMiles === 1 || row.distanceMiles === 10
                              ? 1
                              : 2,
                          ),
                          km: row.distanceKm.toFixed(1),
                        })}
                      </td>
                      {row.cells.map((cell) => (
                        <td key={cell.weightLbs}>
                          <div className={styles.cellStack}>
                            <span className={styles.cellGross}>
                              {tPage("chartSection.cellGross", {
                                gross: cell.grossKcal.toLocaleString("en-US"),
                              })}
                            </span>
                            <span className={styles.cellNet}>
                              {tPage("chartSection.cellNet", {
                                net: cell.netKcal.toLocaleString("en-US"),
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
                    href={RUNNING_CALORIE_CHART_IMAGE}
                    download="running-calorie-burned-chart.png"
                    eventName="tool_exported"
                    eventProperties={{
                      tool_id: "running_pace_calculator",
                      output_format: "png",
                      action: "running_calorie_chart_png",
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
                  src={RUNNING_CALORIE_CHART_IMAGE}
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

          {/* H2: Does Running Faster Burn More Calories per Mile? */}
          <section
            id="pace-vs-burn"
            className={styles.section}
            aria-labelledby="pace-vs-burn-heading"
          >
            <div className={styles.sectionHeading}>
              <h2 id="pace-vs-burn-heading" className={styles.sectionTitle}>
                {tPage("paceSection.title")}
              </h2>
              <p className={styles.sectionLead}>{tPage("paceSection.lead")}</p>
            </div>

            <div className={styles.formulaBox}>
              <h3>{tPage("paceSection.formulaHeading")}</h3>
              <code className={styles.formulaCode}>
                {tPage("paceSection.formulaCode")}
              </code>
              <p>{tPage("paceSection.formulaBody")}</p>
            </div>

            <h3 className={styles.subSectionTitle}>
              {tPage("paceSection.tableHeading")}
            </h3>
            <ScrollableRegion
              label={tPage("paceSection.tableAriaLabel")}
              className={styles.tableWrap}
            >
              <table className={styles.table}>
                <caption>{tPage("paceSection.tableCaption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("paceSection.colPace")}</th>
                    <th scope="col">{tPage("paceSection.colDuration")}</th>
                    <th scope="col">{tPage("paceSection.colRate")}</th>
                    <th scope="col">{tPage("paceSection.colGross")}</th>
                    <th scope="col">{tPage("paceSection.colNet")}</th>
                    <th scope="col">{tPage("paceSection.colPerMile")}</th>
                  </tr>
                </thead>
                <tbody>
                  {PACE_COMPARISON_ROWS.map((row) => (
                    <tr
                      key={row.paceSecPerKm}
                      className={
                        row.paceSecPerKm === 300
                          ? styles.highlightRow
                          : undefined
                      }
                    >
                      <th scope="row">
                        {tPage("paceSection.paceFormat", {
                          km: formatPaceMMSS(row.paceSecPerKm),
                          mi: formatPaceMMSS(row.paceSecPerMile),
                        })}
                      </th>
                      <td>{formatDurationClock(row.durationMinutes)}</td>
                      <td>
                        {tPage("paceSection.rateFormat", {
                          kcal: row.grossKcalPerHour.toLocaleString("en-US"),
                        })}
                      </td>
                      <td>
                        {tPage("chartSection.cellGross", {
                          gross: row.grossKcal.toLocaleString("en-US"),
                        })}
                      </td>
                      <td>
                        {tPage("chartSection.cellGross", {
                          gross: row.netKcal.toLocaleString("en-US"),
                        })}
                      </td>
                      <td>
                        {tPage("paceSection.perMileFormat", {
                          gross: row.grossKcalPerMile,
                          net: row.netKcalPerMile,
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableRegion>

            <div className={styles.factorGrid}>
              {paceCards.map((card) => (
                <article key={card.title} className={styles.factorCard}>
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                </article>
              ))}
            </div>

            <div className={styles.inlineLinkRow}>
              <TrackedLink
                href={paceCalcHref}
                eventName="related_tool_clicked"
                eventProperties={{
                  href: paceCalcHref,
                  location: "running_calorie_pace_section",
                }}
                className={styles.inlineLink}
              >
                {tPage("paceSection.paceCalcLink")}{" "}
                <span aria-hidden="true">→</span>
              </TrackedLink>
              <TrackedLink
                href={marathonChartHref}
                eventName="related_tool_clicked"
                eventProperties={{
                  href: marathonChartHref,
                  location: "running_calorie_pace_section",
                }}
                className={styles.inlineLink}
              >
                {tPage("paceSection.marathonChartLink")}{" "}
                <span aria-hidden="true">→</span>
              </TrackedLink>
            </div>
          </section>

          {/* H2: Fueling Your Run: Converting Calories Burned to Carbs */}
          <section
            id="fueling"
            className={styles.section}
            aria-labelledby="fueling-heading"
          >
            <div className={styles.sectionHeading}>
              <h2 id="fueling-heading" className={styles.sectionTitle}>
                {tPage("fuelingSection.title")}
              </h2>
              <p className={styles.sectionLead}>
                {tPage("fuelingSection.lead")}
              </p>
            </div>

            <ScrollableRegion
              label={tPage("fuelingSection.tableAriaLabel")}
              className={styles.tableWrap}
            >
              <table className={styles.table}>
                <caption>{tPage("fuelingSection.tableCaption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("fuelingSection.colDistance")}</th>
                    <th scope="col">{tPage("fuelingSection.colDuration")}</th>
                    <th scope="col">{tPage("fuelingSection.colGross")}</th>
                    <th scope="col">
                      {tPage("fuelingSection.colCarbsBurned")}
                    </th>
                    <th scope="col">{tPage("fuelingSection.colIntakeRate")}</th>
                    <th scope="col">{tPage("fuelingSection.colGels")}</th>
                  </tr>
                </thead>
                <tbody>
                  {FUELING_ROWS.map((row) => (
                    <tr
                      key={row.presetId}
                      className={
                        row.presetId === "marathon"
                          ? styles.highlightRow
                          : undefined
                      }
                    >
                      <th scope="row">{tClient(`presets.${row.presetId}`)}</th>
                      <td>{formatDurationClock(row.durationMinutes)}</td>
                      <td>
                        {tPage("chartSection.cellGross", {
                          gross: row.grossKcal.toLocaleString("en-US"),
                        })}
                      </td>
                      <td>
                        {tPage("fuelingSection.gramsFormat", {
                          grams: row.carbsBurnedGrams.toLocaleString("en-US"),
                        })}
                      </td>
                      <td>
                        {row.recommendedIntakeGramsPerHour === 0
                          ? tPage("fuelingSection.noFuelNeeded")
                          : tPage("fuelingSection.intakeRateFormat", {
                              rate: row.recommendedIntakeGramsPerHour,
                              total: row.recommendedIntakeTotalGrams,
                            })}
                      </td>
                      <td>
                        {row.recommendedGels === 0
                          ? "—"
                          : tPage("fuelingSection.gelsFormat", {
                              gels: formatGelsValue(row.recommendedGels),
                            })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableRegion>

            <div className={styles.factorGrid}>
              {fuelingCards.map((card) => (
                <article key={card.title} className={styles.factorCard}>
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                </article>
              ))}
            </div>

            <TrackedLink
              href={fuelingGuideHref}
              eventName="related_tool_clicked"
              eventProperties={{
                href: fuelingGuideHref,
                location: "running_calorie_fueling_cta",
              }}
              className={styles.inlineLink}
            >
              {tPage("fuelingSection.preRunGuideCta")}{" "}
              <span aria-hidden="true">→</span>
            </TrackedLink>
          </section>

          {/* H2: Frequently Asked Questions */}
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

          {/* H2: Related Running & Calorie Calculators */}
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
                    location: "running_calorie_related",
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
                location: "running_calorie_all_tools",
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
        namespace="runningCalorieCalculator.page.promo"
        variant="recording"
      />
    </div>
  );
}

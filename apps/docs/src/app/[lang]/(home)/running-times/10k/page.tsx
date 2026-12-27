import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { TopographicPageHero } from "@/components/TopographicPageHero";
import { ToolFaqItem, ToolFaqList } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import { RunningStandards } from "@/components/calculators/RunningStandards";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import styles from "@/components/calculators/RunningStandards.module.css";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  isLocaleAllowedForPath,
  robotsForPublicPath,
  withLocalePath,
} from "@/lib/locale-url";
import {
  getChartImagePathForLocale,
  getDistanceConfig,
  runningStandardsToolId,
} from "@/lib/running-standards";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeFaqItems,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";

const DISTANCE_ID = "10k" as const;
const CONFIG = getDistanceConfig(DISTANCE_ID);
const TOOL_ID = runningStandardsToolId(DISTANCE_ID);
const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");

type QuickAnswerItem = {
  label: string;
  value: string;
  detail: string;
};

type DistanceRow = {
  context: string;
  time: string;
  paceKm: string;
  paceMi: string;
};

type BenchmarkRow = {
  milestone: string;
  paceKm: string;
  paceMi: string;
  vdot: string;
  context: string;
};

type RelatedItem = {
  href: string;
  label: string;
};

export function generateStaticParams() {
  return [{ lang: "en" }, { lang: "ja" }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocaleAllowedForPath(lang, CONFIG.path)) notFound();

  const pageUrl = absoluteLocalizedUrl(SITE_URL, lang, CONFIG.path);
  const tDistance = await getTranslations({
    locale: lang,
    namespace: `runningStandards.distances.${DISTANCE_ID}`,
  });

  const rawTitle = tDistance("metadata.title");
  const rawDescription = tDistance("metadata.description");
  const seo = optimizeSeoText({
    locale: lang,
    context: "calculator",
    title: rawTitle,
    description: rawDescription,
    optimizeShortDescription: lang === "en",
  });
  const keywords = tDistance.raw("metadata.keywords") as string[];
  const ogImageUrl = `${SITE_URL}${CONFIG.ogImagePath}`;

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, CONFIG.path),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(SITE_URL, CONFIG.path),
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      locale: openGraphLocale(lang),
      url: pageUrl,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: tDistance("metadata.ogAlt"),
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

export default async function RunningTimesTenKPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLocaleAllowedForPath(lang, CONFIG.path)) notFound();
  setRequestLocale(lang);

  const pageUrl = absoluteLocalizedUrl(SITE_URL, lang, CONFIG.path);
  const showImperialPace = lang !== "ja";
  const paceCalculatorHref = withLocalePath(lang, "/running-pace-calculator");
  const paceChartHref = isLocaleAllowedForPath(lang, "/pace-charts/10k")
    ? withLocalePath(lang, "/pace-charts/10k")
    : paceCalculatorHref;
  const planHref =
    lang === "ja"
      ? withLocalePath(lang, "/race-time-predictor")
      : "/10k-training-plan";

  const tCommon = await getTranslations({
    locale: lang,
    namespace: "runningStandards.common",
  });
  const tDistance = await getTranslations({
    locale: lang,
    namespace: `runningStandards.distances.${DISTANCE_ID}`,
  });
  const tIntro = await getTranslations({
    locale: lang,
    namespace: "toolIntro",
  });

  const quickAnswerItems = tDistance.raw(
    "hero.quickAnswerItems",
  ) as QuickAnswerItem[];
  const distanceRows = tDistance.raw("distanceSection.rows") as DistanceRow[];
  const benchmarkRows = tDistance.raw(
    "benchmarksSection.rows",
  ) as BenchmarkRow[];
  const faqItems = normalizeFaqItems(tDistance.raw("faq.items"));
  const relatedItems = tDistance.raw("related.items") as RelatedItem[];
  const featureList = tDistance.raw("schema.featureList") as string[];

  const appId = schemaId(pageUrl, "app");
  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: tDistance("hero.h1"),
      description: tDistance("metadata.description"),
      lang,
      mainEntityId: appId,
      primaryImageUrl: `${SITE_URL}${getChartImagePathForLocale(DISTANCE_ID, lang)}`,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: tDistance("schema.appName"),
      description: tDistance("metadata.description"),
      applicationCategory: "SportsApplication",
      featureList,
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(faqItems),
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        {
          name: tCommon("breadcrumbHome"),
          item: absoluteLocalizedUrl(SITE_URL, lang, "/"),
        },
        {
          name: tCommon("breadcrumbTools"),
          item: absoluteLocalizedUrl(SITE_URL, lang, "/tools"),
        },
        { name: tDistance("breadcrumbCurrent"), item: pageUrl },
      ],
    }),
  ]);

  const distanceSection = (
    <section id="how-long-is-a-10k" className={styles.section}>
      <h2 className={styles.sectionTitle}>{tDistance("distanceSection.h2")}</h2>
      <p className={styles.sectionIntro}>
        {tDistance("distanceSection.intro")}
      </p>
      <div
        tabIndex={0}
        role="region"
        aria-labelledby="distance-overview-caption"
        className={styles.tableWrapper}
      >
        <table
          className={`${styles.comparisonTable} ${styles.comparisonTableOverview}`}
        >
          <caption id="distance-overview-caption" className="sr-only">
            {tDistance("distanceSection.h2")}
          </caption>
          <thead>
            <tr>
              <th scope="col">{tDistance("distanceSection.colContext")}</th>
              <th scope="col">{tDistance("distanceSection.colTypicalTime")}</th>
              <th scope="col">{tDistance("distanceSection.colPaceKm")}</th>
              {showImperialPace ? (
                <th scope="col">{tDistance("distanceSection.colPaceMi")}</th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {distanceRows.map((row) => (
              <tr key={row.context}>
                <th scope="row">{row.context}</th>
                <td className={styles.monoCell}>{row.time}</td>
                <td className={styles.monoCell}>{row.paceKm}</td>
                {showImperialPace ? (
                  <td className={styles.monoCell}>{row.paceMi}</td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={styles.inlinePrompt}>
        <span>{tDistance("distanceSection.paceToolPrompt")}</span>
        <TrackedLink
          href={paceCalculatorHref}
          className={styles.inlineLink}
          eventName="related_tool_clicked"
          eventProperties={{
            tool_id: TOOL_ID,
            href: paceCalculatorHref,
            location: "distance_section",
            label: tDistance("distanceSection.paceToolLink"),
          }}
        >
          {tDistance("distanceSection.paceToolLink")}
        </TrackedLink>
      </p>
    </section>
  );

  return (
    <div className={styles.page} lang={lang}>
      <JsonLd id="running-times-10k-structured-data" data={jsonLd} />

      <TopographicPageHero
        badge={tCommon("breadcrumbTools")}
        title={tDistance("hero.h1")}
        subtitle={tDistance("hero.subtitle")}
        expandLabel={tIntro("expand")}
        collapseLabel={tIntro("collapse")}
      />

      <div className={styles.shell}>
        <div className={styles.stack}>
          <div className={styles.quickAnswer}>
              <div className={styles.quickAnswerGrid}>
                {quickAnswerItems.map((item) => (
                  <div
                    key={item.label}
                    className={styles.quickAnswerItem}
                    title={item.detail}
                  >
                    <span className={styles.quickAnswerLabel}>
                      {item.label}
                    </span>
                    <span className={styles.quickAnswerValue}>
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
              <details className={styles.quickAnswerDetails}>
                <summary className={styles.quickAnswerSummary}>
                  {tDistance("hero.quickAnswerTitle")}
                </summary>
                <dl className={styles.quickAnswerDetailList}>
                  {quickAnswerItems.map((item) => (
                    <div key={item.label} className={styles.quickAnswerDetailRow}>
                      <dt>{item.label}</dt>
                      <dd>{item.detail}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </div>

          <RunningStandards
            distanceId={DISTANCE_ID}
            lang={lang}
            betweenCalculatorAndTables={distanceSection}
          />

          <section id="tenk-benchmarks" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {tDistance("benchmarksSection.h2")}
            </h2>
            <p className={styles.sectionIntro}>
              {tDistance("benchmarksSection.intro")}
            </p>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="benchmarks-table-caption"
              className={styles.tableWrapper}
            >
              <table
                className={`${styles.comparisonTable} ${styles.comparisonTableMilestones}`}
              >
                <caption id="benchmarks-table-caption" className="sr-only">
                  {tDistance("benchmarksSection.h2")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      {tDistance("benchmarksSection.colMilestone")}
                    </th>
                    <th scope="col">
                      {tDistance("benchmarksSection.colPaceKm")}
                    </th>
                    {showImperialPace ? (
                      <th scope="col">
                        {tDistance("benchmarksSection.colPaceMi")}
                      </th>
                    ) : null}
                    <th scope="col">
                      {tDistance("benchmarksSection.colVdot")}
                    </th>
                    <th scope="col" className={styles.descriptionCell}>
                      {tDistance("benchmarksSection.colContext")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {benchmarkRows.map((row) => (
                    <tr key={row.milestone}>
                      <th scope="row">{row.milestone}</th>
                      <td className={styles.monoCell}>{row.paceKm}</td>
                      {showImperialPace ? (
                        <td className={styles.monoCell}>{row.paceMi}</td>
                      ) : null}
                      <td className={styles.monoCell}>{row.vdot}</td>
                      <td className={styles.descriptionCell}>{row.context}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={styles.inlinePrompt}>
              <span>{tDistance("benchmarksSection.paceChartPrompt")}</span>
              <TrackedLink
                href={paceChartHref}
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  href: paceChartHref,
                  location: "benchmarks_section",
                  label: tDistance("benchmarksSection.paceChartLink"),
                }}
              >
                {tDistance("benchmarksSection.paceChartLink")}
              </TrackedLink>
            </p>
            <p className={styles.inlinePrompt}>
              <span>{tDistance("benchmarksSection.planPrompt")}</span>
              <TrackedLink
                href={planHref}
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  href: planHref,
                  location: "benchmarks_section",
                  label: tDistance("benchmarksSection.planLink"),
                }}
              >
                {tDistance("benchmarksSection.planLink")}
              </TrackedLink>
            </p>
          </section>

          <section id="faq" className={styles.section}>
            <h2 className={styles.sectionTitle}>{tDistance("faq.h2")}</h2>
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
            <h2 className={styles.sectionTitle}>
              {tDistance("related.title")}
            </h2>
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
                    location: "tool_related_links",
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
      </div>

      <CalculatorPromo
        toolId={TOOL_ID}
        lang={lang}
        namespace="toolExperience.plans.promo"
        variant="fitness"
      />
    </div>
  );
}

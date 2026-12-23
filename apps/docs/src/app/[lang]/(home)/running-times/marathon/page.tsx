import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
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
  BOSTON_QUALIFYING_2026_STANDARDS,
  buildMilestonePaceRows,
  formatDurationClock,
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

const DISTANCE_ID = "marathon" as const;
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

type FirstMarathonCard = {
  badge: string;
  range: string;
  pace: string;
  body: string;
};

type MilestoneCopyRow = {
  label: string;
  level: string;
  linkLabel: string;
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

export default async function RunningTimesMarathonPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLocaleAllowedForPath(lang, CONFIG.path)) notFound();
  setRequestLocale(lang);

  const pageUrl = absoluteLocalizedUrl(SITE_URL, lang, CONFIG.path);
  const homeHref = withLocalePath(lang, "/");
  const toolsHref = withLocalePath(lang, "/tools");
  const marathonPlanHref = withLocalePath(lang, "/marathon-training-plan");
  const marathonPaceChartHref = withLocalePath(lang, "/pace-charts/marathon");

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
  const firstMarathonCards = tDistance.raw(
    "firstMarathonSection.cards",
  ) as FirstMarathonCard[];
  const milestoneRowsCopy = tDistance.raw("milestonesSection.rows") as Record<
    string,
    MilestoneCopyRow
  >;
  const milestoneRows = buildMilestonePaceRows(DISTANCE_ID);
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
      primaryImageUrl: `${SITE_URL}${CONFIG.chartImagePath}`,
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

  return (
    <div className={styles.page} lang={lang}>
      <JsonLd id="running-times-marathon-structured-data" data={jsonLd} />

      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav
              className={styles.breadcrumb}
              aria-label={tCommon("breadcrumbAria")}
            >
              <Link href={homeHref}>{tCommon("breadcrumbHome")}</Link>
              <span aria-hidden="true">/</span>
              <Link href={toolsHref}>{tCommon("breadcrumbTools")}</Link>
              <span aria-hidden="true">/</span>
              <span>{tDistance("breadcrumbCurrent")}</span>
            </nav>

            <h1 className={styles.heroTitle}>{tDistance("hero.h1")}</h1>
            <ToolIntroToggle
              align="center"
              className={styles.heroSubtitle}
              expandLabel={tIntro("expand")}
              collapseLabel={tIntro("collapse")}
            >
              {tDistance("hero.subtitle")}
            </ToolIntroToggle>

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
          </header>

          <RunningStandards distanceId={DISTANCE_ID} lang={lang} />

          <section id="good-first-marathon" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {tDistance("firstMarathonSection.h2")}
            </h2>
            <p className={styles.sectionIntro}>
              {tDistance("firstMarathonSection.intro")}
            </p>
            <div className={styles.durationGrid}>
              {firstMarathonCards.map((card) => (
                <article key={card.badge} className={styles.durationCard}>
                  <span className={styles.tipBadge}>{card.badge}</span>
                  <p className={styles.durationRange}>{card.range}</p>
                  <p className={styles.durationPace}>{card.pace}</p>
                  <p className={styles.tipBody}>{card.body}</p>
                </article>
              ))}
            </div>
            <p className={styles.footnote}>
              {tDistance("firstMarathonSection.dualBenchmarkNote")}
            </p>
            <p className={styles.inlinePrompt}>
              <span>{tDistance("firstMarathonSection.planPrompt")}</span>
              <TrackedLink
                href={marathonPlanHref}
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  href: marathonPlanHref,
                  location: "first_marathon_section",
                  label: tDistance("firstMarathonSection.planLink"),
                }}
              >
                {tDistance("firstMarathonSection.planLink")}
              </TrackedLink>
            </p>
          </section>

          <section id="marathon-milestones" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {tDistance("milestonesSection.h2")}
            </h2>
            <p className={styles.sectionIntro}>
              {tDistance("milestonesSection.intro")}
            </p>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="marathon-milestones-table-caption"
              className={styles.tableWrapper}
            >
              <table
                className={styles.comparisonTable}
                data-testid="marathon-milestones-table"
              >
                <caption
                  id="marathon-milestones-table-caption"
                  className="sr-only"
                >
                  {tDistance("milestonesSection.tableCaption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      {tDistance("milestonesSection.colMilestone")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colPaceKm")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colPaceMi")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colVdot")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colLevel")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colSplits")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {milestoneRows.map((row) => {
                    const copy = milestoneRowsCopy[row.id];
                    const rawSplitsHref = row.splitsHref ?? "/pace-charts/marathon";
                    const splitsHref = isLocaleAllowedForPath(
                      lang,
                      rawSplitsHref,
                    )
                      ? withLocalePath(lang, rawSplitsHref)
                      : marathonPaceChartHref;
                    return (
                      <tr key={row.id} data-milestone-row={row.id}>
                        <th scope="row">{copy.label}</th>
                        <td className={styles.monoCell}>
                          {tCommon("pacePerKm", {
                            pace: formatDurationClock(row.paceSecPerKm),
                          })}
                        </td>
                        <td className={styles.monoCell}>
                          {tCommon("pacePerMi", {
                            pace: formatDurationClock(row.paceSecPerMile),
                          })}
                        </td>
                        <td className={styles.monoCell}>
                          {row.vdot != null
                            ? row.vdot.toFixed(1)
                            : tCommon("vdotUnavailable")}
                        </td>
                        <td>{copy.level}</td>
                        <td className={styles.monoCell}>
                          <TrackedLink
                            href={splitsHref}
                            className={styles.inlineLink}
                            eventName="related_tool_clicked"
                            eventProperties={{
                              tool_id: TOOL_ID,
                              href: splitsHref,
                              location: "milestones_table",
                              label: `${copy.label} ${copy.linkLabel}`,
                            }}
                          >
                            {copy.linkLabel}
                          </TrackedLink>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <p className={styles.inlinePrompt}>
              <span>{tDistance("milestonesSection.paceChartPrompt")}</span>
              <TrackedLink
                href={marathonPaceChartHref}
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  href: marathonPaceChartHref,
                  location: "milestones_section",
                  label: tDistance("milestonesSection.paceChartLink"),
                }}
              >
                {tDistance("milestonesSection.paceChartLink")}
              </TrackedLink>
            </p>

            <h3 className={styles.subHeading}>
              {tDistance("milestonesSection.bqSubHeading")}
            </h3>
            <p className={styles.sectionIntro}>
              {tDistance("milestonesSection.bqIntro")}
            </p>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="bq-2026-table-caption"
              className={styles.tableWrapper}
            >
              <table
                className={styles.comparisonTable}
                data-testid="bq-2026-table"
              >
                <caption id="bq-2026-table-caption" className="sr-only">
                  {tDistance("milestonesSection.bqTableCaption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      {tDistance("milestonesSection.bqColAgeGroup")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.bqColMen")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.bqColMenPace")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.bqColWomen")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.bqColWomenPace")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {BOSTON_QUALIFYING_2026_STANDARDS.map((bracket) => {
                    const ageGroupLabel =
                      bracket.maxAge === null
                        ? tCommon("tableAgePlus", { age: bracket.minAge })
                        : `${bracket.minAge}–${bracket.maxAge}`;
                    const menSec = bracket.standardsSeconds.male;
                    const womenSec = bracket.standardsSeconds.female;
                    return (
                      <tr key={bracket.id} data-bq-bracket={bracket.id}>
                        <th scope="row">{ageGroupLabel}</th>
                        <td className={styles.monoCell}>
                          {formatDurationClock(menSec)}
                        </td>
                        <td className={styles.monoCell}>
                          {tCommon("pacePerKm", {
                            pace: formatDurationClock(menSec / CONFIG.distanceKm),
                          })}{" "}
                          ·{" "}
                          {tCommon("pacePerMi", {
                            pace: formatDurationClock(
                              menSec / CONFIG.distanceMiles,
                            ),
                          })}
                        </td>
                        <td className={styles.monoCell}>
                          {formatDurationClock(womenSec)}
                        </td>
                        <td className={styles.monoCell}>
                          {tCommon("pacePerKm", {
                            pace: formatDurationClock(
                              womenSec / CONFIG.distanceKm,
                            ),
                          })}{" "}
                          ·{" "}
                          {tCommon("pacePerMi", {
                            pace: formatDurationClock(
                              womenSec / CONFIG.distanceMiles,
                            ),
                          })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className={styles.footnote}>
              {tDistance("milestonesSection.bqFootnote")}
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
        lang={lang}
        namespace="toolExperience.plans.promo"
        variant="fitness"
      />
    </div>
  );
}

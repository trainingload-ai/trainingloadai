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
  buildMilestonePaceRows,
  formatDurationClock,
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

const DISTANCE_ID = "5k" as const;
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

type DurationCard = {
  badge: string;
  range: string;
  pace: string;
  body: string;
};

type MilestoneCopyRow = {
  label: string;
  level: string;
};

type NextStepCard = {
  badge: string;
  title: string;
  body: string;
  href: string;
  cta: string;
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

export default async function RunningTimesFiveKPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLocaleAllowedForPath(lang, CONFIG.path)) notFound();
  setRequestLocale(lang);

  const pageUrl = absoluteLocalizedUrl(SITE_URL, lang, CONFIG.path);
  const showImperialPace = lang !== "ja";
  const paceChartHref = isLocaleAllowedForPath(lang, "/pace-charts/5k")
    ? withLocalePath(lang, "/pace-charts/5k")
    : withLocalePath(lang, "/running-pace-calculator");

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
  const durationCards = tDistance.raw(
    "durationSection.cards",
  ) as DurationCard[];
  const milestoneRowsCopy = tDistance.raw("milestonesSection.rows") as Record<
    string,
    MilestoneCopyRow
  >;
  const milestoneRows = buildMilestonePaceRows(DISTANCE_ID);
  const nextStepCards = tDistance.raw(
    "nextStepSection.cards",
  ) as NextStepCard[];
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

  const walkJogRaceSection = (
    <section id="walk-jog-race" className={styles.section}>
      <h2 className={styles.sectionTitle}>{tDistance("durationSection.h2")}</h2>
      <p className={styles.sectionIntro}>
        {tDistance("durationSection.intro")}
      </p>
      <div className={styles.durationGrid}>
        {durationCards.map((card) => (
          <article key={card.badge} className={styles.durationCard}>
            <span className={styles.tipBadge}>{card.badge}</span>
            <p className={styles.durationRange}>{card.range}</p>
            <p className={styles.durationPace}>{card.pace}</p>
            <p className={styles.tipBody}>{card.body}</p>
          </article>
        ))}
      </div>
      <p className={styles.footnote}>
        {tDistance("durationSection.dualBenchmarkNote")}
      </p>
    </section>
  );

  return (
    <div className={styles.page} lang={lang}>
      <JsonLd id="running-times-5k-structured-data" data={jsonLd} />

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
            betweenCalculatorAndTables={walkJogRaceSection}
          />

          <section id="good-fast-5k" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {tDistance("milestonesSection.h2")}
            </h2>
            <p className={styles.sectionIntro}>
              {tDistance("milestonesSection.intro")}
            </p>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="milestones-table-caption"
              className={styles.tableWrapper}
            >
              <table
                className={`${styles.comparisonTable} ${styles.comparisonTableMilestones}`}
                data-testid="fivek-milestones-table"
              >
                <caption id="milestones-table-caption" className="sr-only">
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
                    {showImperialPace ? (
                      <th scope="col">
                        {tDistance("milestonesSection.colPaceMi")}
                      </th>
                    ) : null}
                    <th scope="col">
                      {tDistance("milestonesSection.colVdot")}
                    </th>
                    <th scope="col" className={styles.descriptionCell}>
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
                    const splitsHref = isLocaleAllowedForPath(
                      lang,
                      "/pace-charts/5k",
                    )
                      ? `/pace-charts/5k?target=${row.timeSeconds}`
                      : withLocalePath(lang, "/running-pace-calculator");
                    return (
                      <tr key={row.id} data-milestone-row={row.id}>
                        <th scope="row">{copy.label}</th>
                        <td className={styles.monoCell}>
                          {tCommon("pacePerKm", {
                            pace: formatDurationClock(row.paceSecPerKm),
                          })}
                        </td>
                        {showImperialPace ? (
                          <td className={styles.monoCell}>
                            {tCommon("pacePerMi", {
                              pace: formatDurationClock(row.paceSecPerMile),
                            })}
                          </td>
                        ) : null}
                        <td className={styles.monoCell}>
                          {row.vdot != null
                            ? row.vdot.toFixed(1)
                            : tCommon("vdotUnavailable")}
                        </td>
                        <td className={styles.descriptionCell}>{copy.level}</td>
                        <td className={styles.monoCell}>
                          <TrackedLink
                            href={splitsHref}
                            className={styles.inlineLink}
                            eventName="related_tool_clicked"
                            eventProperties={{
                              tool_id: TOOL_ID,
                              href: splitsHref,
                              location: "milestones_table",
                              label: `${copy.label} ${tDistance("milestonesSection.splitsLinkLabel")}`,
                            }}
                          >
                            {tDistance("milestonesSection.splitsLinkLabel")}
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
                href={paceChartHref}
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  href: paceChartHref,
                  location: "milestones_section",
                  label: tDistance("milestonesSection.paceChartLink"),
                }}
              >
                {tDistance("milestonesSection.paceChartLink")}
              </TrackedLink>
            </p>
          </section>

          <section id="next-step" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {tDistance("nextStepSection.h2")}
            </h2>
            <p className={styles.sectionIntro}>
              {tDistance("nextStepSection.intro")}
            </p>
            <div className={styles.tipsGrid}>
              {nextStepCards.map((card) => (
                <article key={card.href} className={styles.tipCard}>
                  <span className={styles.tipBadge}>{card.badge}</span>
                  <h3 className={styles.tipTitle}>{card.title}</h3>
                  <p className={styles.tipBody}>{card.body}</p>
                  <TrackedLink
                    href={card.href}
                    className={styles.inlineLink}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: TOOL_ID,
                      href: card.href,
                      location: "next_step_section",
                      label: card.cta,
                    }}
                  >
                    {card.cta}
                  </TrackedLink>
                </article>
              ))}
            </div>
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

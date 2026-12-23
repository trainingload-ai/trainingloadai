import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { ToolFaqItem, ToolFaqList } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import { RunningStandards } from "@/components/calculators/RunningStandards";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import styles from "@/components/calculators/RunningStandards.module.css";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  buildMilestonePaceRows,
  formatDurationClock,
  getDistanceConfig,
  predictRiegelSeconds,
  runningStandardsToolId,
} from "@/lib/running-standards";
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

export const DYNAMIC_RUNNING_TIMES_DISTANCES = [
  "2-mile",
  "5-mile",
  "10-mile",
  "1-5-mile",
  "1k",
] as const;

export type DynamicRunningTimesDistance =
  (typeof DYNAMIC_RUNNING_TIMES_DISTANCES)[number];

export function isDynamicRunningTimesDistance(
  value: string,
): value is DynamicRunningTimesDistance {
  return (DYNAMIC_RUNNING_TIMES_DISTANCES as readonly string[]).includes(value);
}

const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");

const PROJECTION_TARGET_METERS: Record<DynamicRunningTimesDistance, number> = {
  "1k": 5000,
  "1-5-mile": 5000,
  "2-mile": 5000,
  "5-mile": 10000,
  "10-mile": 21097.5,
};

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

type RelatedItem = {
  href: string;
  label: string;
};

export function generateStaticParams() {
  return DYNAMIC_RUNNING_TIMES_DISTANCES.map((distance) => ({
    lang: "en",
    distance,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; distance: string }>;
}): Promise<Metadata> {
  const { lang, distance } = await params;
  if (lang !== "en" || !isDynamicRunningTimesDistance(distance)) notFound();

  const config = getDistanceConfig(distance);
  const pageUrl = `${SITE_URL}${config.path}`;
  const tDistance = await getTranslations({
    locale: lang,
    namespace: `runningStandards.distances.${distance}`,
  });

  const title = tDistance("metadata.title");
  const description = tDistance("metadata.description");
  const keywords = tDistance.raw("metadata.keywords") as string[];
  const ogImageUrl = `${SITE_URL}${config.ogImagePath}`;

  return {
    title,
    description,
    keywords,
    robots: robotsForPublicPath(lang, config.path),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(SITE_URL, config.path),
    },
    openGraph: {
      title,
      description,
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
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function DynamicRunningTimesPage({
  params,
}: {
  params: Promise<{ lang: string; distance: string }>;
}) {
  const { lang, distance } = await params;
  if (lang !== "en" || !isDynamicRunningTimesDistance(distance)) notFound();

  const config = getDistanceConfig(distance);
  const toolId = runningStandardsToolId(distance);
  const pageUrl = `${SITE_URL}${config.path}`;
  const projectionTargetMeters = PROJECTION_TARGET_METERS[distance];

  const [tCommon, tDistance, tIntro] = await Promise.all([
    getTranslations({ locale: lang, namespace: "runningStandards.common" }),
    getTranslations({
      locale: lang,
      namespace: `runningStandards.distances.${distance}`,
    }),
    getTranslations({ locale: lang, namespace: "toolIntro" }),
  ]);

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
  const milestoneRows = buildMilestonePaceRows(distance);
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
      primaryImageUrl: `${SITE_URL}${config.chartImagePath}`,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: tDistance("schema.appName"),
      description: tDistance("metadata.description"),
      applicationCategory: "SportsApplication",
      featureList,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: tCommon("breadcrumbHome"), item: `${SITE_URL}/` },
        { name: tCommon("breadcrumbTools"), item: `${SITE_URL}/tools` },
        { name: tDistance("breadcrumbCurrent"), item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(faqItems),
    }),
  ]);

  const durationSection = (
    <section id={`how-long-${distance}`} className={styles.section}>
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
        {tDistance("durationSection.comparisonNote")}
      </p>
      <p className={styles.inlinePrompt}>
        <span>{tDistance("durationSection.ctaPrompt")}</span>
        <TrackedLink
          href={tDistance("durationSection.ctaHref")}
          className={styles.inlineLink}
          eventName="related_tool_clicked"
          eventProperties={{
            tool_id: toolId,
            href: tDistance("durationSection.ctaHref"),
            location: "duration_section",
            label: tDistance("durationSection.ctaLink"),
          }}
        >
          {tDistance("durationSection.ctaLink")}
        </TrackedLink>
      </p>
    </section>
  );

  return (
    <div className={styles.page} data-distance={distance}>
      <JsonLd id={`running-times-${distance}-structured-data`} data={jsonLd} />

      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav
              className={styles.breadcrumb}
              aria-label={tCommon("breadcrumbAria")}
            >
              <Link href="/">{tCommon("breadcrumbHome")}</Link>
              <span aria-hidden="true">/</span>
              <Link href="/tools">{tCommon("breadcrumbTools")}</Link>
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

          <RunningStandards
            distanceId={distance}
            betweenCalculatorAndTables={durationSection}
          />

          <section id={`${distance}-benchmarks`} className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {tDistance("milestonesSection.h2")}
            </h2>
            <p className={styles.sectionIntro}>
              {tDistance("milestonesSection.intro")}
            </p>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={`${distance}-milestones-caption`}
              className={styles.tableWrapper}
            >
              <table
                className={styles.comparisonTable}
                data-testid={`${distance}-milestones-table`}
              >
                <caption id={`${distance}-milestones-caption`} className="sr-only">
                  {tDistance("milestonesSection.tableCaption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      {tDistance("milestonesSection.colMilestone")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colPacePrimary")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colPaceSecondary")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colEquivalent")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colVdot")}
                    </th>
                    <th scope="col" className="min-w-56">
                      {tDistance("milestonesSection.colLevel")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {milestoneRows.map((row) => {
                    const copy = milestoneRowsCopy[row.id];
                    const equivalentSec = predictRiegelSeconds(
                      config.distanceMeters,
                      row.timeSeconds,
                      projectionTargetMeters,
                    );
                    const primaryPace =
                      config.defaultPaceUnit === "km"
                        ? tCommon("pacePerKm", {
                            pace: formatDurationClock(row.paceSecPerKm),
                          })
                        : tCommon("pacePerMi", {
                            pace: formatDurationClock(row.paceSecPerMile),
                          });
                    const secondaryPace =
                      config.defaultPaceUnit === "km"
                        ? tCommon("pacePerMi", {
                            pace: formatDurationClock(row.paceSecPerMile),
                          })
                        : tCommon("pacePerKm", {
                            pace: formatDurationClock(row.paceSecPerKm),
                          });

                    return (
                      <tr key={row.id} data-milestone-row={row.id}>
                        <th scope="row">{copy.label}</th>
                        <td className={styles.monoCell}>{primaryPace}</td>
                        <td className={styles.monoCell}>{secondaryPace}</td>
                        <td className={styles.monoCell}>
                          {equivalentSec != null
                            ? formatDurationClock(Math.round(equivalentSec))
                            : tCommon("vdotUnavailable")}
                        </td>
                        <td className={styles.monoCell}>
                          {row.vdot != null
                            ? row.vdot.toFixed(1)
                            : tCommon("vdotUnavailable")}
                        </td>
                        <td>{copy.level}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className={styles.footnote}>
              {tDistance("milestonesSection.note")}
            </p>
            <p className={styles.inlinePrompt}>
              <span>{tDistance("milestonesSection.pacePrompt")}</span>
              <TrackedLink
                href="/running-pace-calculator"
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: toolId,
                  href: "/running-pace-calculator",
                  location: "milestones_section",
                  label: tDistance("milestonesSection.paceLink"),
                }}
              >
                {tDistance("milestonesSection.paceLink")}
              </TrackedLink>
              <span aria-hidden="true">·</span>
              <TrackedLink
                href="/race-time-predictor"
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: toolId,
                  href: "/race-time-predictor",
                  location: "milestones_section",
                  label: tDistance("milestonesSection.predictorLink"),
                }}
              >
                {tDistance("milestonesSection.predictorLink")}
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
                    tool_id: toolId,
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

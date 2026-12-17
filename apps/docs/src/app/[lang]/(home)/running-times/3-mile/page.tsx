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

const DISTANCE_ID = "3-mile" as const;
const CONFIG = getDistanceConfig(DISTANCE_ID);
const TOOL_ID = runningStandardsToolId(DISTANCE_ID);
const FIVE_K_METERS = getDistanceConfig("5k").distanceMeters;
const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const PAGE_URL = `${SITE_URL}${CONFIG.path}`;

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
  return [{ lang: "en" }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (lang !== "en") notFound();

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
  });
  const keywords = tDistance.raw("metadata.keywords") as string[];
  const ogImageUrl = `${SITE_URL}${CONFIG.ogImagePath}`;

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, CONFIG.path),
    alternates: {
      canonical: PAGE_URL,
      languages: absoluteAlternatesForPath(SITE_URL, CONFIG.path),
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      locale: openGraphLocale(lang),
      url: PAGE_URL,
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

export default async function RunningTimesThreeMilePage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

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
  const faqItems = normalizeFaqItems(tDistance.raw("faq.items"));
  const relatedItems = tDistance.raw("related.items") as RelatedItem[];
  const featureList = tDistance.raw("schema.featureList") as string[];

  const appId = schemaId(PAGE_URL, "app");
  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(PAGE_URL, "webpage"),
      url: PAGE_URL,
      name: tDistance("hero.h1"),
      description: tDistance("metadata.description"),
      lang,
      mainEntityId: appId,
      primaryImageUrl: `${SITE_URL}${CONFIG.chartImagePath}`,
    }),
    webApplicationSchema({
      id: appId,
      url: PAGE_URL,
      name: tDistance("schema.appName"),
      description: tDistance("metadata.description"),
      applicationCategory: "SportsApplication",
      featureList,
    }),
    breadcrumbSchema({
      id: schemaId(PAGE_URL, "breadcrumb"),
      items: [
        { name: tCommon("breadcrumbHome"), item: `${SITE_URL}/` },
        { name: tCommon("breadcrumbTools"), item: `${SITE_URL}/tools` },
        { name: tDistance("breadcrumbCurrent"), item: PAGE_URL },
      ],
    }),
    faqPageSchema({
      id: schemaId(PAGE_URL, "faq"),
      mainEntity: normalizeSchemaFaqItems(faqItems),
    }),
  ]);

  const durationSection = (
    <section id="how-long-3-miles" className={styles.section}>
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
        {tDistance("durationSection.fiveKComparisonNote")}
      </p>
      <p className={styles.inlinePrompt}>
        <span>{tDistance("durationSection.fiveKPrompt")}</span>
        <TrackedLink
          href="/running-times/5k"
          className={styles.inlineLink}
          eventName="related_tool_clicked"
          eventProperties={{
            tool_id: TOOL_ID,
            href: "/running-times/5k",
            location: "duration_section",
            label: tDistance("durationSection.fiveKLink"),
          }}
        >
          {tDistance("durationSection.fiveKLink")}
        </TrackedLink>
      </p>
    </section>
  );

  return (
    <div className={styles.page} data-distance={DISTANCE_ID}>
      <JsonLd id="running-times-3-mile-structured-data" data={jsonLd} />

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
            distanceId={DISTANCE_ID}
            betweenCalculatorAndTables={durationSection}
          />

          <section id="three-mile-benchmarks" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {tDistance("milestonesSection.h2")}
            </h2>
            <p className={styles.sectionIntro}>
              {tDistance("milestonesSection.intro")}
            </p>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="three-mile-milestones-caption"
              className={styles.tableWrapper}
            >
              <table
                className={styles.comparisonTable}
                data-testid="three-mile-milestones-table"
              >
                <caption id="three-mile-milestones-caption" className="sr-only">
                  {tDistance("milestonesSection.tableCaption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      {tDistance("milestonesSection.colMilestone")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colPaceMi")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colPaceKm")}
                    </th>
                    <th scope="col">
                      {tDistance("milestonesSection.colEquivalent5k")}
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
                    const equivalent5kSec = predictRiegelSeconds(
                      CONFIG.distanceMeters,
                      row.timeSeconds,
                      FIVE_K_METERS,
                    );
                    return (
                      <tr key={row.id} data-milestone-row={row.id}>
                        <th scope="row">{copy.label}</th>
                        <td className={styles.monoCell}>
                          {tCommon("pacePerMi", {
                            pace: formatDurationClock(row.paceSecPerMile),
                          })}
                        </td>
                        <td className={styles.monoCell}>
                          {tCommon("pacePerKm", {
                            pace: formatDurationClock(row.paceSecPerKm),
                          })}
                        </td>
                        <td className={styles.monoCell}>
                          {equivalent5kSec != null
                            ? formatDurationClock(Math.round(equivalent5kSec))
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
              {tDistance("milestonesSection.scoringNote")}{" "}
              <a
                href="https://www.fitness.marines.mil/Portals/211/Docs/PFT_CFT/PFT_CFT%20Standards/Table%202-4-%20PFT%203%20Mile%20Run%20Scoring%20Tables.pdf"
                className={styles.inlineLink}
              >
                {tDistance("milestonesSection.scoringLink")}
              </a>
              {" · "}
              <a
                href="https://www.marines.mil/News/Press-Releases/Press-Release-Display/Article/4363803/marine-corps-announces-updated-physical-fitness-standards/"
                className={styles.inlineLink}
              >
                {tDistance("milestonesSection.policyLink")}
              </a>
            </p>
            <p className={styles.inlinePrompt}>
              <span>{tDistance("milestonesSection.paceChartPrompt")}</span>
              <TrackedLink
                href="/pace-charts/5k"
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  href: "/pace-charts/5k",
                  location: "milestones_section",
                  label: tDistance("milestonesSection.paceChartLink"),
                }}
              >
                {tDistance("milestonesSection.paceChartLink")}
              </TrackedLink>
            </p>
            <p className={styles.inlinePrompt}>
              <span>{tDistance("milestonesSection.planPrompt")}</span>
              <TrackedLink
                href="/5k-training-plan"
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  href: "/5k-training-plan",
                  location: "milestones_section",
                  label: tDistance("milestonesSection.planLink"),
                }}
              >
                {tDistance("milestonesSection.planLink")}
              </TrackedLink>
              <span aria-hidden="true">·</span>
              <TrackedLink
                href="/couch-to-5k-training-plan"
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  href: "/couch-to-5k-training-plan",
                  location: "milestones_section",
                  label: tDistance("milestonesSection.c25kLink"),
                }}
              >
                {tDistance("milestonesSection.c25kLink")}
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
        lang={lang}
        namespace="toolExperience.plans.promo"
        variant="fitness"
      />
    </div>
  );
}

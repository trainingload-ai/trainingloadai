import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { ToolFaqItem, ToolFaqList } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeFaqItems,
  normalizeFeatureList,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import {
  DEFAULT_IRONMAN_TIER,
  IRONMAN_PHASE_IDS,
  IRONMAN_PLAN_CHART_IMAGE,
  IRONMAN_PLAN_OG_IMAGE,
  IRONMAN_PLAN_PATH,
  IRONMAN_TIER_IDS,
  PEAK_WEEK_DAY_IDS,
} from "@/lib/ironman-plan";
import { IronmanPlanSchedulerClient, PrintIronmanRoadmap } from "./client";
import styles from "./ironman-training-plan.module.css";

type RelatedLinkItem = {
  href: string;
  label: string;
};

const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const PAGE_URL = `${SITE_URL}${IRONMAN_PLAN_PATH}`;
const TOOL_ID = "ironman_training_plan_scheduler";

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

  const t = await getTranslations({
    locale: "en",
    namespace: "ironmanTrainingPlan.metadata",
  });
  const keywordsRaw = t.raw("keywords");
  const keywords = Array.isArray(keywordsRaw)
    ? keywordsRaw.filter((k): k is string => typeof k === "string")
    : undefined;

  const seo = optimizeSeoText({
    locale: "en",
    context: "plan",
    title: t("title"),
    description: t("description"),
  });
  const ogTitle = t("openGraph.title");
  const ogDescription = t("openGraph.description");
  const ogImageAlt = t("openGraph.imageAlt");
  const ogImageUrl = `${SITE_URL}${IRONMAN_PLAN_OG_IMAGE}`;

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, IRONMAN_PLAN_PATH),
    alternates: {
      canonical: PAGE_URL,
      languages: absoluteAlternatesForPath(SITE_URL, IRONMAN_PLAN_PATH),
    },
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      type: "website",
      locale: openGraphLocale("en"),
      url: PAGE_URL,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: ogImageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description: ogDescription,
      images: [ogImageUrl],
    },
  };
}

export default async function IronmanTrainingPlanPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const tJsonLd = await getTranslations({
    locale: "en",
    namespace: "ironmanTrainingPlan.jsonLd",
  });
  const tPage = await getTranslations({
    locale: "en",
    namespace: "ironmanTrainingPlan.page",
  });

  const faqItems = normalizeFaqItems(tPage.raw("faq.items"));
  const relatedItems = (tPage.raw("related.items") as RelatedLinkItem[]) ?? [];

  const h1 = tPage("h1");
  const appId = schemaId(PAGE_URL, "app");
  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(PAGE_URL, "webpage"),
      url: PAGE_URL,
      name: h1,
      description: tJsonLd("description"),
      lang: "en",
      mainEntityId: appId,
      primaryImageUrl: `${SITE_URL}${IRONMAN_PLAN_CHART_IMAGE}`,
    }),
    webApplicationSchema({
      id: appId,
      url: PAGE_URL,
      name: h1,
      description: tJsonLd("description"),
      applicationCategory: tJsonLd("applicationCategory"),
      featureList: normalizeFeatureList(tJsonLd.raw("featureList")),
    }),
    breadcrumbSchema({
      id: schemaId(PAGE_URL, "breadcrumb"),
      items: [
        { name: tJsonLd("breadcrumb.home"), item: `${SITE_URL}/` },
        { name: tJsonLd("breadcrumb.plans"), item: `${SITE_URL}/plan` },
        { name: tJsonLd("breadcrumb.current"), item: PAGE_URL },
      ],
    }),
    faqPageSchema({
      id: schemaId(PAGE_URL, "faq"),
      mainEntity: normalizeSchemaFaqItems(faqItems),
    }),
  ]);

  return (
    <div className={styles.page} lang="en">
      <JsonLd id="ironman-training-plan-structured-data" data={jsonLd} />

      <div className={styles.shell}>
        <header className={styles.header}>
          <nav
            className={styles.breadcrumb}
            aria-label={tPage("breadcrumbAria")}
          >
            <Link href="/">{tJsonLd("breadcrumb.home")}</Link>
            <span aria-hidden="true">/</span>
            <Link href="/plan">{tJsonLd("breadcrumb.plans")}</Link>
            <span aria-hidden="true">/</span>
            <span>{tJsonLd("breadcrumb.current")}</span>
          </nav>

          <h1 className={styles.heroTitle}>{h1}</h1>

          <p className={styles.heroSubtitle}>
            {tPage("subtitleBefore")}
            <strong>{tPage("subtitleHighlight")}</strong>
            {tPage("subtitleAfter")}
          </p>

          <dl
            className={styles.overviewStrip}
            aria-label={tPage("overviewAria")}
          >
            <div className={styles.overviewCard}>
              <dt>{tPage("overview.swimLabel")}</dt>
              <dd>{tPage("overview.swimValue")}</dd>
            </div>
            <div className={styles.overviewCard}>
              <dt>{tPage("overview.bikeLabel")}</dt>
              <dd>{tPage("overview.bikeValue")}</dd>
            </div>
            <div className={styles.overviewCard}>
              <dt>{tPage("overview.runLabel")}</dt>
              <dd>{tPage("overview.runValue")}</dd>
            </div>
            <div className={styles.overviewCard}>
              <dt>{tPage("overview.planLabel")}</dt>
              <dd>{tPage("overview.planValue")}</dd>
            </div>
          </dl>

          <nav
            className={styles.jumpLinks}
            aria-label={tPage("jumpLinksAria")}
          >
            <a href="#scheduler">{tPage("jumpLinks.scheduler")}</a>
            <a href="#volume-tiers">{tPage("jumpLinks.tiers")}</a>
            <a href="#roadmap">{tPage("jumpLinks.roadmap")}</a>
            <a href="#peak-week">{tPage("jumpLinks.peakWeek")}</a>
            <a href="#pacing-nutrition">{tPage("jumpLinks.pacing")}</a>
            <a href="#faq">{tPage("jumpLinks.faq")}</a>
            <a href="#related">{tPage("jumpLinks.related")}</a>
          </nav>
        </header>

        <IronmanPlanSchedulerClient />

        <section id="volume-tiers" className={styles.section}>
          <h2 id="volume-tiers-heading" className={styles.sectionTitle}>
            {tPage("tiers.title")}
          </h2>
          <p className={styles.sectionIntro}>{tPage("tiers.intro")}</p>

          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="volume-tiers-heading"
          >
            <table
              className={styles.table}
              data-ironman-tier-table="true"
              data-testid="ironman-volume-tiers-table"
            >
              <caption className="sr-only">{tPage("tiers.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{tPage("tiers.columns.tier")}</th>
                  <th scope="col" className={styles.numCol}>
                    {tPage("tiers.columns.weeklyHours")}
                  </th>
                  <th scope="col" className={styles.numCol}>
                    {tPage("tiers.columns.peakCtl")}
                  </th>
                  <th scope="col" className={styles.numCol}>
                    {tPage("tiers.columns.sessions")}
                  </th>
                  <th scope="col" className={styles.numCol}>
                    {tPage("tiers.columns.split")}
                  </th>
                  <th scope="col">{tPage("tiers.columns.bestFor")}</th>
                </tr>
              </thead>
              <tbody>
                {IRONMAN_TIER_IDS.map((tierId) => {
                  const isDefault = tierId === DEFAULT_IRONMAN_TIER;
                  return (
                    <tr
                      key={tierId}
                      data-ironman-tier={tierId}
                      data-highlight={isDefault ? "true" : undefined}
                      aria-current={isDefault ? "true" : undefined}
                    >
                      <th scope="row">
                        {tPage(`tiers.rows.${tierId}.name`)}
                        <span className={styles.cellSub}>
                          {tPage(`tiers.rows.${tierId}.sub`)}
                        </span>
                      </th>
                      <td className={styles.numCol}>
                        {tPage(`tiers.rows.${tierId}.hours`)}
                      </td>
                      <td className={styles.numCol}>
                        {tPage(`tiers.rows.${tierId}.peakCtl`)}
                      </td>
                      <td className={styles.numCol}>
                        {tPage(`tiers.rows.${tierId}.sessions`)}
                      </td>
                      <td className={styles.numCol}>
                        {tPage(`tiers.rows.${tierId}.split`)}
                      </td>
                      <td className={styles.textCell}>
                        {tPage(`tiers.rows.${tierId}.bestFor`)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={styles.note}>{tPage("tiers.note")}</p>
        </section>

        <section id="roadmap" className={styles.section}>
          <div className={styles.sectionHeading}>
            <h2 id="roadmap-heading" className={styles.sectionTitle}>
              {tPage("roadmap.title")}
            </h2>
            <div className={styles.actions}>
              <TrackedLink
                className={styles.textLink}
                href={IRONMAN_PLAN_CHART_IMAGE}
                download
                eventName="tool_exported"
                eventProperties={{
                  tool_id: TOOL_ID,
                  output_format: "png",
                }}
              >
                {tPage("roadmap.downloadPng")}
              </TrackedLink>
              <PrintIronmanRoadmap />
            </div>
          </div>

          <p className={styles.sectionIntro}>{tPage("roadmap.intro")}</p>

          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="roadmap-heading"
          >
            <table
              className={styles.table}
              data-testid="ironman-roadmap-table"
            >
              <caption className="sr-only">{tPage("roadmap.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{tPage("roadmap.columns.phase")}</th>
                  <th scope="col">{tPage("roadmap.columns.weeks")}</th>
                  <th scope="col" className={styles.numCol}>
                    {tPage("roadmap.columns.hours")}
                  </th>
                  <th scope="col" className={styles.numCol}>
                    {tPage("roadmap.columns.tss")}
                  </th>
                  <th scope="col" className={styles.numCol}>
                    {tPage("roadmap.columns.ctl")}
                  </th>
                  <th scope="col">{tPage("roadmap.columns.benchmarks")}</th>
                </tr>
              </thead>
              <tbody>
                {IRONMAN_PHASE_IDS.map((phaseId) => (
                  <tr
                    key={phaseId}
                    data-roadmap-phase={phaseId}
                    data-highlight={phaseId === "peak" ? "true" : undefined}
                  >
                    <th scope="row">
                      {tPage(`roadmap.phases.${phaseId}.name`)}
                      <span className={styles.cellSub}>
                        {tPage(`roadmap.phases.${phaseId}.sub`)}
                      </span>
                    </th>
                    <td>{tPage(`roadmap.phases.${phaseId}.weeks`)}</td>
                    <td className={styles.numCol}>
                      {tPage(`roadmap.phases.${phaseId}.hours`)}
                    </td>
                    <td className={styles.numCol}>
                      {tPage(`roadmap.phases.${phaseId}.tss`)}
                    </td>
                    <td className={styles.numCol}>
                      {tPage(`roadmap.phases.${phaseId}.ctl`)}
                    </td>
                    <td className={styles.textCell}>
                      {tPage(`roadmap.phases.${phaseId}.benchmarks`)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className={styles.note}>{tPage("roadmap.note")}</p>

          <figure className={styles.chartFigure}>
            <Image
              src={IRONMAN_PLAN_CHART_IMAGE}
              width={1200}
              height={900}
              loading="lazy"
              sizes="(max-width: 820px) 100vw, 780px"
              alt={tPage("roadmap.chartAlt")}
              className={styles.chartImage}
            />
            <figcaption className={styles.chartCaption}>
              {tPage("roadmap.chartCaption")}
            </figcaption>
          </figure>
        </section>

        <section id="peak-week" className={styles.section}>
          <h2 id="peak-week-heading" className={styles.sectionTitle}>
            {tPage("peakWeek.title")}
          </h2>
          <p className={styles.sectionIntro}>{tPage("peakWeek.intro")}</p>

          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="peak-week-heading"
          >
            <table
              className={styles.table}
              data-testid="ironman-peak-week-table"
            >
              <caption className="sr-only">
                {tPage("peakWeek.caption")}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{tPage("peakWeek.columns.day")}</th>
                  <th scope="col">{tPage("peakWeek.columns.discipline")}</th>
                  <th scope="col">{tPage("peakWeek.columns.workout")}</th>
                  <th scope="col" className={styles.numCol}>
                    {tPage("peakWeek.columns.duration")}
                  </th>
                  <th scope="col">{tPage("peakWeek.columns.intensity")}</th>
                  <th scope="col">{tPage("peakWeek.columns.purpose")}</th>
                </tr>
              </thead>
              <tbody>
                {PEAK_WEEK_DAY_IDS.map((dayId) => (
                  <tr
                    key={dayId}
                    data-peak-day={dayId}
                    data-highlight={dayId === "sat" ? "true" : undefined}
                  >
                    <th scope="row">
                      {tPage(`peakWeek.days.${dayId}.day`)}
                    </th>
                    <td>{tPage(`peakWeek.days.${dayId}.discipline`)}</td>
                    <td className={styles.textCell}>
                      {tPage(`peakWeek.days.${dayId}.workout`)}
                    </td>
                    <td className={styles.numCol}>
                      {tPage(`peakWeek.days.${dayId}.duration`)}
                    </td>
                    <td>{tPage(`peakWeek.days.${dayId}.intensity`)}</td>
                    <td className={styles.textCell}>
                      {tPage(`peakWeek.days.${dayId}.purpose`)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.note}>{tPage("peakWeek.note")}</p>
        </section>

        <section id="pacing-nutrition" className={styles.section}>
          <h2 className={styles.sectionTitle}>{tPage("pacing.title")}</h2>
          <p className={styles.sectionIntro}>{tPage("pacing.intro")}</p>

          <div className={styles.pacingGrid}>
            <article className={styles.pacingCard}>
              <h3>{tPage("pacing.cards.bike.title")}</h3>
              <p>{tPage("pacing.cards.bike.body")}</p>
              <div className={styles.anchorList}>
                <div>{tPage("pacing.cards.bike.eq1")}</div>
                <div>{tPage("pacing.cards.bike.eq2")}</div>
                <div>{tPage("pacing.cards.bike.eq3")}</div>
              </div>
            </article>

            <article className={styles.pacingCard}>
              <h3>{tPage("pacing.cards.run.title")}</h3>
              <p>{tPage("pacing.cards.run.body")}</p>
              <div className={styles.anchorList}>
                <div>{tPage("pacing.cards.run.eq1")}</div>
                <div>{tPage("pacing.cards.run.eq2")}</div>
                <div>{tPage("pacing.cards.run.eq3")}</div>
              </div>
            </article>

            <article className={styles.pacingCard}>
              <h3>{tPage("pacing.cards.nutrition.title")}</h3>
              <p>{tPage("pacing.cards.nutrition.body")}</p>
              <div className={styles.anchorList}>
                <div>{tPage("pacing.cards.nutrition.eq1")}</div>
                <div>{tPage("pacing.cards.nutrition.eq2")}</div>
                <div>{tPage("pacing.cards.nutrition.eq3")}</div>
              </div>
            </article>
          </div>

          <p className={styles.note}>
            {tPage("pacing.footnoteBefore")}
            <Link href="/ftp-calculator" className={styles.inlineLink}>
              {tPage("pacing.footnoteFtpLink")}
            </Link>
            {tPage("pacing.footnoteMid1")}
            <Link href="/watts-per-kg-calculator" className={styles.inlineLink}>
              {tPage("pacing.footnoteWkgLink")}
            </Link>
            {tPage("pacing.footnoteMid2")}
            <Link href="/pace-charts/marathon" className={styles.inlineLink}>
              {tPage("pacing.footnotePaceLink")}
            </Link>
            {tPage("pacing.footnoteAfter")}
          </p>
        </section>

        <section id="faq" className={styles.section}>
          <h2 className={styles.sectionTitle}>{tPage("faq.title")}</h2>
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
          <h2 className={styles.sectionTitle}>{tPage("related.title")}</h2>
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
                  location: "ironman_plan_related",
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

      <CalculatorPromo
        lang="en"
        namespace="toolExperience.plans.promo"
        variant="plan"
        appHref="https://app.trainingload.ai/en/plans/create?source=ironman-training-plan&sport=triathlon&placement=footer"
      />
    </div>
  );
}

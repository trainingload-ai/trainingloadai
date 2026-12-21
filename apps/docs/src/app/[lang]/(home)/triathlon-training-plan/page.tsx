import { DayMarkerBadge } from "@/components/icons/DayMarkerBadge";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { ToolFaqItem } from "@/components/ToolPageLayout";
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
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import {
  SPRINT_SAMPLE_WEEK_ROWS,
  TRIATHLON_DISTANCES,
  TRIATHLON_DISTANCE_IDS,
  TRIATHLON_PLAN_OG_IMAGE,
  TRIATHLON_PLAN_PATH,
  TRIATHLON_PLAN_RELATED_HREFS,
  VOLUME_BALANCE_BANDS,
} from "@/lib/triathlon-plan-hub";
import { TriathlonPlanMatcherClient } from "./client";
import styles from "./triathlon-training-plan.module.css";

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
    namespace: "triathlonTrainingPlan.metadata",
  });
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${TRIATHLON_PLAN_PATH}`;
  const ogImageUrl = `${siteUrl}${TRIATHLON_PLAN_OG_IMAGE}`;
  const keywordsRaw = tMeta.raw("keywords");
  const keywords = Array.isArray(keywordsRaw)
    ? keywordsRaw.filter((item): item is string => typeof item === "string")
    : undefined;
  const seo = optimizeSeoText({
    locale: "en",
    context: "plan",
    title: tMeta("title"),
    description: tMeta("description"),
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, TRIATHLON_PLAN_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, TRIATHLON_PLAN_PATH),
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

export default async function TriathlonTrainingPlanPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const tMeta = await getTranslations({
    locale: "en",
    namespace: "triathlonTrainingPlan.metadata",
  });
  const tSchema = await getTranslations({
    locale: "en",
    namespace: "triathlonTrainingPlan.schema",
  });
  const tPage = await getTranslations({
    locale: "en",
    namespace: "triathlonTrainingPlan.page",
  });

  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${TRIATHLON_PLAN_PATH}`;
  const appId = schemaId(pageUrl, "app");
  const rawFeatureList = tSchema.raw("featureList");
  const featureList = Array.isArray(rawFeatureList)
    ? rawFeatureList.filter((item): item is string => typeof item === "string")
    : undefined;
  const faqs = normalizeFaqItems(tPage.raw("faq"));
  const methodologyCards = tPage.raw("methodology.cards") as Array<{
    id: string;
    title: string;
    body: string;
    linkLabel: string;
    linkHref: string;
    secondaryLinkLabel?: string;
    secondaryLinkHref?: string;
  }>;

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: tPage("title"),
      description: tMeta("description"),
      lang: "en",
      mainEntityId: appId,
      primaryImageUrl: `${siteUrl}${TRIATHLON_PLAN_OG_IMAGE}`,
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
        { name: tPage("breadcrumb.plans"), item: `${siteUrl}/plan` },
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
      <JsonLd id="triathlon-training-plan-structured-data" data={jsonLd} />

      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav
              aria-label={tPage("breadcrumb.ariaLabel")}
              className={styles.breadcrumb}
            >
              <Link href="/">{tPage("breadcrumb.home")}</Link>
              <span aria-hidden="true">/</span>
              <Link href="/plan">{tPage("breadcrumb.plans")}</Link>
              <span aria-hidden="true">/</span>
              <span>{tPage("breadcrumb.current")}</span>
            </nav>
            <h1 className={styles.heroTitle}>{tPage("title")}</h1>
            <p className={styles.heroSubtitle}>{tPage("subtitle")}</p>
          </header>

          <TriathlonPlanMatcherClient />

          <section
            id="compare-distances"
            className={styles.section}
            aria-labelledby="triathlon-comparison-title"
          >
            <h2
              id="triathlon-comparison-title"
              className={styles.sectionTitle}
            >
              {tPage("comparison.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("comparison.lead")}</p>

            <div
              className={styles.tableWrap}
              role="region"
              tabIndex={0}
              aria-labelledby="triathlon-comparison-title"
            >
              <table className={styles.table}>
                <caption className="sr-only">
                  {tPage("comparison.caption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("comparison.colDistance")}</th>
                    <th scope="col">{tPage("comparison.colSwim")}</th>
                    <th scope="col">{tPage("comparison.colBike")}</th>
                    <th scope="col">{tPage("comparison.colRun")}</th>
                    <th scope="col">{tPage("comparison.colLength")}</th>
                    <th scope="col">{tPage("comparison.colHours")}</th>
                    <th scope="col">{tPage("comparison.colTss")}</th>
                    <th scope="col">{tPage("comparison.colLink")}</th>
                  </tr>
                </thead>
                <tbody>
                  {TRIATHLON_DISTANCE_IDS.map((id) => {
                    const cfg = TRIATHLON_DISTANCES[id];
                    const isDefault = id === "olympic";
                    return (
                      <tr
                        key={id}
                        className={isDefault ? styles.highlightRow : undefined}
                      >
                        <th scope="row">
                          {tPage(`comparison.rows.${id}.name`)}
                          {isDefault ? (
                            <span className={styles.rowBadge}>
                              {tPage("comparison.defaultBadge")}
                            </span>
                          ) : null}
                        </th>
                        <td>{tPage(`comparison.rows.${id}.swim`)}</td>
                        <td>{tPage(`comparison.rows.${id}.bike`)}</td>
                        <td>{tPage(`comparison.rows.${id}.run`)}</td>
                        <td className={styles.strongCell}>
                          {tPage("comparison.weeksRange", {
                            min: String(cfg.planWeeksMin),
                            max: String(cfg.planWeeksMax),
                          })}
                        </td>
                        <td>
                          {tPage("comparison.hoursRange", {
                            min: String(cfg.recommendedHoursMin),
                            max: String(cfg.recommendedHoursMax),
                          })}
                        </td>
                        <td>
                          {tPage("comparison.tssRange", {
                            min: String(cfg.targetWeeklyTssMin),
                            max: String(cfg.targetWeeklyTssMax),
                          })}
                        </td>
                        <td>
                          <div className={styles.tableLinkStack}>
                            <TrackedLink
                              href={cfg.deepPlanHref}
                              eventName="plan_related_click"
                              eventProperties={{
                                slug: "triathlon-training-plan",
                                target: cfg.deepPlanHref,
                                cta_location: `comparison_table_${id}`,
                              }}
                              className={styles.inlineActionLink}
                            >
                              <span>
                                {tPage(`comparison.rows.${id}.primaryLink`)}
                              </span>
                              <ArrowRight
                                className="size-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            </TrackedLink>
                            {id === "sprint" ? (
                              <TrackedLink
                                href="/5k-training-plan"
                                eventName="plan_related_click"
                                eventProperties={{
                                  slug: "triathlon-training-plan",
                                  target: "/5k-training-plan",
                                  cta_location: "comparison_table_sprint_5k",
                                }}
                                className={styles.inlineActionLink}
                              >
                                <span>
                                  {tPage("comparison.rows.sprint.secondaryLink")}
                                </span>
                              </TrackedLink>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section
            id="swim-bike-run-balance"
            className={styles.section}
            aria-labelledby="triathlon-balance-title"
          >
            <h2 id="triathlon-balance-title" className={styles.sectionTitle}>
              {tPage("volumeBalance.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("volumeBalance.lead")}</p>

            <div
              className={styles.splitBar}
              role="img"
              aria-label={tPage("volumeBalance.barAriaLabel")}
            >
              <div
                className={styles.splitBarSwim}
                style={{ width: `${VOLUME_BALANCE_BANDS[0].barPct}%` }}
              />
              <div
                className={styles.splitBarBike}
                style={{ width: `${VOLUME_BALANCE_BANDS[1].barPct}%` }}
              />
              <div
                className={styles.splitBarRun}
                style={{ width: `${VOLUME_BALANCE_BANDS[2].barPct}%` }}
              />
            </div>

            <div className={styles.cardGrid}>
              {VOLUME_BALANCE_BANDS.map(({ id }) => (
                <article key={id} className={styles.guideCard}>
                  <span className={styles.guideCardKicker}>
                    {tPage(`volumeBalance.bands.${id}.label`)} ·{" "}
                    {tPage(`volumeBalance.bands.${id}.share`)}
                  </span>
                  <h3>{tPage(`volumeBalance.bands.${id}.title`)}</h3>
                  <p>{tPage(`volumeBalance.bands.${id}.body`)}</p>
                </article>
              ))}
            </div>

            <div className={styles.calloutCard}>
              <h3>{tPage("volumeBalance.calloutTitle")}</h3>
              <p>{tPage("volumeBalance.calloutBody")}</p>
            </div>
          </section>

          <section
            id="beginner-sprint-program"
            className={styles.section}
            aria-labelledby="triathlon-sprint-title"
          >
            <h2 id="triathlon-sprint-title" className={styles.sectionTitle}>
              {tPage("sprintProgram.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("sprintProgram.lead")}</p>

            <div
              className={styles.tableWrap}
              role="region"
              tabIndex={0}
              aria-labelledby="triathlon-sprint-title"
            >
              <table className={styles.table}>
                <caption className="sr-only">
                  {tPage("sprintProgram.caption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("sprintProgram.colDay")}</th>
                    <th scope="col">{tPage("sprintProgram.colDiscipline")}</th>
                    <th scope="col">{tPage("sprintProgram.colWorkout")}</th>
                    <th scope="col">{tPage("sprintProgram.colDuration")}</th>
                    <th scope="col">{tPage("sprintProgram.colTarget")}</th>
                    <th scope="col">{tPage("sprintProgram.colTss")}</th>
                  </tr>
                </thead>
                <tbody>
                  {SPRINT_SAMPLE_WEEK_ROWS.map((row) => (
                    <tr
                      key={row.id}
                      className={row.isBrick ? styles.highlightRow : undefined}
                    >
                      <th scope="row">
                        {tPage(`sprintProgram.days.${row.id}.day`)}
                        {row.isBrick ? (
                          <span className={styles.rowBadge}>
                            {tPage("sprintProgram.brickBadge")}
                          </span>
                        ) : null}
                      </th>
                      <td className={styles.strongCell}>
                        {row.isRest ? (
                          <DayMarkerBadge type="REST">
                            {tPage(`sprintProgram.days.${row.id}.discipline`)}
                          </DayMarkerBadge>
                        ) : tPage(`sprintProgram.days.${row.id}.discipline`)}
                      </td>
                      <td className={styles.wrapCell}>
                        {tPage(`sprintProgram.days.${row.id}.workout`)}
                      </td>
                      <td>
                        {row.isRest
                          ? tPage("sprintProgram.restLabel")
                          : tPage("sprintProgram.minutesValue", {
                              min: String(row.durationMin),
                            })}
                      </td>
                      <td>{tPage(`sprintProgram.days.${row.id}.target`)}</td>
                      <td>
                        {row.isRest
                          ? tPage("sprintProgram.restLabel")
                          : tPage("sprintProgram.tssValue", {
                              tss: String(row.tss),
                            })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={styles.tableSummaryBar}>
              <span>{tPage("sprintProgram.summaryLabel")}</span>
              <TrackedLink
                href="/5k-training-plan"
                eventName="plan_related_click"
                eventProperties={{
                  slug: "triathlon-training-plan",
                  target: "/5k-training-plan",
                  cta_location: "sprint_sample_footer",
                }}
                className={styles.inlineActionLink}
              >
                <span>{tPage("sprintProgram.fiveKCtaLabel")}</span>
                <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
              </TrackedLink>
            </div>
          </section>

          <section
            id="bricks-zone2-ctl"
            className={styles.section}
            aria-labelledby="triathlon-methodology-title"
          >
            <h2
              id="triathlon-methodology-title"
              className={styles.sectionTitle}
            >
              {tPage("methodology.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("methodology.lead")}</p>

            <div className={styles.cardGrid}>
              {methodologyCards.map((card) => (
                <article key={card.id} className={styles.guideCard}>
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                  <div className={styles.guideCardLinks}>
                    <TrackedLink
                      href={card.linkHref}
                      eventName="related_tool_clicked"
                      eventProperties={{
                        href: card.linkHref,
                        label: card.linkLabel,
                        location: "triathlon_methodology",
                      }}
                      className={styles.inlineActionLink}
                    >
                      <span>{card.linkLabel}</span>
                      <ArrowRight
                        className="size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    </TrackedLink>
                    {card.secondaryLinkLabel && card.secondaryLinkHref ? (
                      <TrackedLink
                        href={card.secondaryLinkHref}
                        eventName="related_tool_clicked"
                        eventProperties={{
                          href: card.secondaryLinkHref,
                          label: card.secondaryLinkLabel,
                          location: "triathlon_methodology",
                        }}
                        className={styles.inlineActionLink}
                      >
                        <span>{card.secondaryLinkLabel}</span>
                        <ArrowRight
                          className="size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      </TrackedLink>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section
            id="faq"
            className={styles.section}
            aria-labelledby="triathlon-faq-title"
          >
            <h2 id="triathlon-faq-title" className={styles.sectionTitle}>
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
            aria-labelledby="triathlon-related-title"
          >
            <h2 id="triathlon-related-title" className={styles.sectionTitle}>
              {tPage("related.title")}
            </h2>
            <div className={styles.relatedGrid}>
              {TRIATHLON_PLAN_RELATED_HREFS.map(({ key, href }) => {
                const label = tPage(`related.items.${key}`);
                return (
                  <TrackedLink
                    key={href}
                    href={href}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href,
                      label,
                      location: "triathlon_plan_related",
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
        namespace="triathlonTrainingPlan.page.promo"
        variant="plan"
        appHref="https://app.trainingload.ai/en/plans/create?source=triathlon-training-plan&sport=triathlon&placement=final"
      />
    </div>
  );
}

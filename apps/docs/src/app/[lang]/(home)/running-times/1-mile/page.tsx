import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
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

const DISTANCE_ID = "1-mile" as const;
const CONFIG = getDistanceConfig(DISTANCE_ID);
const TOOL_ID = runningStandardsToolId(DISTANCE_ID);
const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const PAGE_URL = `${SITE_URL}${CONFIG.path}`;

type QuickAnswerItem = {
  label: string;
  value: string;
  detail: string;
};

type ComparisonRow = {
  context: string;
  male: string;
  female: string;
  effort: string;
};

type WeekTip = {
  label: string;
  title: string;
  body: string;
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

export default async function RunningTimesOneMilePage({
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

  const quickAnswerItems = tDistance.raw(
    "hero.quickAnswerItems",
  ) as QuickAnswerItem[];
  const comparisonRows = tDistance.raw(
    "comparisonSection.rows",
  ) as ComparisonRow[];
  const weekTips = tDistance.raw("improveSection.weeks") as WeekTip[];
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
    faqPageSchema({
      id: schemaId(PAGE_URL, "faq"),
      mainEntity: normalizeSchemaFaqItems(faqItems),
    }),
    breadcrumbSchema({
      id: schemaId(PAGE_URL, "breadcrumb"),
      items: [
        { name: tCommon("breadcrumbHome"), item: `${SITE_URL}/` },
        { name: tCommon("breadcrumbTools"), item: `${SITE_URL}/tools` },
        { name: tDistance("breadcrumbCurrent"), item: PAGE_URL },
      ],
    }),
  ]);

  return (
    <div className={styles.page}>
      <JsonLd id="running-times-1-mile-structured-data" data={jsonLd} />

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
            <p className={styles.heroSubtitle}>
              {tDistance("hero.subtitle")}
            </p>

            <nav
              className={styles.jumpLinks}
              aria-label={tCommon("onThisPageAria")}
            >
              <a href="#calculator">{tDistance("jump.calculator")}</a>
              <a href="#standards-tables">{tDistance("jump.tables")}</a>
              <a href="#all-out-vs-pace">{tDistance("jump.comparison")}</a>
              <a href="#improve-mile">{tDistance("jump.improve")}</a>
              <a href="#faq">{tDistance("jump.faq")}</a>
            </nav>

            <div className={styles.quickAnswer}>
              <p className={styles.quickAnswerTitle}>
                {tDistance("hero.quickAnswerTitle")}
              </p>
              <div className={styles.quickAnswerGrid}>
                {quickAnswerItems.map((item) => (
                  <div key={item.label} className={styles.quickAnswerItem}>
                    <span className={styles.quickAnswerLabel}>
                      {item.label}
                    </span>
                    <span className={styles.quickAnswerValue}>
                      {item.value}
                    </span>
                    <span className={styles.quickAnswerDetail}>
                      {item.detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </header>

          <RunningStandards distanceId={DISTANCE_ID} />

          <section id="all-out-vs-pace" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {tDistance("comparisonSection.h2")}
            </h2>
            <p className={styles.sectionIntro}>
              {tDistance("comparisonSection.intro")}
            </p>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="comparison-table-heading"
              className={styles.tableWrapper}
            >
              <table className={styles.comparisonTable}>
                <caption id="comparison-table-heading" className="sr-only">
                  {tDistance("comparisonSection.h2")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      {tDistance("comparisonSection.colContext")}
                    </th>
                    <th scope="col">
                      {tDistance("comparisonSection.colTypicalMale")}
                    </th>
                    <th scope="col">
                      {tDistance("comparisonSection.colTypicalFemale")}
                    </th>
                    <th scope="col">
                      {tDistance("comparisonSection.colEffort")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {comparisonRows.map((row) => (
                    <tr key={row.context}>
                      <th scope="row">{row.context}</th>
                      <td className={styles.monoCell}>{row.male}</td>
                      <td className={styles.monoCell}>{row.female}</td>
                      <td>{row.effort}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={styles.inlinePrompt}>
              <span>{tDistance("comparisonSection.paceToolPrompt")}</span>
              <TrackedLink
                href="/running-pace-calculator"
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  href: "/running-pace-calculator",
                  location: "comparison_section",
                  label: tDistance("comparisonSection.paceToolLink"),
                }}
              >
                {tDistance("comparisonSection.paceToolLink")}
              </TrackedLink>
            </p>
          </section>

          <section id="improve-mile" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {tDistance("improveSection.h2")}
            </h2>
            <p className={styles.sectionIntro}>
              {tDistance("improveSection.intro")}
            </p>
            <div className={styles.tipsGrid}>
              {weekTips.map((week) => (
                <article key={week.label} className={styles.tipCard}>
                  <span className={styles.tipBadge}>{week.label}</span>
                  <h3 className={styles.tipTitle}>{week.title}</h3>
                  <p className={styles.tipBody}>{week.body}</p>
                </article>
              ))}
            </div>
            <p className={styles.inlinePrompt}>
              <span>{tDistance("improveSection.planPrompt")}</span>
              <TrackedLink
                href="/5k-training-plan"
                className={styles.inlineLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  href: "/5k-training-plan",
                  location: "improve_section",
                  label: tDistance("improveSection.planLink"),
                }}
              >
                {tDistance("improveSection.planLink")}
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

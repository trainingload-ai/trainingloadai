import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { ToolFaqItem, ToolFaqList } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import {
  COOPER_TEST_CHART_IMAGE,
  COOPER_TEST_OG_IMAGE,
  COOPER_TEST_PATH,
  buildTrackPacingRows,
  formatCooperPace,
} from "@/lib/cooper-test";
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
import { CooperTestCalculatorClient } from "./client";
import styles from "./cooper-test-calculator.module.css";

type RelatedToolItem = {
  href: string;
  label: string;
};

type PacingStepItem = {
  title: string;
  body: string;
};

const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const PAGE_URL = `${SITE_URL}${COOPER_TEST_PATH}`;
const TOOL_ID = "cooper_test_calculator";

const trackPacingRows = buildTrackPacingRows();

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
    namespace: "cooperTestCalculator.metadata",
  });
  const keywordsRaw = t.raw("keywords");
  const keywords = Array.isArray(keywordsRaw)
    ? keywordsRaw.filter((k): k is string => typeof k === "string")
    : undefined;

  const seo = optimizeSeoText({
    locale: "en",
    context: "calculator",
    title: t("title"),
    description: t("description"),
  });
  const ogTitle = t("openGraph.title");
  const ogDescription = t("openGraph.description");
  const ogImageAlt = t("openGraph.imageAlt");
  const ogImageUrl = `${SITE_URL}${COOPER_TEST_OG_IMAGE}`;

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, COOPER_TEST_PATH),
    alternates: {
      canonical: PAGE_URL,
      languages: absoluteAlternatesForPath(SITE_URL, COOPER_TEST_PATH),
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

export default async function CooperTestCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const tJsonLd = await getTranslations({
    locale: "en",
    namespace: "cooperTestCalculator.jsonLd",
  });
  const tPage = await getTranslations({
    locale: "en",
    namespace: "cooperTestCalculator.page",
  });

  const faqItems = normalizeFaqItems(tPage.raw("faq.items"));
  const relatedItems = (tPage.raw("related.items") as RelatedToolItem[]) ?? [];
  const pacingSteps =
    (tPage.raw("pacingSection.steps") as PacingStepItem[]) ?? [];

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
      primaryImageUrl: `${SITE_URL}${COOPER_TEST_CHART_IMAGE}`,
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
        { name: tJsonLd("breadcrumb.tools"), item: `${SITE_URL}/tools` },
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
      <JsonLd id="cooper-test-structured-data" data={jsonLd} />

      <div className={styles.shell}>
        <header className={styles.header}>
          <nav
            className={styles.breadcrumb}
            aria-label={tPage("breadcrumbAria")}
          >
            <Link href="/">{tJsonLd("breadcrumb.home")}</Link>
            <span aria-hidden="true">/</span>
            <Link href="/tools">{tJsonLd("breadcrumb.tools")}</Link>
            <span aria-hidden="true">/</span>
            <span>{tJsonLd("breadcrumb.current")}</span>
          </nav>

          <h1 className={styles.heroTitle}>{h1}</h1>

          <p className={styles.heroSubtitle}>
            {tPage("subtitleBefore")}
            <strong>{tPage("subtitleHighlight")}</strong>
            {tPage("subtitleAfter")}
          </p>

          <nav
            className={styles.jumpLinks}
            aria-label={tPage("jumpLinksAria")}
          >
            <a href="#calculator">{tPage("jumpLinks.calculator")}</a>
            <a href="#standards">{tPage("jumpLinks.standards")}</a>
            <a href="#formula">{tPage("jumpLinks.formula")}</a>
            <a href="#pacing">{tPage("jumpLinks.pacing")}</a>
            <a href="#faq">{tPage("jumpLinks.faq")}</a>
            <a href="#related">{tPage("jumpLinks.related")}</a>
          </nav>
        </header>

        <CooperTestCalculatorClient />

        <section id="formula" className={styles.section}>
          <h2 className={styles.sectionTitle}>
            {tPage("formulaSection.title")}
          </h2>
          <p className={styles.sectionIntro}>
            {tPage("formulaSection.intro")}
          </p>

          <div className={styles.formulaGrid}>
            <article className={styles.formulaCard}>
              <h3>{tPage("formulaSection.cards.twelveMin.title")}</h3>
              <p>{tPage("formulaSection.cards.twelveMin.body")}</p>
              <div className={styles.formulaBlock}>
                <div>{tPage("formulaSection.cards.twelveMin.eq1")}</div>
                <div>{tPage("formulaSection.cards.twelveMin.eq2")}</div>
                <div>{tPage("formulaSection.cards.twelveMin.eq3")}</div>
              </div>
            </article>

            <article className={styles.formulaCard}>
              <h3>{tPage("formulaSection.cards.masAndMile.title")}</h3>
              <p>{tPage("formulaSection.cards.masAndMile.body")}</p>
              <div className={styles.formulaBlock}>
                <div>{tPage("formulaSection.cards.masAndMile.eq1")}</div>
                <div>{tPage("formulaSection.cards.masAndMile.eq2")}</div>
                <div>{tPage("formulaSection.cards.masAndMile.eq3")}</div>
              </div>
            </article>
          </div>

          <p className={styles.note}>
            {tPage("formulaSection.varianceNoteBefore")}
            <Link
              href="/docs/metrics/maximal-oxygen-uptake"
              className={styles.inlineLink}
            >
              {tPage("formulaSection.vo2MetricLink")}
            </Link>
            {tPage("formulaSection.varianceNoteMid")}
            <Link
              href="/features/effective-vo2max-trend"
              className={styles.inlineLink}
            >
              {tPage("formulaSection.trendFeatureLink")}
            </Link>
            {tPage("formulaSection.varianceNoteAfter")}
          </p>
        </section>

        <section id="pacing" className={styles.section}>
          <h2 id="pacing-heading" className={styles.sectionTitle}>
            {tPage("pacingSection.title")}
          </h2>
          <p className={styles.sectionIntro}>{tPage("pacingSection.intro")}</p>

          <div className={styles.stepsGrid}>
            {pacingSteps.map((step) => (
              <article key={step.title} className={styles.stepCard}>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </article>
            ))}
          </div>

          <div className={styles.tableBlock}>
            <h3 id="track-pacing-heading" className={styles.subSectionTitle}>
              {tPage("pacingSection.tableTitle")}
            </h3>
            <div
              className={styles.tableScroll}
              tabIndex={0}
              role="region"
              aria-labelledby="track-pacing-heading"
            >
              <table
                className={styles.table}
                data-testid="cooper-track-pacing-table"
              >
                <caption className="sr-only">
                  {tPage("pacingSection.tableCaption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      {tPage("pacingSection.columns.distance")}
                    </th>
                    <th scope="col">{tPage("pacingSection.columns.laps")}</th>
                    <th scope="col">
                      {tPage("pacingSection.columns.lapSplit")}
                    </th>
                    <th scope="col">{tPage("pacingSection.columns.paceKm")}</th>
                    <th scope="col">{tPage("pacingSection.columns.paceMi")}</th>
                    <th scope="col">{tPage("pacingSection.columns.mas")}</th>
                    <th scope="col">{tPage("pacingSection.columns.vo2Max")}</th>
                  </tr>
                </thead>
                <tbody>
                  {trackPacingRows.map((row) => (
                    <tr
                      key={row.distanceM}
                      data-track-row={row.distanceM}
                      data-highlight={row.distanceM === 2400 ? "true" : undefined}
                    >
                      <th scope="row">
                        {tPage("pacingSection.distanceCell", {
                          meters: row.distanceM.toLocaleString("en-US"),
                        })}
                      </th>
                      <td>
                        {tPage("pacingSection.lapsCell", {
                          laps: row.laps400m.toFixed(1),
                        })}
                      </td>
                      <td>
                        {tPage("pacingSection.lapSplitCell", {
                          pace: formatCooperPace(row.lap400mSec),
                        })}
                      </td>
                      <td>
                        {tPage("pacingSection.paceKmCell", {
                          pace: formatCooperPace(row.paceSecPerKm),
                        })}
                      </td>
                      <td>
                        {tPage("pacingSection.paceMiCell", {
                          pace: formatCooperPace(row.paceSecPerMi),
                        })}
                      </td>
                      <td>
                        {tPage("pacingSection.masCell", {
                          kmh: row.masKmh.toFixed(1),
                        })}
                      </td>
                      <td>
                        {tPage("pacingSection.vo2Cell", {
                          vo2: row.vo2Max.toFixed(1),
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <p className={styles.note}>
            {tPage("pacingSection.footnoteBefore")}
            <Link href="/race-time-predictor" className={styles.inlineLink}>
              {tPage("pacingSection.racePredictorLink")}
            </Link>
            {tPage("pacingSection.footnoteMid")}
            <Link href="/running-times/1-mile" className={styles.inlineLink}>
              {tPage("pacingSection.mileStandardsLink")}
            </Link>
            {tPage("pacingSection.footnoteAfter")}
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
                  location: "cooper_test_related",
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
        variant="fitness"
      />
    </div>
  );
}

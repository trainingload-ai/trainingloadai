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
  COGGAN_POWER_PROFILE,
  DEFAULT_FTP_WATTS,
  DEFAULT_GENDER,
  DEFAULT_WEIGHT_KG,
  WATTS_PER_KG_CHART_IMAGE,
  WATTS_PER_KG_OG_IMAGE,
  WATTS_PER_KG_PATH,
  ZWIFT_CATEGORY_BANDS,
  classifyCogganTier,
  classifyZwiftCategory,
  formatCogganRange,
  formatZwiftRange,
  type WkgGender,
} from "@/lib/watts-per-kg";
import { PrintWattsPerKgChart, WattsPerKgCalculatorClient } from "./client";
import styles from "./watts-per-kg-calculator.module.css";

type RelatedToolItem = {
  href: string;
  label: string;
};

const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const PAGE_URL = `${SITE_URL}${WATTS_PER_KG_PATH}`;
const TOOL_ID = "watts_per_kg_calculator";

const DEFAULT_WKG = DEFAULT_FTP_WATTS / DEFAULT_WEIGHT_KG;
const DEFAULT_COGGAN_TIER = classifyCogganTier(
  DEFAULT_WKG,
  DEFAULT_GENDER,
  "ftp",
).id;
const DEFAULT_ZWIFT_CATEGORY = classifyZwiftCategory(DEFAULT_WKG).id;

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
    namespace: "wattsPerKgCalculator.metadata",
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
  const ogImageUrl = `${SITE_URL}${WATTS_PER_KG_OG_IMAGE}`;

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, WATTS_PER_KG_PATH),
    alternates: {
      canonical: PAGE_URL,
      languages: absoluteAlternatesForPath(SITE_URL, WATTS_PER_KG_PATH),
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

export default async function WattsPerKgCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const tJsonLd = await getTranslations({
    locale: "en",
    namespace: "wattsPerKgCalculator.jsonLd",
  });
  const tPage = await getTranslations({
    locale: "en",
    namespace: "wattsPerKgCalculator.page",
  });

  const faqItems = normalizeFaqItems(tPage.raw("faq.items"));
  const relatedItems = (tPage.raw("related.items") as RelatedToolItem[]) ?? [];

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
      primaryImageUrl: `${SITE_URL}${WATTS_PER_KG_CHART_IMAGE}`,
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

  function renderCogganTable(gender: WkgGender, headingId: string) {
    const rows = COGGAN_POWER_PROFILE[gender];
    const caption =
      gender === "male"
        ? tPage("cogganChart.maleCaption")
        : tPage("cogganChart.femaleCaption");

    return (
      <div
        className={styles.tableScroll}
        tabIndex={0}
        role="region"
        aria-labelledby={headingId}
      >
        <table
          className={styles.table}
          data-coggan-table={gender}
          data-testid={`coggan-table-${gender}`}
        >
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{tPage("cogganChart.columns.category")}</th>
              <th scope="col">{tPage("cogganChart.columns.p5s")}</th>
              <th scope="col">{tPage("cogganChart.columns.p1m")}</th>
              <th scope="col">{tPage("cogganChart.columns.p5m")}</th>
              <th scope="col">{tPage("cogganChart.columns.ftp")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isDefaultMatch =
                gender === DEFAULT_GENDER && row.id === DEFAULT_COGGAN_TIER;
              return (
                <tr
                  key={row.id}
                  data-coggan-tier={row.id}
                  data-highlight={isDefaultMatch ? "true" : undefined}
                  aria-current={isDefaultMatch ? "true" : undefined}
                >
                  <th scope="row">
                    {tPage(`cogganChart.tiers.${row.id}.name`)}
                    <span className={styles.cellSub}>
                      {tPage(`cogganChart.tiers.${row.id}.sub`)}
                    </span>
                  </th>
                  <td>{formatCogganRange(row["5s"])}</td>
                  <td>{formatCogganRange(row["1m"])}</td>
                  <td>{formatCogganRange(row["5m"])}</td>
                  <td>{formatCogganRange(row.ftp)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className={styles.page} lang="en">
      <JsonLd id="watts-per-kg-structured-data" data={jsonLd} />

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
            <a href="#coggan-chart">{tPage("jumpLinks.cogganChart")}</a>
            <a href="#zwift-categories">{tPage("jumpLinks.zwift")}</a>
            <a href="#improve-wkg">{tPage("jumpLinks.improve")}</a>
            <a href="#faq">{tPage("jumpLinks.faq")}</a>
            <a href="#related">{tPage("jumpLinks.related")}</a>
          </nav>
        </header>

        <WattsPerKgCalculatorClient />

        <section id="coggan-chart" className={styles.section}>
          <div className={styles.sectionHeading}>
            <h2 id="coggan-chart-heading" className={styles.sectionTitle}>
              {tPage("cogganChart.title")}
            </h2>
            <div className={styles.actions}>
              <TrackedLink
                className={styles.textLink}
                href={WATTS_PER_KG_CHART_IMAGE}
                download
                eventName="tool_exported"
                eventProperties={{
                  tool_id: TOOL_ID,
                  output_format: "png",
                }}
              >
                {tPage("cogganChart.downloadPng")}
              </TrackedLink>
              <PrintWattsPerKgChart />
            </div>
          </div>

          <p className={styles.sectionIntro}>{tPage("cogganChart.intro")}</p>

          <h3 id="male-coggan-table-heading" className={styles.subSectionTitle}>
            {tPage("cogganChart.maleTitle")}
          </h3>
          {renderCogganTable("male", "male-coggan-table-heading")}

          <h3
            id="female-coggan-table-heading"
            className={styles.subSectionTitle}
          >
            {tPage("cogganChart.femaleTitle")}
          </h3>
          {renderCogganTable("female", "female-coggan-table-heading")}

          <p className={styles.note}>{tPage("cogganChart.note")}</p>

          <figure className={styles.chartFigure}>
            <Image
              src={WATTS_PER_KG_CHART_IMAGE}
              width={1200}
              height={900}
              loading="lazy"
              sizes="(max-width: 820px) 100vw, 780px"
              alt={tPage("cogganChart.chartAlt")}
              className={styles.chartImage}
            />
            <figcaption className={styles.chartCaption}>
              {tPage("cogganChart.chartCaption")}
            </figcaption>
          </figure>
        </section>

        <section id="zwift-categories" className={styles.section}>
          <h2 id="zwift-categories-heading" className={styles.sectionTitle}>
            {tPage("zwift.title")}
          </h2>
          <p className={styles.sectionIntro}>{tPage("zwift.intro")}</p>

          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="zwift-categories-heading"
          >
            <table
              className={styles.table}
              data-zwift-table="true"
              data-testid="zwift-category-table"
            >
              <caption className="sr-only">{tPage("zwift.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{tPage("zwift.columns.category")}</th>
                  <th scope="col">{tPage("zwift.columns.wkgRange")}</th>
                  <th scope="col" className={styles.textCol}>
                    {tPage("zwift.columns.wattFloor")}
                  </th>
                  <th scope="col" className={styles.textCol}>
                    {tPage("zwift.columns.profile")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {ZWIFT_CATEGORY_BANDS.map((band) => {
                  const isDefaultMatch = band.id === DEFAULT_ZWIFT_CATEGORY;
                  return (
                    <tr
                      key={band.id}
                      data-zwift-cat={band.id}
                      data-highlight={isDefaultMatch ? "true" : undefined}
                      aria-current={isDefaultMatch ? "true" : undefined}
                    >
                      <th scope="row">
                        {tPage(`zwift.rows.${band.id}.label`)}
                      </th>
                      <td>{formatZwiftRange(band)} W/kg</td>
                      <td className={styles.textCell}>
                        {tPage(`zwift.rows.${band.id}.floor`)}
                      </td>
                      <td className={styles.textCell}>
                        {tPage(`zwift.rows.${band.id}.profile`)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={styles.note}>{tPage("zwift.note")}</p>
        </section>

        <section id="improve-wkg" className={styles.section}>
          <h2 className={styles.sectionTitle}>{tPage("improve.title")}</h2>
          <p className={styles.sectionIntro}>{tPage("improve.intro")}</p>

          <div className={styles.formulaGrid}>
            <article className={styles.formulaCard}>
              <h3>{tPage("improve.cards.watts.title")}</h3>
              <p>{tPage("improve.cards.watts.body")}</p>
              <div className={styles.formulaBlock}>
                <div>{tPage("improve.cards.watts.eq1")}</div>
                <div>{tPage("improve.cards.watts.eq2")}</div>
                <div>{tPage("improve.cards.watts.eq3")}</div>
              </div>
            </article>

            <article className={styles.formulaCard}>
              <h3>{tPage("improve.cards.weight.title")}</h3>
              <p>{tPage("improve.cards.weight.body")}</p>
              <div className={styles.formulaBlock}>
                <div>{tPage("improve.cards.weight.eq1")}</div>
                <div>{tPage("improve.cards.weight.eq2")}</div>
                <div>{tPage("improve.cards.weight.eq3")}</div>
              </div>
            </article>
          </div>

          <p className={styles.note}>
            {tPage("improve.footnoteBefore")}
            <Link href="/ftp-calculator" className={styles.inlineLink}>
              {tPage("improve.footnoteFtpLink")}
            </Link>
            {tPage("improve.footnoteMid")}
            <Link href="/power-zones-calculator" className={styles.inlineLink}>
              {tPage("improve.footnoteZonesLink")}
            </Link>
            {tPage("improve.footnoteAfter")}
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
                  location: "watts_per_kg_related",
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
        toolId="power_zones_calculator"
        namespace="powerZonesCalculator.page.promo"
        variant="load"
      />
    </div>
  );
}

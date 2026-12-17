import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type messages from "../../../../../../../packages/messages/docs/en.json";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { JsonLd } from "@/components/JsonLd";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { ToolFaqItem, ToolFaqList } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  schemaLanguage,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import {
  COMBINE_GPX_OG_IMAGE,
  COMBINE_GPX_PATH,
  COMBINE_GPX_RELATED_ROUTES,
} from "@/lib/gpx-combiner";
import { CombineGpxFilesClient } from "./client";
import styles from "./combine-gpx-files.module.css";

type CombineGpxMessages = typeof messages.combineGpxFiles;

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

  const t = await getTranslations({
    locale: "en",
    namespace: "combineGpxFiles",
  });
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${COMBINE_GPX_PATH}`;
  const ogImageUrl = `${siteUrl}${COMBINE_GPX_OG_IMAGE}`;
  const seo = optimizeSeoText({
    locale: "en",
    context: "converter",
    title: t("metadata.title"),
    description: t("metadata.description"),
    optimizeShortDescription: false,
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords: t.raw("metadata.keywords") as string[],
    category: "technology",
    robots: robotsForPublicPath(lang, COMBINE_GPX_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, COMBINE_GPX_PATH),
    },
    openGraph: {
      type: "website",
      locale: openGraphLocale("en"),
      url: pageUrl,
      siteName: "Trainingload.ai",
      title: t("metadata.ogTitle"),
      description: t("metadata.ogDescription"),
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: t("metadata.ogImageAlt"),
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: t("metadata.ogTitle"),
      description: t("metadata.ogDescription"),
      images: [ogImageUrl],
    },
  };
}

export default async function CombineGpxFilesPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const t = await getTranslations({
    locale: "en",
    namespace: "combineGpxFiles",
  });
  const tIntro = await getTranslations({
    locale: "en",
    namespace: "toolIntro",
  });
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${COMBINE_GPX_PATH}`;
  const appId = schemaId(pageUrl, "application");

  const howItWorksSteps = t.raw(
    "page.howItWorksSteps",
  ) as CombineGpxMessages["page"]["howItWorksSteps"];
  const comparisonColumns = t.raw(
    "page.comparisonColumns",
  ) as CombineGpxMessages["page"]["comparisonColumns"];
  const comparisonRows = t.raw(
    "page.comparisonRows",
  ) as CombineGpxMessages["page"]["comparisonRows"];
  const extensionsCards = t.raw(
    "page.extensionsCards",
  ) as CombineGpxMessages["page"]["extensionsCards"];
  const faqs = t.raw("page.faq") as CombineGpxMessages["page"]["faq"];
  const relatedLabels = t.raw(
    "page.related",
  ) as CombineGpxMessages["page"]["related"];

  const structuredData = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: t("jsonLd.name"),
      description: t("jsonLd.description"),
      lang: "en",
      mainEntityId: appId,
      primaryImageUrl: `${siteUrl}${COMBINE_GPX_OG_IMAGE}`,
    }),
    {
      ...webApplicationSchema({
        id: appId,
        url: pageUrl,
        name: t("jsonLd.name"),
        description: t("jsonLd.description"),
        applicationCategory: t("jsonLd.category"),
        featureList: t.raw("jsonLd.features") as string[],
      }),
      "@type": ["SoftwareApplication", "WebApplication"],
      browserRequirements: t("jsonLd.browserRequirements"),
      inLanguage: schemaLanguage("en"),
      isBasedOn: ["https://www.topografix.com/gpx/1/1/"],
    },
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: t("page.home"), item: `${siteUrl}/` },
        { name: t("page.tools"), item: `${siteUrl}/tools` },
        { name: t("page.title"), item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(faqs),
    }),
  ]);

  return (
    <div className={styles.page} lang="en">
      <JsonLd data={structuredData} />
      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav
              aria-label={t("page.breadcrumbAria")}
              className={styles.breadcrumb}
            >
              <Link href="/">{t("page.home")}</Link>
              <span aria-hidden="true">/</span>
              <Link href="/tools">{t("page.tools")}</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{t("page.title")}</span>
            </nav>

            <h1 className={styles.heroTitle}>{t("page.title")}</h1>

            <ToolIntroToggle
              align="center"
              className={styles.heroSubtitle}
              expandLabel={tIntro("expand")}
              collapseLabel={tIntro("collapse")}
            >
              {t("page.subtitle")}
            </ToolIntroToggle>

            <span className={styles.privacyPill}>
              <ShieldCheck aria-hidden="true" className="size-3.5" />
              {t("page.privacyBadge")}
            </span>
          </header>

          <CombineGpxFilesClient />

          <section id="how-it-works" className={styles.section}>
            <h2 className={styles.sectionTitle}>{t("page.howItWorksTitle")}</h2>
            <p className={styles.sectionLead}>{t("page.howItWorksLead")}</p>
            <ol role="list" className={styles.stepsGrid}>
              {howItWorksSteps.map((step, index) => (
                <li key={step.title} className={styles.infoCard}>
                  <span className={styles.cardStepNum}>
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className={styles.cardTitle}>{step.title}</h3>
                  <p className={styles.cardBody}>{step.body}</p>
                </li>
              ))}
            </ol>
          </section>

          <section id="segment-comparison" className={styles.section}>
            <h2
              id="segment-comparison-heading"
              className={styles.sectionTitle}
            >
              {t("page.comparisonTitle")}
            </h2>
            <p className={styles.sectionLead}>{t("page.comparisonLead")}</p>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="segment-comparison-heading"
              className={styles.tableWrapper}
            >
              <table className={styles.comparisonTable}>
                <caption className={styles.srOnly}>
                  {t("page.comparisonTableCaption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{comparisonColumns.criterion}</th>
                    <th scope="col">{comparisonColumns.single}</th>
                    <th scope="col">{comparisonColumns.separate}</th>
                  </tr>
                </thead>
                <tbody>
                  {comparisonRows.map((row) => (
                    <tr key={row.criterion}>
                      <th scope="row">{row.criterion}</th>
                      <td data-label={comparisonColumns.single}>
                        {row.single}
                      </td>
                      <td data-label={comparisonColumns.separate}>
                        {row.separate}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="extensions-preservation" className={styles.section}>
            <h2 className={styles.sectionTitle}>{t("page.extensionsTitle")}</h2>
            <p className={styles.sectionLead}>{t("page.extensionsLead")}</p>
            <div className={styles.cardsGrid}>
              {extensionsCards.map((item, index) => (
                <article key={item.title} className={styles.infoCard}>
                  <span className={styles.cardStepNum}>
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className={styles.cardTitle}>{item.title}</h3>
                  <p className={styles.cardBody}>{item.body}</p>
                </article>
              ))}
            </div>
          </section>

          <section id="faq" className={styles.section}>
            <h2 className={styles.sectionTitle}>{t("page.faqTitle")}</h2>
            <ToolFaqList>
              {faqs.map((item) => (
                <ToolFaqItem key={item.question} question={item.question}>
                  <p>{item.answer}</p>
                </ToolFaqItem>
              ))}
            </ToolFaqList>
          </section>

          <section id="related" className={styles.section}>
            <h2 className={styles.sectionTitle}>{t("page.relatedTitle")}</h2>
            <div className={styles.relatedGrid}>
              {COMBINE_GPX_RELATED_ROUTES.map(([href, labelKey]) => {
                const label = relatedLabels[labelKey];
                return (
                  <TrackedLink
                    key={href}
                    href={href}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href,
                      label,
                      location: "combine_gpx_files_related",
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
        toolId="activity_file_converter"
        namespace="toolExperience.files.promo"
      />
    </div>
  );
}

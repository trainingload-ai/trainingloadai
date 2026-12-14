import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ShieldCheck } from "lucide-react";
import type messages from "../../../../../../../packages/messages/docs/en.json";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { JsonLd } from "@/components/JsonLd";
import { ToolFaqItem } from "@/components/ToolPageLayout";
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
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import { FitToCsvClient } from "./client";
import styles from "./fit-to-csv.module.css";

const FIT_TO_CSV_PATH = "/fit-to-csv";

type FitToCsvPageMessages = typeof messages.fitToCsv.page;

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
  const t = await getTranslations({
    locale: "en",
    namespace: "fitToCsv",
  });
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${FIT_TO_CSV_PATH}`;
  const ogImageUrl = `${siteUrl}/og/converter.png`;
  const seo = optimizeSeoText({
    locale: "en",
    context: "converter",
    title: t("metadata.title"),
    description: t("metadata.description"),
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords: t.raw("metadata.keywords") as string[],
    category: "technology",
    robots: robotsForPublicPath(lang, FIT_TO_CSV_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, FIT_TO_CSV_PATH),
    },
    openGraph: {
      type: "website",
      locale: "en_US",
      url: pageUrl,
      siteName: "Trainingload.ai",
      title: seo.title,
      description: seo.description,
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
      title: seo.title,
      description: seo.description,
      images: [ogImageUrl],
    },
  };
}

export default async function FitToCsvPage() {
  const t = await getTranslations({
    locale: "en",
    namespace: "fitToCsv",
  });
  const page = t.raw("page") as FitToCsvPageMessages;
  const jsonLdFeatures = t.raw("jsonLd.features") as string[];
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${FIT_TO_CSV_PATH}`;
  const appId = schemaId(pageUrl, "application");

  const structuredData = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: t("jsonLd.name"),
      description: t("jsonLd.description"),
      lang: "en",
      mainEntityId: appId,
    }),
    {
      ...webApplicationSchema({
        id: appId,
        url: pageUrl,
        name: t("jsonLd.name"),
        description: t("jsonLd.description"),
        applicationCategory: t("jsonLd.category"),
        featureList: jsonLdFeatures,
      }),
      "@type": "SoftwareApplication",
      browserRequirements: t("jsonLd.browserRequirements"),
      inLanguage: "en",
      isBasedOn: [
        "https://github.com/garmin/fit-javascript-sdk",
        "https://developer.garmin.com/fit/",
      ],
    },
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(page.faq),
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: page.breadcrumb.home, item: `${siteUrl}/` },
        { name: page.breadcrumb.tools, item: `${siteUrl}/tools` },
        { name: page.title, item: pageUrl },
      ],
    }),
  ]);

  return (
    <div className={styles.page}>
      <JsonLd id="fit-to-csv-structured-data" data={structuredData} />
      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav
              aria-label={page.breadcrumb.aria}
              className={styles.breadcrumb}
            >
              <Link href="/">{page.breadcrumb.home}</Link>
              <span aria-hidden="true">/</span>
              <Link href="/tools">{page.breadcrumb.tools}</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{page.title}</span>
            </nav>
            <h1 className={styles.heroTitle}>{page.title}</h1>
            <p className={styles.heroSubtitle}>{page.subtitle}</p>
            <div className={styles.privacyBar}>
              <ShieldCheck
                aria-hidden="true"
                className={`size-4 ${styles.privacyIcon}`}
              />
              <span>{page.privacyBadge}</span>
            </div>
          </header>

          <FitToCsvClient />

          <section id="exported-fields" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {page.exportedFields.title}
            </h2>
            <p className={styles.sectionLead}>{page.exportedFields.lead}</p>
            <div className={styles.refTableWrap}>
              <table className={styles.refTable}>
                <thead>
                  <tr>
                    <th scope="col">{page.exportedFields.columns.field}</th>
                    <th scope="col">{page.exportedFields.columns.fitSource}</th>
                    <th scope="col">{page.exportedFields.columns.unit}</th>
                    <th scope="col">{page.exportedFields.columns.notes}</th>
                  </tr>
                </thead>
                <tbody>
                  {page.exportedFields.items.map((item) => (
                    <tr key={item.field}>
                      <th scope="row">{item.field}</th>
                      <td data-label={page.exportedFields.columns.fitSource}>
                        {item.fitMessage}
                      </td>
                      <td data-label={page.exportedFields.columns.unit}>
                        {item.unit}
                      </td>
                      <td data-label={page.exportedFields.columns.notes}>
                        {item.notes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="how-to-convert" className={styles.section}>
            <h2 className={styles.sectionTitle}>{page.howTo.title}</h2>
            <p className={styles.sectionLead}>{page.howTo.lead}</p>
            <div className={styles.workflowGrid}>
              {page.howTo.cards.map((card) => (
                <article key={card.title} className={styles.workflowCard}>
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                </article>
              ))}
            </div>

            <div className={styles.codeBlockWrap}>
              <div className={styles.codeHeader}>
                <span>{page.howTo.pythonHeader}</span>
                <span>{page.howTo.pythonBadge}</span>
              </div>
              <pre className={styles.codePre}>
                <code>{page.howTo.pythonSnippet}</code>
              </pre>
            </div>
          </section>

          <section id="faq" className={styles.section}>
            <h2 className={styles.sectionTitle}>{page.faqTitle}</h2>
            <div className={styles.faqList}>
              {page.faq.map((item) => (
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

          <section id="related-tools" className={styles.section}>
            <h2 className={styles.sectionTitle}>{page.relatedTitle}</h2>
            <div className={styles.relatedGrid}>
              {page.related.map((link) => (
                <TrackedLink
                  key={link.href}
                  href={link.href}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    href: link.href,
                    label: link.label,
                    location: "fit_to_csv_related",
                  }}
                  className={styles.relatedCard}
                >
                  <span>{link.label}</span>
                  <span aria-hidden="true">→</span>
                </TrackedLink>
              ))}
            </div>
          </section>
        </div>
      </div>

      <CalculatorPromo
        lang="en"
        toolId="activity_file_converter_fit-to-csv"
        namespace="toolExperience.files.promo"
      />
    </div>
  );
}

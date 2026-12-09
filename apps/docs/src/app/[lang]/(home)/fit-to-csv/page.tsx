import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { JsonLd } from "@/components/JsonLd";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import {
  FIT_TO_CSV_FAQS,
  FIT_TO_CSV_FIELD_REFERENCE,
  FIT_TO_CSV_PYTHON_SNIPPET,
  FIT_TO_CSV_RELATED_LINKS,
  FIT_TO_CSV_SEO,
} from "@/lib/fit-to-csv-content";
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

function getSiteUrl() {
  return (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${FIT_TO_CSV_SEO.path}`;
  const ogImageUrl = `${siteUrl}/og/converter.png`;
  const seo = optimizeSeoText({
    locale: "en",
    context: "converter",
    title: FIT_TO_CSV_SEO.title,
    description: FIT_TO_CSV_SEO.description,
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords: [...FIT_TO_CSV_SEO.keywords],
    category: "technology",
    robots: robotsForPublicPath(lang, FIT_TO_CSV_SEO.path),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, FIT_TO_CSV_SEO.path),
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
          alt: "FIT to CSV Converter — Browser-based Garmin FIT to CSV spreadsheet tool",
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
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${FIT_TO_CSV_SEO.path}`;
  const appId = schemaId(pageUrl, "application");

  const structuredData = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: FIT_TO_CSV_SEO.h1,
      description: FIT_TO_CSV_SEO.description,
      lang: "en",
      mainEntityId: appId,
    }),
    {
      ...webApplicationSchema({
        id: appId,
        url: pageUrl,
        name: FIT_TO_CSV_SEO.h1,
        description: FIT_TO_CSV_SEO.description,
        applicationCategory: "UtilitiesApplication",
        featureList: [
          "100% browser-based Garmin, Wahoo, Coros, and Zwift .FIT to CSV conversion with zero upload",
          "Export Records (second-by-second), Laps, and Session summary CSV tables",
          "Preview the first 20 rows and toggle columns, speed/pace units, and metric/imperial outputs",
          "RFC 4180 CSV escaping with UTF-8 BOM for clean Microsoft Excel and pandas imports",
          "Built-in sample FIT activity for instant testing without uploading a file",
        ],
      }),
      "@type": "SoftwareApplication",
      browserRequirements: "A modern web browser with JavaScript enabled",
      inLanguage: "en",
      isBasedOn: [
        "https://github.com/garmin/fit-javascript-sdk",
        "https://developer.garmin.com/fit/",
      ],
    },
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(FIT_TO_CSV_FAQS),
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: "Home", item: `${siteUrl}/` },
        { name: "Tools", item: `${siteUrl}/tools` },
        { name: FIT_TO_CSV_SEO.h1, item: pageUrl },
      ],
    }),
  ]);

  return (
    <div className={styles.page}>
      <JsonLd id="fit-to-csv-structured-data" data={structuredData} />
      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
              <Link href="/">Home</Link>
              <span aria-hidden="true">/</span>
              <Link href="/tools">Tools</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{FIT_TO_CSV_SEO.h1}</span>
            </nav>
            <h1 className={styles.heroTitle}>{FIT_TO_CSV_SEO.h1}</h1>
            <p className={styles.heroSubtitle}>{FIT_TO_CSV_SEO.subtitle}</p>
            <div className={styles.privacyBar}>
              <ShieldCheck
                aria-hidden="true"
                className={`size-4 ${styles.privacyIcon}`}
              />
              <span>{FIT_TO_CSV_SEO.privacyBadge}</span>
            </div>
          </header>

          <FitToCsvClient />

          <section id="exported-fields" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              What Data Is Exported From a Garmin .FIT File?
            </h2>
            <p className={styles.sectionLead}>
              Binary <code>.FIT</code> activity files from Garmin, Wahoo, Coros,
              and Zwift store telemetry across separate message tables. This
              converter decodes high-resolution enhanced fields, converts
              32-bit GPS semicircles into decimal degrees, and exports clean
              tabular columns ready for spreadsheets and data notebooks.
            </p>
            <div className={styles.refTableWrap}>
              <table className={styles.refTable}>
                <thead>
                  <tr>
                    <th scope="col">CSV Field</th>
                    <th scope="col">FIT Source</th>
                    <th scope="col">Export Unit</th>
                    <th scope="col">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {FIT_TO_CSV_FIELD_REFERENCE.map((item) => (
                    <tr key={item.field}>
                      <th scope="row">{item.field}</th>
                      <td data-label="FIT Source">{item.fitMessage}</td>
                      <td data-label="Export Unit">{item.unit}</td>
                      <td data-label="Notes">{item.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="how-to-convert" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              How to Convert FIT to CSV for Excel, Google Sheets, or Python
            </h2>
            <p className={styles.sectionLead}>
              Choose the table granularity and units that fit your downstream
              workflow—from quick Excel lap splits to multi-file pandas
              analysis in Python.
            </p>
            <div className={styles.workflowGrid}>
              <article className={styles.workflowCard}>
                <h3>1. Open directly in Microsoft Excel</h3>
                <p>
                  Every CSV download includes a UTF-8 BOM prefix (
                  <code>\uFEFF</code>) and RFC 4180 quoting. Double-click the
                  downloaded <code>.csv</code> file in Excel on Windows or macOS
                  to open timestamps, heart rate, power, and pace columns
                  without running the text import wizard.
                </p>
              </article>
              <article className={styles.workflowCard}>
                <h3>2. Import into Google Sheets</h3>
                <p>
                  In Google Sheets, use{" "}
                  <strong>File → Import → Upload</strong> and keep automatic
                  separator detection. Select <code>min/km</code> or{" "}
                  <code>min/mi</code> if you want human-readable pace splits, or{" "}
                  <code>km/h</code> / <code>m/s</code> for numeric charts and
                  formulas.
                </p>
              </article>
              <article className={styles.workflowCard}>
                <h3>3. Analyze in Python (pandas)</h3>
                <p>
                  Keep speed in <code>m/s</code> and distance in metric units
                  for clean numeric columns, or load multiple <code>.fit</code>{" "}
                  files at once and click{" "}
                  <strong>Download Combined CSV</strong> to get a single
                  DataFrame tagged by <code>source_file</code>.
                </p>
              </article>
            </div>

            <div className={styles.codeBlockWrap}>
              <div className={styles.codeHeader}>
                <span>Python — pandas.read_csv() quick start</span>
                <span>UTF-8 CSV</span>
              </div>
              <pre className={styles.codePre}>
                <code>{FIT_TO_CSV_PYTHON_SNIPPET}</code>
              </pre>
            </div>
          </section>

          <section id="faq" className={styles.section}>
            <h2 className={styles.sectionTitle}>Frequently Asked Questions</h2>
            <div className={styles.faqList}>
              {FIT_TO_CSV_FAQS.map((item) => (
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
            <h2 className={styles.sectionTitle}>
              Related FIT &amp; Activity File Tools
            </h2>
            <div className={styles.relatedGrid}>
              {FIT_TO_CSV_RELATED_LINKS.map((link) => (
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

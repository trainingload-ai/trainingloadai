import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type messages from "../../../../../../../packages/messages/docs/en.json";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { JsonLd } from "@/components/JsonLd";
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
  FIT_REPAIR_OG_IMAGE,
  FIT_REPAIR_PATH,
  FIT_REPAIR_RELATED_ROUTES,
} from "@/lib/fit-repair";
import { FitFileRepairClient } from "./client";
import styles from "./fit-file-repair.module.css";

type FitFileRepairMessages = typeof messages.fitFileRepair;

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
    namespace: "fitFileRepair",
  });
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${FIT_REPAIR_PATH}`;
  const ogImageUrl = `${siteUrl}${FIT_REPAIR_OG_IMAGE}`;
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
    robots: robotsForPublicPath(lang, FIT_REPAIR_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, FIT_REPAIR_PATH),
    },
    openGraph: {
      type: "website",
      locale: openGraphLocale("en"),
      url: pageUrl,
      siteName: "Trainingload.ai",
      title: t("metadata.openGraph.title"),
      description: t("metadata.openGraph.description"),
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: t("metadata.openGraph.imageAlt"),
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: t("metadata.openGraph.title"),
      description: t("metadata.openGraph.description"),
      images: [ogImageUrl],
    },
  };
}

export default async function FitFileRepairPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const t = await getTranslations({
    locale: "en",
    namespace: "fitFileRepair",
  });
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${FIT_REPAIR_PATH}`;
  const appId = schemaId(pageUrl, "application");

  const howItWorksSteps = t.raw(
    "page.howItWorksSteps",
  ) as FitFileRepairMessages["page"]["howItWorksSteps"];
  const commonErrorsRows = t.raw(
    "page.commonErrorsRows",
  ) as FitFileRepairMessages["page"]["commonErrorsRows"];
  const faqs = t.raw("page.faq") as FitFileRepairMessages["page"]["faq"];
  const relatedLabels = t.raw(
    "page.related",
  ) as FitFileRepairMessages["page"]["related"];

  const structuredData = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: t("jsonLd.name"),
      description: t("jsonLd.description"),
      lang: "en",
      mainEntityId: appId,
      primaryImageUrl: `${siteUrl}${FIT_REPAIR_OG_IMAGE}`,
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
      isBasedOn: [
        "https://github.com/garmin/fit-javascript-sdk",
        "https://developer.garmin.com/fit/",
      ],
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
      <JsonLd id="fit-file-repair-structured-data" data={structuredData} />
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

            <div className={styles.titleRow}>
              <h1 className={styles.heroTitle}>{t("page.title")}</h1>
              <span className={styles.privacyPill}>
                <ShieldCheck aria-hidden="true" className="size-4" />
                {t("page.privacyBadge")}
              </span>
            </div>

            <p className={styles.heroSubtitle}>{t("page.subtitle")}</p>

            <nav
              aria-label={t("page.jumpLinksAria")}
              className={styles.jumpLinks}
            >
              <a href="#repair-tool">{t("page.jumpLinks.tool")}</a>
              <a href="#how-it-works">{t("page.jumpLinks.howItWorks")}</a>
              <a href="#common-errors">{t("page.jumpLinks.commonErrors")}</a>
              <a href="#faq">{t("page.jumpLinks.faq")}</a>
              <a href="#related">{t("page.jumpLinks.related")}</a>
            </nav>
          </header>

          <FitFileRepairClient />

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

          <section id="common-errors" className={styles.section}>
            <h2 id="common-errors-heading" className={styles.sectionTitle}>
              {t("page.commonErrorsTitle")}
            </h2>
            <p className={styles.sectionLead}>{t("page.commonErrorsLead")}</p>
            <div
              className={styles.tableScroll}
              tabIndex={0}
              role="region"
              aria-labelledby="common-errors-heading"
            >
              <table className={styles.refTable}>
                <caption className={styles.srOnly}>
                  {t("page.commonErrorsCaption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t("page.commonErrorsColumns.error")}</th>
                    <th scope="col">{t("page.commonErrorsColumns.cause")}</th>
                    <th scope="col">{t("page.commonErrorsColumns.fix")}</th>
                    <th scope="col">
                      {t("page.commonErrorsColumns.platforms")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {commonErrorsRows.map((row) => (
                    <tr key={row.error}>
                      <th scope="row">{row.error}</th>
                      <td data-label={t("page.commonErrorsColumns.cause")}>
                        {row.cause}
                      </td>
                      <td data-label={t("page.commonErrorsColumns.fix")}>
                        {row.fix}
                      </td>
                      <td data-label={t("page.commonErrorsColumns.platforms")}>
                        {row.platforms}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="faq" className={styles.section}>
            <h2 className={styles.sectionTitle}>{t("page.faqTitle")}</h2>
            <ToolFaqList>
              {faqs.map((item, index) => (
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
            <h2 className={styles.sectionTitle}>{t("page.relatedTitle")}</h2>
            <div className={styles.relatedGrid}>
              {FIT_REPAIR_RELATED_ROUTES.map(([href, labelKey]) => {
                const label = relatedLabels[labelKey];
                return (
                  <TrackedLink
                    key={href}
                    href={href}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href,
                      label,
                      location: "fit_file_repair_related",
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

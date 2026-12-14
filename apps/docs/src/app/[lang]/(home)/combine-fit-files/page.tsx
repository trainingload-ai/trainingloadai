import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type messages from "../../../../../../../packages/messages/docs/en.json";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { JsonLd } from "@/components/JsonLd";
import { ToolFaqItem, ToolFaqList } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  isEnglishOnlyIndexedPath,
  localePrefix,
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
import { HOME_OPEN_GRAPH_IMAGE_PATH } from "@/lib/social-metadata";
import {
  COMBINE_FIT_PATH,
  COMBINE_FIT_RELATED_ROUTES,
} from "@/lib/fit-combiner";
import { CombineFitFilesClient } from "./client";
import styles from "./combine-fit-files.module.css";

type CombineFitMessages = typeof messages.combineFitFiles;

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
    namespace: "combineFitFiles",
  });
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${COMBINE_FIT_PATH}`;
  const ogImageUrl = `${siteUrl}${HOME_OPEN_GRAPH_IMAGE_PATH}`;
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
    robots: robotsForPublicPath(lang, COMBINE_FIT_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, COMBINE_FIT_PATH),
    },
    openGraph: {
      type: "website",
      locale: openGraphLocale("en"),
      url: pageUrl,
      siteName: "Trainingload.ai",
      title: seo.title,
      description: seo.description,
      images: [
        {
          url: ogImageUrl,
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

export default async function CombineFitFilesPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const t = await getTranslations({
    locale: "en",
    namespace: "combineFitFiles",
  });
  const prefix = localePrefix(lang);
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${COMBINE_FIT_PATH}`;
  const appId = schemaId(pageUrl, "application");

  const useCases = t.raw(
    "page.useCases",
  ) as CombineFitMessages["page"]["useCases"];
  const howItWorksSteps = t.raw(
    "page.howItWorksSteps",
  ) as CombineFitMessages["page"]["howItWorksSteps"];
  const faqs = t.raw("page.faq") as CombineFitMessages["page"]["faq"];
  const relatedLabels = t.raw(
    "page.related",
  ) as CombineFitMessages["page"]["related"];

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
      <JsonLd data={structuredData} />
      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav
              aria-label={t("page.breadcrumbAria")}
              className={styles.breadcrumb}
            >
              <a href={`${prefix}/`}>{t("page.home")}</a>
              <span aria-hidden="true">/</span>
              <a href={`${prefix}/tools`}>{t("page.tools")}</a>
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
          </header>

          <CombineFitFilesClient />

          <section id="when-to-combine" className={styles.section}>
            <h2 className={styles.sectionTitle}>{t("page.useCasesTitle")}</h2>
            <p className={styles.sectionLead}>{t("page.useCasesLead")}</p>
            <div className={styles.cardsGrid}>
              {useCases.map((item, index) => (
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

          <section id="how-it-works" className={styles.section}>
            <h2 className={styles.sectionTitle}>{t("page.howItWorksTitle")}</h2>
            <p className={styles.sectionLead}>{t("page.howItWorksLead")}</p>
            <ol role="list" className={styles.cardsGrid}>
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
              {COMBINE_FIT_RELATED_ROUTES.map(([href, labelKey]) => {
                const label = relatedLabels[labelKey];
                const resolvedHref = isEnglishOnlyIndexedPath(href)
                  ? href
                  : `${prefix}${href}`;
                return (
                  <TrackedLink
                    key={href}
                    href={resolvedHref}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href: resolvedHref,
                      label,
                      location: "combine_fit_files_related",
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

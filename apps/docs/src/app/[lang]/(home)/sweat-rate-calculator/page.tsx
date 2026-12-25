import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { TrackedLink } from "@/components/TrackedLink";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import {
  SWEAT_RATE_OG_IMAGE,
  SWEAT_RATE_PATH,
} from "@/lib/sweat-rate";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  FREE_WEB_OFFER,
  breadcrumbSchema,
  faqPageSchema,
  normalizeFeatureList,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import styles from "@/components/calculators/race-physiology-tool.module.css";
import { SweatRateCalculatorClient } from "./client";

type ExplanationCard = {
  id: string;
  title: string;
  body: string;
};

type RelatedItem = {
  href: string;
  label: string;
};

type FaqItem = {
  question: string;
  answer: string;
};

const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const PAGE_URL = `${SITE_URL}${SWEAT_RATE_PATH}`;
const TOOL_ID = "sweat_rate_calculator";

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
    namespace: "sweatRateCalculator.metadata",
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
  const ogImageUrl = `${SITE_URL}${SWEAT_RATE_OG_IMAGE}`;

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, SWEAT_RATE_PATH),
    alternates: {
      canonical: PAGE_URL,
      languages: absoluteAlternatesForPath(SITE_URL, SWEAT_RATE_PATH),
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

export default async function SweatRateCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();
  setRequestLocale(lang);

  const [tJsonLd, tPage, tIntro] = await Promise.all([
    getTranslations({
      locale: "en",
      namespace: "sweatRateCalculator.jsonLd",
    }),
    getTranslations({
      locale: "en",
      namespace: "sweatRateCalculator.page",
    }),
    getTranslations({
      locale: "en",
      namespace: "toolIntro",
    }),
  ]);

  const explanationCards =
    (tPage.raw("explanation.cards") as ExplanationCard[]) ?? [];
  const relatedItems = (tPage.raw("related.items") as RelatedItem[]) ?? [];
  const faqItems = (tPage.raw("faq.items") as FaqItem[]) ?? [];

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
      primaryImageUrl: `${SITE_URL}${SWEAT_RATE_OG_IMAGE}`,
    }),
    webApplicationSchema({
      id: appId,
      url: PAGE_URL,
      name: h1,
      description: tJsonLd("description"),
      applicationCategory: tJsonLd("applicationCategory"),
      offers: FREE_WEB_OFFER,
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
      <JsonLd id="sweat-rate-structured-data" data={jsonLd} />

      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav
              className={styles.breadcrumb}
              aria-label={tPage("breadcrumbAria")}
            >
              <Link href="/">{tJsonLd("breadcrumb.home")}</Link>
              <span aria-hidden="true">/</span>
              <Link href="/tools">{tJsonLd("breadcrumb.tools")}</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{tJsonLd("breadcrumb.current")}</span>
            </nav>
            <h1 className={styles.heroTitle}>{h1}</h1>
            <ToolIntroToggle
              align="center"
              className={styles.heroSubtitle}
              expandLabel={tIntro("expand")}
              collapseLabel={tIntro("collapse")}
            >
              {tPage("subtitle")}
            </ToolIntroToggle>
          </header>

          <SweatRateCalculatorClient />

        <section id="sweat-test-protocol" className={styles.section}>
          <h2 className={styles.sectionTitle}>{tPage("explanation.title")}</h2>
          <p className={styles.sectionLead}>{tPage("explanation.lead")}</p>

          <div className={styles.explainGrid}>
            {explanationCards.map((card) => (
              <article key={card.id} className={styles.explainCard}>
                <h3>{card.title}</h3>
                <p>{card.body}</p>
              </article>
            ))}
          </div>

          <div className={styles.formulaBox}>
            <span className={styles.formulaLabel}>
              {tPage("explanation.formulaLabel")}
            </span>
            <div>{tPage("explanation.formulaSweat")}</div>
            <div>{tPage("explanation.formulaRate")}</div>
            <div>{tPage("explanation.formulaTargets")}</div>
          </div>
        </section>

        <section id="related" className={styles.section}>
          <h2 className={styles.sectionTitle}>{tPage("related.title")}</h2>
          <div className={styles.relatedGrid}>
            {relatedItems.map(({ href, label }) => (
              <TrackedLink
                key={href}
                href={href}
                className={styles.relatedLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: TOOL_ID,
                  location: "sweat_rate_related",
                  href,
                  label,
                }}
              >
                <span>{label}</span>
                <span aria-hidden="true">→</span>
              </TrackedLink>
            ))}
          </div>
        </section>

        <section
          id="faq"
          aria-labelledby="sweat-rate-faq"
          className={styles.section}
        >
          <h2 id="sweat-rate-faq" className={styles.sectionTitle}>
            {tPage("faq.title")}
          </h2>
          <div className={styles.faqGrid}>
            {faqItems.map((item) => (
              <details key={item.question} className={styles.faqItem}>
                <summary className={styles.faqSummary}>
                  <span>{item.question}</span>
                  <span aria-hidden="true" className={styles.faqToggleIcon}>
                    +
                  </span>
                </summary>
                <p className={styles.faqAnswer}>{item.answer}</p>
              </details>
            ))}
          </div>
        </section>
        </div>
      </div>

      <section className={styles.ctaBand} aria-labelledby="sweat-rate-cta">
        <div className={styles.ctaInner}>
          <div className={styles.ctaCopy}>
            <h2 id="sweat-rate-cta" className={styles.ctaTitle}>
              {tPage("cta.title")}
            </h2>
            <p className={styles.ctaBody}>{tPage("cta.body")}</p>
          </div>
          <div className={styles.ctaActions}>
            <TrackedLink
              href="https://app.trainingload.ai/en"
              className={styles.ctaButton}
              eventName="marketing_cta_clicked"
              eventProperties={{
                tool_id: TOOL_ID,
                location: "sweat_rate_footer_cta",
              }}
            >
              <span>{tPage("cta.button")}</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </TrackedLink>
            <p className={styles.ctaNote}>{tPage("cta.note")}</p>
          </div>
        </div>
      </section>
    </div>
  );
}

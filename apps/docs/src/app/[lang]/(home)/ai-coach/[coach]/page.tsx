import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  Activity,
  ArrowRight,
  CalendarRange,
  Flag,
  Gauge,
  Plus,
  Watch,
  Zap,
} from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import { TopographicContourBackdrop } from "@/components/endurance-hub/EnduranceHubPrimitives";
import { AiCoachHeroCard } from "@/components/ai-coach-sport/AiCoachHeroCard";
import { AiCoachProductShowcase } from "@/components/ai-coach-sport/AiCoachProductShowcase";
import { AiCoachPlatformIcon } from "@/components/ai-coach-sport/AiCoachSportIcons";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  robotsForPublicPath,
  withLocalePath,
} from "@/lib/locale-url";
import { i18n } from "@/lib/i18n";
import {
  AI_COACH_SPORT_PLATFORMS,
  aiCoachSlugs,
  isAiCoachSlug,
  type AiCoachPage,
  type AiCoachPageLabels,
  type AiCoachSlug,
} from "@/lib/ai-coach-pages";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import styles from "@/components/ai-coach-sport/ai-coach-sport.module.css";
import { cn } from "@/lib/utils";

function getSiteUrl() {
  const raw = process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  return raw.replace(/\/+$/, "");
}

export function generateStaticParams() {
  return i18n.languages.flatMap((lang) =>
    aiCoachSlugs.map((coach) => ({ lang, coach })),
  );
}

async function getCoachPage(lang: string, coach: string) {
  if (!isAiCoachSlug(coach)) notFound();
  const t = await getTranslations({ locale: lang, namespace: "aiCoachPages" });
  return {
    slug: coach as AiCoachSlug,
    labels: t.raw("labels") as AiCoachPageLabels,
    page: t.raw(`pages.${coach}`) as AiCoachPage,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; coach: string }>;
}): Promise<Metadata> {
  const { lang, coach } = await params;
  const siteUrl = getSiteUrl();
  const { page } = await getCoachPage(lang, coach);
  const routePath = `/ai-coach/${page.slug}`;
  const canonical = absoluteLocalizedUrl(siteUrl, lang, routePath);

  return {
    title: page.metaTitle,
    description: page.metaDescription,
    keywords: page.keywords,
    alternates: {
      canonical,
      languages: absoluteAlternatesForPath(siteUrl, routePath),
    },
    openGraph: {
      title: page.metaTitle,
      description: page.metaDescription,
      type: "website",
      locale: openGraphLocale(lang),
      siteName: "TrainingLoad.ai",
      url: canonical,
    },
    twitter: {
      card: "summary_large_image",
      title: page.metaTitle,
      description: page.metaDescription,
    },
    robots: robotsForPublicPath(lang, routePath),
  };
}

const BENTO_ICONS = {
  "running-coach": [CalendarRange, Activity, Flag],
  "cycling-coach": [Gauge, Zap, Watch],
} as const;

export default async function AiCoachSportPage({
  params,
}: {
  params: Promise<{ lang: string; coach: string }>;
}) {
  const { lang, coach } = await params;
  setRequestLocale(lang);

  const siteUrl = getSiteUrl();
  const { slug, labels, page } = await getCoachPage(lang, coach);
  const routePath = `/ai-coach/${page.slug}`;
  const appUrl = `https://app.trainingload.ai/${lang}/ai-coach?from=docs-${page.slug}&intent=${page.slug}`;
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, routePath);
  const appId = schemaId(pageUrl, "application");
  const webpageId = schemaId(pageUrl, "webpage");
  const bentoIcons = BENTO_ICONS[slug];
  const platforms = AI_COACH_SPORT_PLATFORMS[slug];

  const jsonLd = schemaGraph([
    webApplicationSchema({
      id: appId,
      url: appUrl,
      name: "TrainingLoad.ai",
      description: page.metaDescription,
      applicationCategory: "HealthApplication",
      featureList: page.bentoItems.map((item) => item.title),
    }),
    {
      ...webPageSchema({
        id: webpageId,
        url: pageUrl,
        name: page.metaTitle.replace(/\s*\|\s*Training[Ll]oad\.ai$/i, ""),
        description: page.metaDescription,
        lang,
        mainEntityId: appId,
      }),
      about: { "@id": appId },
    },
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: labels.home, item: absoluteLocalizedUrl(siteUrl, lang, "/") },
        {
          name: labels.aiCoach,
          item: absoluteLocalizedUrl(siteUrl, lang, "/ai-coach"),
        },
        { name: page.sport, item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(
        page.faq.map(([question, answer]) => ({ question, answer })),
      ),
    }),
  ]);

  return (
    <div className={styles.page} data-coach-sport={slug}>
      <JsonLd id={`${page.slug}-structured-data`} data={jsonLd} />

      {/* Screen 1: Minimalist Marketing Hero */}
      <header className={styles.hero} data-coach-screen="hero">
        <TopographicContourBackdrop />
        <div className={cn(styles.shell, styles.heroGrid)}>
          <div>
            <nav aria-label={labels.breadcrumbAria} className={styles.breadcrumb}>
              <Link href={withLocalePath(lang, "/")}>{labels.home}</Link>
              <span aria-hidden="true">/</span>
              <Link href={withLocalePath(lang, "/ai-coach")}>
                {labels.aiCoach}
              </Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{page.sport}</span>
            </nav>

            <h1 className={styles.heroTitle}>{page.title}</h1>
            <p className={styles.heroSubtitle}>{page.subtitle}</p>

            <div className={styles.heroActions}>
              <Link href={appUrl} className={styles.primaryButton}>
                <span>{page.primaryCta}</span>
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </Link>
              <Link
                href={withLocalePath(lang, "/ai-coach")}
                className={styles.parentLink}
              >
                <span>{page.parentLinkLabel}</span>
                <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
              </Link>
            </div>
          </div>

          <AiCoachHeroCard
            card={page.heroCard}
            labels={labels}
            repetitions={slug === "running-coach" ? 4 : 3}
          />
        </div>
      </header>

      {/* Screen 2 (surface-band): 3 Sport-Specific Pain-Point Bento Cards */}
      <section
        aria-labelledby="coach-scenarios-heading"
        data-coach-screen="bento"
        className={cn(styles.section, styles.band)}
      >
        <div className={styles.shell}>
          <div className={styles.sectionHeader}>
            <h2 id="coach-scenarios-heading" className={styles.sectionTitle}>
              {page.bentoTitle}
            </h2>
            <p className={styles.sectionCopy}>{page.bentoSubtitle}</p>
          </div>

          <div className={styles.bentoGrid}>
            {page.bentoItems.map((item, index) => {
              const Icon = bentoIcons[index];
              return (
                <article key={item.title} className={styles.bentoCard}>
                  <h3 className={styles.bentoCardTitle}>
                    <Icon aria-hidden="true" className={styles.bentoIcon} />
                    {item.title}
                  </h3>
                  <p className={styles.bentoCardBody}>{item.body}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Screen 3 (Primary Surface): Real Dark/Light Product Screenshots */}
      <section
        aria-labelledby="coach-product-heading"
        data-coach-screen="showcase"
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className={styles.sectionHeaderCentered}>
            <h2 id="coach-product-heading" className={styles.sectionTitle}>
              {page.showcaseTitle}
            </h2>
            <p className={styles.sectionCopy}>{page.showcaseSubtitle}</p>
          </div>

          <AiCoachProductShowcase
            lang={lang}
            tabAriaLabel={labels.showcaseTabAria}
            coachTabLabel={labels.showcaseCoachTab}
            calendarTabLabel={labels.showcaseCalendarTab}
            coachAlt={page.showcaseCoachAlt}
            calendarAlt={page.showcaseCalendarAlt}
          />
        </div>
      </section>

      {/* Screen 4 (surface-band): Platform Sync Strip + TrainingLoad.ai MCP & Internal Links */}
      <section
        aria-labelledby="coach-platforms-heading"
        data-coach-screen="platforms"
        className={cn(styles.section, styles.band)}
      >
        <div className={styles.shell}>
          <h2 id="coach-platforms-heading" className={styles.worksWith}>
            {page.platformsEyebrow}
          </h2>

          <ul translate="no" className={styles.platformStrip}>
            {platforms.map((platform) => (
              <li key={platform.id} className={styles.platformItem}>
                <AiCoachPlatformIcon id={platform.id} />
                <span>{platform.name}</span>
              </li>
            ))}
          </ul>

          <p className={styles.platformsNote}>{page.platformsNote}</p>

          <div className={styles.crossLinks}>
            <p className={styles.mcpRow}>
              {page.mcpLine}{" "}
              <Link
                href={withLocalePath(lang, "/features/mcp")}
                className={styles.inlineLink}
              >
                <span>{page.mcpLinkLabel}</span>
                <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
              </Link>
            </p>

            <nav aria-label={page.sport} className={styles.relatedRow}>
              {page.relatedLinks.map((item) => (
                <Link
                  key={item.href}
                  href={withLocalePath(lang, item.href)}
                  className={styles.relatedLink}
                >
                  <span>{item.label}</span>
                  <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
                </Link>
              ))}
            </nav>
          </div>
        </div>
      </section>

      {/* Screen 5 (Primary Surface): Collapsible 5-Question FAQ + Centered Closing CTA */}
      <section
        id="faq"
        aria-labelledby="coach-faq-heading"
        data-coach-screen="faq"
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className={styles.faqWrap}>
            <h2
              id="coach-faq-heading"
              className={cn(styles.sectionTitle, "text-center")}
            >
              {page.faqTitle}
            </h2>

            <div className={styles.faqList}>
              {page.faq.map(([question, answer]) => (
                <details key={question} className={styles.faqItem}>
                  <summary className={styles.faqSummary}>
                    <span>{question}</span>
                    <Plus
                      aria-hidden="true"
                      className={cn("size-4", styles.faqIcon)}
                    />
                  </summary>
                  <p className={styles.faqAnswer}>{answer}</p>
                </details>
              ))}
            </div>
          </div>

          <div className={styles.closing} data-coach-screen="closing">
            <h2 className={styles.closingTitle}>{page.closingTitle}</h2>
            <p className={styles.closingSubtitle}>{page.closingSubtitle}</p>
            <div className={styles.closingActions}>
              <Link href={appUrl} className={styles.primaryButton}>
                <span>{page.primaryCta}</span>
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

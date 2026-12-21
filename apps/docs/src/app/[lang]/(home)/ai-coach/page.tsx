import { DayMarkerBadges } from "@/components/icons/DayMarkerBadge";
import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { i18n } from "@/lib/i18n";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  robotsForPublicPath,
  withLocalePath,
} from "@/lib/locale-url";
import {
  aiCoachSlugs,
  type AiCoachPage,
  type AiCoachPageLabels,
} from "@/lib/ai-coach-pages";
import {
  AI_COACH_AUTO_PUSH_PLATFORMS,
  AI_COACH_IMPORT_SOURCES,
  AI_COACH_MCP_CLIENTS,
  AI_COACH_MCP_FACTS,
  type AiCoachHubCollectionCopy,
} from "@/lib/ai-coach-hub";
import {
  FREE_WEB_OFFER,
  breadcrumbSchema,
  faqPageSchema,
  itemListSchema,
  openGraphLocale,
  schemaGraph,
  schemaId,
  schemaLanguage,
  webPageSchema,
} from "@/lib/seo-schema";
import { JsonLd } from "@/components/JsonLd";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import {
  EnduranceAiClientGlyph,
  EndurancePlatformBrandIcon,
} from "@/components/endurance-hub/EnduranceHubBrandIcons";
import {
  EnduranceBreadcrumb,
  EnduranceClosingSection,
  EnduranceFaqSection,
  EnduranceProductShowcase,
  TopographicContourBackdrop,
  hubPrimaryButtonClass,
  hubSecondaryButtonClass,
} from "@/components/endurance-hub/EnduranceHubPrimitives";
import { AiCoachScenarioSwitcher } from "@/components/endurance-hub/AiCoachScenarioSwitcher";
import {
  AiMemoryControlStage,
  CoachingStepMicroStage,
} from "@/components/endurance-hub/AiCoachVisualStages";
import styles from "@/components/endurance-hub/endurance-hub.module.css";
import { cn } from "@/lib/utils";

function getSiteUrl() {
  const raw = process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  return raw.replace(/\/+$/, "");
}

export function generateStaticParams() {
  return i18n.languages.map((lang) => ({ lang }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const siteUrl = getSiteUrl();
  const t = await getTranslations({ locale: lang, namespace: "aiCoachPages" });
  const copy = t.raw("collection") as AiCoachHubCollectionCopy;
  const canonical = absoluteLocalizedUrl(siteUrl, lang, "/ai-coach");

  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
    keywords: copy.keywords,
    alternates: {
      canonical,
      languages: absoluteAlternatesForPath(siteUrl, "/ai-coach"),
    },
    openGraph: {
      title: copy.metaTitle,
      description: copy.metaDescription,
      type: "website",
      locale: openGraphLocale(lang),
      url: canonical,
    },
    twitter: {
      card: "summary_large_image",
      title: copy.metaTitle,
      description: copy.metaDescription,
    },
    robots: robotsForPublicPath(lang, "/ai-coach"),
  };
}

export default async function AiCoachCollectionPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  const siteUrl = getSiteUrl();
  const appUrl = `https://app.trainingload.ai/${lang}/ai-coach?from=docs-ai-coach`;
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, "/ai-coach");

  const [t, tScreenshot, tIntro] = await Promise.all([
    getTranslations({ locale: lang, namespace: "aiCoachPages" }),
    getTranslations({ locale: lang, namespace: "docsScreenshot" }),
    getTranslations({ locale: lang, namespace: "toolIntro" }),
  ]);

  const copy = t.raw("collection") as AiCoachHubCollectionCopy;
  const labels = t.raw("labels") as AiCoachPageLabels;
  const rawPages = t.raw("pages") as Record<string, AiCoachPage>;
  const specialistPages = aiCoachSlugs.map((slug) => rawPages[slug]);

  const resolvedScenarios = copy.scenarios.items.map((scenario) => ({
    ...scenario,
    resolvedSpecialistHref: scenario.specialistHref
      ? withLocalePath(lang, scenario.specialistHref)
      : undefined,
  }));

  const appId = schemaId(pageUrl, "software-application");
  const jsonLd = schemaGraph([
    {
      "@type": "SoftwareApplication",
      "@id": appId,
      name: "TrainingLoad.ai AI Endurance Coach",
      url: appUrl,
      description: copy.metaDescription,
      applicationCategory: "HealthApplication",
      operatingSystem: "Web, iOS, macOS, Windows",
      isAccessibleForFree: true,
      offers: FREE_WEB_OFFER,
      inLanguage: schemaLanguage(lang),
      featureList: copy.loop.steps.map((step) => step.title),
    },
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: copy.title,
      description: copy.metaDescription,
      lang,
      type: "WebPage",
      mainEntityId: appId,
    }),
    itemListSchema({
      id: schemaId(pageUrl, "specialist-coaches"),
      items: specialistPages.map((page) => ({
        name: page.metaTitle.replace(/\s*\|\s*Training[Ll]oad\.ai$/i, ""),
        description: page.metaDescription,
        url: absoluteLocalizedUrl(siteUrl, lang, `/ai-coach/${page.slug}`),
      })),
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: copy.faq.map(([question, answer]) => ({
        "@type": "Question",
        name: question,
        acceptedAnswer: {
          "@type": "Answer",
          text: answer,
        },
      })),
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: labels.home, item: absoluteLocalizedUrl(siteUrl, lang, "/") },
        { name: labels.aiCoach, item: pageUrl },
      ],
    }),
  ]);

  return (
    <div className={styles.page}>
      <JsonLd id="ai-coach-hub-structured-data" data={jsonLd} />

      {/* Chapter 1: Hero — Pixel-Aligned with /features Contour Banner + Dual-Device Showcase */}
      <header className={styles.heroHeader} data-hub-section="hero">
        <div className={cn(styles.bleed, styles.heroBanner)}>
          <TopographicContourBackdrop />
          <div className="relative z-10 mx-auto max-w-[1132px] px-4 pt-4 pb-3 text-center sm:px-6 sm:pt-9 sm:pb-5">
            <EnduranceBreadcrumb
              lang={lang}
              ariaLabel={copy.breadcrumbAria}
              homeLabel={labels.home}
              currentLabel={labels.aiCoach}
            />
            <h1 className={styles.heroTitle}>{copy.title}</h1>
            <div className={styles.heroSubtitleWrap}>
              <ToolIntroToggle
                align="center"
                className={styles.heroSubtitle}
                expandLabel={tIntro("expand")}
                collapseLabel={tIntro("collapse")}
              >
                {copy.subtitle}
              </ToolIntroToggle>
            </div>

            <div
              className={cn(
                styles.balancedWrap,
                "mt-5 items-center justify-center gap-2.5 sm:mt-7 sm:gap-3",
              )}
            >
              <Link href={appUrl} className={hubPrimaryButtonClass}>
                <span>{copy.primary}</span>
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </Link>
              <Link
                href={withLocalePath(lang, "/free-ai-workout-review")}
                className={hubSecondaryButtonClass}
              >
                <span>{copy.secondary}</span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                />
              </Link>
            </div>
          </div>
        </div>

        <div className={cn(styles.shell, "relative z-10 mt-8 sm:mt-11")}>
          <div className={cn(styles.heroStage, "text-left")}>
            <div className="relative z-10">
              <EnduranceProductShowcase
                surface="coach"
                lang={lang}
                address="app.trainingload.ai/ai-coach"
                imageAlt={copy.heroScreenshotAlt}
                webLabel={tScreenshot("webPlatform")}
                mobileLabel={tScreenshot("mobilePlatform")}
                priority
                paired
              />
            </div>
          </div>
        </div>
      </header>

      {/* Chapter 2: Tailark Four-Step Visual Flow + Official Brand Icon Dock */}
      <section
        id="how-it-works"
        data-hub-section="loop"
        aria-labelledby="ai-coach-loop-heading"
        className={cn(styles.sectionBlock, styles.shell)}
      >
        <div className="max-w-3xl">
          <div className={styles.eyebrow}>{copy.loop.eyebrow}</div>
          <h2 id="ai-coach-loop-heading" className={styles.sectionTitle}>
            {copy.loop.title}
          </h2>
          <p className={styles.sectionCopy}>{copy.loop.subtitle}</p>
        </div>

        <ol className="relative mt-10 grid gap-5 sm:grid-cols-2 lg:mt-14 lg:grid-cols-4">
          {copy.loop.steps.map((step, index) => (
            <li
              key={step.index}
              data-hub-card="step"
              className={cn(styles.flatCard, "flex min-w-0 flex-col p-5")}
            >
              <div className="mb-4 flex items-center gap-2.5">
                <span
                  className={cn(
                    styles.tabular,
                    "inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground",
                  )}
                >
                  {index + 1}
                </span>
                <span
                  aria-hidden="true"
                  className="h-px flex-1 bg-divider"
                />
              </div>

              <CoachingStepMicroStage
                stepIndex={index}
                confirmLabel={copy.loop.confirmPreviewConfirm}
                discardLabel={copy.loop.confirmPreviewDiscard}
              />

              <h3 className="font-display mt-5 text-base font-bold tracking-[-0.015em] text-foreground">
                {step.title}
              </h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {step.body}
              </p>
            </li>
          ))}
        </ol>

        {/* Clean Frameless Official Brand Dock */}
        <div className="mt-10 flex flex-col gap-5 border-t border-divider pt-7 lg:mt-12 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <span className="text-xs font-semibold text-muted-foreground">
              {copy.loop.autoPushLabel}
            </span>
            <ul className="flex flex-wrap items-center gap-4">
              {AI_COACH_AUTO_PUSH_PLATFORMS.map((platform) => (
                <li
                  key={platform.id}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-foreground"
                >
                  <EndurancePlatformBrandIcon id={platform.id} />
                  <span translate="no">{platform.name}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <span className="text-xs font-medium text-muted-foreground">
              {copy.loop.importLabel}
            </span>
            <ul className="flex flex-wrap items-center gap-3.5">
              {AI_COACH_IMPORT_SOURCES.map((source) => (
                <li
                  key={source.id}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                >
                  <EndurancePlatformBrandIcon
                    id={source.id}
                    className="size-5"
                  />
                  <span translate="no">{source.name}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Chapter 3: Interactive 3-Sport Tab Switcher + affectUI Visual Pipeline Stage */}
      <section
        id="scenarios"
        data-hub-section="scenarios"
        aria-labelledby="ai-coach-scenarios-heading"
        className={cn(styles.sectionBlock, styles.shell)}
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <div className={styles.eyebrow}>{copy.scenarios.eyebrow}</div>
            <h2 id="ai-coach-scenarios-heading" className={styles.sectionTitle}>
              {copy.scenarios.title}
            </h2>
            <p className={styles.sectionCopy}>{copy.scenarios.subtitle}</p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground lg:max-w-md lg:shrink-0 lg:flex-col lg:items-start">
            <span>{copy.scenarios.lifeTagsLabel}</span>
            <DayMarkerBadges labels={copy.scenarios.lifeTags} />
          </div>
        </div>

        <AiCoachScenarioSwitcher
          scenarios={resolvedScenarios}
          tablistLabel={copy.scenarios.eyebrow}
          confirmLabel={copy.loop.confirmPreviewConfirm}
          discardLabel={copy.loop.confirmPreviewDiscard}
          pendingTitle={copy.loop.confirmPreviewTitle}
        />
      </section>

      {/* Chapter 4: Frameless Controllable Memory & Open MCP Split (Zero Outer Gray Boxes) */}
      <section
        id="memory-mcp"
        data-hub-section="memory-mcp"
        aria-labelledby="ai-coach-memory-mcp-heading"
        className={cn(styles.sectionBlock, styles.shell)}
      >
        <div className="max-w-3xl">
          <div className={styles.eyebrow}>{copy.memoryMcp.eyebrow}</div>
          <h2 id="ai-coach-memory-mcp-heading" className={styles.sectionTitle}>
            {copy.memoryMcp.title}
          </h2>
          <p className={styles.sectionCopy}>{copy.memoryMcp.subtitle}</p>
        </div>

        <div className="mt-12 grid gap-12 lg:mt-16 lg:grid-cols-2 lg:gap-16">
          {/* Left: Transparent Memory Control Micro-UI + 3 Ultra-Short Lines */}
          <div className="flex flex-col">
            <div className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {copy.memoryMcp.memory.eyebrow}
            </div>
            <h3 className="font-display mt-2.5 text-xl font-bold tracking-[-0.02em] text-foreground sm:text-2xl">
              {copy.memoryMcp.memory.title}
            </h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {copy.memoryMcp.memory.body}
            </p>

            <div className="mt-6">
              <AiMemoryControlStage
                eyebrow={copy.memoryMcp.memory.eyebrow}
                lang={lang}
              />
            </div>

            <ul className="mt-6 grid gap-2.5">
              {copy.memoryMcp.memory.controls.map((control) => (
                <li
                  key={control.title}
                  className="flex min-w-0 items-center gap-2.5 text-sm text-muted-foreground"
                >
                  <CheckCircle2
                    aria-hidden="true"
                    className="size-4 shrink-0 text-brand-text"
                  />
                  <span className="min-w-0 truncate">
                    <strong className="font-semibold text-foreground">
                      {control.title}
                    </strong>
                    {" — "}
                    {control.detail}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Right: Tailark Dusk Frameless Giant Stats + Clean Endpoint + 10-Client Dock */}
          <div className="flex flex-col lg:border-l lg:border-divider lg:pl-14">
            <div className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {copy.memoryMcp.mcp.eyebrow}
            </div>
            <h3 className="font-display mt-2.5 text-xl font-bold tracking-[-0.02em] text-foreground sm:text-2xl">
              {copy.memoryMcp.mcp.title}
            </h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {copy.memoryMcp.mcp.body}
            </p>

            {/* Tailark Dusk Frameless Giant Stats */}
            <dl className="mt-8 grid grid-cols-2 divide-y divide-divider sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              {(
                [
                  [AI_COACH_MCP_FACTS.tools, copy.memoryMcp.mcp.stats.tools],
                  [
                    AI_COACH_MCP_FACTS.resources,
                    copy.memoryMcp.mcp.stats.resources,
                  ],
                  [
                    AI_COACH_MCP_FACTS.prompts,
                    copy.memoryMcp.mcp.stats.prompts,
                  ],
                  [AI_COACH_MCP_FACTS.scopes, copy.memoryMcp.mcp.stats.scopes],
                ] as const
              ).map(([value, label], index) => (
                <div
                  key={label}
                  className={cn(
                    "py-3 sm:py-0",
                    index > 0 && "sm:pl-5",
                    index < 3 && "sm:pr-4",
                  )}
                >
                  <dd
                    className={cn(
                      styles.tabular,
                      "font-display text-4xl font-bold leading-none tracking-[-0.03em] text-foreground sm:text-[2.75rem]",
                    )}
                  >
                    {value}
                  </dd>
                  <dt className="mt-2 text-xs font-medium text-muted-foreground">
                    {label}
                  </dt>
                </div>
              ))}
            </dl>

            {/* Clean Single-Line Monospace Endpoint */}
            <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-1 border-y border-divider py-3.5 font-mono text-xs text-muted-foreground">
              <span translate="no" className="font-semibold text-foreground">
                {AI_COACH_MCP_FACTS.serverId}
              </span>
              <span aria-hidden="true" className="opacity-40">
                /
              </span>
              <span translate="no" className="break-all">
                {AI_COACH_MCP_FACTS.endpoint}
              </span>
            </div>

            {/* 10 AI Client Official Icon Dock */}
            <ul className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
              {AI_COACH_MCP_CLIENTS.map((client) => (
                <li
                  key={client.id}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <EnduranceAiClientGlyph id={client.id} className="size-4" />
                  <span translate="no">{client.name}</span>
                </li>
              ))}
            </ul>

            <div className="mt-auto pt-8">
              <Link
                href={withLocalePath(lang, "/features/mcp")}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground transition-colors hover:text-brand-text focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span>{copy.memoryMcp.mcp.cta}</span>
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Chapter 5: Calm Frameless Narrow FAQ */}
      <EnduranceFaqSection
        headingId="ai-coach-faq-heading"
        eyebrow={copy.faqEyebrow}
        title={copy.faqTitle}
        subtitle={copy.faqSubtitle}
        items={copy.faq}
        footer={
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-xs font-semibold text-muted-foreground">
            <Link
              href={withLocalePath(lang, "/training-load")}
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.relatedLinks.trainingLoad}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/features")}
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.relatedLinks.features}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/pricing")}
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.relatedLinks.pricing}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        }
      />

      {/* Chapter 6: Frameless Atmospheric Closing Showcase */}
      <EnduranceClosingSection
        eyebrow={copy.closing.eyebrow}
        title={copy.closing.title}
        subtitle={copy.closing.subtitle}
        primaryHref={appUrl}
        primaryLabel={copy.closing.primary}
        secondaryHref={withLocalePath(lang, "/free-ai-workout-review")}
        secondaryLabel={copy.closing.secondary}
        surface="calendar"
        lang={lang}
        address="app.trainingload.ai/calendar"
        imageAlt={copy.closing.screenshotAlt}
        webLabel={tScreenshot("webPlatform")}
        mobileLabel={tScreenshot("mobilePlatform")}
      />
    </div>
  );
}

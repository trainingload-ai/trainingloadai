import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { i18n } from "@/lib/i18n";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  robotsForPublicPath,
  withLocalePath,
} from "@/lib/locale-url";
import {
  TRAINING_LOAD_DEEP_DIVES,
  TRAINING_LOAD_MCP_CLIENTS,
  TRAINING_LOAD_MCP_FACTS,
  type TrainingLoadHubCopy,
} from "@/lib/training-load-hub";
import {
  FREE_WEB_OFFER,
  breadcrumbSchema,
  faqPageSchema,
  openGraphLocale,
  schemaGraph,
  schemaId,
  schemaLanguage,
  webPageSchema,
} from "@/lib/seo-schema";
import { JsonLd } from "@/components/JsonLd";
import { ContentFreshness } from "@/components/ContentFreshness";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { EnduranceAiClientGlyph } from "@/components/endurance-hub/EnduranceHubBrandIcons";
import {
  EnduranceBreadcrumb,
  EnduranceClosingSection,
  EnduranceFaqSection,
  EnduranceProductShowcase,
  TopographicContourBackdrop,
  hubPrimaryButtonClass,
  hubSecondaryButtonClass,
} from "@/components/endurance-hub/EnduranceHubPrimitives";
import {
  LoadTelemetryCard,
  ReadinessSignalCard,
  UnifiedDeviceArrayStage,
} from "@/components/endurance-hub/TrainingLoadVisualStages";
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
  const t = await getTranslations({
    locale: lang,
    namespace: "trainingLoadPage.metadata",
  });
  const keywordsRaw = t.raw("keywords");
  const keywords = Array.isArray(keywordsRaw) ? keywordsRaw : undefined;
  const canonical = absoluteLocalizedUrl(siteUrl, lang, "/training-load");

  return {
    title: t("title"),
    description: t("description"),
    keywords,
    alternates: {
      canonical,
      languages: absoluteAlternatesForPath(siteUrl, "/training-load"),
    },
    openGraph: {
      title: t("title"),
      description: t("description"),
      type: "website",
      locale: openGraphLocale(lang),
      url: canonical,
    },
    twitter: {
      card: "summary_large_image",
      title: t("title"),
      description: t("description"),
    },
    robots: robotsForPublicPath(lang, "/training-load"),
  };
}

export default async function TrainingLoadPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  const siteUrl = getSiteUrl();
  const appUrl = `https://app.trainingload.ai/${lang}?from=docs-training-load`;
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, "/training-load");

  const [t, tCommon, tScreenshot, tIntro] = await Promise.all([
    getTranslations({ locale: lang, namespace: "trainingLoadPage" }),
    getTranslations({ locale: lang, namespace: "commonLinks" }),
    getTranslations({ locale: lang, namespace: "docsScreenshot" }),
    getTranslations({ locale: lang, namespace: "toolIntro" }),
  ]);

  const copy: TrainingLoadHubCopy = {
    metadata: t.raw("metadata") as TrainingLoadHubCopy["metadata"],
    definition: t("definition"),
    ui: t.raw("ui") as TrainingLoadHubCopy["ui"],
    loadModel: t.raw("loadModel") as TrainingLoadHubCopy["loadModel"],
    unifiedSources: t.raw(
      "unifiedSources",
    ) as TrainingLoadHubCopy["unifiedSources"],
    recoveryMatrix: t.raw(
      "recoveryMatrix",
    ) as TrainingLoadHubCopy["recoveryMatrix"],
    faqEyebrow: t("faqEyebrow"),
    faqTitle: t("faqTitle"),
    faqSubtitle: t("faqSubtitle"),
    faq: t.raw("faq") as TrainingLoadHubCopy["faq"],
    faqLinks: t.raw("faqLinks") as TrainingLoadHubCopy["faqLinks"],
    closing: t.raw("closing") as TrainingLoadHubCopy["closing"],
  };

  const appId = schemaId(pageUrl, "software-application");
  const jsonLd = schemaGraph([
    {
      "@type": "SoftwareApplication",
      "@id": appId,
      name: "TrainingLoad.ai Training Load & Recovery Software",
      url: appUrl,
      description: copy.metadata.description,
      applicationCategory: "HealthApplication",
      operatingSystem: "Web, iOS, macOS, Windows",
      isAccessibleForFree: true,
      offers: FREE_WEB_OFFER,
      inLanguage: schemaLanguage(lang),
      featureList: [
        ...copy.loadModel.metrics.map((metric) => metric.name),
        ...copy.loadModel.engineCapabilities.map((cap) => cap.title),
      ],
    },
    {
      ...webPageSchema({
        id: schemaId(pageUrl, "webpage"),
        url: pageUrl,
        name: copy.ui.title,
        description: copy.metadata.description,
        lang,
        type: "WebPage",
        mainEntityId: appId,
      }),
      dateModified: copy.ui.lastUpdatedDate,
    },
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
        {
          name: tCommon("home"),
          item: absoluteLocalizedUrl(siteUrl, lang, "/"),
        },
        { name: copy.ui.breadcrumbLabel, item: pageUrl },
      ],
    }),
  ]);

  return (
    <div className={styles.page}>
      <JsonLd id="training-load-structured-data" data={jsonLd} />

      {/* Chapter 1: Hero — Pixel-Aligned with /features Contour Banner + Dual-Device Showcase */}
      <header className={styles.heroHeader} data-hub-section="hero">
        <div className={cn(styles.bleed, styles.heroBanner)}>
          <TopographicContourBackdrop />
          <div className="relative z-10 mx-auto max-w-[1132px] px-4 pt-4 pb-3 text-center sm:px-6 sm:pt-9 sm:pb-5">
            <EnduranceBreadcrumb
              lang={lang}
              ariaLabel={copy.ui.breadcrumbAria}
              homeLabel={tCommon("home")}
              currentLabel={copy.ui.breadcrumbLabel}
            />
            <h1 className={styles.heroTitle}>{copy.ui.title}</h1>
            <div className={styles.heroSubtitleWrap}>
              <ToolIntroToggle
                align="center"
                className={styles.heroSubtitle}
                expandLabel={tIntro("expand")}
                collapseLabel={tIntro("collapse")}
              >
                {copy.ui.subtitle}
              </ToolIntroToggle>
            </div>

            <div
              className={cn(
                styles.balancedWrap,
                "mt-5 items-center justify-center gap-2.5 sm:mt-7 sm:gap-3",
              )}
            >
              <Link href={appUrl} className={hubPrimaryButtonClass}>
                <span>{copy.ui.primary}</span>
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </Link>
              <Link
                href={withLocalePath(lang, "/training-load-calculator")}
                className={hubSecondaryButtonClass}
              >
                <span>{copy.ui.secondary}</span>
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
                surface="analysis"
                lang={lang}
                address="app.trainingload.ai/overview"
                imageAlt={copy.ui.heroScreenshotAlt}
                webLabel={tScreenshot("webPlatform")}
                mobileLabel={tScreenshot("mobilePlatform")}
                priority
                paired
              />
            </div>
          </div>
        </div>
      </header>

      {/* Chapter 2: Tailark Quartz Visual-75% Telemetry Cards + Compact 6-Chip Analytics Strip */}
      <section
        id="load-model"
        data-hub-section="load-model"
        aria-labelledby="training-load-model-heading"
        className={cn(styles.sectionBlock, styles.shell)}
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <div className={styles.eyebrow}>{copy.loadModel.eyebrow}</div>
            <h2 id="training-load-model-heading" className={styles.sectionTitle}>
              {copy.loadModel.title}
            </h2>
            <p className={styles.sectionCopy}>{copy.definition}</p>
          </div>
          <div
            className={cn(
              styles.tabular,
              "inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground",
            )}
          >
            <span>{copy.loadModel.viewsLabel}</span>
            <span className="inline-flex items-center gap-1 rounded-badge bg-surface px-2.5 py-1 text-foreground">
              {copy.loadModel.views.join(" · ")}
            </span>
          </div>
        </div>

        {/* 3 Single-Layer Borderless Telemetry Cards (CTL / ATL / TSB) */}
        <div className="mt-10 grid gap-5 md:grid-cols-3 lg:mt-12">
          {copy.loadModel.metrics.map((metric) => (
            <LoadTelemetryCard
              key={metric.code}
              code={metric.code}
              name={metric.name}
              description={metric.description}
              rangeHint={metric.rangeHint}
            />
          ))}
        </div>

        {/* Clean Frameless 3-Column Engine Highlights */}
        <ul className="mt-10 grid gap-5 border-t border-divider pt-7 md:grid-cols-3 md:divide-x md:divide-divider lg:mt-12">
          {copy.loadModel.engineCapabilities.map((cap, index) => (
            <li
              key={cap.title}
              className={cn(
                "text-sm leading-6 text-muted-foreground",
                index > 0 && "md:pl-6",
                index < 2 && "md:pr-6",
              )}
            >
              <strong className="font-semibold text-foreground">
                {cap.title}
              </strong>
              {" — "}
              <span>{cap.body}</span>
            </li>
          ))}
        </ul>

        {/* Compact 6-Analytics Chip Bar (Zero 14-Block Text Wall) */}
        <div className="mt-8 flex flex-col gap-4 border-t border-divider pt-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-semibold text-muted-foreground">
              {copy.loadModel.deepDivesLabel}
            </span>
            {TRAINING_LOAD_DEEP_DIVES.map((item) => {
              const info = copy.loadModel.deepDives[item.id];
              return (
                <Link
                  key={item.id}
                  href={withLocalePath(lang, item.href)}
                  title={info.summary}
                  className="inline-flex items-center gap-1 rounded-badge bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span>{info.title}</span>
                  <ArrowUpRight
                    aria-hidden="true"
                    className="size-3 text-muted-foreground"
                  />
                </Link>
              );
            })}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-foreground">
            <Link
              href={withLocalePath(lang, "/blog/what-is-training-load")}
              className="inline-flex items-center gap-1 transition-colors hover:text-brand-text focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.loadModel.guideLinkLabel}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/training-load-calculator")}
              className="inline-flex items-center gap-1 transition-colors hover:text-brand-text focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.loadModel.calculatorLinkLabel}</span>
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* Chapter 3: Frameless Unified Multi-Device Engine + MCP Split (Zero Outer Gray Boxes) */}
      <section
        id="unified-sources"
        data-hub-section="unified-sources"
        aria-labelledby="training-load-sources-heading"
        className={cn(styles.sectionBlock, styles.shell)}
      >
        <div className="max-w-3xl">
          <div className={styles.eyebrow}>{copy.unifiedSources.eyebrow}</div>
          <h2 id="training-load-sources-heading" className={styles.sectionTitle}>
            {copy.unifiedSources.title}
          </h2>
          <p className={styles.sectionCopy}>{copy.unifiedSources.subtitle}</p>
        </div>

        <div className="mt-12 grid gap-12 lg:mt-16 lg:grid-cols-2 lg:gap-16">
          {/* Left: Official Watch & Platform Brand Icon Visual Array */}
          <div className="flex flex-col">
            <div className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {copy.unifiedSources.autoPushLabel}
            </div>
            <h3 className="font-display mt-2.5 text-xl font-bold tracking-[-0.02em] text-foreground sm:text-2xl">
              {copy.unifiedSources.fragmentationTitle}
            </h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {copy.unifiedSources.fragmentationBody}
            </p>

            <div className="mt-6">
              <UnifiedDeviceArrayStage
                autoPushLabel={copy.unifiedSources.autoPushLabel}
                importLabel={copy.unifiedSources.importLabel}
              />
            </div>
          </div>

          {/* Right: Tailark Dusk Frameless Giant Stats + Endpoint + 10-Client Dock */}
          <div className="flex flex-col lg:border-l lg:border-divider lg:pl-14">
            <div className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {copy.unifiedSources.mcpCard.eyebrow}
            </div>
            <h3 className="font-display mt-2.5 text-xl font-bold tracking-[-0.02em] text-foreground sm:text-2xl">
              {copy.unifiedSources.mcpCard.title}
            </h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {copy.unifiedSources.mcpCard.body}
            </p>

            {/* Tailark Dusk Frameless Giant Stats */}
            <dl className="mt-8 grid grid-cols-2 divide-y divide-divider sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              {(
                [
                  [
                    TRAINING_LOAD_MCP_FACTS.tools,
                    copy.unifiedSources.mcpCard.stats.tools,
                  ],
                  [
                    TRAINING_LOAD_MCP_FACTS.resources,
                    copy.unifiedSources.mcpCard.stats.resources,
                  ],
                  [
                    TRAINING_LOAD_MCP_FACTS.prompts,
                    copy.unifiedSources.mcpCard.stats.prompts,
                  ],
                  [
                    TRAINING_LOAD_MCP_FACTS.scopes,
                    copy.unifiedSources.mcpCard.stats.scopes,
                  ],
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
                {TRAINING_LOAD_MCP_FACTS.serverId}
              </span>
              <span aria-hidden="true" className="opacity-40">
                /
              </span>
              <span translate="no" className="break-all">
                {TRAINING_LOAD_MCP_FACTS.endpoint}
              </span>
            </div>

            {/* 10 AI Client Official Icon Dock */}
            <ul className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
              {TRAINING_LOAD_MCP_CLIENTS.map((client) => (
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
                <span>{copy.unifiedSources.mcpCard.cta}</span>
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Chapter 4: 3-State Physiological Readiness Visual Signal Cards (Zero Fake Numbering) */}
      <section
        id="load-recovery-matrix"
        data-hub-section="recovery-matrix"
        aria-labelledby="training-load-matrix-heading"
        className={cn(styles.sectionBlock, styles.shell)}
      >
        <div className="max-w-3xl">
          <div className={styles.eyebrow}>{copy.recoveryMatrix.eyebrow}</div>
          <h2 id="training-load-matrix-heading" className={styles.sectionTitle}>
            {copy.recoveryMatrix.title}
          </h2>
          <p className={styles.sectionCopy}>{copy.recoveryMatrix.subtitle}</p>
        </div>

        {/* Quiet 4-Signal Telemetry Legend */}
        <ul className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
          {copy.recoveryMatrix.signals.map((signal) => (
            <li key={signal.label}>
              <strong className="font-semibold text-foreground">
                {signal.label}
              </strong>
              {" · "}
              {signal.detail}
            </li>
          ))}
        </ul>

        {/* 3 Single-Layer Borderless Readiness Metric Cards (Green / Amber / Blue) */}
        <div className="mt-9 grid gap-5 lg:mt-10 lg:grid-cols-3">
          {copy.recoveryMatrix.states.map((state) => (
            <ReadinessSignalCard
              key={state.id}
              id={state.id}
              badge={state.badge}
              title={state.title}
              loadSignal={state.loadSignal}
              recoverySignal={state.recoverySignal}
              coachAction={state.coachAction}
            />
          ))}
        </div>

        {/* Quiet Inline AI Coach Handoff */}
        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-divider pt-6">
          <p className="text-sm text-muted-foreground">
            <strong className="font-semibold text-foreground">
              {copy.recoveryMatrix.coachHandoffTitle}
            </strong>
            {" — "}
            {copy.recoveryMatrix.coachHandoffBody}
          </p>
          <Link
            href={withLocalePath(lang, "/ai-coach")}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground transition-colors hover:text-brand-text focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span>{copy.recoveryMatrix.coachHandoffCta}</span>
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </section>

      {/* Chapter 5: Calm Frameless Narrow FAQ */}
      <EnduranceFaqSection
        headingId="training-load-faq-heading"
        eyebrow={copy.faqEyebrow}
        title={copy.faqTitle}
        subtitle={copy.faqSubtitle}
        items={copy.faq}
        footer={
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-xs font-semibold text-muted-foreground">
            <Link
              href={withLocalePath(
                lang,
                "/docs/metrics/training-load/training-stress-score",
              )}
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.faqLinks.tssDocs}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/tools")}
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.faqLinks.tools}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/pricing")}
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.faqLinks.pricing}</span>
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
        secondaryHref={withLocalePath(lang, "/features")}
        secondaryLabel={copy.closing.secondary}
        surface="home"
        lang={lang}
        address="app.trainingload.ai/overview"
        imageAlt={copy.closing.screenshotAlt}
        webLabel={tScreenshot("webPlatform")}
        mobileLabel={tScreenshot("mobilePlatform")}
      />

      <div className={cn(styles.shell, "pb-10 text-center")}>
        <ContentFreshness lastUpdated={copy.ui.lastUpdatedDate} />
      </div>
    </div>
  );
}

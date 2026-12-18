import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  ArrowRight,
  ArrowUpRight,
  LockKeyhole,
  PauseCircle,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { i18n } from "@/lib/i18n";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  robotsForPublicPath,
  withLocalePath,
} from "@/lib/locale-url";
import {
  TRAINING_LOAD_AUTO_PUSH_PLATFORMS,
  TRAINING_LOAD_DEEP_DIVES,
  TRAINING_LOAD_IMPORT_SOURCES,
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
import {
  EnduranceAiClientGlyph,
  EndurancePlatformBrandIcon,
} from "@/components/endurance-hub/EnduranceHubBrandIcons";
import {
  EnduranceBreadcrumb,
  EnduranceFaqSection,
  EnduranceProductShowcase,
  TopographicContourBackdrop,
} from "@/components/endurance-hub/EnduranceHubPrimitives";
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

  const [t, tCommon, tScreenshot] = await Promise.all([
    getTranslations({ locale: lang, namespace: "trainingLoadPage" }),
    getTranslations({ locale: lang, namespace: "commonLinks" }),
    getTranslations({ locale: lang, namespace: "docsScreenshot" }),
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

  const metricAccentVars = [
    "var(--chart-fitness)",
    "var(--chart-fatigue)",
    "var(--chart-form)",
  ] as const;

  return (
    <div className={styles.page}>
      <JsonLd id="training-load-structured-data" data={jsonLd} />

      {/* Chapter 1: Hero — One Unmistakable Centerpiece (Zero "Calculator" in H1/Title) */}
      <header className={styles.heroHeader} data-hub-section="hero">
        <TopographicContourBackdrop />
        <div
          className={cn(
            styles.shell,
            "relative z-10 pt-6 text-center sm:pt-12",
          )}
        >
          <EnduranceBreadcrumb
            lang={lang}
            ariaLabel={copy.ui.breadcrumbAria}
            homeLabel={tCommon("home")}
            currentLabel={copy.ui.breadcrumbLabel}
          />
          <h1 className={styles.heroTitle}>{copy.ui.title}</h1>
          <p className={styles.heroSubtitle}>{copy.ui.subtitle}</p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3.5 sm:flex-row">
            <Link
              href={appUrl}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-control bg-brand px-5 py-2.5 text-center text-sm font-bold text-brand-foreground transition-colors hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-auto"
            >
              <span>{copy.ui.primary}</span>
              <ArrowRight aria-hidden="true" className="ml-2 size-4 shrink-0" />
            </Link>
            <Link
              href={withLocalePath(lang, "/training-load-calculator")}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-control bg-secondary px-5 py-2.5 text-center text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-auto"
            >
              <span>{copy.ui.secondary}</span>
              <ArrowUpRight
                aria-hidden="true"
                className="ml-1.5 size-4 shrink-0"
              />
            </Link>
          </div>

          <div className="mx-auto mt-12 max-w-5xl text-left md:mt-16">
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
      </header>

      {/* Chapter 2: Deterministic Load Engine — 3 Minimalist Metric Cards + Calm Link Index */}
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
              "flex items-center gap-2 text-xs font-semibold text-muted-foreground",
            )}
          >
            <span>{copy.loadModel.viewsLabel}:</span>
            <span className="font-bold text-foreground">
              {copy.loadModel.views.join(" · ")}
            </span>
          </div>
        </div>

        {/* 3 Spacious Metric Cards (CTL / ATL / TSB) */}
        <div className="mt-10 grid gap-6 sm:gap-8 lg:mt-14 md:grid-cols-3">
          {copy.loadModel.metrics.map((metric, index) => (
            <article
              key={metric.code}
              className={cn(styles.bentoSurface, "flex flex-col p-7 sm:p-8")}
            >
              <div className="flex items-center justify-between gap-3">
                <span
                  className={cn(
                    styles.tabular,
                    "font-display text-2xl font-bold tracking-tight text-foreground",
                  )}
                >
                  {metric.code}
                </span>
                <span className="text-xs font-semibold text-muted-foreground">
                  {metric.rangeHint}
                </span>
              </div>
              <h3 className="mt-5 text-base font-bold text-foreground">
                {metric.name}
              </h3>
              <p className="mt-2 text-sm leading-7 text-muted-foreground">
                {metric.description}
              </p>
              <div aria-hidden="true" className="mt-auto pt-6">
                <div
                  className="h-1 w-full rounded-full"
                  style={{
                    background: `linear-gradient(90deg, ${metricAccentVars[index]} 0 56%, color-mix(in srgb, ${metricAccentVars[index]} 14%, transparent) 56% 100%)`,
                  }}
                />
              </div>
            </article>
          ))}
        </div>

        {/* Clean 3-Column Editorial Capability Row (No Extra Boxes) */}
        <ul className="mt-10 grid gap-6 md:grid-cols-3 lg:mt-12 lg:gap-8">
          {copy.loadModel.engineCapabilities.map((cap) => (
            <li key={cap.title} className="text-sm leading-7 text-muted-foreground">
              <strong className="block font-semibold text-foreground">
                {cap.title}
              </strong>
              <span>{cap.body}</span>
            </li>
          ))}
        </ul>

        {/* Calm Specialist Deep-Dive Index (6 Analytics Links + Guide + Calculator) */}
        <div className="mt-10 lg:mt-12">
          <div className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
            {copy.loadModel.deepDivesLabel}
          </div>
          <div className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {TRAINING_LOAD_DEEP_DIVES.map((item) => {
              const info = copy.loadModel.deepDives[item.id];
              return (
                <Link
                  key={item.id}
                  href={withLocalePath(lang, item.href)}
                  className="group flex items-start justify-between gap-3 py-1.5 transition-colors hover:text-brand-strong focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <div>
                    <div className="text-sm font-bold text-foreground group-hover:text-brand-strong">
                      {info.title}
                    </div>
                    <p className="mt-0.5 text-xs leading-6 text-muted-foreground">
                      {info.summary}
                    </p>
                  </div>
                  <ArrowUpRight
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-brand-strong"
                  />
                </Link>
              );
            })}
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-bold text-foreground">
            <Link
              href={withLocalePath(lang, "/blog/what-is-training-load")}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-brand-strong focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.loadModel.guideLinkLabel}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/training-load-calculator")}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-brand-strong focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.loadModel.calculatorLinkLabel}</span>
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* Chapter 3: One Unified Engine Across Devices + MCP Hub — Airy 2-Column Split */}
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

        <div className="mt-10 grid gap-7 lg:mt-14 lg:grid-cols-2 lg:gap-12">
          {/* Left: Unified Multi-Device Sources (Flat, Zero Nested Cards) */}
          <article className={cn(styles.bentoSurface, "flex flex-col p-7 sm:p-9")}>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <RefreshCw
                aria-hidden="true"
                className="size-4 text-brand-strong"
              />
              <span>{copy.unifiedSources.autoPushLabel}</span>
            </div>
            <h3 className="font-display mt-4 text-2xl font-bold tracking-[-0.02em] text-foreground">
              {copy.unifiedSources.fragmentationTitle}
            </h3>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">
              {copy.unifiedSources.fragmentationBody}
            </p>

            <div className="mt-8">
              <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                {copy.unifiedSources.autoPushLabel}
              </div>
              <ul className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-3">
                {TRAINING_LOAD_AUTO_PUSH_PLATFORMS.map((platform) => (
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

            <div className="mt-7">
              <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                {copy.unifiedSources.importLabel}
              </div>
              <ul className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
                {TRAINING_LOAD_IMPORT_SOURCES.map((source) => (
                  <li
                    key={source.id}
                    className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground"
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
          </article>

          {/* Right: MCP Deterministic Hub (Flat, Typographic Stats, Zero Nested Boxes) */}
          <article className={cn(styles.bentoSurface, "flex flex-col p-7 sm:p-9")}>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <LockKeyhole
                aria-hidden="true"
                className="size-4 text-brand-strong"
              />
              <span>{copy.unifiedSources.mcpCard.eyebrow}</span>
            </div>
            <h3 className="font-display mt-4 text-2xl font-bold tracking-[-0.02em] text-foreground">
              {copy.unifiedSources.mcpCard.title}
            </h3>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">
              {copy.unifiedSources.mcpCard.body}
            </p>

            <dl className="mt-8 grid grid-cols-4 gap-4">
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
              ).map(([value, label]) => (
                <div key={label}>
                  <dd
                    className={cn(
                      styles.tabular,
                      "font-display text-2xl font-bold text-foreground sm:text-3xl",
                    )}
                  >
                    {value}
                  </dd>
                  <dt className="mt-1 text-[11px] font-medium text-muted-foreground">
                    {label}
                  </dt>
                </div>
              ))}
            </dl>

            <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-xs text-muted-foreground">
              <span translate="no" className="font-semibold text-foreground">
                {TRAINING_LOAD_MCP_FACTS.serverId}
              </span>
              <span translate="no" className="break-all">
                {TRAINING_LOAD_MCP_FACTS.endpoint}
              </span>
              <span translate="no" className="break-all opacity-80">
                {TRAINING_LOAD_MCP_FACTS.setupGuide}
              </span>
            </div>

            <ul className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2.5">
              {TRAINING_LOAD_MCP_CLIENTS.map((client) => (
                <li
                  key={client.id}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <EnduranceAiClientGlyph id={client.id} className="size-3.5" />
                  <span translate="no">{client.name}</span>
                </li>
              ))}
            </ul>

            <div className="mt-auto pt-8">
              <Link
                href={withLocalePath(lang, "/features/mcp")}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground transition-colors hover:text-brand-strong focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span>{copy.unifiedSources.mcpCard.cta}</span>
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </article>
        </div>
      </section>

      {/* Chapter 4: Load × 24/7 Recovery Decision Matrix — 3 Flat Decision Columns */}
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

        {/* Quiet Floating 24/7 Signal Summary Strip (Zero Extra Boxes) */}
        <ul className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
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

        {/* 3 Flat Single-Layer Decision Columns (Build / Hold / Recover) */}
        <div className="mt-8 grid gap-6 sm:gap-8 lg:mt-10 lg:grid-cols-3">
          {copy.recoveryMatrix.states.map((state) => {
            const StateIcon =
              state.id === "build"
                ? TrendingUp
                : state.id === "hold"
                  ? PauseCircle
                  : ShieldAlert;
            return (
              <article
                key={state.id}
                className={cn(styles.bentoSurface, "flex flex-col p-7 sm:p-8")}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      styles.tabular,
                      "text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground",
                    )}
                  >
                    {state.badge}
                  </span>
                  <StateIcon
                    aria-hidden="true"
                    className="size-5 text-brand-strong"
                  />
                </div>

                <h3 className="font-display mt-5 text-xl font-bold leading-snug text-foreground">
                  {state.title}
                </h3>

                <dl className="mt-6 grid gap-3.5 text-xs leading-6">
                  <div>
                    <dt className="font-bold uppercase tracking-[0.1em] text-muted-foreground">
                      PMC
                    </dt>
                    <dd className={cn(styles.tabular, "text-foreground")}>
                      {state.loadSignal}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold uppercase tracking-[0.1em] text-muted-foreground">
                      24/7
                    </dt>
                    <dd className="text-muted-foreground">
                      {state.recoverySignal}
                    </dd>
                  </div>
                </dl>

                <p className="mt-auto pt-6 text-xs font-semibold leading-6 text-foreground">
                  {state.coachAction}
                </p>
              </article>
            );
          })}
        </div>

        {/* Calm Inline AI Coach Handoff (Zero Heavy Box) */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            <strong className="font-semibold text-foreground">
              {copy.recoveryMatrix.coachHandoffTitle}
            </strong>
            {" — "}
            {copy.recoveryMatrix.coachHandoffBody}
          </p>
          <Link
            href={withLocalePath(lang, "/ai-coach")}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground transition-colors hover:text-brand-strong focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span>{copy.recoveryMatrix.coachHandoffCta}</span>
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      </section>

      {/* Chapter 5: 5 High-Intent FAQs */}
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

      {/* Chapter 6: Airy Closing Showcase Band */}
      <section
        data-hub-section="closing"
        className={cn(styles.shell, styles.closingSection)}
      >
        <div className={styles.closingBand}>
          <div className="grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-center lg:gap-14">
            <div>
              <div className={styles.eyebrow}>{copy.closing.eyebrow}</div>
              <h2 className={styles.sectionTitle}>{copy.closing.title}</h2>
              <p className={styles.sectionCopy}>{copy.closing.subtitle}</p>
              <div className="mt-8 flex flex-col gap-3.5 sm:flex-row sm:flex-wrap">
                <Link
                  href={appUrl}
                  className="inline-flex min-h-11 items-center justify-center rounded-control bg-brand px-5 py-2.5 text-center text-sm font-bold text-brand-foreground transition-colors hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span>{copy.closing.primary}</span>
                  <ArrowRight aria-hidden="true" className="ml-2 size-4 shrink-0" />
                </Link>
                <Link
                  href={withLocalePath(lang, "/features")}
                  className="inline-flex min-h-11 items-center justify-center rounded-control bg-card px-5 py-2.5 text-center text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span>{copy.closing.secondary}</span>
                </Link>
              </div>
            </div>

            <EnduranceProductShowcase
              surface="home"
              lang={lang}
              address="app.trainingload.ai/overview"
              imageAlt={copy.closing.screenshotAlt}
              webLabel={tScreenshot("webPlatform")}
              mobileLabel={tScreenshot("mobilePlatform")}
              priority={false}
              paired
            />
          </div>
        </div>
      </section>

      <div className={cn(styles.shell, "pb-10")}>
        <ContentFreshness lastUpdated={copy.ui.lastUpdatedDate} />
      </div>
    </div>
  );
}

import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  HeartPulse,
  Layers,
  LockKeyhole,
  MoonStar,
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
  TRAINING_LOAD_ANCHORS,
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
        { name: tCommon("home"), item: absoluteLocalizedUrl(siteUrl, lang, "/") },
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

      {/* 1. Feathered Contour Hero (Zero Green-Dot Badge, Zero "Calculator" in H1/Title) */}
      <header className={styles.heroHeader}>
        <TopographicContourBackdrop />
        <div
          className={cn(
            styles.shell,
            "relative z-10 pt-5 text-center sm:pt-10",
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

          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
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

          <nav
            aria-label={copy.ui.anchorsAria}
            className={cn(styles.anchorStrip, "mx-auto mt-7 max-w-3xl")}
          >
            {TRAINING_LOAD_ANCHORS.map((anchor) => (
              <a
                key={anchor.id}
                href={`#${anchor.id}`}
                className={cn(styles.anchorItem, styles.tabular)}
              >
                {copy.ui.anchors[anchor.key]}
              </a>
            ))}
          </nav>

          <div className="mx-auto mt-9 max-w-5xl text-left">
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

      {/* 2. Deterministic Load Engine: CTL / ATL / TSB + 7d/14d/30d PMC + Deep-Dive Links */}
      <section
        id="load-model"
        aria-labelledby="training-load-model-heading"
        className={cn(styles.sectionBlock, styles.shell)}
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div className="max-w-3xl">
            <div className={styles.eyebrow}>{copy.loadModel.eyebrow}</div>
            <h2 id="training-load-model-heading" className={styles.sectionTitle}>
              {copy.loadModel.title}
            </h2>
            <p className={styles.sectionCopy}>{copy.loadModel.subtitle}</p>
          </div>
          <div className="flex flex-col gap-2 lg:items-end">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              {copy.loadModel.viewsLabel}
            </span>
            <ul className="flex items-center gap-1.5">
              {copy.loadModel.views.map((windowLabel) => (
                <li
                  key={windowLabel}
                  className={cn(
                    styles.tabular,
                    "rounded-control bg-secondary px-3 py-1 text-xs font-bold text-foreground",
                  )}
                >
                  {windowLabel}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Stand-alone definition note (GEO clarity) */}
        <p className="mt-5 max-w-4xl text-sm leading-7 text-muted-foreground">
          {copy.definition}
        </p>

        {/* Core CTL / ATL / TSB Bento row */}
        <div className="mt-7 grid gap-4 md:grid-cols-3">
          {copy.loadModel.metrics.map((metric, index) => (
            <article
              key={metric.code}
              className={cn(styles.bentoSurface, "flex flex-col p-5 sm:p-6")}
            >
              <div className="flex items-center justify-between gap-3">
                <span
                  className={cn(
                    styles.tabular,
                    "inline-flex h-9 min-w-12 items-center justify-center rounded-surface px-2.5 text-sm font-black text-foreground",
                  )}
                  style={{
                    backgroundColor: `color-mix(in srgb, ${metricAccentVars[index]} 18%, transparent)`,
                  }}
                >
                  {metric.code}
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {metric.rangeHint}
                </span>
              </div>
              <h3 className="font-display mt-5 text-lg font-bold text-foreground">
                {metric.name}
              </h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {metric.description}
              </p>
              <div
                aria-hidden="true"
                className="mt-auto pt-5"
              >
                <div
                  className="h-1.5 w-full rounded-full"
                  style={{
                    background: `linear-gradient(90deg, ${metricAccentVars[index]} 0 58%, color-mix(in srgb, ${metricAccentVars[index]} 14%, transparent) 58% 100%)`,
                  }}
                />
              </div>
            </article>
          ))}
        </div>

        {/* Engine Capabilities: 1-4 priorities, Effective VO2max, Deep FIT Telemetry */}
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {copy.loadModel.engineCapabilities.map((cap, idx) => {
            const Icon = idx === 0 ? Layers : idx === 1 ? TrendingUp : Activity;
            return (
              <article
                key={cap.title}
                className={cn(styles.bentoSurface, "p-5")}
              >
                <span className="inline-flex size-9 items-center justify-center rounded-surface bg-card text-brand-strong">
                  <Icon aria-hidden="true" className="size-4" />
                </span>
                <h3 className="mt-4 text-base font-bold text-foreground">
                  {cap.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {cap.body}
                </p>
              </article>
            );
          })}
        </div>

        {/* Specialist Deep-Dive Analytics Links (6 Feature Pages + Blog Guide + Calculator) */}
        <div className="mt-8">
          <div className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
            {copy.loadModel.deepDivesLabel}
          </div>
          <div className="mt-3.5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {TRAINING_LOAD_DEEP_DIVES.map((item) => {
              const info = copy.loadModel.deepDives[item.id];
              return (
                <Link
                  key={item.id}
                  href={withLocalePath(lang, item.href)}
                  className={cn(
                    styles.bentoSurface,
                    "group flex flex-col justify-between p-4 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-foreground">
                        {info.title}
                      </span>
                      <ArrowUpRight
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-brand-strong"
                      />
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                      {info.summary}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap gap-2.5">
            <Link
              href={withLocalePath(lang, "/blog/what-is-training-load")}
              className="inline-flex h-10 items-center gap-1.5 rounded-control bg-secondary px-4 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.loadModel.guideLinkLabel}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/training-load-calculator")}
              className="inline-flex h-10 items-center gap-1.5 rounded-control bg-secondary px-4 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.loadModel.calculatorLinkLabel}</span>
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* 3. One Unified Engine Across Garmin, COROS, Strava & Intervals.icu (+ MCP Hub) */}
      <section
        id="unified-sources"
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

        <div className="mt-9 grid gap-4 lg:grid-cols-2">
          {/* Left: Unified Multi-Platform Sources */}
          <article className={cn(styles.bentoSurface, "flex flex-col p-6")}>
            <div className="flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <RefreshCw
                aria-hidden="true"
                className="size-4 text-brand-strong"
              />
              <span>{copy.unifiedSources.autoPushLabel}</span>
            </div>
            <h3 className="font-display mt-3 text-2xl font-bold tracking-[-0.02em] text-foreground">
              {copy.unifiedSources.fragmentationTitle}
            </h3>
            <p className="mt-2.5 text-sm leading-6 text-muted-foreground">
              {copy.unifiedSources.fragmentationBody}
            </p>

            <div className={cn(styles.bentoInner, "mt-5 p-4")}>
              <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                {copy.unifiedSources.autoPushLabel}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {copy.unifiedSources.autoPushNote}
              </p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {TRAINING_LOAD_AUTO_PUSH_PLATFORMS.map((platform) => (
                  <li
                    key={platform.id}
                    className="inline-flex items-center gap-2 rounded-control bg-secondary/75 px-3 py-1.5 text-xs font-semibold text-foreground"
                  >
                    <EndurancePlatformBrandIcon id={platform.id} />
                    <span translate="no">{platform.name}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className={cn(styles.bentoInner, "mt-3 p-4")}>
              <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                {copy.unifiedSources.importLabel}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {copy.unifiedSources.importNote}
              </p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {TRAINING_LOAD_IMPORT_SOURCES.map((source) => (
                  <li
                    key={source.id}
                    className="inline-flex items-center gap-2 rounded-control bg-secondary/65 px-3 py-1.5 text-xs font-semibold text-foreground"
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

          {/* Right: MCP Deterministic Hub */}
          <article className={cn(styles.bentoSurface, "flex flex-col p-6")}>
            <div className="flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <LockKeyhole
                aria-hidden="true"
                className="size-4 text-brand-strong"
              />
              <span>{copy.unifiedSources.mcpCard.eyebrow}</span>
            </div>
            <h3 className="font-display mt-3 text-2xl font-bold tracking-[-0.02em] text-foreground">
              {copy.unifiedSources.mcpCard.title}
            </h3>
            <p className="mt-2.5 text-sm leading-6 text-muted-foreground">
              {copy.unifiedSources.mcpCard.body}
            </p>

            <dl className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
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
                <div key={label} className={cn(styles.bentoInner, "p-3")}>
                  <dt className="text-[11px] font-medium text-muted-foreground">
                    {label}
                  </dt>
                  <dd
                    className={cn(
                      styles.tabular,
                      "font-display mt-1 text-2xl font-bold text-foreground",
                    )}
                  >
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            <div className={cn(styles.bentoInner, "mt-4 grid gap-2 p-3.5 text-xs")}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-muted-foreground">
                  {copy.unifiedSources.mcpCard.serverLabel}
                </span>
                <code
                  translate="no"
                  className="rounded-xs bg-secondary px-2 py-0.5 font-mono text-xs font-semibold text-foreground"
                >
                  {TRAINING_LOAD_MCP_FACTS.serverId}
                </code>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-muted-foreground">
                  {copy.unifiedSources.mcpCard.endpointLabel}
                </span>
                <code
                  translate="no"
                  className="break-all rounded-xs bg-secondary px-2 py-0.5 font-mono text-[11px] text-foreground"
                >
                  {TRAINING_LOAD_MCP_FACTS.endpoint}
                </code>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-muted-foreground">
                  {copy.unifiedSources.mcpCard.setupLabel}
                </span>
                <code
                  translate="no"
                  className="break-all rounded-xs bg-secondary px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                >
                  {TRAINING_LOAD_MCP_FACTS.setupGuide}
                </code>
              </div>
            </div>

            <div className="mt-4">
              <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                {copy.unifiedSources.mcpCard.clientsLabel}
              </div>
              <ul className="mt-2.5 flex flex-wrap gap-2">
                {TRAINING_LOAD_MCP_CLIENTS.map((client) => (
                  <li
                    key={client.id}
                    className="inline-flex items-center gap-1.5 rounded-control bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground"
                  >
                    <EnduranceAiClientGlyph id={client.id} className="size-3.5" />
                    <span translate="no">{client.name}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-auto pt-5">
              <Link
                href={withLocalePath(lang, "/features/mcp")}
                className="inline-flex h-10 items-center gap-2 rounded-control bg-primary px-4 text-xs font-bold text-primary-foreground transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span>{copy.unifiedSources.mcpCard.cta}</span>
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </article>
        </div>
      </section>

      {/* 4. Load × 24/7 Recovery Decision Matrix */}
      <section
        id="load-recovery-matrix"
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

        {/* 24/7 Health & Recovery Signal Strip */}
        <div className="mt-7">
          <div className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
            {copy.recoveryMatrix.signalsLabel}
          </div>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {copy.recoveryMatrix.signals.map((signal, idx) => {
              const Icon = idx === 0 ? MoonStar : HeartPulse;
              return (
                <li
                  key={signal.label}
                  className={cn(styles.bentoSurface, "p-4")}
                >
                  <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                    <Icon
                      aria-hidden="true"
                      className="size-4 shrink-0 text-brand-strong"
                    />
                    <span>{signal.label}</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                    {signal.detail}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>

        {/* 3-State Action Decision Matrix: Build / Hold / Recover */}
        <div className="mt-6 grid gap-4 lg:grid-cols-3">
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
                className={cn(styles.bentoSurface, "flex flex-col p-5 sm:p-6")}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
                    {state.badge}
                  </span>
                  <span className="inline-flex size-9 items-center justify-center rounded-surface bg-card text-brand-strong">
                    <StateIcon aria-hidden="true" className="size-4" />
                  </span>
                </div>

                <h3 className="font-display mt-4 text-lg font-bold leading-snug text-foreground">
                  {state.title}
                </h3>

                <dl className="mt-4 grid gap-2.5">
                  <div className={cn(styles.bentoInner, "p-3")}>
                    <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                      PMC
                    </dt>
                    <dd
                      className={cn(
                        styles.tabular,
                        "mt-1 text-xs leading-5 text-foreground",
                      )}
                    >
                      {state.loadSignal}
                    </dd>
                  </div>
                  <div className={cn(styles.bentoInner, "p-3")}>
                    <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                      24/7
                    </dt>
                    <dd className="mt-1 text-xs leading-5 text-muted-foreground">
                      {state.recoverySignal}
                    </dd>
                  </div>
                </dl>

                <p className="mt-auto pt-4 text-xs font-medium leading-5 text-foreground">
                  {state.coachAction}
                </p>
              </article>
            );
          })}
        </div>

        {/* Direct Handoff into Confirmable AI Coach Plan Adjustment */}
        <div
          className={cn(
            styles.bentoSurface,
            "mt-4 flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center sm:p-6",
          )}
        >
          <div className="max-w-2xl">
            <h3 className="text-base font-bold text-foreground">
              {copy.recoveryMatrix.coachHandoffTitle}
            </h3>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {copy.recoveryMatrix.coachHandoffBody}
            </p>
          </div>
          <Link
            href={withLocalePath(lang, "/ai-coach")}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-control bg-primary px-4 text-xs font-bold text-primary-foreground transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span>{copy.recoveryMatrix.coachHandoffCta}</span>
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      </section>

      {/* 5. 5 High-Intent FAQs */}
      <EnduranceFaqSection
        headingId="training-load-faq-heading"
        eyebrow={copy.faqEyebrow}
        title={copy.faqTitle}
        subtitle={copy.faqSubtitle}
        items={copy.faq}
        footer={
          <div className="flex flex-wrap gap-2.5">
            <Link
              href={withLocalePath(
                lang,
                "/docs/metrics/training-load/training-stress-score",
              )}
              className="inline-flex h-10 items-center gap-1.5 rounded-control bg-secondary px-4 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.faqLinks.tssDocs}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/tools")}
              className="inline-flex h-10 items-center gap-1.5 rounded-control bg-secondary px-4 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.faqLinks.tools}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/pricing")}
              className="inline-flex h-10 items-center gap-1.5 rounded-control bg-secondary px-4 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.faqLinks.pricing}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        }
      />

      {/* 6. Rich Closing CTA Band with Real Light/Dark Product Screenshots */}
      <section className={cn(styles.shell, "pb-10 pt-4 md:pb-14")}>
        <div className={styles.closingBand}>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-center lg:gap-12">
            <div>
              <div className={styles.eyebrow}>{copy.closing.eyebrow}</div>
              <h2 className={styles.sectionTitle}>{copy.closing.title}</h2>
              <p className={styles.sectionCopy}>{copy.closing.subtitle}</p>
              <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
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

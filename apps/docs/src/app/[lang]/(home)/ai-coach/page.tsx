import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bike,
  CheckCircle2,
  Footprints,
  HeartPulse,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Waves,
} from "lucide-react";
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
  AI_COACH_ANCHORS,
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

  const [t, tScreenshot] = await Promise.all([
    getTranslations({ locale: lang, namespace: "aiCoachPages" }),
    getTranslations({ locale: lang, namespace: "docsScreenshot" }),
  ]);

  const copy = t.raw("collection") as AiCoachHubCollectionCopy;
  const labels = t.raw("labels") as AiCoachPageLabels;
  const rawPages = t.raw("pages") as Record<string, AiCoachPage>;
  const specialistPages = aiCoachSlugs.map((slug) => rawPages[slug]);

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

  const stepIcons = [RefreshCw, HeartPulse, Sparkles, ShieldCheck] as const;

  return (
    <div className={styles.page}>
      <JsonLd id="ai-coach-hub-structured-data" data={jsonLd} />

      {/* 1. Feathered Contour Hero (Zero Green-Dot Badge) */}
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
            ariaLabel={copy.breadcrumbAria}
            homeLabel={labels.home}
            currentLabel={labels.aiCoach}
          />
          <h1 className={styles.heroTitle}>{copy.title}</h1>
          <p className={styles.heroSubtitle}>{copy.subtitle}</p>

          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href={appUrl}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-control bg-brand px-5 py-2.5 text-center text-sm font-bold text-brand-foreground transition-colors hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-auto"
            >
              <span>{copy.primary}</span>
              <ArrowRight aria-hidden="true" className="ml-2 size-4 shrink-0" />
            </Link>
            <Link
              href={withLocalePath(lang, "/free-ai-workout-review")}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-control bg-secondary px-5 py-2.5 text-center text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-auto"
            >
              <span>{copy.secondary}</span>
              <ArrowUpRight
                aria-hidden="true"
                className="ml-1.5 size-4 shrink-0"
              />
            </Link>
          </div>

          <nav
            aria-label={copy.anchorsAria}
            className={cn(styles.anchorStrip, "mx-auto mt-7 max-w-3xl")}
          >
            {AI_COACH_ANCHORS.map((anchor) => (
              <a
                key={anchor.id}
                href={`#${anchor.id}`}
                className={cn(styles.anchorItem, styles.tabular)}
              >
                {copy.anchors[anchor.key]}
              </a>
            ))}
          </nav>

          <div className="mx-auto mt-9 max-w-5xl text-left">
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
      </header>

      {/* 2. 4-Step Trusted Coaching Loop */}
      <section
        id="how-it-works"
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

        <ol className="mt-9 grid gap-4 md:grid-cols-2">
          {copy.loop.steps.map((step, index) => {
            const StepIcon = stepIcons[index] ?? Activity;
            return (
              <li
                key={step.index}
                className={cn(
                  styles.bentoSurface,
                  "flex flex-col p-5 sm:p-6",
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex size-10 items-center justify-center rounded-surface bg-card text-brand-strong">
                    <StepIcon aria-hidden="true" className="size-5" />
                  </span>
                  <span
                    className={cn(
                      styles.tabular,
                      "text-xs font-bold tracking-[0.14em] text-muted-foreground",
                    )}
                  >
                    {step.index}
                  </span>
                </div>

                <h3 className="font-display mt-5 text-xl font-bold tracking-[-0.02em] text-foreground">
                  {step.title}
                </h3>
                <p className="mt-2.5 text-sm leading-6 text-muted-foreground">
                  {step.body}
                </p>

                {index === 0 ? (
                  <div className={cn(styles.bentoInner, "mt-5 p-4")}>
                    <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                      {copy.loop.autoPushLabel}
                    </div>
                    <ul className="mt-2.5 flex flex-wrap gap-2">
                      {AI_COACH_AUTO_PUSH_PLATFORMS.map((platform) => (
                        <li
                          key={platform.id}
                          className="inline-flex items-center gap-2 rounded-control bg-secondary/75 px-2.5 py-1.5 text-xs font-semibold text-foreground"
                        >
                          <EndurancePlatformBrandIcon id={platform.id} />
                          <span translate="no">{platform.name}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                      {copy.loop.importLabel}
                    </div>
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {AI_COACH_IMPORT_SOURCES.map((source) => (
                        <li
                          key={source.id}
                          className="inline-flex items-center gap-2 rounded-control bg-secondary/60 px-2.5 py-1 text-xs font-medium text-muted-foreground"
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
                ) : null}

                {index === 2 ? (
                  <div className="mt-4">
                    <Link
                      href={withLocalePath(lang, "/free-ai-workout-review")}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-strong transition-opacity hover:opacity-80 focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <span>{copy.loop.freeReviewCta}</span>
                      <ArrowRight aria-hidden="true" className="size-3.5" />
                    </Link>
                  </div>
                ) : null}

                {index === 3 ? (
                  <div className={cn(styles.bentoInner, "mt-5 p-4")}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-foreground">
                        {copy.loop.confirmPreviewTitle}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="rounded-control bg-secondary px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
                          {copy.loop.confirmPreviewDiscard}
                        </span>
                        <span className="rounded-control bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground">
                          {copy.loop.confirmPreviewConfirm}
                        </span>
                      </div>
                    </div>
                    <p className="mt-2.5 text-xs leading-5 text-muted-foreground">
                      {copy.loop.confirmPreviewSummary}
                    </p>
                  </div>
                ) : null}

                <ul className="mt-auto flex flex-wrap gap-2 pt-5">
                  {step.highlights.map((item) => (
                    <li
                      key={item}
                      className="rounded-control bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>
      </section>

      {/* 3. Multi-Sport Real Adjustment Scenarios */}
      <section
        id="scenarios"
        aria-labelledby="ai-coach-scenarios-heading"
        className={cn(styles.sectionBlock, styles.shell)}
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div className="max-w-3xl">
            <div className={styles.eyebrow}>{copy.scenarios.eyebrow}</div>
            <h2 id="ai-coach-scenarios-heading" className={styles.sectionTitle}>
              {copy.scenarios.title}
            </h2>
            <p className={styles.sectionCopy}>{copy.scenarios.subtitle}</p>
          </div>
          <div className="flex flex-col gap-2 lg:items-end">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              {copy.scenarios.lifeTagsLabel}
            </span>
            <ul className="flex flex-wrap gap-1.5">
              {copy.scenarios.lifeTags.map((tag) => (
                <li
                  key={tag}
                  className="rounded-control bg-secondary px-2.5 py-1 text-xs font-semibold text-foreground"
                >
                  {tag}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-9 grid gap-4 lg:grid-cols-3">
          {copy.scenarios.items.map((scenario) => {
            const SportIcon =
              scenario.id === "running"
                ? Footprints
                : scenario.id === "cycling"
                  ? Bike
                  : Waves;
            return (
              <article
                key={scenario.id}
                className={cn(
                  styles.bentoSurface,
                  "flex flex-col p-5 sm:p-6",
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex size-10 items-center justify-center rounded-surface bg-card text-brand-strong">
                    <SportIcon aria-hidden="true" className="size-5" />
                  </span>
                  <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    {scenario.sport}
                  </span>
                </div>

                <h3 className="font-display mt-4 text-lg font-bold leading-snug tracking-[-0.015em] text-foreground">
                  {scenario.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {scenario.summary}
                </p>

                <ol className="mt-5 grid gap-2.5">
                  {scenario.steps.map((stage, stageIdx) => (
                    <li
                      key={stage.stage}
                      className={cn(styles.bentoInner, "p-3.5")}
                    >
                      <div className="flex items-baseline gap-2">
                        <span
                          className={cn(
                            styles.tabular,
                            "text-[11px] font-bold text-brand-strong",
                          )}
                        >
                          {String(stageIdx + 1).padStart(2, "0")}
                        </span>
                        <span className="text-xs font-bold text-foreground">
                          {stage.stage}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        {stage.detail}
                      </p>
                    </li>
                  ))}
                </ol>

                {scenario.specialistHref && scenario.specialistCta ? (
                  <div className="mt-auto pt-5">
                    <Link
                      href={withLocalePath(lang, scenario.specialistHref)}
                      className="inline-flex w-full items-center justify-between rounded-control bg-card px-3.5 py-2.5 text-xs font-bold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <span>{scenario.specialistCta}</span>
                      <ArrowRight
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-brand-strong"
                      />
                    </Link>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>

        {/* Dedicated specialist coach quick-jump row preserving Running & Cycling link equity */}
        <div
          className={cn(
            styles.bentoSurface,
            "mt-4 flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center",
          )}
        >
          <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
            {copy.scenarios.specialistsLabel}
          </span>
          <div className="flex flex-wrap gap-2.5">
            <Link
              href={withLocalePath(lang, "/ai-coach/running-coach")}
              className="inline-flex h-10 items-center gap-2 rounded-control bg-card px-4 text-xs font-bold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Footprints aria-hidden="true" className="size-4 text-brand-strong" />
              <span>{copy.scenarios.runningCta}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/ai-coach/cycling-coach")}
              className="inline-flex h-10 items-center gap-2 rounded-control bg-card px-4 text-xs font-bold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Bike aria-hidden="true" className="size-4 text-brand-strong" />
              <span>{copy.scenarios.cyclingCta}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* 4. Controllable Long-Term Memory + Open MCP Synergy */}
      <section
        id="memory-mcp"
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

        <div className="mt-9 grid gap-4 lg:grid-cols-2">
          {/* Left: Controllable Long-Term Memory */}
          <article className={cn(styles.bentoSurface, "flex flex-col p-6")}>
            <div className="flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <SlidersHorizontal
                aria-hidden="true"
                className="size-4 text-brand-strong"
              />
              <span>{copy.memoryMcp.memory.eyebrow}</span>
            </div>
            <h3 className="font-display mt-3 text-2xl font-bold tracking-[-0.02em] text-foreground">
              {copy.memoryMcp.memory.title}
            </h3>
            <p className="mt-2.5 text-sm leading-6 text-muted-foreground">
              {copy.memoryMcp.memory.body}
            </p>

            <ul className="mt-6 grid gap-3">
              {copy.memoryMcp.memory.controls.map((control) => (
                <li
                  key={control.title}
                  className={cn(styles.bentoInner, "flex items-start gap-3 p-4")}
                >
                  <CheckCircle2
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-brand-strong"
                  />
                  <div>
                    <div className="text-sm font-bold text-foreground">
                      {control.title}
                    </div>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {control.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </article>

          {/* Right: Open MCP Synergy */}
          <article className={cn(styles.bentoSurface, "flex flex-col p-6")}>
            <div className="flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <LockKeyhole
                aria-hidden="true"
                className="size-4 text-brand-strong"
              />
              <span>{copy.memoryMcp.mcp.eyebrow}</span>
            </div>
            <h3 className="font-display mt-3 text-2xl font-bold tracking-[-0.02em] text-foreground">
              {copy.memoryMcp.mcp.title}
            </h3>
            <p className="mt-2.5 text-sm leading-6 text-muted-foreground">
              {copy.memoryMcp.mcp.body}
            </p>

            <dl className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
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
                  {copy.memoryMcp.mcp.serverLabel}
                </span>
                <code
                  translate="no"
                  className="rounded-xs bg-secondary px-2 py-0.5 font-mono text-xs font-semibold text-foreground"
                >
                  {AI_COACH_MCP_FACTS.serverId}
                </code>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-muted-foreground">
                  {copy.memoryMcp.mcp.endpointLabel}
                </span>
                <code
                  translate="no"
                  className="break-all rounded-xs bg-secondary px-2 py-0.5 font-mono text-[11px] text-foreground"
                >
                  {AI_COACH_MCP_FACTS.endpoint}
                </code>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-muted-foreground">
                  {copy.memoryMcp.mcp.setupLabel}
                </span>
                <code
                  translate="no"
                  className="break-all rounded-xs bg-secondary px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                >
                  {AI_COACH_MCP_FACTS.setupGuide}
                </code>
              </div>
            </div>

            <p className="mt-3 text-xs font-medium text-muted-foreground">
              {copy.memoryMcp.mcp.writeSafetyNote}
            </p>

            <div className="mt-4">
              <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                {copy.memoryMcp.mcp.clientsLabel}
              </div>
              <ul className="mt-2.5 flex flex-wrap gap-2">
                {AI_COACH_MCP_CLIENTS.map((client) => (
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
                <span>{copy.memoryMcp.mcp.cta}</span>
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </article>
        </div>
      </section>

      {/* 5. 5 High-Intent FAQs */}
      <EnduranceFaqSection
        headingId="ai-coach-faq-heading"
        eyebrow={copy.faqEyebrow}
        title={copy.faqTitle}
        subtitle={copy.faqSubtitle}
        items={copy.faq}
        footer={
          <div className="flex flex-wrap gap-2.5">
            <Link
              href={withLocalePath(lang, "/training-load")}
              className="inline-flex h-10 items-center gap-1.5 rounded-control bg-secondary px-4 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.relatedLinks.trainingLoad}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/features")}
              className="inline-flex h-10 items-center gap-1.5 rounded-control bg-secondary px-4 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.relatedLinks.features}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
            <Link
              href={withLocalePath(lang, "/pricing")}
              className="inline-flex h-10 items-center gap-1.5 rounded-control bg-secondary px-4 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.relatedLinks.pricing}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        }
      />

      {/* 6. Rich Closing CTA Band with Real Light/Dark Product Screenshots */}
      <section className={cn(styles.shell, "pb-16 pt-4 md:pb-24")}>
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
                  href={withLocalePath(lang, "/free-ai-workout-review")}
                  className="inline-flex min-h-11 items-center justify-center rounded-control bg-card px-5 py-2.5 text-center text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span>{copy.closing.secondary}</span>
                </Link>
              </div>
            </div>

            <EnduranceProductShowcase
              surface="calendar"
              lang={lang}
              address="app.trainingload.ai/calendar"
              imageAlt={copy.closing.screenshotAlt}
              webLabel={tScreenshot("webPlatform")}
              mobileLabel={tScreenshot("mobilePlatform")}
              priority={false}
              paired
            />
          </div>
        </div>
      </section>
    </div>
  );
}

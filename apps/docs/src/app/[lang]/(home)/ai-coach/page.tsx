import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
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

      {/* Chapter 1: Hero — One Unmistakable Centerpiece */}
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
            ariaLabel={copy.breadcrumbAria}
            homeLabel={labels.home}
            currentLabel={labels.aiCoach}
          />
          <h1 className={styles.heroTitle}>{copy.title}</h1>
          <p className={styles.heroSubtitle}>{copy.subtitle}</p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3.5 sm:flex-row">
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

          <div className="mx-auto mt-12 max-w-5xl text-left md:mt-16">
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

      {/* Chapter 2: 4-Step Trusted Coaching Loop — Flat Editorial Grid + Brand Strip */}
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

        <ol className="mt-10 grid gap-6 sm:grid-cols-2 lg:mt-14 lg:grid-cols-4 lg:gap-7">
          {copy.loop.steps.map((step, index) => {
            const StepIcon = stepIcons[index] ?? RefreshCw;
            return (
              <li
                key={step.index}
                className={cn(
                  styles.bentoSurface,
                  "flex flex-col p-7",
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <StepIcon
                    aria-hidden="true"
                    className="size-5 text-brand-strong"
                  />
                  <span
                    className={cn(
                      styles.tabular,
                      "text-xs font-bold tracking-[0.14em] text-muted-foreground",
                    )}
                  >
                    {step.index}
                  </span>
                </div>
                <h3 className="font-display mt-6 text-lg font-bold tracking-[-0.02em] text-foreground">
                  {step.title}
                </h3>
                <p className="mt-2.5 text-sm leading-7 text-muted-foreground">
                  {step.body}
                </p>
              </li>
            );
          })}
        </ol>

        {/* Quiet Floating Sync Brand Bar (Zero Nested Boxes) */}
        <div className="mt-10 flex flex-col gap-6 lg:mt-12 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
              {copy.loop.autoPushLabel}
            </span>
            <ul className="flex flex-wrap items-center gap-3.5">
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

      {/* Chapter 3: Multi-Sport Real Adjustment Scenarios — 3 Flat Single-Layer Columns */}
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
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
            <span>{copy.scenarios.lifeTagsLabel}:</span>
            <span className="font-semibold text-foreground">
              {copy.scenarios.lifeTags.join(" · ")}
            </span>
          </div>
        </div>

        <div className="mt-10 grid gap-6 sm:gap-8 lg:mt-14 lg:grid-cols-3">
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
                  "flex flex-col p-7 sm:p-8",
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <SportIcon
                    aria-hidden="true"
                    className="size-5 text-brand-strong"
                  />
                  <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    {scenario.sport}
                  </span>
                </div>

                <h3 className="font-display mt-5 text-xl font-bold leading-snug tracking-[-0.02em] text-foreground">
                  {scenario.title}
                </h3>
                <p className="mt-2 text-sm leading-7 text-muted-foreground">
                  {scenario.summary}
                </p>

                {/* Clean Flat Editorial Timeline (Zero Nested Sub-Cards) */}
                <ol className="mt-7 grid gap-4">
                  {scenario.steps.map((stage, stageIdx) => (
                    <li key={stage.stage} className="grid grid-cols-[1.5rem_1fr] gap-2.5">
                      <span
                        className={cn(
                          styles.tabular,
                          "pt-0.5 text-xs font-bold text-brand-strong",
                        )}
                      >
                        {String(stageIdx + 1).padStart(2, "0")}
                      </span>
                      <div className="text-xs leading-6 text-muted-foreground">
                        <strong className="font-semibold text-foreground">
                          {stage.stage}
                        </strong>
                        {" — "}
                        {stage.detail}
                      </div>
                    </li>
                  ))}
                </ol>

                {scenario.specialistHref && scenario.specialistCta ? (
                  <div className="mt-auto pt-7">
                    <Link
                      href={withLocalePath(lang, scenario.specialistHref)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground transition-colors hover:text-brand-strong focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <span>{scenario.specialistCta}</span>
                      <ArrowRight aria-hidden="true" className="size-3.5" />
                    </Link>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>

      {/* Chapter 4: Controllable Memory & Open MCP — Airy 2-Column Editorial Split */}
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

        <div className="mt-10 grid gap-7 lg:mt-14 lg:grid-cols-2 lg:gap-12">
          {/* Left: Controllable Long-Term Memory (Flat, No Nested Cards) */}
          <article className={cn(styles.bentoSurface, "flex flex-col p-7 sm:p-9")}>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <SlidersHorizontal
                aria-hidden="true"
                className="size-4 text-brand-strong"
              />
              <span>{copy.memoryMcp.memory.eyebrow}</span>
            </div>
            <h3 className="font-display mt-4 text-2xl font-bold tracking-[-0.02em] text-foreground">
              {copy.memoryMcp.memory.title}
            </h3>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">
              {copy.memoryMcp.memory.body}
            </p>

            <ul className="mt-8 grid gap-5">
              {copy.memoryMcp.memory.controls.map((control) => (
                <li key={control.title} className="flex items-start gap-3">
                  <CheckCircle2
                    aria-hidden="true"
                    className="mt-1 size-4 shrink-0 text-brand-strong"
                  />
                  <div className="text-sm leading-6 text-muted-foreground">
                    <strong className="font-semibold text-foreground">
                      {control.title}
                    </strong>
                    {" — "}
                    {control.detail}
                  </div>
                </li>
              ))}
            </ul>
          </article>

          {/* Right: TrainingLoad.ai MCP (Flat, Typographic Stats, No Nested Boxes) */}
          <article className={cn(styles.bentoSurface, "flex flex-col p-7 sm:p-9")}>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <LockKeyhole
                aria-hidden="true"
                className="size-4 text-brand-strong"
              />
              <span>{copy.memoryMcp.mcp.eyebrow}</span>
            </div>
            <h3 className="font-display mt-4 text-2xl font-bold tracking-[-0.02em] text-foreground">
              {copy.memoryMcp.mcp.title}
            </h3>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">
              {copy.memoryMcp.mcp.body}
            </p>

            <dl className="mt-8 grid grid-cols-4 gap-4">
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
                {AI_COACH_MCP_FACTS.serverId}
              </span>
              <span translate="no" className="break-all">
                {AI_COACH_MCP_FACTS.endpoint}
              </span>
              <span translate="no" className="break-all opacity-80">
                {AI_COACH_MCP_FACTS.setupGuide}
              </span>
            </div>

            <ul className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2.5">
              {AI_COACH_MCP_CLIENTS.map((client) => (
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
                <span>{copy.memoryMcp.mcp.cta}</span>
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </article>
        </div>
      </section>

      {/* Chapter 5: 5 High-Intent FAQs (Carrying Deep SEO Detail Cleanly) */}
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

import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bot,
  CalendarDays,
  Check,
  CheckCircle2,
  ExternalLink,
  HeartPulse,
  Laptop,
  Monitor,
  Plus,
  Server,
  ShieldCheck,
  Smartphone,
  Wrench,
} from "lucide-react";
import { i18n } from "@/lib/i18n";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  robotsForPublicPath,
  withLocalePath,
} from "@/lib/locale-url";
import { publicDemoDestination } from "@/lib/public-demo-url";
import {
  FREE_WEB_OFFER,
  breadcrumbSchema,
  faqPageSchema,
  itemListSchema,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webPageSchema,
} from "@/lib/seo-schema";
import {
  FEATURES_ANCHORS,
  FEATURES_AUTO_PUSH_PLATFORMS,
  FEATURES_DEEP_ANALYTICS_PAGES,
  FEATURES_IMPORT_SOURCES,
  FEATURES_MCP_CLIENTS,
  FEATURES_MCP_V4_FACTS,
  FEATURES_PLATFORM_SURFACE_IDS,
  FEATURES_SPOTLIGHT_TOOLS,
  featuresAppSignupHref,
  type FeaturesAnchorId,
  type FeaturesAutoPushPlatformId,
  type FeaturesDeepAnalyticsId,
  type FeaturesPlatformSurfaceId,
  type FeaturesSpotlightToolId,
} from "@/lib/features-overview";
import { JsonLd } from "@/components/JsonLd";
import {
  FeaturesAiClientGlyph,
  FeaturesPlatformBrandIcon,
} from "@/components/features/FeaturesBrandIcons";
import styles from "@/components/features/features-overview.module.css";

function getSiteUrl() {
  return (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
}

type FeaturesMetadataMessages = {
  title: string;
  description: string;
  keywords: string[];
  openGraph: {
    title: string;
    description: string;
  };
  featureList: string[];
};

type FeaturesPageMessages = {
  breadcrumbs: {
    ariaLabel: string;
    home: string;
    features: string;
  };
  hero: {
    badge: string;
    h1: string;
    subtitle: string;
    primaryCta: string;
    secondaryCta: string;
    docsLink: string;
    anchorsAriaLabel: string;
    anchors: Record<FeaturesAnchorId, string>;
  };
  planningPush: {
    eyebrow: string;
    title: string;
    subtitle: string;
    calendarTitle: string;
    calendarBody: string;
    statusTagsLabel: string;
    statusTags: string[];
    autoPushTitle: string;
    autoPushBody: string;
    previewHeader: string;
    previewBadge: string;
    previewDays: Array<{ day: string; title: string; meta: string }>;
    pushPlatformsLabel: string;
    pushPlatformBadges: Record<FeaturesAutoPushPlatformId, string>;
    importSourcesLabel: string;
  };
  loadRecovery: {
    eyebrow: string;
    title: string;
    subtitle: string;
    loadCard: {
      eyebrow: string;
      title: string;
      viewsLabel: string;
      views: string[];
      metrics: Array<{ label: string; value: string; delta: string }>;
      points: Array<{ title: string; body: string }>;
    };
    recoveryCard: {
      eyebrow: string;
      title: string;
      sleepLabel: string;
      sleepValue: string;
      sleepStages: Array<{ label: string; value: string }>;
      signals: Array<{ label: string; value: string; status: string }>;
      points: Array<{ title: string; body: string }>;
    };
  };
  aiMcp: {
    eyebrow: string;
    title: string;
    subtitle: string;
    coachCard: {
      eyebrow: string;
      title: string;
      description: string;
      confirmPreviewBadge: string;
      confirmPreviewTitle: string;
      confirmPreviewMeta: string;
      confirmPreviewAction: string;
      points: Array<{ title: string; body: string }>;
    };
    mcpCard: {
      eyebrow: string;
      title: string;
      description: string;
      stats: {
        tools: string;
        resources: string;
        prompts: string;
        scopes: string;
      };
      serverLabel: string;
      endpointLabel: string;
      setupGuideLabel: string;
      writeGuardNote: string;
      clientsLabel: string;
      cta: string;
    };
  };
  analyticsIndex: {
    eyebrow: string;
    title: string;
    subtitle: string;
    items: Record<FeaturesDeepAnalyticsId, { title: string; summary: string }>;
  };
  ecosystem: {
    eyebrow: string;
    title: string;
    subtitle: string;
    toolsCard: {
      eyebrow: string;
      title: string;
      description: string;
      spotlights: Record<FeaturesSpotlightToolId, string>;
      allToolsCta: string;
      plansCta: string;
    };
    platformsCard: {
      eyebrow: string;
      title: string;
      description: string;
      surfaces: Record<
        FeaturesPlatformSurfaceId,
        { title: string; body: string }
      >;
      selfHostCta: string;
    };
  };
  faq: {
    eyebrow: string;
    title: string;
    mcpLinkLabel: string;
    items: Array<{ question: string; answer: string }>;
  };
  closing: {
    title: string;
    description: string;
    primaryCta: string;
    secondaryCta: string;
  };
};

const PLATFORM_SURFACE_ICON: Record<
  FeaturesPlatformSurfaceId,
  typeof Monitor
> = {
  web: Monitor,
  mobileWeb: Smartphone,
  iphone: Laptop,
  macosSelfHost: Server,
};

const SLEEP_STAGE_BAR_COLORS = [
  "var(--visual-sleep-deep)",
  "var(--visual-sleep-core)",
  "var(--visual-sleep-rem)",
] as const;

const SLEEP_STAGE_BAR_WIDTHS = ["21%", "54%", "25%"] as const;

function HeroContourBackdrop() {
  return (
    <div aria-hidden="true" className={styles.atmosphere}>
      <div className={styles.atmosphereGlow} />
      <svg
        viewBox="0 0 1440 420"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 size-full text-foreground/[0.045]"
      >
        <g fill="none" stroke="currentColor" strokeWidth="1.25">
          <path d="M-80 310 C 30 245, 85 138, 175 90 C 260 44, 330 78, 365 152 C 400 226, 345 322, 250 370" />
          <path d="M-100 278 C 5 208, 65 104, 165 54 C 265 4, 355 46, 398 134 C 440 222, 380 332, 275 390" />
          <path d="M-60 338 C 52 280, 108 178, 188 132 C 258 92, 308 122, 332 180 C 355 238, 312 316, 225 356" />
          <path d="M-30 362 C 75 312, 134 218, 200 178 C 255 146, 286 168, 300 214 C 314 258, 276 314, 200 345" />
          <path d="M12 378 C 98 340, 158 258, 212 226 C 250 204, 266 220, 270 250 C 274 282, 244 318, 184 342" />
          <path d="M1070 382 C 1020 288, 1065 166, 1155 104 C 1245 42, 1365 66, 1490 144" />
          <path d="M1030 398 C 975 290, 1025 152, 1130 78 C 1235 4, 1375 32, 1515 120" />
          <path d="M1112 368 C 1068 286, 1106 186, 1184 134 C 1262 84, 1365 104, 1475 174" />
          <path d="M1156 356 C 1118 288, 1148 210, 1212 168 C 1276 126, 1362 142, 1456 202" />
          <path d="M1204 346 C 1172 294, 1196 234, 1244 202 C 1292 170, 1358 184, 1435 232" />
        </g>
      </svg>
    </div>
  );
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
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, "/features");
  const t = await getTranslations({
    locale: lang,
    namespace: "features",
  });
  const meta = t.raw("metadata") as FeaturesMetadataMessages;

  return {
    title: meta.title,
    description: meta.description,
    keywords: meta.keywords,
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, "/features"),
    },
    openGraph: {
      title: meta.openGraph.title,
      description: meta.openGraph.description,
      type: "website",
      locale: openGraphLocale(lang),
      siteName: "Trainingload.ai",
      url: pageUrl,
    },
    twitter: {
      card: "summary_large_image",
      title: meta.openGraph.title,
      description: meta.openGraph.description,
    },
    robots: robotsForPublicPath(lang, "/features"),
  };
}

export default async function FeaturesPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);

  const t = await getTranslations({ locale: lang, namespace: "features" });
  const meta = t.raw("metadata") as FeaturesMetadataMessages;
  const copy = t.raw("page") as FeaturesPageMessages;

  const siteUrl = getSiteUrl();
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, "/features");
  const appSignupHref = featuresAppSignupHref(lang);
  const publicDemo = publicDemoDestination(lang);
  const docsHref = withLocalePath(lang, "/docs");
  const mcpHref = withLocalePath(lang, "/features/mcp");
  const toolsHref = withLocalePath(lang, "/tools");
  const planHref = withLocalePath(lang, "/plan");
  const pricingHref = withLocalePath(lang, "/pricing");
  const selfHostHref = withLocalePath(lang, "/docs/self-host");

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: meta.title,
      description: meta.description,
      lang,
      mainEntityId: schemaId(pageUrl, "application"),
    }),
    {
      "@type": "SoftwareApplication",
      "@id": schemaId(pageUrl, "application"),
      name: "TrainingLoad.ai",
      description: meta.description,
      url: pageUrl,
      applicationCategory: "HealthApplication",
      operatingSystem: "Web, Mobile Web, iOS, macOS",
      offers: FREE_WEB_OFFER,
      featureList: meta.featureList,
    },
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(copy.faq.items),
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        {
          name: copy.breadcrumbs.home,
          item: absoluteLocalizedUrl(siteUrl, lang, "/"),
        },
        {
          name: copy.breadcrumbs.features,
          item: pageUrl,
        },
      ],
    }),
    itemListSchema({
      id: schemaId(pageUrl, "analytics-index"),
      items: [
        ...FEATURES_DEEP_ANALYTICS_PAGES.map((item) => ({
          name: copy.analyticsIndex.items[item.id].title,
          description: copy.analyticsIndex.items[item.id].summary,
          url: absoluteLocalizedUrl(siteUrl, lang, item.href),
        })),
        {
          name: copy.aiMcp.mcpCard.eyebrow,
          description: copy.aiMcp.mcpCard.description,
          url: absoluteLocalizedUrl(siteUrl, lang, "/features/mcp"),
        },
      ],
    }),
  ]);

  return (
    <div className={styles.page}>
      <JsonLd id="features-structured-data" data={jsonLd} />

      {/* Module 1: Centered Feathered Contour Hero + Dual CTAs + 4 Compact Anchor Pills */}
      <header className={styles.heroHeader}>
        <div className={`${styles.bleed} ${styles.heroBanner}`}>
          <HeroContourBackdrop />
          <div className="relative z-10 mx-auto max-w-[1132px] px-4 pt-5 pb-4 text-center sm:px-6 sm:pt-9 sm:pb-6">
            <nav
              aria-label={copy.breadcrumbs.ariaLabel}
              className="mb-3 flex flex-wrap items-center justify-center gap-1.5 text-caption font-medium text-muted-foreground"
            >
              <Link
                href={withLocalePath(lang, "/")}
                className="transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {copy.breadcrumbs.home}
              </Link>
              <span aria-hidden="true">/</span>
              <span className="text-foreground">
                {copy.breadcrumbs.features}
              </span>
            </nav>

            <div
              data-testid="features-hero-badge"
              className="inline-flex items-center gap-2 rounded-badge bg-brand-soft px-3 py-1 text-caption font-semibold text-brand-text"
            >
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-brand"
              />
              <span>{copy.hero.badge}</span>
            </div>

            <h1 className="mx-auto mt-3.5 max-w-4xl font-display text-[1.75rem] leading-[1.1] font-bold tracking-[-0.03em] text-balance text-foreground sm:mt-4 sm:text-4xl lg:text-[2.875rem] lg:leading-[1.06]">
              {copy.hero.h1}
            </h1>

            <p className="mx-auto mt-3.5 max-w-2xl text-sm leading-6 text-pretty text-muted-foreground sm:text-base sm:leading-7">
              {copy.hero.subtitle}
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5 sm:mt-7 sm:gap-3">
              <a
                href={appSignupHref}
                rel="noopener noreferrer"
                data-testid="features-hero-primary-cta"
                className={styles.primaryButton}
              >
                <span>{copy.hero.primaryCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </a>
              <a
                href={publicDemo.href}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="features-hero-demo-cta"
                className={styles.secondaryButton}
              >
                <span>{copy.hero.secondaryCta}</span>
                <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
              </a>
              <Link href={docsHref} className={styles.ghostLink}>
                <span>{copy.hero.docsLink}</span>
                <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>

        <div className={`${styles.shell} relative z-10 mt-3 sm:mt-4`}>
          <nav
            aria-label={copy.hero.anchorsAriaLabel}
            className={styles.anchorStrip}
            data-testid="features-anchor-strip"
          >
            {FEATURES_ANCHORS.map((anchor) => (
              <a
                key={anchor.id}
                href={`#${anchor.id}`}
                className={styles.anchorPill}
              >
                <span className="font-mono text-xs font-bold text-brand-text tabular-nums">
                  {anchor.number}
                </span>
                <span className="text-sm font-semibold text-foreground">
                  {copy.hero.anchors[anchor.id]}
                </span>
              </a>
            ))}
          </nav>
        </div>
      </header>

      {/* Module 2: Pillar 1 — Single Continuous Calendar & 5-Platform Auto Workout Push */}
      <section id="planning-push" className={styles.section}>
        <div className={styles.shell}>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,0.96fr)_minmax(0,1.04fr)] lg:items-start lg:gap-10">
            <div className="min-w-0">
              <p className="marketing-eyebrow">{copy.planningPush.eyebrow}</p>
              <h2 className="marketing-title">{copy.planningPush.title}</h2>
              <p className="marketing-copy text-pretty">
                {copy.planningPush.subtitle}
              </p>

              <div className="mt-7 space-y-6">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <CalendarDays
                      className="size-4 shrink-0 text-brand-text"
                      aria-hidden="true"
                    />
                    <h3 className="font-display text-lg font-bold tracking-[-0.015em] text-balance text-foreground">
                      {copy.planningPush.calendarTitle}
                    </h3>
                  </div>
                  <p className="text-sm leading-6 text-pretty text-muted-foreground">
                    {copy.planningPush.calendarBody}
                  </p>
                  <div className="pt-1">
                    <span className="sr-only">
                      {copy.planningPush.statusTagsLabel}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {copy.planningPush.statusTags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-badge bg-surface px-2.5 py-1 text-xs font-medium text-foreground dark:bg-surface-strong"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className={`${styles.dividerTop} space-y-2.5 pt-6`}>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2
                      className="size-4 shrink-0 text-brand-text"
                      aria-hidden="true"
                    />
                    <h3 className="font-display text-lg font-bold tracking-[-0.015em] text-balance text-foreground">
                      {copy.planningPush.autoPushTitle}
                    </h3>
                  </div>
                  <p className="text-sm leading-6 text-pretty text-muted-foreground">
                    {copy.planningPush.autoPushBody}
                  </p>
                </div>
              </div>
            </div>

            {/* Right refined visual summary card (borderless tonal elevation, zero heavy grey frame) */}
            <div className={`${styles.bentoPanel} p-5 sm:p-6`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  {copy.planningPush.previewHeader}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-badge bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-text">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-brand"
                  />
                  {copy.planningPush.previewBadge}
                </span>
              </div>

              <ul className="mt-4 space-y-2">
                {copy.planningPush.previewDays.map((item) => (
                  <li
                    key={`${item.day}-${item.title}`}
                    className={`${styles.bentoInset} flex items-center justify-between gap-3 px-3.5 py-2.5`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-9 shrink-0 font-mono text-xs font-semibold text-muted-foreground tabular-nums">
                        {item.day}
                      </span>
                      <span className="truncate text-sm font-semibold text-foreground">
                        {item.title}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                      {item.meta}
                    </span>
                  </li>
                ))}
              </ul>

              <div className={`${styles.dividerTop} mt-5 pt-5`}>
                <div className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  {copy.planningPush.pushPlatformsLabel}
                </div>
                <div
                  className="mt-3 flex flex-wrap gap-2"
                  data-testid="features-autopush-platforms"
                >
                  {FEATURES_AUTO_PUSH_PLATFORMS.map((platform) => (
                    <span key={platform.id} className={styles.brandPill}>
                      <FeaturesPlatformBrandIcon id={platform.id} />
                      <span>{platform.name}</span>
                      <span className="rounded-badge bg-brand-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-brand-text">
                        {copy.planningPush.pushPlatformBadges[platform.id]}
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              <div className={`${styles.dividerTop} mt-5 pt-4`}>
                <div className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  {copy.planningPush.importSourcesLabel}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {FEATURES_IMPORT_SOURCES.map((source) => (
                    <span key={source.id} className={styles.brandPill}>
                      <FeaturesPlatformBrandIcon id={source.id} />
                      <span>{source.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Module 3: Pillar 2 — Scientific Training Load (PMC) & 24/7 Health Recovery */}
      <section id="load-recovery" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-3xl">
            <p className="marketing-eyebrow">{copy.loadRecovery.eyebrow}</p>
            <h2 className="marketing-title">{copy.loadRecovery.title}</h2>
            <p className="marketing-copy text-pretty">
              {copy.loadRecovery.subtitle}
            </p>
          </div>

          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            {/* Left Card: Training Load & Deep FIT Analysis */}
            <article className={`${styles.bentoPanel} flex flex-col p-5 sm:p-6`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  <Activity
                    className="size-4 shrink-0 text-brand-text"
                    aria-hidden="true"
                  />
                  <span>{copy.loadRecovery.loadCard.eyebrow}</span>
                </div>
                <div
                  aria-label={copy.loadRecovery.loadCard.viewsLabel}
                  className="inline-flex items-center gap-1 rounded-control bg-surface p-0.5 dark:bg-surface-strong"
                >
                  {copy.loadRecovery.loadCard.views.map((windowLabel, idx) => (
                    <span
                      key={windowLabel}
                      className={`rounded-compact px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                        idx === 2
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground"
                      }`}
                    >
                      {windowLabel}
                    </span>
                  ))}
                </div>
              </div>

              <h3 className="mt-3 font-display text-xl font-bold tracking-[-0.02em] text-balance text-foreground">
                {copy.loadRecovery.loadCard.title}
              </h3>

              <div className="mt-4 grid grid-cols-3 gap-2.5">
                {copy.loadRecovery.loadCard.metrics.map((metric) => (
                  <div
                    key={metric.label}
                    className={`${styles.bentoInset} px-3 py-2.5`}
                  >
                    <div className="text-[11px] font-medium text-muted-foreground">
                      {metric.label}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-1">
                      <span className="font-display text-xl font-bold text-foreground tabular-nums">
                        {metric.value}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-brand-text tabular-nums">
                        {metric.delta}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <ul className="mt-5 space-y-3.5">
                {copy.loadRecovery.loadCard.points.map((point) => (
                  <li key={point.title} className="flex gap-2.5">
                    <Check
                      className="mt-1 size-4 shrink-0 text-brand-text"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground">
                        {point.title}
                      </div>
                      <p className="mt-0.5 text-sm leading-6 text-pretty text-muted-foreground">
                        {point.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </article>

            {/* Right Card: 24/7 Health & Recovery Panel */}
            <article
              className={`${styles.bentoSurface} flex flex-col p-5 sm:p-6`}
            >
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                <HeartPulse
                  className="size-4 shrink-0 text-brand-text"
                  aria-hidden="true"
                />
                <span>{copy.loadRecovery.recoveryCard.eyebrow}</span>
              </div>

              <h3 className="mt-3 font-display text-xl font-bold tracking-[-0.02em] text-balance text-foreground">
                {copy.loadRecovery.recoveryCard.title}
              </h3>

              {/* Sleep stages compact bar */}
              <div className="mt-4 rounded-card bg-card p-3.5 shadow-card">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">
                    {copy.loadRecovery.recoveryCard.sleepLabel}
                  </span>
                  <span className="font-display text-base font-bold text-foreground tabular-nums">
                    {copy.loadRecovery.recoveryCard.sleepValue}
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-surface"
                >
                  {copy.loadRecovery.recoveryCard.sleepStages.map(
                    (stage, index) => (
                      <span
                        key={stage.label}
                        style={{
                          width: SLEEP_STAGE_BAR_WIDTHS[index] ?? "33%",
                          backgroundColor:
                            SLEEP_STAGE_BAR_COLORS[index] ??
                            "var(--visual-sleep-core)",
                        }}
                      />
                    ),
                  )}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  {copy.loadRecovery.recoveryCard.sleepStages.map(
                    (stage, index) => (
                      <span
                        key={stage.label}
                        className="inline-flex items-center gap-1.5 text-muted-foreground tabular-nums"
                      >
                        <span
                          aria-hidden="true"
                          className="size-2 rounded-full"
                          style={{
                            backgroundColor:
                              SLEEP_STAGE_BAR_COLORS[index] ??
                              "var(--visual-sleep-core)",
                          }}
                        />
                        <span>{stage.label}</span>
                        <span className="font-semibold text-foreground">
                          {stage.value}
                        </span>
                      </span>
                    ),
                  )}
                </div>
              </div>

              {/* 2x2 Recovery Signals */}
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                {copy.loadRecovery.recoveryCard.signals.map((signal) => (
                  <div
                    key={signal.label}
                    className="rounded-control bg-card px-3 py-2.5 shadow-card"
                  >
                    <div className="text-[11px] font-medium text-muted-foreground">
                      {signal.label}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-1.5">
                      <span className="text-sm font-bold text-foreground tabular-nums">
                        {signal.value}
                      </span>
                      <span className="text-[11px] font-semibold text-brand-text">
                        {signal.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <ul className="mt-5 space-y-3.5">
                {copy.loadRecovery.recoveryCard.points.map((point) => (
                  <li key={point.title} className="flex gap-2.5">
                    <Check
                      className="mt-1 size-4 shrink-0 text-brand-text"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground">
                        {point.title}
                      </div>
                      <p className="mt-0.5 text-sm leading-6 text-pretty text-muted-foreground">
                        {point.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </article>
          </div>
        </div>
      </section>

      {/* Module 4: Pillar 3 — Built-In Confirmable AI Coach & MCP v4 Open Hub */}
      <section id="ai-mcp" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-3xl">
            <p className="marketing-eyebrow">{copy.aiMcp.eyebrow}</p>
            <h2 className="marketing-title">{copy.aiMcp.title}</h2>
            <p className="marketing-copy text-pretty">{copy.aiMcp.subtitle}</p>
          </div>

          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            {/* Left Flagship Card: Built-In AI Coach Sidebar */}
            <article
              className={`${styles.bentoPanel} flex flex-col justify-between p-5 sm:p-6`}
            >
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  <Bot
                    className="size-4 shrink-0 text-brand-text"
                    aria-hidden="true"
                  />
                  <span>{copy.aiMcp.coachCard.eyebrow}</span>
                </div>
                <h3 className="mt-3 font-display text-xl font-bold tracking-[-0.02em] text-balance text-foreground">
                  {copy.aiMcp.coachCard.title}
                </h3>
                <p className="mt-2.5 text-sm leading-6 text-pretty text-muted-foreground">
                  {copy.aiMcp.coachCard.description}
                </p>

                {/* Confirmable Change Bar Preview */}
                <div className={`${styles.bentoInset} mt-5 p-4`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-text">
                      <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                      {copy.aiMcp.coachCard.confirmPreviewBadge}
                    </span>
                  </div>
                  <div className="mt-2 text-sm font-semibold text-foreground">
                    {copy.aiMcp.coachCard.confirmPreviewTitle}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
                    <span className="text-xs text-muted-foreground">
                      {copy.aiMcp.coachCard.confirmPreviewMeta}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-control bg-foreground px-3 py-1.5 text-xs font-semibold text-background">
                      <Check className="size-3.5 shrink-0" aria-hidden="true" />
                      {copy.aiMcp.coachCard.confirmPreviewAction}
                    </span>
                  </div>
                </div>

                <ul className="mt-5 space-y-3.5">
                  {copy.aiMcp.coachCard.points.map((point) => (
                    <li key={point.title} className="flex gap-2.5">
                      <Check
                        className="mt-1 size-4 shrink-0 text-brand-text"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-foreground">
                          {point.title}
                        </div>
                        <p className="mt-0.5 text-sm leading-6 text-pretty text-muted-foreground">
                          {point.body}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </article>

            {/* Right Flagship Card: MCP v4 Open Endurance Hub */}
            <article
              data-testid="features-mcp-card"
              className={`${styles.hubCard} flex flex-col justify-between p-5 sm:p-6`}
            >
              <div className="relative z-10">
                <div className="inline-flex items-center gap-2 rounded-badge bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-text">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-brand"
                  />
                  <span>{copy.aiMcp.mcpCard.eyebrow}</span>
                </div>
                <h3 className="mt-3 font-display text-xl font-bold tracking-[-0.02em] text-balance text-foreground">
                  {copy.aiMcp.mcpCard.title}
                </h3>
                <p className="mt-2.5 text-sm leading-6 text-pretty text-muted-foreground">
                  {copy.aiMcp.mcpCard.description}
                </p>

                {/* MCP v4 Factual Stat Strip: 23 / 6 / 5 / 11 */}
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className={`${styles.bentoInset} px-3 py-2.5`}>
                    <div className="font-display text-xl font-bold text-foreground tabular-nums">
                      {FEATURES_MCP_V4_FACTS.toolsCount}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                      {copy.aiMcp.mcpCard.stats.tools}
                    </div>
                  </div>
                  <div className={`${styles.bentoInset} px-3 py-2.5`}>
                    <div className="font-display text-xl font-bold text-foreground tabular-nums">
                      {FEATURES_MCP_V4_FACTS.resourcesCount}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                      {copy.aiMcp.mcpCard.stats.resources}
                    </div>
                  </div>
                  <div className={`${styles.bentoInset} px-3 py-2.5`}>
                    <div className="font-display text-xl font-bold text-foreground tabular-nums">
                      {FEATURES_MCP_V4_FACTS.promptsCount}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                      {copy.aiMcp.mcpCard.stats.prompts}
                    </div>
                  </div>
                  <div className={`${styles.bentoInset} px-3 py-2.5`}>
                    <div className="font-display text-xl font-bold text-foreground tabular-nums">
                      {FEATURES_MCP_V4_FACTS.oauthScopesCount}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                      {copy.aiMcp.mcpCard.stats.scopes}
                    </div>
                  </div>
                </div>

                {/* Endpoint, Server ID & Setup Guide */}
                <div className={`${styles.bentoInset} mt-4 space-y-2 p-3.5 text-xs`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-muted-foreground">
                      {copy.aiMcp.mcpCard.serverLabel}
                    </span>
                    <code className="rounded-xs bg-card px-2 py-0.5 font-mono font-semibold text-foreground">
                      {FEATURES_MCP_V4_FACTS.serverName}
                    </code>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-muted-foreground">
                      {copy.aiMcp.mcpCard.endpointLabel}
                    </span>
                    <code className="max-w-full truncate rounded-xs bg-card px-2 py-0.5 font-mono text-foreground">
                      {FEATURES_MCP_V4_FACTS.endpointUrl}
                    </code>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-muted-foreground">
                      {copy.aiMcp.mcpCard.setupGuideLabel}
                    </span>
                    <code className="max-w-full truncate rounded-xs bg-card px-2 py-0.5 font-mono text-foreground">
                      {FEATURES_MCP_V4_FACTS.setupGuideUrl}
                    </code>
                  </div>
                </div>

                <p className="mt-3.5 text-xs leading-5 text-pretty text-muted-foreground">
                  {copy.aiMcp.mcpCard.writeGuardNote}
                </p>

                {/* 10 Verified AI Client Badges */}
                <div className="mt-4">
                  <div className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    {copy.aiMcp.mcpCard.clientsLabel}
                  </div>
                  <div
                    className="mt-2.5 flex flex-wrap gap-1.5"
                    data-testid="features-mcp-clients"
                  >
                    {FEATURES_MCP_CLIENTS.map((client) => (
                      <span
                        key={client.id}
                        className="inline-flex items-center gap-1.5 rounded-control bg-surface px-2.5 py-1 text-xs font-semibold text-foreground dark:bg-surface-strong"
                      >
                        <FeaturesAiClientGlyph
                          id={client.id}
                          className="size-3.5"
                        />
                        <span>{client.name}</span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className={`${styles.dividerTop} relative z-10 mt-6 pt-4`}>
                <Link
                  href={mcpHref}
                  data-testid="features-mcp-cta"
                  className={styles.primaryButton}
                >
                  <span>{copy.aiMcp.mcpCard.cta}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* Module 5: Deep Analytics Index — 8 /features/* Subpages */}
      <section id="analytics-ecosystem" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-3xl">
            <p className="marketing-eyebrow">{copy.analyticsIndex.eyebrow}</p>
            <h2 className="marketing-title">{copy.analyticsIndex.title}</h2>
            <p className="marketing-copy text-pretty">
              {copy.analyticsIndex.subtitle}
            </p>
          </div>

          <div
            className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            data-testid="features-analytics-grid"
          >
            {FEATURES_DEEP_ANALYTICS_PAGES.map((pageItem) => {
              const item = copy.analyticsIndex.items[pageItem.id];
              return (
                <Link
                  key={pageItem.id}
                  href={withLocalePath(lang, pageItem.href)}
                  className={`${styles.analyticsCard} group`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="rounded-badge bg-card px-2 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground shadow-xs">
                      {pageItem.tag}
                    </span>
                    <ArrowUpRight
                      className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-bold tracking-[-0.015em] text-balance text-foreground">
                      {item.title}
                    </h3>
                    <p className="mt-1.5 text-sm leading-5 text-pretty text-muted-foreground">
                      {item.summary}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Module 6: Free Tools Ecosystem & Cross-Platform Availability */}
      <section className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-3xl">
            <p className="marketing-eyebrow">{copy.ecosystem.eyebrow}</p>
            <h2 className="marketing-title">{copy.ecosystem.title}</h2>
            <p className="marketing-copy text-pretty">
              {copy.ecosystem.subtitle}
            </p>
          </div>

          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            {/* Left Card: 57+ Free Endurance Tools Ecosystem */}
            <article
              className={`${styles.bentoPanel} flex flex-col justify-between p-5 sm:p-6`}
            >
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  <Wrench
                    className="size-4 shrink-0 text-brand-text"
                    aria-hidden="true"
                  />
                  <span>{copy.ecosystem.toolsCard.eyebrow}</span>
                </div>
                <h3 className="mt-3 font-display text-xl font-bold tracking-[-0.02em] text-balance text-foreground">
                  {copy.ecosystem.toolsCard.title}
                </h3>
                <p className="mt-2.5 text-sm leading-6 text-pretty text-muted-foreground">
                  {copy.ecosystem.toolsCard.description}
                </p>

                <div className="mt-5 grid gap-2 sm:grid-cols-2">
                  {FEATURES_SPOTLIGHT_TOOLS.map((tool) => (
                    <Link
                      key={tool.id}
                      href={withLocalePath(lang, tool.href)}
                      className={`${styles.toolChip} group`}
                    >
                      <span className="min-w-0 truncate">
                        {copy.ecosystem.toolsCard.spotlights[tool.id]}
                      </span>
                      <ArrowRight
                        className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                        aria-hidden="true"
                      />
                    </Link>
                  ))}
                </div>
              </div>

              <div
                className={`${styles.dividerTop} mt-6 flex flex-wrap items-center gap-2.5 pt-4`}
              >
                <Link href={toolsHref} className={styles.primaryButton}>
                  <span>{copy.ecosystem.toolsCard.allToolsCta}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>
                <Link href={planHref} className={styles.secondaryButton}>
                  <span>{copy.ecosystem.toolsCard.plansCta}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>
              </div>
            </article>

            {/* Right Card: Available Everywhere (Cloud + Self-Hosted) */}
            <article
              className={`${styles.bentoSurface} flex flex-col justify-between p-5 sm:p-6`}
            >
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  <Monitor
                    className="size-4 shrink-0 text-brand-text"
                    aria-hidden="true"
                  />
                  <span>{copy.ecosystem.platformsCard.eyebrow}</span>
                </div>
                <h3 className="mt-3 font-display text-xl font-bold tracking-[-0.02em] text-balance text-foreground">
                  {copy.ecosystem.platformsCard.title}
                </h3>
                <p className="mt-2.5 text-sm leading-6 text-pretty text-muted-foreground">
                  {copy.ecosystem.platformsCard.description}
                </p>

                <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
                  {FEATURES_PLATFORM_SURFACE_IDS.map((surfaceId) => {
                    const SurfaceIcon = PLATFORM_SURFACE_ICON[surfaceId];
                    const surface =
                      copy.ecosystem.platformsCard.surfaces[surfaceId];
                    return (
                      <div
                        key={surfaceId}
                        className="rounded-card bg-card p-3.5 shadow-card"
                      >
                        <div className="flex items-center gap-2">
                          <SurfaceIcon
                            className="size-4 shrink-0 text-brand-text"
                            aria-hidden="true"
                          />
                          <h4 className="text-sm font-bold text-foreground">
                            {surface.title}
                          </h4>
                        </div>
                        <p className="mt-1.5 text-xs leading-5 text-pretty text-muted-foreground">
                          {surface.body}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className={`${styles.dividerTop} mt-6 pt-4`}>
                <Link href={selfHostHref} className={styles.secondaryButton}>
                  <span>{copy.ecosystem.platformsCard.selfHostCta}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* Module 7a: 5 High-Intent FAQs (FAQPage JSON-LD) */}
      <section
        id="faq"
        aria-labelledby="features-faq-heading"
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className="max-w-3xl">
            <p className="marketing-eyebrow">{copy.faq.eyebrow}</p>
            <h2 id="features-faq-heading" className="marketing-title">
              {copy.faq.title}
            </h2>
          </div>

          <div
            className={`${styles.faqList} mt-7 max-w-4xl`}
            data-testid="features-faq-list"
          >
            {copy.faq.items.map((item, index) => (
              <details key={item.question}>
                <summary>
                  <span>{item.question}</span>
                  <Plus className="size-5 shrink-0" aria-hidden="true" />
                </summary>
                <div className={styles.faqAnswer}>
                  <p>{item.answer}</p>
                  {index === 3 ? (
                    <div className="mt-2.5">
                      <Link
                        href={mcpHref}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground"
                      >
                        <span>{copy.faq.mcpLinkLabel}</span>
                        <ArrowRight
                          className="size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      </Link>
                    </div>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Module 7b: Compact Feathered Closing CTA Band */}
      <section
        data-testid="features-closing-section"
        className={`${styles.bleed} ${styles.closingSection}`}
      >
        <div className={styles.shell}>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-display text-2xl font-bold tracking-[-0.025em] text-balance text-foreground sm:text-3xl lg:text-[2.125rem] lg:leading-[1.14]">
              {copy.closing.title}
            </h2>
            <p className="mx-auto mt-3.5 max-w-xl text-sm leading-6 text-pretty text-muted-foreground sm:text-[15px] sm:leading-7">
              {copy.closing.description}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <a
                href={appSignupHref}
                rel="noopener noreferrer"
                data-testid="features-closing-primary-cta"
                className={styles.primaryButton}
              >
                <span>{copy.closing.primaryCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </a>
              <Link
                href={pricingHref}
                data-testid="features-closing-pricing-cta"
                className={styles.secondaryButton}
              >
                <span>{copy.closing.secondaryCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

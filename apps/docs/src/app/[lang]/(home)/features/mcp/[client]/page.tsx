import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  Activity,
  ArrowRight,
  CalendarRange,
  Check,
  Flame,
  LockKeyhole,
  Plus,
  ShieldCheck,
  Sparkles,
  Watch,
  X,
  Zap,
} from "lucide-react";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  isLocaleAllowedForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { resolveDocsScreenshot } from "@/lib/docs-screenshot";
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
import { MCP_CAPABILITY_COUNTS, type McpOptInScope } from "@/lib/mcp-landing";
import {
  collectClientPageSnippets,
  isMcpClientPageSlug,
  MCP_CLIENT_CLOSING_SCREENSHOT_ID,
  MCP_CLIENT_OUTCOME_PILLAR_IDS,
  MCP_CLIENT_PAGE_CONFIGS,
  MCP_CLIENT_PAGE_SLUGS,
  MCP_CLIENT_PROMPTS,
  MCP_CLIENT_WATCH_PUSH_ICONS,
  mcpClientAccountHref,
  type McpClientOutcomePillarId,
  type McpClientPromptId,
  type McpClientRelatedLinkId,
} from "@/lib/mcp-client-pages";
import { JsonLd } from "@/components/JsonLd";
import { DocsScreenshotVisual } from "@/components/DocsScreenshotVisual";
import {
  McpClientBrandBadge,
  McpSourceBrandIcon,
} from "@/components/mcp/McpBrandIcons";
import { McpCopyAction } from "@/components/mcp/McpCopyAction";
import { highlightMcpSnippetList } from "@/components/mcp/highlight-mcp-snippets";
import { McpClientHeroSetup } from "@/components/mcp/McpClientHeroSetup";
import {
  McpClientLiveDemo,
  type McpClientDemoScenarioCopy,
} from "@/components/mcp/McpClientLiveDemo";
import {
  McpClientFlowDiagram,
  type McpClientFlowDiagramCopy,
} from "@/components/mcp/McpClientFlowDiagram";
import styles from "@/components/mcp/mcp-client-page.module.css";

type CommonCopy = {
  breadcrumbAria: string;
  breadcrumbHome: string;
  breadcrumbMcp: string;
  brandPrefix: string;
  heroHighlights: {
    free: string;
    fast: string;
    safe: string;
  };
  primaryCta: string;
  secondaryCta: string;
  quickSteps: readonly {
    step: string;
    title: string;
    detail: string;
  }[];
  catalogSummary: string;
  setupTabs: {
    ariaLabel: string;
    oneClick: string;
    manual: string;
  };
  oneClick: {
    freeBadge: string;
    promptLabel: string;
    copyButton: string;
    copiedButton: string;
    setupDocLabel: string;
    previewText: string;
    expandPromptLabel: string;
    oauthReassurance: string;
    createFreeAccountLink: string;
    prompt: string;
  };
  manual: {
    copyCode: string;
    copied: string;
    copyFailed: string;
    fullGuideLink: string;
    endpointCaption: string;
  };
  act2: {
    eyebrow: string;
    watchPushNote: string;
    demo: {
      sessionBadge: string;
      tabsAriaLabel: string;
      youLabel: string;
      assistantMeta: string;
      draftBadge: string;
      confirmButton: string;
      confirmedBadge: string;
      resetButton: string;
      watchLabel: string;
      toolsLabel: string;
      catalogFooter: string;
    };
  };
  act3: {
    eyebrow: string;
    title: string;
    description: string;
    flowDiagram: McpClientFlowDiagramCopy;
    guarantees: readonly {
      title: string;
      body: string;
    }[];
  };
  promptsSection: {
    eyebrow: string;
    copyPrompt: string;
    copied: string;
    copyFailed: string;
    toolsPrefix: string;
    optInScopeLabels: Record<McpOptInScope, string>;
  };
  trustSection: {
    eyebrow: string;
    beforeLabel: string;
    beforeTitle: string;
    beforeItems: readonly string[];
    afterLabel: string;
    afterTitle: string;
    afterItems: readonly string[];
    stats: {
      freeValue: string;
      freeLabel: string;
      toolsLabel: string;
      scopesLabel: string;
      safetyValue: string;
      safetyLabel: string;
    };
    promises: readonly {
      title: string;
      body: string;
    }[];
  };
  closingSection: {
    secondaryCta: string;
    screenshotAlt: string;
    relatedHeading: string;
    relatedLinks: Record<
      McpClientRelatedLinkId,
      { label: string; description: string }
    >;
  };
};

type OutcomePillarCopy = {
  title: string;
  body: string;
  previewLine?: string;
  previewBadge?: string;
};

type ClientPageCopy = {
  clientName: string;
  shortName: string;
  breadcrumbLabel: string;
  metadata: {
    title: string;
    description: string;
    keywords: string[];
    featureList: string[];
  };
  hero: {
    h1: string;
    subtitle: string;
    oneClickHeading: string;
    manualSteps: readonly string[];
  };
  act2: {
    title: string;
    description: string;
    pillars: Record<McpClientOutcomePillarId, OutcomePillarCopy>;
    demoTitle: string;
    demoScenarios: readonly [
      McpClientDemoScenarioCopy,
      McpClientDemoScenarioCopy,
      McpClientDemoScenarioCopy,
      McpClientDemoScenarioCopy,
    ];
  };
  prompts: {
    title: string;
    description: string;
    items: Record<
      McpClientPromptId,
      { tag: string; title: string; prompt: string }
    >;
  };
  trustTitle: string;
  trustDescription: string;
  faq: {
    title: string;
    items: readonly {
      question: string;
      answer: string;
    }[];
  };
  closing: {
    title: string;
    description: string;
    primaryCta: string;
  };
};

const OUTCOME_PILLAR_ICON: Record<McpClientOutcomePillarId, typeof CalendarRange> =
  {
    weeklyPlan: CalendarRange,
    raceFueling: Flame,
    fatigueDiagnosis: Activity,
    confirmableWatchSync: Watch,
  };

function siteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
}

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
  return MCP_CLIENT_PAGE_SLUGS.map((client) => ({
    lang: "en",
    client,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; client: string }>;
}): Promise<Metadata> {
  const { lang, client } = await params;
  if (lang !== "en" || !isMcpClientPageSlug(client)) {
    notFound();
  }

  const config = MCP_CLIENT_PAGE_CONFIGS[client];
  if (!isLocaleAllowedForPath(lang, config.routePath)) {
    notFound();
  }

  const t = await getTranslations({ locale: "en", namespace: "mcpClientPages" });
  const copy = t.raw(`clients.${client}`) as ClientPageCopy;
  const baseUrl = siteUrl();
  const pageUrl = absoluteLocalizedUrl(baseUrl, "en", config.routePath);

  return {
    title: copy.metadata.title,
    description: copy.metadata.description,
    keywords: copy.metadata.keywords,
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(baseUrl, config.routePath),
    },
    openGraph: {
      title: copy.metadata.title,
      description: copy.metadata.description,
      type: "website",
      locale: openGraphLocale("en"),
      siteName: "Trainingload.ai",
      url: pageUrl,
    },
    twitter: {
      card: "summary_large_image",
      title: copy.metadata.title,
      description: copy.metadata.description,
    },
    robots: robotsForPublicPath("en", config.routePath),
  };
}

export default async function McpClientLandingPage({
  params,
}: {
  params: Promise<{ lang: string; client: string }>;
}) {
  const { lang, client } = await params;
  if (lang !== "en" || !isMcpClientPageSlug(client)) {
    notFound();
  }

  const config = MCP_CLIENT_PAGE_CONFIGS[client];
  if (!isLocaleAllowedForPath(lang, config.routePath)) {
    notFound();
  }

  setRequestLocale("en");

  const [t, tScreenshot, highlightedSnippets] = await Promise.all([
    getTranslations({ locale: "en", namespace: "mcpClientPages" }),
    getTranslations({ locale: "en", namespace: "docsScreenshot" }),
    highlightMcpSnippetList(collectClientPageSnippets(config)),
  ]);

  const common = t.raw("common") as CommonCopy;
  const copy = t.raw(`clients.${client}`) as ClientPageCopy;

  const baseUrl = siteUrl();
  const pageUrl = absoluteLocalizedUrl(baseUrl, "en", config.routePath);
  const appHref = mcpClientAccountHref(client);

  const closingMedia = resolveDocsScreenshot({
    id: MCP_CLIENT_CLOSING_SCREENSHOT_ID,
    locale: "en",
  });
  const webPlatformLabel = tScreenshot("webPlatform");
  const mobilePlatformLabel = tScreenshot("mobilePlatform");

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: copy.metadata.title,
      description: copy.metadata.description,
      lang: "en",
      mainEntityId: schemaId(pageUrl, "application"),
    }),
    webApplicationSchema({
      id: schemaId(pageUrl, "application"),
      url: pageUrl,
      name: copy.hero.h1,
      description: copy.metadata.description,
      applicationCategory: "HealthApplication",
      featureList: copy.metadata.featureList,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        {
          name: common.breadcrumbHome,
          item: `${baseUrl}/`,
        },
        {
          name: common.breadcrumbMcp,
          item: `${baseUrl}/features/mcp`,
        },
        {
          name: copy.breadcrumbLabel,
          item: pageUrl,
        },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(copy.faq.items),
    }),
  ]);

  return (
    <div className={styles.page} data-mcp-client={client}>
      <JsonLd data={jsonLd} id={`features-mcp-${client}-jsonld`} />

      {/* ACT 1: Centered Marketing Hero — Free · 30s Connect · Why Connect MCP & Client */}
      <header className={styles.heroHeader}>
        <div className={`${styles.bleed} ${styles.heroBanner}`}>
          <HeroContourBackdrop />
          <div className="relative z-10 mx-auto max-w-[1132px] px-4 pt-3 pb-2 text-center sm:px-6 sm:pt-7 sm:pb-3">
            <nav
              aria-label={common.breadcrumbAria}
              className="mb-2 flex flex-wrap items-center justify-center gap-1.5 text-caption font-medium text-muted-foreground sm:mb-3"
            >
              <Link
                href="/"
                className="transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {common.breadcrumbHome}
              </Link>
              <span aria-hidden="true">/</span>
              <Link
                href="/features/mcp"
                className="transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {common.breadcrumbMcp}
              </Link>
              <span aria-hidden="true">/</span>
              <span className="text-foreground">{copy.breadcrumbLabel}</span>
            </nav>

            <div className="mb-2.5 flex justify-center sm:mb-3.5">
              <span
                className={styles.clientMarkPill}
                data-testid="mcp-client-mark"
              >
                <McpClientBrandBadge
                  id={config.iconId}
                  className="size-5 sm:size-6"
                />
                <span>
                  {common.brandPrefix} · {copy.clientName}
                </span>
              </span>
            </div>

            <h1 className={styles.heroTitle}>{copy.hero.h1}</h1>

            <p className={styles.heroSubtitle}>{copy.hero.subtitle}</p>

            {/* 3 crisp inline marketing benefit callouts (0 green dots, 0 bordered pills) */}
            <ul
              className="mx-auto mt-3.5 flex max-w-3xl flex-wrap items-center justify-center gap-x-3.5 gap-y-1.5 text-[11.5px] font-medium text-foreground sm:mt-4 sm:gap-x-6 sm:text-[13px]"
              data-testid="mcp-hero-highlights"
            >
              <li className="inline-flex items-center gap-1.5">
                <Sparkles
                  className="size-3.5 shrink-0 text-brand-text"
                  aria-hidden="true"
                />
                <span>{common.heroHighlights.free}</span>
              </li>
              <li className="inline-flex items-center gap-1.5">
                <Zap
                  className="size-3.5 shrink-0 text-brand-text"
                  aria-hidden="true"
                />
                <span>{common.heroHighlights.fast}</span>
              </li>
              <li className="inline-flex items-center gap-1.5">
                <ShieldCheck
                  className="size-3.5 shrink-0 text-brand-text"
                  aria-hidden="true"
                />
                <span>{common.heroHighlights.safe}</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Single Centered Breathable Quick-Connect Stage (above fold on 1440x900 & 390x844, NO twin dark dev boxes!) */}
        <div className={`${styles.shell} relative z-10 mt-4 sm:mt-6`}>
          <div className="mx-auto max-w-3xl">
            <McpClientHeroSetup
              snippets={config.manualSnippets}
              setupGuideUrl={config.setupGuideUrl}
              docsGuideHref={config.docsGuideHref}
              accountHref={appHref}
              highlightedSnippets={highlightedSnippets}
              copy={{
                tabsAriaLabel: common.setupTabs.ariaLabel,
                oneClickTabLabel: common.setupTabs.oneClick,
                manualTabLabel: common.setupTabs.manual,
                oneClickFreeBadge: common.oneClick.freeBadge,
                oneClickHeading: copy.hero.oneClickHeading,
                oneClickPreviewText: common.oneClick.previewText,
                oneClickExpandLabel: common.oneClick.expandPromptLabel,
                oneClickPrompt: common.oneClick.prompt,
                oneClickCopyButton: common.oneClick.copyButton,
                oneClickCopiedButton: common.oneClick.copiedButton,
                setupDocLabel: common.oneClick.setupDocLabel,
                oauthReassurance: common.oneClick.oauthReassurance,
                createFreeAccountLink: common.oneClick.createFreeAccountLink,
                manualSteps: copy.hero.manualSteps,
                manualCopyCode: common.manual.copyCode,
                manualCopied: common.manual.copied,
                manualCopyFailed: common.manual.copyFailed,
                manualFullGuideLink: common.manual.fullGuideLink,
                manualEndpointCaption: common.manual.endpointCaption,
              }}
            />

            <ol
              className="mt-6 grid grid-cols-1 gap-3 sm:mt-7 sm:grid-cols-3 sm:gap-4"
              data-testid="mcp-quick-steps"
            >
              {common.quickSteps.map((item) => (
                <li
                  key={item.step}
                  className="flex items-start gap-2.5 sm:justify-center"
                >
                  <span className="mt-0.5 font-mono text-xs font-bold text-brand-text tabular-nums">
                    0{item.step}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground sm:text-[13px]">
                      {item.title}
                    </div>
                    <div className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">
                      {item.detail}
                    </div>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-3 sm:mt-6">
              <a
                href={appHref}
                rel="noopener noreferrer"
                data-testid="mcp-client-primary-cta"
                className={styles.primaryButton}
              >
                <span>{common.primaryCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </a>
              <Link
                href="/features/mcp"
                data-testid="mcp-client-secondary-cta"
                className={styles.secondaryButton}
              >
                <span>{common.secondaryCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </header>

      {/* ACT 2: Section 2 — What You Can Actually Do Once Connected (Weekly Plan, Fueling, Fatigue, Confirmable Watch Sync) */}
      <section id="capabilities" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-2xl">
            <div className={styles.eyebrow}>{common.act2.eyebrow}</div>
            <h2 className={`${styles.sectionTitle} mt-2.5`}>
              {copy.act2.title}
            </h2>
            <p className={styles.sectionCopy}>{copy.act2.description}</p>
          </div>

          {/* 4 Core Athlete-Outcome Pillars (2x2 clean single-layer borderless Bento) */}
          <div
            className="mt-10 grid gap-5 md:mt-12 md:grid-cols-2"
            data-testid="mcp-client-scenarios-grid"
          >
            {MCP_CLIENT_OUTCOME_PILLAR_IDS.map((pillarId) => {
              const card = copy.act2.pillars[pillarId];
              const Icon = OUTCOME_PILLAR_ICON[pillarId];
              return (
                <article
                  key={pillarId}
                  className={`${styles.bentoSurface} flex flex-col justify-between gap-6 p-6 sm:p-7`}
                  data-testid={`mcp-outcome-card-${pillarId}`}
                >
                  <div>
                    <Icon
                      className="size-5 text-brand-text"
                      aria-hidden="true"
                    />
                    <h3 className="mt-3.5 font-display text-lg font-bold tracking-tight text-foreground">
                      {card.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-pretty text-muted-foreground">
                      {card.body}
                    </p>
                  </div>

                  {/* Clean hairline-separated preview line (0 nested dark sub-boxes) */}
                  {card.previewLine ? (
                    <div className="border-t border-divider pt-3.5 font-mono text-xs font-medium text-foreground tabular-nums">
                      {card.previewLine}
                    </div>
                  ) : (
                    <div className="space-y-2 border-t border-divider pt-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {MCP_CLIENT_WATCH_PUSH_ICONS.map((iconId) => (
                            <McpSourceBrandIcon
                              key={iconId}
                              id={iconId}
                              className="size-5"
                            />
                          ))}
                        </div>
                        {card.previewBadge ? (
                          <span className="font-mono text-[11px] font-semibold text-brand-text">
                            {card.previewBadge}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs leading-5 text-muted-foreground">
                        {common.act2.watchPushNote}
                      </p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Interactive Editorial AI Coach Outcome Preview (0 terminal chrome, 0 nested boxes, 0 green stripes) */}
          <div className="mt-8 md:mt-10">
            <McpClientLiveDemo
              clientIconId={config.iconId}
              copy={{
                title: copy.act2.demoTitle,
                clientShortName: copy.shortName,
                sessionBadge: common.act2.demo.sessionBadge,
                tabsAriaLabel: common.act2.demo.tabsAriaLabel,
                youLabel: common.act2.demo.youLabel,
                assistantMeta: common.act2.demo.assistantMeta,
                draftBadge: common.act2.demo.draftBadge,
                confirmButton: common.act2.demo.confirmButton,
                confirmedBadge: common.act2.demo.confirmedBadge,
                resetButton: common.act2.demo.resetButton,
                watchLabel: common.act2.demo.watchLabel,
                toolsLabel: common.act2.demo.toolsLabel,
                catalogFooter: common.act2.demo.catalogFooter,
                scenarios: copy.act2.demoScenarios,
              }}
            />
          </div>
        </div>
      </section>

      {/* ACT 3: Section 3 — Zero Platform Lock-In: Your Data Always Stays in TrainingLoad.ai */}
      <section id="data-ownership" className={styles.section}>
        <div className={styles.shell}>
          <div className="mx-auto max-w-3xl text-center">
            <div className={styles.eyebrow}>{common.act3.eyebrow}</div>
            <h2 className={`${styles.sectionTitle} mt-2.5`}>
              {common.act3.title}
            </h2>
            <p className="mx-auto mt-3.5 max-w-[60ch] text-sm leading-relaxed text-pretty text-muted-foreground sm:text-base sm:leading-7">
              {common.act3.description}
            </p>
          </div>

          <div className="mt-10 md:mt-14">
            <McpClientFlowDiagram
              currentClientId={config.iconId}
              copy={common.act3.flowDiagram}
            />
          </div>

          {/* 3 Crisp Frameless Ownership Guarantees */}
          <div
            className="mt-12 grid gap-8 border-t border-divider pt-10 md:mt-14 md:grid-cols-3 md:gap-10"
            data-testid="mcp-ownership-guarantees"
          >
            {common.act3.guarantees.map((item) => (
              <div key={item.title} className="min-w-0">
                <h3 className="font-display text-base font-bold tracking-tight text-foreground">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-pretty text-muted-foreground">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 4: Ready-to-Use Prompts (6 One-Click Copy Cards, 2x3 Borderless Grid) */}
      <section id="prompts" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-2xl">
            <div className={styles.eyebrow}>{common.promptsSection.eyebrow}</div>
            <h2 className={`${styles.sectionTitle} mt-2.5`}>
              {copy.prompts.title}
            </h2>
            <p className={styles.sectionCopy}>{copy.prompts.description}</p>
          </div>

          <div
            className="mt-10 grid gap-5 md:mt-12 md:grid-cols-2 lg:grid-cols-3"
            data-testid="mcp-client-prompts-grid"
          >
            {MCP_CLIENT_PROMPTS.map((promptConfig) => {
              const item = copy.prompts.items[promptConfig.id];
              return (
                <article
                  key={promptConfig.id}
                  className={`${styles.bentoSurface} flex flex-col justify-between gap-5 p-6`}
                  data-testid={`mcp-prompt-card-${promptConfig.id}`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1 space-y-1">
                        <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                          {item.tag}
                        </span>
                        <h3 className="font-display text-[15px] font-bold leading-snug tracking-tight text-foreground">
                          {item.title}
                        </h3>
                        {promptConfig.optInScope ? (
                          <span
                            translate="no"
                            className="inline-block font-mono text-[10.5px] font-medium text-brand-text"
                          >
                            {
                              common.promptsSection.optInScopeLabels[
                                promptConfig.optInScope
                              ]
                            }
                          </span>
                        ) : null}
                      </div>

                      <McpCopyAction
                        value={item.prompt}
                        copyLabel={common.promptsSection.copyPrompt}
                        copiedLabel={common.promptsSection.copied}
                        failedLabel={common.promptsSection.copyFailed}
                        variant="secondary"
                        className="shrink-0"
                        testId={`mcp-copy-prompt-${promptConfig.id}`}
                      />
                    </div>

                    <p className="text-[13.5px] leading-relaxed text-pretty text-muted-foreground">
                      “{item.prompt}”
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-divider pt-3 font-mono text-[11px] text-muted-foreground">
                    <span className="sr-only">
                      {common.promptsSection.toolsPrefix}{" "}
                    </span>
                    {promptConfig.tools.map((tool, idx) => (
                      <code key={tool} translate="no" className="text-foreground">
                        {tool}
                        {idx < promptConfig.tools.length - 1 ? " ·" : ""}
                      </code>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 5: Built for Trust & Control (Before vs After + 4-Stat Strip + Privacy Guarantees) */}
      <section id="security" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-2xl">
            <div className={styles.eyebrow}>{common.trustSection.eyebrow}</div>
            <h2 className={`${styles.sectionTitle} mt-2.5`}>
              {copy.trustTitle}
            </h2>
            <p className={styles.sectionCopy}>{copy.trustDescription}</p>
          </div>

          <div
            className="mt-10 grid gap-5 md:mt-12 md:grid-cols-2"
            data-testid="mcp-client-comparison"
          >
            <div className={`${styles.bentoSurface} p-6 sm:p-7`}>
              <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                {common.trustSection.beforeLabel}
              </div>
              <h3 className="mt-1.5 font-display text-lg font-bold tracking-tight text-foreground">
                {common.trustSection.beforeTitle}
              </h3>
              <ul className="mt-5 space-y-3.5">
                {common.trustSection.beforeItems.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground"
                  >
                    <X
                      className="mt-1 size-4 shrink-0 opacity-60"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 text-pretty">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className={`${styles.bentoSurface} p-6 sm:p-7`}>
              <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-text">
                {common.trustSection.afterLabel}
              </div>
              <h3 className="mt-1.5 font-display text-lg font-bold tracking-tight text-foreground">
                {common.trustSection.afterTitle}
              </h3>
              <ul className="mt-5 space-y-3.5">
                {common.trustSection.afterItems.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground"
                  >
                    <Check
                      className="mt-1 size-4 shrink-0 text-brand-text"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 text-pretty">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* 4-Stat Strip */}
          <div className="mx-auto mt-14 grid max-w-4xl grid-cols-2 gap-y-8 text-center sm:grid-cols-4 sm:divide-x sm:divide-divider">
            <div className="px-4">
              <div className={styles.bigStatValue}>
                {common.trustSection.stats.freeValue}
              </div>
              <div className="mt-1.5 text-xs font-medium text-muted-foreground">
                {common.trustSection.stats.freeLabel}
              </div>
            </div>
            <div className="px-4">
              <div className={styles.bigStatValue}>
                {MCP_CAPABILITY_COUNTS.tools}
              </div>
              <div className="mt-1.5 text-xs font-medium text-muted-foreground">
                {common.trustSection.stats.toolsLabel}
              </div>
            </div>
            <div className="px-4">
              <div className={styles.bigStatValue}>
                {MCP_CAPABILITY_COUNTS.scopes}
              </div>
              <div className="mt-1.5 text-xs font-medium text-muted-foreground">
                {common.trustSection.stats.scopesLabel}
              </div>
            </div>
            <div className="px-4">
              <div className={styles.bigStatValue}>
                {common.trustSection.stats.safetyValue}
              </div>
              <div className="mt-1.5 text-xs font-medium text-muted-foreground">
                {common.trustSection.stats.safetyLabel}
              </div>
            </div>
          </div>

          <p className="mt-5 text-center font-mono text-xs text-muted-foreground tabular-nums">
            {common.catalogSummary}
          </p>

          {/* 4 Frameless Privacy Guarantees */}
          <div className="mt-12 grid gap-8 border-t border-divider pt-10 sm:grid-cols-2 lg:grid-cols-4">
            {common.trustSection.promises.map((promise, idx) => (
              <div key={promise.title} className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                  {idx % 2 === 0 ? (
                    <LockKeyhole
                      className="size-4 shrink-0 text-brand-text"
                      aria-hidden="true"
                    />
                  ) : (
                    <ShieldCheck
                      className="size-4 shrink-0 text-brand-text"
                      aria-hidden="true"
                    />
                  )}
                  <span>{promise.title}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  {promise.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 6: FAQ (5 Collapsible Native <details> Questions + Standard Schema.org FAQPage JSON-LD) */}
      <section
        id="faq"
        aria-labelledby="mcp-client-faq-heading"
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className="mx-auto max-w-3xl">
            <h2
              id="mcp-client-faq-heading"
              className={`${styles.sectionTitle} text-center`}
            >
              {copy.faq.title}
            </h2>

            <div className={`${styles.faqList} mt-10 md:mt-12`}>
              {copy.faq.items.map((faq) => (
                <details key={faq.question}>
                  <summary>
                    <span>{faq.question}</span>
                    <Plus className="size-5 shrink-0" aria-hidden="true" />
                  </summary>
                  <div className={styles.faqAnswer}>{faq.answer}</div>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 7: High-Conversion Closing CTA with Real Light/Dark Product Screenshots + Sibling Links */}
      <section
        data-testid="mcp-client-closing-section"
        className={`${styles.bleed} ${styles.closingSection}`}
      >
        <div aria-hidden="true" className={styles.closingAtmosphere} />
        <div className={`${styles.shell} relative z-10`}>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className={styles.sectionTitle}>{copy.closing.title}</h2>
            <p className="mx-auto mt-3.5 max-w-xl text-sm leading-6 text-pretty text-muted-foreground sm:text-[15px] sm:leading-7">
              {copy.closing.description}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <a
                href={appHref}
                rel="noopener noreferrer"
                data-testid="mcp-closing-primary-cta"
                className={styles.primaryButton}
              >
                <span>{copy.closing.primaryCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </a>
              <Link
                href="/features/mcp"
                data-testid="mcp-closing-secondary-cta"
                className={styles.secondaryButton}
              >
                <span>{common.closingSection.secondaryCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div
            className={styles.closingStage}
            data-testid="mcp-closing-showcase"
          >
            <DocsScreenshotVisual
              desktop={closingMedia.desktop}
              mobile={closingMedia.mobile}
              address={closingMedia.destination.address}
              imageAlt={common.closingSection.screenshotAlt}
              webLabel={webPlatformLabel}
              mobileLabel={mobilePlatformLabel}
              imageWidth={1024}
            />
          </div>

          <div
            className="mt-14 md:mt-16"
            data-testid="mcp-client-related-links"
          >
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {common.closingSection.relatedHeading}
            </h3>
            <div className={`${styles.relatedGrid} mt-3`}>
              {config.relatedLinks.map((link) => {
                const text = common.closingSection.relatedLinks[link.id];
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={`${styles.relatedItem} group`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground">
                        {text.label}
                      </div>
                      <div className="mt-0.5 text-xs leading-5 text-muted-foreground">
                        {text.description}
                      </div>
                    </div>
                    <ArrowRight
                      className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

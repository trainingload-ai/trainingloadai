import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  ArrowDown,
  ArrowRight,
  Check,
  ExternalLink,
  Layers,
  LockKeyhole,
  Plus,
  X,
} from "lucide-react";
import { i18n } from "@/lib/i18n";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  robotsForPublicPath,
  withLocalePath,
} from "@/lib/locale-url";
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
import {
  MCP_CAPABILITY_COUNTS,
  MCP_CLUSTER_LINKS,
  MCP_DATA_SOURCES,
  MCP_ENDPOINT_URL,
  mcpAppAccountHref,
  type McpClusterLinkId,
  type McpDataSourceId,
} from "@/lib/mcp-landing";
import { JsonLd } from "@/components/JsonLd";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { McpCopyAction } from "@/components/mcp/McpCopyAction";
import { McpSourceBrandIcon } from "@/components/mcp/McpBrandIcons";
import { McpEndpointCopyBar, type McpEndpointBarCopy } from "@/components/mcp/McpEndpointCopyBar";
import { McpHeroDemo, type McpHeroDemoCopy } from "@/components/mcp/McpHeroDemo";
import { McpHubDiagram, type McpHubDiagramCopy } from "@/components/mcp/McpHubDiagram";
import { McpCapabilityAccordion } from "@/components/mcp/McpCapabilityAccordion";
import { highlightMcpClientSnippets } from "@/components/mcp/highlight-mcp-snippets";
import {
  McpClientConfigurator,
  type McpConfiguratorCopy,
} from "@/components/mcp/McpClientConfigurator";
import {
  McpPromptLibrary,
  type McpPromptLibraryCopy,
} from "@/components/mcp/McpPromptLibrary";
import styles from "@/components/mcp/mcp-landing.module.css";

function siteUrl() {
  return (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
}

type DataSourceCopyItem = {
  name: string;
  methodBadge: string;
  hubRoleLabel: string;
  hubRole: string;
  aiAskLabel: string;
  aiAsk: string;
  guideLabel?: string;
};

type ComparisonRowCopy = {
  dimension: string;
  hub: string;
  manual: string;
};

type FaqItemCopy = {
  question: string;
  answer: string;
};

type McpPageMessages = {
  metadata: {
    title: string;
    description: string;
    keywords: string[];
    featureList: string[];
    breadcrumbs: {
      home: string;
      features: string;
      mcp: string;
    };
  };
  hero: {
    eyebrow: string;
    h1: string;
    subtitle: string;
    primaryCta: string;
    secondaryCta: string;
    endpointBar: McpEndpointBarCopy;
    demo: McpHeroDemoCopy;
    architecture: McpHubDiagramCopy;
  };
  connectSection: {
    eyebrow: string;
    title: string;
    description: string;
    configurator: McpConfiguratorCopy;
  };
  sourcesSection: {
    eyebrow: string;
    title: string;
    description: string;
    toolLabels: {
      fitViewer: string;
      tcxToFit: string;
      gpxToFit: string;
    };
    morePlatformsNote: string;
    morePlatformsLink: string;
    items: Record<McpDataSourceId, DataSourceCopyItem>;
  };
  promptsSection: {
    eyebrow: string;
    title: string;
    description: string;
    library: McpPromptLibraryCopy;
  };
  capabilitiesSection: {
    eyebrow: string;
    title: string;
    description: string;
    stats: {
      toolsLabel: string;
      resourcesLabel: string;
      promptsLabel: string;
      scopesLabel: string;
    };
    toolsLink: string;
    groups: readonly [string, string][];
    comparison: {
      title: string;
      hubColumn: string;
      manualColumn: string;
      rows: readonly ComparisonRowCopy[];
    };
    privacy: {
      title: string;
      description: string;
      items: readonly string[];
      securityLink: string;
    };
  };
  faqSection: {
    eyebrow: string;
    title: string;
    items: readonly FaqItemCopy[];
  };
  closingSection: {
    title: string;
    description: string;
    primaryCta: string;
    secondaryCta: string;
    clusterHeading: string;
    clusterLinks: Record<
      McpClusterLinkId,
      { label: string; description: string }
    >;
  };
};

async function getMcpMessages(locale: string): Promise<McpPageMessages> {
  const t = await getTranslations({ locale, namespace: "features.mcp" });
  return t.raw("landing") as McpPageMessages;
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
  const copy = await getMcpMessages(lang);
  const baseUrl = siteUrl();
  const pageUrl = absoluteLocalizedUrl(baseUrl, lang, "/features/mcp");

  return {
    title: copy.metadata.title,
    description: copy.metadata.description,
    keywords: copy.metadata.keywords,
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(baseUrl, "/features/mcp"),
    },
    openGraph: {
      title: copy.metadata.title,
      description: copy.metadata.description,
      type: "website",
      locale: openGraphLocale(lang),
      siteName: "Trainingload.ai",
      url: pageUrl,
    },
    twitter: {
      card: "summary_large_image",
      title: copy.metadata.title,
      description: copy.metadata.description,
    },
    robots: robotsForPublicPath(lang, "/features/mcp"),
  };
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

export default async function McpFeaturePage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);

  const [copy, tIntro, highlightedSnippets] = await Promise.all([
    getMcpMessages(lang),
    getTranslations({ locale: lang, namespace: "toolIntro" }),
    highlightMcpClientSnippets(),
  ]);
  const baseUrl = siteUrl();
  const pageUrl = absoluteLocalizedUrl(baseUrl, lang, "/features/mcp");
  const appHref = mcpAppAccountHref(lang);
  const connectDocsHref = withLocalePath(lang, "/docs/mcp/connect");

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: copy.metadata.title,
      description: copy.metadata.description,
      lang,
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
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(copy.faqSection.items),
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        {
          name: copy.metadata.breadcrumbs.home,
          item: absoluteLocalizedUrl(baseUrl, lang, "/"),
        },
        {
          name: copy.metadata.breadcrumbs.features,
          item: absoluteLocalizedUrl(baseUrl, lang, "/features"),
        },
        {
          name: copy.metadata.breadcrumbs.mcp,
          item: pageUrl,
        },
      ],
    }),
  ]);

  return (
    <div className={styles.page}>
      <JsonLd data={jsonLd} id="mcp-landing-jsonld" />

      {/* Module 1: Centered Topographic Hero (/tcx-to-fit aligned) + Workbench + 3-Layer Flow */}
      <header className={styles.heroHeader}>
        <div className={`${styles.bleed} ${styles.heroBanner}`}>
          <HeroContourBackdrop />
          <div className="relative z-10 mx-auto max-w-[1132px] px-4 pt-4 pb-3 text-center sm:px-6 sm:pt-9 sm:pb-5">
            <nav
              aria-label="Breadcrumb"
              className="mb-2 flex flex-wrap items-center justify-center gap-1.5 text-caption font-medium text-muted-foreground sm:mb-3"
            >
              <Link
                href={withLocalePath(lang, "/")}
                className="transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {copy.metadata.breadcrumbs.home}
              </Link>
              <span aria-hidden="true">/</span>
              <Link
                href={withLocalePath(lang, "/features")}
                className="transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {copy.metadata.breadcrumbs.features}
              </Link>
              <span aria-hidden="true">/</span>
              <span className="text-foreground">
                {copy.metadata.breadcrumbs.mcp}
              </span>
            </nav>

            <h1 className={styles.heroTitle}>{copy.hero.h1}</h1>

            <div className={styles.heroSubtitleWrap}>
              <ToolIntroToggle
                align="center"
                expandLabel={tIntro("expand")}
                collapseLabel={tIntro("collapse")}
                className={styles.heroSubtitle}
              >
                {copy.hero.subtitle}
              </ToolIntroToggle>
            </div>
          </div>
        </div>

        {/* Hero Workbench: Endpoint Copy Bar + Primary/Secondary CTA + Live Tool Call Demo */}
        <div className={`${styles.shell} relative z-10 mt-5 sm:mt-7`}>
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:items-center lg:gap-10">
            <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
              <McpEndpointCopyBar copy={copy.hero.endpointBar} />

              <div className="flex flex-wrap items-center justify-center gap-3 lg:justify-start">
                <a
                  href={appHref}
                  rel="noopener noreferrer"
                  data-testid="mcp-hero-primary-cta"
                  className={styles.primaryButton}
                >
                  <span>{copy.hero.primaryCta}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </a>
                <a
                  href="#connect-client"
                  data-testid="mcp-hero-secondary-cta"
                  className={styles.secondaryButton}
                >
                  <span>{copy.hero.secondaryCta}</span>
                  <ArrowDown className="size-4 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>

            <McpHeroDemo copy={copy.hero.demo} href={connectDocsHref} />
          </div>

          {/* Hub-and-Spoke Convergence Diagram */}
          <McpHubDiagram copy={copy.hero.architecture} />
        </div>
      </header>

      {/* Band 2: Interactive "Connect Your AI Client" Configurator */}
      <section id="connect-client" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-2xl">
            <h2 className={styles.sectionTitle}>
              {copy.connectSection.title}
            </h2>
            <p className={styles.sectionCopy}>
              {copy.connectSection.description}
            </p>
          </div>
          <div className="mt-10 md:mt-14">
            <McpClientConfigurator
              lang={lang}
              copy={copy.connectSection.configurator}
              highlightedSnippets={highlightedSnippets}
            />
          </div>
        </div>
      </section>

      {/* Band 3: Tailark Mist Logo Dock + Ultra-Compact 3-Element Source Tiles */}
      <section id="data-sources" className={styles.section}>
        <div className={styles.shell}>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className={styles.sectionTitle}>
              {copy.sourcesSection.title}
            </h2>
          </div>

          <div className="mt-10 grid gap-4 md:mt-14 md:grid-cols-2 lg:grid-cols-3">
            {MCP_DATA_SOURCES.map((source) => {
              const item = copy.sourcesSection.items[source.id];
              const cardLinkHref = source.href ?? source.guideHref;
              const isWideFileCard = Boolean(source.toolLinks);
              const iconId = source.id === "files" ? "fitFiles" : source.id;
              return (
                <article
                  key={source.id}
                  className={`${styles.bentoSurface} flex flex-col justify-between gap-4 p-5 sm:p-6 ${isWideFileCard ? "md:col-span-2 lg:col-span-2" : ""}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <McpSourceBrandIcon id={iconId} className="size-8" />
                      <div className="min-w-0">
                        <h3 className="font-display text-base font-bold text-foreground">
                          {item.name}
                        </h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {item.hubRole}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-badge bg-background px-2.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground dark:bg-card">
                      {item.methodBadge}
                    </span>
                  </div>

                  {source.toolLinks ? (
                    <div className="flex flex-wrap gap-2">
                      {source.toolLinks.map((tool) => (
                        <Link
                          key={tool.href}
                          href={withLocalePath(lang, tool.href)}
                          className="inline-flex items-center gap-1.5 rounded-control bg-background px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:bg-card"
                        >
                          <span>
                            {copy.sourcesSection.toolLabels[tool.id]}
                          </span>
                          <ArrowRight
                            className="size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        </Link>
                      ))}
                    </div>
                  ) : cardLinkHref && item.guideLabel ? (
                    <div>
                      <Link
                        href={withLocalePath(lang, cardLinkHref)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground transition-opacity hover:opacity-75 focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                      >
                        <span>{item.guideLabel}</span>
                        <ArrowRight
                          className="size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      </Link>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 text-sm">
            <p className="text-muted-foreground">
              {copy.sourcesSection.morePlatformsNote}
            </p>
            <Link
              href={withLocalePath(lang, "/docs/guide/integrations")}
              className="inline-flex items-center gap-1.5 font-semibold text-foreground transition-opacity hover:opacity-75 focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <span>{copy.sourcesSection.morePlatformsLink}</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Band 4: Interactive Single-Card Prompt Switcher (6 scenario tabs -> 1 active card) */}
      <section id="prompts" className={styles.section}>
        <div className={styles.shell}>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className={styles.sectionTitle}>
              {copy.promptsSection.title}
            </h2>
          </div>
          <div className="mt-10 md:mt-12">
            <McpPromptLibrary copy={copy.promptsSection.library} />
          </div>
        </div>
      </section>

      {/* Band 5: Tailark Dusk Two-Tone Stats + Scannable Check/Cross Comparison Table + Privacy Strip */}
      <section id="capabilities" className={styles.section}>
        <div className={styles.shell}>
          <div className="mx-auto max-w-3xl text-center">
            <h2 className={styles.sectionTitle}>
              {copy.capabilitiesSection.title}
            </h2>
            <p className="mx-auto mt-3 max-w-[46ch] text-base leading-relaxed text-muted-foreground">
              {copy.capabilitiesSection.privacy.description}
            </p>
          </div>

          {/* Tailark Dusk Frameless Giant Stats with Hairline Vertical Dividers */}
          <div className="mx-auto mt-12 grid max-w-3xl grid-cols-2 gap-y-8 text-center sm:grid-cols-4 sm:divide-x sm:divide-divider">
            <div className="px-4">
              <div className={styles.bigStatValue}>
                {MCP_CAPABILITY_COUNTS.tools}
              </div>
              <div className="mt-1.5 text-xs font-medium text-muted-foreground">
                {copy.capabilitiesSection.stats.toolsLabel}
              </div>
            </div>
            <div className="px-4">
              <div className={styles.bigStatValue}>
                {MCP_CAPABILITY_COUNTS.resources}
              </div>
              <div className="mt-1.5 text-xs font-medium text-muted-foreground">
                {copy.capabilitiesSection.stats.resourcesLabel}
              </div>
            </div>
            <div className="px-4">
              <div className={styles.bigStatValue}>
                {MCP_CAPABILITY_COUNTS.prompts}
              </div>
              <div className="mt-1.5 text-xs font-medium text-muted-foreground">
                {copy.capabilitiesSection.stats.promptsLabel}
              </div>
            </div>
            <div className="px-4">
              <div className={styles.bigStatValue}>
                {MCP_CAPABILITY_COUNTS.scopes}
              </div>
              <div className="mt-1.5 text-xs font-medium text-muted-foreground">
                {copy.capabilitiesSection.stats.scopesLabel}
              </div>
            </div>
          </div>

          {/* affectUI Horizontal Expandable Accordion: 1 active 85%-visual stage + 3 narrow '+' vertical cards */}
          <McpCapabilityAccordion groups={copy.capabilitiesSection.groups} />

          <div className="mt-8 text-center">
            <Link
              href={withLocalePath(lang, "/docs/mcp/tools")}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground transition-opacity hover:opacity-75 focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <span>{copy.capabilitiesSection.toolsLink}</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Link>
          </div>

          {/* Scannable 3-Row Check/Cross Comparison Table + Compact Icon Privacy Strip */}
          <div className="mt-20 grid gap-12 lg:mt-24 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-start lg:gap-16">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Layers
                  className="size-4 shrink-0 text-brand-text"
                  aria-hidden="true"
                />
                <span>{copy.capabilitiesSection.comparison.title}</span>
              </div>

              <div className={`${styles.bentoSurface} mt-5 overflow-hidden`}>
                <div className="hidden grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3 border-b border-divider px-5 py-3 text-[11px] font-semibold sm:grid">
                  <span className="text-muted-foreground" />
                  <span className="text-brand-text">
                    {copy.capabilitiesSection.comparison.hubColumn}
                  </span>
                  <span className="text-muted-foreground">
                    {copy.capabilitiesSection.comparison.manualColumn}
                  </span>
                </div>
                <div className="divide-y divide-divider">
                  {copy.capabilitiesSection.comparison.rows.map((row) => (
                    <div
                      key={row.dimension}
                      className="grid grid-cols-1 gap-2.5 px-5 py-4 text-xs sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-3"
                    >
                      <div className="font-semibold text-foreground">
                        {row.dimension}
                      </div>
                      <div className="flex items-start gap-2 leading-relaxed text-foreground">
                        <Check
                          className="mt-0.5 size-3.5 shrink-0 text-brand-text"
                          aria-hidden="true"
                        />
                        <span>{row.hub}</span>
                      </div>
                      <div className="flex items-start gap-2 leading-relaxed text-muted-foreground">
                        <X
                          className="mt-0.5 size-3.5 shrink-0 opacity-60"
                          aria-hidden="true"
                        />
                        <span>{row.manual}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex min-w-0 flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <LockKeyhole
                    className="size-4 shrink-0 text-brand-text"
                    aria-hidden="true"
                  />
                  <span>{copy.capabilitiesSection.privacy.title}</span>
                </div>

                <ul className="mt-5 space-y-3.5">
                  {copy.capabilitiesSection.privacy.items.map((item) => (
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

              <div className="mt-7">
                <Link
                  href={withLocalePath(lang, "/docs/mcp/security")}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground transition-opacity hover:opacity-75 focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span>{copy.capabilitiesSection.privacy.securityLink}</span>
                  <ArrowRight
                    className="size-4 shrink-0"
                    aria-hidden="true"
                  />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Band 6: Calm Centered Narrow FAQ (FAQPage JSON-LD) */}
      <section
        id="faq"
        aria-labelledby="mcp-faq-heading"
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className="mx-auto max-w-3xl">
            <h2
              id="mcp-faq-heading"
              className={`${styles.sectionTitle} text-center`}
            >
              {copy.faqSection.title}
            </h2>

            <div className={`${styles.faqList} mt-10 md:mt-12`}>
              {copy.faqSection.items.map((faq) => (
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

      {/* Module 7: Compact Centered Closing CTA Band + Lightweight Cluster Links */}
      <section
        data-testid="mcp-closing-section"
        className={`${styles.bleed} ${styles.closingSection}`}
      >
        <div aria-hidden="true" className={styles.closingAtmosphere} />
        <div className={`${styles.shell} relative z-10`}>
          <div className="mx-auto max-w-2xl text-center">
            <div className={styles.closingEndpointRow}>
              <code className="min-w-0 truncate font-mono text-xs font-medium text-foreground sm:text-[13px]">
                {MCP_ENDPOINT_URL}
              </code>
              <McpCopyAction
                value={MCP_ENDPOINT_URL}
                copyLabel={copy.hero.endpointBar.copyUrl}
                copiedLabel={copy.hero.endpointBar.copied}
                failedLabel={copy.hero.endpointBar.copyFailed}
                testId="mcp-closing-copy-button"
              />
            </div>

            <h2 className={`${styles.sectionTitle} mt-5`}>
              {copy.closingSection.title}
            </h2>
            <p className="mx-auto mt-3.5 max-w-xl text-sm leading-6 text-pretty text-muted-foreground sm:text-[15px] sm:leading-7">
              {copy.closingSection.description}
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <a
                href={appHref}
                rel="noopener noreferrer"
                data-testid="mcp-closing-primary-cta"
                className={styles.primaryButton}
              >
                <span>{copy.closingSection.primaryCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </a>
              <Link
                href={withLocalePath(lang, "/docs/mcp")}
                data-testid="mcp-closing-secondary-cta"
                className={styles.secondaryButton}
              >
                <span>{copy.closingSection.secondaryCta}</span>
                <ExternalLink
                  className="size-4 shrink-0"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>

          <div className={styles.clusterStrip} data-testid="mcp-cluster-links">
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {copy.closingSection.clusterHeading}
            </h3>
            <div className={`${styles.clusterGrid} mt-3`}>
              {MCP_CLUSTER_LINKS.map((link) => {
                const text = copy.closingSection.clusterLinks[link.id];
                const href = link.englishOnly
                  ? link.href
                  : withLocalePath(lang, link.href);
                return (
                  <Link
                    key={link.id}
                    href={href}
                    className={`${styles.clusterItem} group`}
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

import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  ArrowDown,
  ArrowRight,
  Check,
  Database,
  ExternalLink,
  Layers,
  LockKeyhole,
  Plus,
  Sparkles,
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
import { McpEndpointCopyBar, type McpEndpointBarCopy } from "@/components/mcp/McpEndpointCopyBar";
import { McpHeroDemo, type McpHeroDemoCopy } from "@/components/mcp/McpHeroDemo";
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

type ArchitectureNodeCopy = {
  eyebrow: string;
  title: string;
  items: string;
};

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
    architecture: {
      ariaLabel: string;
      sources: ArchitectureNodeCopy;
      hub: ArchitectureNodeCopy;
      clients: ArchitectureNodeCopy;
    };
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

  const [copy, tIntro] = await Promise.all([
    getMcpMessages(lang),
    getTranslations({ locale: lang, namespace: "toolIntro" }),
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
          <div className="relative z-10 mx-auto max-w-[1132px] px-4 pt-3 pb-3 text-center sm:px-6 sm:pt-7 sm:pb-5">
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

            <div
              data-testid="mcp-hero-badge"
              className="inline-flex items-center gap-2 rounded-badge bg-brand-soft px-3 py-1 text-caption font-semibold text-brand-text"
            >
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-brand"
              />
              <span>{copy.hero.eyebrow}</span>
            </div>

            <h1 className="mx-auto mt-2.5 max-w-4xl font-display text-[1.625rem] leading-[1.12] font-bold tracking-tight text-balance text-foreground sm:mt-3.5 sm:text-4xl lg:text-[2.625rem] lg:leading-[1.08]">
              {copy.hero.h1}
            </h1>

            <div className="mt-2 sm:mt-3">
              <ToolIntroToggle
                align="center"
                expandLabel={tIntro("expand")}
                collapseLabel={tIntro("collapse")}
                className="text-sm leading-6 sm:text-[15px] sm:leading-6"
              >
                {copy.hero.subtitle}
              </ToolIntroToggle>
            </div>
          </div>
        </div>

        {/* Hero Workbench: Endpoint Copy Bar + Primary/Secondary CTA + Live Tool Call Demo */}
        <div className={`${styles.shell} relative z-10 mt-1 sm:mt-2`}>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:items-center lg:gap-6">
            <div className="flex min-w-0 flex-col gap-3.5 sm:gap-4">
              <McpEndpointCopyBar copy={copy.hero.endpointBar} />

              <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 lg:justify-start">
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

          {/* 3-Layer Architecture Flow Strip */}
          <div
            aria-label={copy.hero.architecture.ariaLabel}
            data-testid="mcp-architecture-strip"
            className="mt-5 grid items-stretch gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] md:items-center lg:mt-6"
          >
            <article
              className={`${styles.bentoSurface} flex h-full flex-col justify-center p-4 sm:p-5`}
            >
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                <Database className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{copy.hero.architecture.sources.eyebrow}</span>
              </div>
              <h2 className="mt-2 font-display text-base font-bold text-foreground">
                {copy.hero.architecture.sources.title}
              </h2>
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground sm:text-[13px]">
                {copy.hero.architecture.sources.items}
              </p>
            </article>

            <div
              aria-hidden="true"
              className="hidden items-center justify-center text-muted-foreground/70 md:flex"
            >
              <ArrowRight className="size-4" />
            </div>

            <article
              data-testid="mcp-architecture-hub"
              className={`${styles.hubCard} flex h-full flex-col justify-center p-4 sm:p-5`}
            >
              <div className="relative z-10">
                <div className="inline-flex items-center gap-1.5 rounded-badge bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-brand-text">
                  <span
                    className="size-1.5 rounded-full bg-brand"
                    aria-hidden="true"
                  />
                  <span>{copy.hero.architecture.hub.eyebrow}</span>
                </div>
                <h2 className="mt-2 font-display text-base font-bold text-foreground">
                  {copy.hero.architecture.hub.title}
                </h2>
                <p className="mt-1.5 text-xs leading-5 text-muted-foreground sm:text-[13px]">
                  {copy.hero.architecture.hub.items}
                </p>
              </div>
            </article>

            <div
              aria-hidden="true"
              className="hidden items-center justify-center text-muted-foreground/70 md:flex"
            >
              <ArrowRight className="size-4" />
            </div>

            <article
              className={`${styles.bentoSurface} flex h-full flex-col justify-center p-4 sm:p-5`}
            >
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{copy.hero.architecture.clients.eyebrow}</span>
              </div>
              <h2 className="mt-2 font-display text-base font-bold text-foreground">
                {copy.hero.architecture.clients.title}
              </h2>
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground sm:text-[13px]">
                {copy.hero.architecture.clients.items}
              </p>
            </article>
          </div>
        </div>
      </header>

      {/* Module 2: Interactive "Connect Your AI Client" Configurator */}
      <section id="connect-client" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-3xl">
            <p className="marketing-eyebrow">{copy.connectSection.eyebrow}</p>
            <h2 className="marketing-title">{copy.connectSection.title}</h2>
            <p className="marketing-copy">{copy.connectSection.description}</p>
          </div>
          <div className="mt-7">
            <McpClientConfigurator
              lang={lang}
              copy={copy.connectSection.configurator}
            />
          </div>
        </div>
      </section>

      {/* Module 3: Data Sources Bento Wall */}
      <section id="data-sources" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-3xl">
            <p className="marketing-eyebrow">{copy.sourcesSection.eyebrow}</p>
            <h2 className="marketing-title">{copy.sourcesSection.title}</h2>
            <p className="marketing-copy">{copy.sourcesSection.description}</p>
          </div>

          <div className="mt-7 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {MCP_DATA_SOURCES.map((source) => {
              const item = copy.sourcesSection.items[source.id];
              const cardLinkHref = source.href ?? source.guideHref;
              const isWideFileCard = Boolean(source.toolLinks);
              return (
                <article
                  key={source.id}
                  className={`${styles.bentoSurface} flex flex-col justify-between gap-4 p-5 ${isWideFileCard ? "md:col-span-2 lg:col-span-2" : ""}`}
                >
                  <div className="space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-lg font-bold text-foreground">
                        {item.name}
                      </h3>
                      <span className="rounded-badge bg-card px-2.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground shadow-xs">
                        {item.methodBadge}
                      </span>
                    </div>

                    <div
                      className={`text-sm leading-6 ${isWideFileCard ? "grid gap-3.5 sm:grid-cols-2" : "space-y-2.5"}`}
                    >
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                          {item.hubRoleLabel}
                        </div>
                        <p className="mt-0.5 text-foreground">{item.hubRole}</p>
                      </div>
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                          {item.aiAskLabel}
                        </div>
                        <p className="mt-0.5 text-muted-foreground">
                          {item.aiAsk}
                        </p>
                      </div>
                    </div>
                  </div>

                  {source.toolLinks ? (
                    <div
                      className={`${styles.dividerTop} flex flex-wrap gap-2 pt-3`}
                    >
                      {source.toolLinks.map((tool) => (
                        <Link
                          key={tool.href}
                          href={withLocalePath(lang, tool.href)}
                          className="inline-flex items-center gap-1 rounded-control bg-card px-2.5 py-1 text-xs font-semibold text-foreground shadow-xs transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          <span>{copy.sourcesSection.toolLabels[tool.id]}</span>
                          <ArrowRight
                            className="size-3 shrink-0"
                            aria-hidden="true"
                          />
                        </Link>
                      ))}
                    </div>
                  ) : cardLinkHref && item.guideLabel ? (
                    <div className={`${styles.dividerTop} pt-3`}>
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

          <div
            className={`${styles.bentoPanel} mt-4 flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm`}
          >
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

      {/* Module 4: "What You Can Ask Your AI" — 6 Copyable Real Endurance Prompts */}
      <section id="prompts" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-3xl">
            <p className="marketing-eyebrow">{copy.promptsSection.eyebrow}</p>
            <h2 className="marketing-title">{copy.promptsSection.title}</h2>
            <p className="marketing-copy">{copy.promptsSection.description}</p>
          </div>
          <div className="mt-7">
            <McpPromptLibrary copy={copy.promptsSection.library} />
          </div>
        </div>
      </section>

      {/* Module 5: Hub Capability Boundaries & Private by Construction */}
      <section id="capabilities" className={styles.section}>
        <div className={styles.shell}>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-3xl">
              <p className="marketing-eyebrow">
                {copy.capabilitiesSection.eyebrow}
              </p>
              <h2 className="marketing-title">
                {copy.capabilitiesSection.title}
              </h2>
              <p className="marketing-copy">
                {copy.capabilitiesSection.description}
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <div
                className={`${styles.bentoPanel} px-4 py-2.5 text-center tabular-nums`}
              >
                <div className="font-display text-xl font-bold text-foreground">
                  {MCP_CAPABILITY_COUNTS.tools}
                </div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  {copy.capabilitiesSection.stats.toolsLabel}
                </div>
              </div>
              <div
                className={`${styles.bentoPanel} px-4 py-2.5 text-center tabular-nums`}
              >
                <div className="font-display text-xl font-bold text-foreground">
                  {MCP_CAPABILITY_COUNTS.resources}
                </div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  {copy.capabilitiesSection.stats.resourcesLabel}
                </div>
              </div>
              <div
                className={`${styles.bentoPanel} px-4 py-2.5 text-center tabular-nums`}
              >
                <div className="font-display text-xl font-bold text-foreground">
                  {MCP_CAPABILITY_COUNTS.prompts}
                </div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  {copy.capabilitiesSection.stats.promptsLabel}
                </div>
              </div>
              <div
                className={`${styles.bentoPanel} px-4 py-2.5 text-center tabular-nums`}
              >
                <div className="font-display text-xl font-bold text-foreground">
                  {MCP_CAPABILITY_COUNTS.scopes}
                </div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  {copy.capabilitiesSection.stats.scopesLabel}
                </div>
              </div>
            </div>
          </div>

          {/* 4 Capability Category Bento Cards */}
          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {copy.capabilitiesSection.groups.map(([title, detail], index) => (
              <article
                key={title}
                className={`${styles.bentoSurface} flex flex-col justify-between p-5`}
              >
                <div>
                  <div className="font-mono text-xs font-semibold text-muted-foreground tabular-nums">
                    {String(index + 1).padStart(2, "0")}
                  </div>
                  <h3 className="mt-3.5 font-display text-lg font-bold text-foreground">
                    {title}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {detail}
                  </p>
                </div>
              </article>
            ))}
          </div>

          <div className="mt-4">
            <Link
              href={withLocalePath(lang, "/docs/mcp/tools")}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground transition-opacity hover:opacity-75 focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <span>{copy.capabilitiesSection.toolsLink}</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Link>
          </div>

          {/* Why Training Hub vs Manual FIT/CSV (surface) + Private by Construction (card) */}
          <div className="mt-8 grid gap-5 lg:grid-cols-2">
            <div className={`${styles.bentoSurface} p-5 sm:p-6`}>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                <Layers className="size-4 shrink-0" aria-hidden="true" />
                <span>{copy.capabilitiesSection.comparison.title}</span>
              </div>

              <div className="mt-4 space-y-3">
                {copy.capabilitiesSection.comparison.rows.map((row) => (
                  <div
                    key={row.dimension}
                    className={`${styles.bentoInner} p-4`}
                  >
                    <div className="text-xs font-bold uppercase tracking-[0.08em] text-foreground">
                      {row.dimension}
                    </div>
                    <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                      <div className={`${styles.bentoInset} p-3`}>
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                          <span
                            className="size-1.5 rounded-full bg-brand"
                            aria-hidden="true"
                          />
                          <span>
                            {copy.capabilitiesSection.comparison.hubColumn}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-5 text-foreground">
                          {row.hub}
                        </p>
                      </div>
                      <div className="rounded-control bg-muted/50 p-3">
                        <div className="text-[11px] font-semibold text-muted-foreground">
                          {copy.capabilitiesSection.comparison.manualColumn}
                        </div>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">
                          {row.manual}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div
              className={`${styles.bentoPanel} flex flex-col justify-between p-5 sm:p-6`}
            >
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  <LockKeyhole className="size-4 shrink-0" aria-hidden="true" />
                  <span>{copy.capabilitiesSection.privacy.title}</span>
                </div>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">
                  {copy.capabilitiesSection.privacy.description}
                </p>

                <ul className="mt-5 space-y-2.5">
                  {copy.capabilitiesSection.privacy.items.map((item) => (
                    <li
                      key={item}
                      className={`${styles.bentoInset} flex items-start gap-3 px-4 py-3 text-sm leading-6 text-foreground`}
                    >
                      <Check
                        className="mt-1 size-4 shrink-0 text-brand-text"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className={`${styles.dividerTop} mt-5 pt-4`}>
                <Link
                  href={withLocalePath(lang, "/docs/mcp/security")}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground transition-opacity hover:opacity-75 focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span>{copy.capabilitiesSection.privacy.securityLink}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Module 6: 6 High-Intent FAQs + Matching FAQPage JSON-LD */}
      <section
        id="faq"
        aria-labelledby="mcp-faq-heading"
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className="max-w-3xl">
            <p className="marketing-eyebrow">{copy.faqSection.eyebrow}</p>
            <h2 id="mcp-faq-heading" className="marketing-title">
              {copy.faqSection.title}
            </h2>
          </div>

          <div className={`${styles.faqList} mt-7`}>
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
      </section>

      {/* Module 7: Compact Centered Closing CTA Band + Lightweight Cluster Links */}
      <section
        data-testid="mcp-closing-section"
        className={`${styles.bleed} ${styles.closingSection}`}
      >
        <div className={styles.shell}>
          <div className="mx-auto max-w-2xl text-center">
            <div className={styles.closingEndpointRow}>
              <span
                className="size-1.5 shrink-0 rounded-full bg-brand"
                aria-hidden="true"
              />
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

            <h2 className="mt-5 font-display text-2xl font-bold tracking-[-0.025em] text-balance text-foreground sm:text-3xl lg:text-[2rem] lg:leading-[1.16]">
              {copy.closingSection.title}
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-muted-foreground sm:text-[15px]">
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

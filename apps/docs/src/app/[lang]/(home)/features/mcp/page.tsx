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
import { McpEndpointCopyBar, type McpEndpointBarCopy } from "@/components/mcp/McpEndpointCopyBar";
import { McpHeroDemo, type McpHeroDemoLabels } from "@/components/mcp/McpHeroDemo";
import {
  McpClientConfigurator,
  type McpConfiguratorCopy,
} from "@/components/mcp/McpClientConfigurator";
import {
  McpPromptLibrary,
  type McpPromptLibraryCopy,
} from "@/components/mcp/McpPromptLibrary";
import { getMcpTerminalCopy } from "../../_components/mcp-terminal-copy";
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
    demo: McpHeroDemoLabels;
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
    clusterLinks: Record<McpClusterLinkId, { label: string; description: string }>;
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
          <path d="M1080 390 C 1020 310, 1065 190, 1170 120 C 1275 50, 1390 68, 1490 140" />
          <path d="M1125 405 C 1080 326, 1120 225, 1210 164 C 1295 108, 1398 118, 1485 184" />
          <path d="M1175 415 C 1142 348, 1175 262, 1250 212 C 1320 166, 1410 175, 1478 228" />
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

  const copy = await getMcpMessages(lang);
  const terminalCopy = getMcpTerminalCopy(lang);
  const baseUrl = siteUrl();
  const pageUrl = absoluteLocalizedUrl(baseUrl, lang, "/features/mcp");
  const appHref = mcpAppAccountHref(lang);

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

      {/* Module 1: Hero — Endurance Hub Positioning + One-Click Endpoint + Live Demo */}
      <header className={styles.heroHeader}>
        <HeroContourBackdrop />
        <div className={`${styles.shell} relative`}>
          <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)] lg:gap-10">
            <div className="min-w-0 space-y-5">
              <div className="inline-flex items-center gap-2 rounded-control bg-surface px-3 py-1 text-xs font-semibold tracking-[0.12em] uppercase text-muted-foreground">
                <span
                  className="size-1.5 rounded-full bg-brand"
                  aria-hidden="true"
                />
                <span>{copy.hero.eyebrow}</span>
              </div>

              <h1 className="font-display text-balance text-3xl font-bold tracking-[-0.03em] text-foreground sm:text-4xl lg:text-[2.85rem] lg:leading-[1.06]">
                {copy.hero.h1}
              </h1>

              <p className="max-w-xl text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                {copy.hero.subtitle}
              </p>

              <McpEndpointCopyBar copy={copy.hero.endpointBar} />

              <div className="flex flex-wrap items-center gap-3 pt-0.5">
                <a
                  href={appHref}
                  rel="noopener noreferrer"
                  className={styles.primaryButton}
                >
                  <span>{copy.hero.primaryCta}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </a>
                <a href="#connect-client" className={styles.secondaryButton}>
                  <span>{copy.hero.secondaryCta}</span>
                  <ArrowDown className="size-4 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>

            <McpHeroDemo copy={terminalCopy} labels={copy.hero.demo} />
          </div>

          {/* 3-Layer Architecture Flow Strip */}
          <div
            aria-label={copy.hero.architecture.ariaLabel}
            className="mt-8 grid gap-3 md:grid-cols-3"
          >
            <article className={`${styles.bentoSurface} p-4 sm:p-5`}>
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

            <article className="min-w-0 rounded-surface bg-foreground p-4 text-background sm:p-5">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] opacity-80">
                <span
                  className="size-1.5 rounded-full bg-brand"
                  aria-hidden="true"
                />
                <span>{copy.hero.architecture.hub.eyebrow}</span>
              </div>
              <h2 className="mt-2 font-display text-base font-bold">
                {copy.hero.architecture.hub.title}
              </h2>
              <p className="mt-1.5 text-xs leading-5 opacity-80 sm:text-[13px]">
                {copy.hero.architecture.hub.items}
              </p>
            </article>

            <article className={`${styles.bentoSurface} p-4 sm:p-5`}>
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
              return (
                <article
                  key={source.id}
                  className={`${styles.bentoSurface} flex flex-col justify-between gap-4 p-5`}
                >
                  <div className="space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-lg font-bold text-foreground">
                        {item.name}
                      </h3>
                      <span className="rounded-control bg-card px-2.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                        {item.methodBadge}
                      </span>
                    </div>

                    <div className="space-y-2.5 text-sm leading-6">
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
                    <div className="flex flex-wrap gap-2 border-t border-border/50 pt-3">
                      {source.toolLinks.map((tool) => (
                        <Link
                          key={tool.href}
                          href={withLocalePath(lang, tool.href)}
                          className="inline-flex items-center gap-1 rounded-control bg-card px-2.5 py-1 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
                    <div className="border-t border-border/50 pt-3">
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
            className={`${styles.bentoSurface} mt-4 flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm`}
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

            <div className="flex flex-wrap gap-2">
              <div
                className={`${styles.bentoSurface} px-4 py-2.5 text-center tabular-nums`}
              >
                <div className="font-display text-xl font-bold text-foreground">
                  {MCP_CAPABILITY_COUNTS.tools}
                </div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  {copy.capabilitiesSection.stats.toolsLabel}
                </div>
              </div>
              <div
                className={`${styles.bentoSurface} px-4 py-2.5 text-center tabular-nums`}
              >
                <div className="font-display text-xl font-bold text-foreground">
                  {MCP_CAPABILITY_COUNTS.resources}
                </div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  {copy.capabilitiesSection.stats.resourcesLabel}
                </div>
              </div>
              <div
                className={`${styles.bentoSurface} px-4 py-2.5 text-center tabular-nums`}
              >
                <div className="font-display text-xl font-bold text-foreground">
                  {MCP_CAPABILITY_COUNTS.prompts}
                </div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  {copy.capabilitiesSection.stats.promptsLabel}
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
                  <h3 className="mt-4 font-display text-lg font-bold text-foreground">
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

          {/* Why Training Hub vs Manual FIT/CSV + Private by Construction */}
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
                      <div className="rounded-control bg-surface p-3">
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
                      <div className="rounded-control bg-muted/60 p-3">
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
              className={`${styles.bentoSurface} flex flex-col justify-between p-5 sm:p-6`}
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
                      className={`${styles.bentoInner} flex items-start gap-3 px-4 py-3 text-sm leading-6 text-foreground`}
                    >
                      <Check
                        className="mt-1 size-4 shrink-0 text-foreground"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-5 pt-4 border-t border-border/50">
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

      {/* Module 7: Bottom Conversion CTA + Internal Cluster Links */}
      <section className={styles.section}>
        <div className={styles.shell}>
          <div className={`${styles.bentoSurface} p-6 sm:p-8 lg:p-10`}>
            <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <div className="inline-flex items-center gap-2 font-mono text-xs text-muted-foreground">
                  <span
                    className="size-1.5 rounded-full bg-brand"
                    aria-hidden="true"
                  />
                  <span>{MCP_ENDPOINT_URL}</span>
                </div>
                <h2 className="mt-3 font-display text-2xl font-bold tracking-[-0.025em] text-foreground sm:text-3xl">
                  {copy.closingSection.title}
                </h2>
                <p className="mt-3 text-sm leading-6 text-muted-foreground sm:text-base">
                  {copy.closingSection.description}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={appHref}
                  rel="noopener noreferrer"
                  className={styles.primaryButton}
                >
                  <span>{copy.closingSection.primaryCta}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </a>
                <Link
                  href={withLocalePath(lang, "/docs/mcp")}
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
          </div>

          <div className="mt-8">
            <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
              {copy.closingSection.clusterHeading}
            </h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {MCP_CLUSTER_LINKS.map((link) => {
                const text = copy.closingSection.clusterLinks[link.id];
                const href = link.englishOnly
                  ? link.href
                  : withLocalePath(lang, link.href);
                return (
                  <Link
                    key={link.id}
                    href={href}
                    className={`${styles.bentoSurface} group flex items-center justify-between gap-3 p-4 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`}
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

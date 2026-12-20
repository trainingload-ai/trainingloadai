import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowDown, ArrowRight, Check, Plus, Terminal, X } from "lucide-react";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  isLocaleAllowedForPath,
  robotsForPublicPath,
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
import { type McpOptInScope } from "@/lib/mcp-landing";
import {
  collectClientPageSnippets,
  isMcpClientPageSlug,
  MCP_CLIENT_PAGE_CONFIGS,
  MCP_CLIENT_PAGE_SLUGS,
  MCP_HUB_FLOW_SOURCE_ICONS,
  mcpClientAccountHref,
  type McpClientRelatedLinkId,
} from "@/lib/mcp-client-pages";
import { JsonLd } from "@/components/JsonLd";
import {
  McpClientBrandBadge,
  McpSourceBrandIcon,
} from "@/components/mcp/McpBrandIcons";
import { McpCopyAction } from "@/components/mcp/McpCopyAction";
import { highlightMcpSnippetList } from "@/components/mcp/highlight-mcp-snippets";
import {
  McpClientSetupSwitcher,
  type McpClientSetupModeCopy,
} from "@/components/mcp/McpClientSetupSwitcher";
import styles from "@/components/mcp/mcp-client-page.module.css";

type CommonCopy = {
  breadcrumbAria: string;
  breadcrumbHome: string;
  breadcrumbHub: string;
  catalogSummary: string;
  copyCommand: string;
  copyConfig: string;
  copyPrompt: string;
  copied: string;
  copyFailed: string;
  primaryCta: string;
  secondaryCta: string;
  hubFlowAria: string;
  hubFlowStepOneTag: string;
  hubFlowStepOneTitle: string;
  hubFlowStepOneBody: string;
  hubFlowStepTwoTag: string;
  hubFlowStepTwoTitle: string;
  hubFlowStepTwoBody: string;
  hubFlowStepThreeTag: string;
  setupModesAria: string;
  stepsHeading: string;
  oauthNote: string;
  setupMarkdownLabel: string;
  fullGuideLink: string;
  promptsToolsPrefix: string;
  optInScopeLabels: Record<McpOptInScope, string>;
  comparisonHubColumn: string;
  comparisonLocalColumn: string;
  faqEyebrow: string;
  relatedHeading: string;
  relatedLinks: Record<
    McpClientRelatedLinkId,
    { label: string; description: string }
  >;
};

type ClientPageCopy = {
  clientName: string;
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
    commandLabel: string;
  };
  hubFlow: {
    clientTitle: string;
    clientBody: string;
  };
  setup: {
    title: string;
    description: string;
    modes: Record<string, McpClientSetupModeCopy>;
  };
  prompts: {
    title: string;
    description: string;
    items: Record<string, { title: string; prompt: string }>;
  };
  comparison: {
    title: string;
    description: string;
    rows: readonly {
      dimension: string;
      hub: string;
      local: string;
    }[];
  };
  faq: {
    title: string;
    items: readonly {
      question: string;
      answer: string;
    }[];
  };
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

export default async function McpClientSubpage({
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

  const [t, highlightedSnippets] = await Promise.all([
    getTranslations({ locale: "en", namespace: "mcpClientPages" }),
    highlightMcpSnippetList(collectClientPageSnippets(config)),
  ]);

  const common = t.raw("common") as CommonCopy;
  const copy = t.raw(`clients.${client}`) as ClientPageCopy;

  const baseUrl = siteUrl();
  const pageUrl = absoluteLocalizedUrl(baseUrl, "en", config.routePath);
  const appHref = mcpClientAccountHref(client);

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
          name: common.breadcrumbHub,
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
      <JsonLd data={jsonLd} id={`mcp-client-${client}-jsonld`} />

      {/* Module 1: Centered Feathered Contour Hero (Breadcrumb directly to H1, 0 green-dot badges) */}
      <header className={styles.heroHeader}>
        <div className={`${styles.bleed} ${styles.heroBanner}`}>
          <HeroContourBackdrop />
          <div className="relative z-10 mx-auto max-w-[1132px] px-4 pt-4 pb-3 text-center sm:px-6 sm:pt-9 sm:pb-5">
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
                {common.breadcrumbHub}
              </Link>
              <span aria-hidden="true">/</span>
              <span className="text-foreground">{copy.breadcrumbLabel}</span>
            </nav>

            <h1 className={styles.heroTitle}>{copy.hero.h1}</h1>

            <p className={styles.heroSubtitle}>{copy.hero.subtitle}</p>
          </div>
        </div>

        {/* One-Click Copy CLI Command Bar + Dual CTAs */}
        <div className={`${styles.shell} relative z-10 mt-5 sm:mt-7`}>
          <div className="mx-auto max-w-4xl space-y-5">
            <div data-testid="mcp-client-hero-command">
              <div className="mb-2 flex items-center justify-between gap-2 px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                <span>{copy.hero.commandLabel}</span>
                <span className="font-mono normal-case tracking-normal tabular-nums">
                  {config.serverId}
                </span>
              </div>
              <div
                className={`${styles.commandBar} flex flex-col gap-2.5 p-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:pl-4`}
              >
                <div className={styles.commandCodeScroll}>
                  <code
                    translate="no"
                    data-testid="mcp-hero-cli-code"
                    className="block whitespace-nowrap px-1.5 py-1 font-mono text-xs font-semibold text-foreground sm:px-0 sm:text-[13.5px]"
                  >
                    {config.heroCommand}
                  </code>
                </div>
                <McpCopyAction
                  value={config.heroCommand}
                  copyLabel={common.copyCommand}
                  copiedLabel={common.copied}
                  failedLabel={common.copyFailed}
                  variant="primary"
                  className="w-full shrink-0 sm:w-auto"
                  testId="mcp-hero-command-copy"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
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
                href="/docs/mcp/connect"
                data-testid="mcp-client-secondary-cta"
                className={styles.secondaryButton}
              >
                <span>{common.secondaryCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>

            <p className="text-center font-mono text-xs text-muted-foreground tabular-nums">
              {common.catalogSummary}
            </p>
          </div>
        </div>
      </header>

      {/* Module 2: 3-Layer Hub Flow Strip (Airy borderless 3 steps, official verified brand icons) */}
      <section
        id="hub-flow"
        aria-label={common.hubFlowAria}
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className="grid items-stretch gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-4">
            {/* Step 1: Sync Once */}
            <div className={styles.flowStep} data-testid="mcp-hub-flow-sync">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground tabular-nums">
                {common.hubFlowStepOneTag}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {MCP_HUB_FLOW_SOURCE_ICONS.map((sourceId) => (
                  <McpSourceBrandIcon key={sourceId} id={sourceId} />
                ))}
              </div>
              <h2 className="mt-3.5 font-display text-base font-bold tracking-tight text-foreground">
                {common.hubFlowStepOneTitle}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                {common.hubFlowStepOneBody}
              </p>
            </div>

            <div
              aria-hidden="true"
              className="flex items-center justify-center text-muted-foreground/60"
            >
              <ArrowDown className="size-4 md:hidden" />
              <ArrowRight className="hidden size-4 md:block" />
            </div>

            {/* Step 2: TrainingLoad.ai Endurance Hub */}
            <div className={styles.flowHubStep} data-testid="mcp-hub-flow-hub">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-text tabular-nums">
                {common.hubFlowStepTwoTag}
              </div>
              <div className="mt-3 flex items-center gap-2.5">
                <img
                  src="/LOGO.png"
                  alt=""
                  aria-hidden="true"
                  width={32}
                  height={32}
                  className="size-8 rounded-[8px] object-cover"
                />
                <span className="font-display text-base font-bold tracking-tight text-foreground">
                  {common.hubFlowStepTwoTitle}
                </span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                {common.hubFlowStepTwoBody}
              </p>
            </div>

            <div
              aria-hidden="true"
              className="flex items-center justify-center text-muted-foreground/60"
            >
              <ArrowDown className="size-4 md:hidden" />
              <ArrowRight className="hidden size-4 md:block" />
            </div>

            {/* Step 3: Use in <Client> */}
            <div className={styles.flowStep} data-testid="mcp-hub-flow-client">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground tabular-nums">
                {common.hubFlowStepThreeTag}
              </div>
              <div className="mt-3 flex items-center gap-2.5">
                <McpClientBrandBadge id={config.iconId} className="size-8" />
                <span className="font-display text-base font-bold tracking-tight text-foreground">
                  {copy.hubFlow.clientTitle}
                </span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                {copy.hubFlow.clientBody}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Module 3: 3-Step Setup & Config Switcher */}
      <section id="setup" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-2xl">
            <h2 className={styles.sectionTitle}>{copy.setup.title}</h2>
            <p className={styles.sectionCopy}>{copy.setup.description}</p>
          </div>
          <div className="mt-8 md:mt-10">
            <McpClientSetupSwitcher
              modes={config.setupModes}
              docsGuideHref={config.docsGuideHref}
              setupGuideUrl={config.setupGuideUrl}
              highlightedSnippets={highlightedSnippets}
              copy={{
                modesAriaLabel: common.setupModesAria,
                stepsHeading: common.stepsHeading,
                oauthNote: common.oauthNote,
                setupMarkdownLabel: common.setupMarkdownLabel,
                fullGuideLink: common.fullGuideLink,
                copyConfig: common.copyConfig,
                copied: common.copied,
                copyFailed: common.copyFailed,
                modes: copy.setup.modes,
              }}
            />
          </div>
        </div>
      </section>

      {/* Module 4: 4 Client-Specific Copyable Prompts (2x2 Airy Borderless Bento Grid) */}
      <section id="prompts" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-2xl">
            <h2 className={styles.sectionTitle}>{copy.prompts.title}</h2>
            <p className={styles.sectionCopy}>{copy.prompts.description}</p>
          </div>

          <div
            className="mt-8 grid gap-5 sm:gap-6 md:mt-10 md:grid-cols-2"
            data-testid="mcp-client-prompts-grid"
          >
            {config.prompts.map((promptConfig) => {
              const item = copy.prompts.items[promptConfig.id];
              return (
                <article
                  key={promptConfig.id}
                  className={`${styles.bentoSurface} flex flex-col justify-between gap-6 p-6 sm:p-7`}
                  data-testid={`mcp-prompt-card-${promptConfig.id}`}
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start gap-2">
                          <Terminal
                            className="mt-0.5 size-4 shrink-0 text-brand-text"
                            aria-hidden="true"
                          />
                          <h3 className="font-display text-base font-bold leading-snug tracking-tight text-foreground">
                            {item.title}
                          </h3>
                        </div>
                        {promptConfig.optInScope ? (
                          <div
                            translate="no"
                            className="pl-6 font-mono text-[11.5px] font-medium text-muted-foreground"
                          >
                            {common.optInScopeLabels[promptConfig.optInScope]}
                          </div>
                        ) : null}
                      </div>

                      <McpCopyAction
                        value={item.prompt}
                        copyLabel={common.copyPrompt}
                        copiedLabel={common.copied}
                        failedLabel={common.copyFailed}
                        variant="secondary"
                        className="shrink-0"
                        testId={`mcp-copy-prompt-${promptConfig.id}`}
                      />
                    </div>

                    <p className="text-sm leading-[1.72] text-pretty text-foreground sm:text-[14.5px]">
                      {item.prompt}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-divider pt-3.5 font-mono text-[11.5px] text-muted-foreground">
                    <span className="sr-only">
                      {common.promptsToolsPrefix}{" "}
                    </span>
                    {promptConfig.tools.map((tool, index) => (
                      <span
                        key={tool}
                        className="inline-flex items-center gap-2"
                      >
                        {index > 0 ? (
                          <span aria-hidden="true" className="opacity-45">
                            ·
                          </span>
                        ) : null}
                        <code translate="no" className="font-mono font-medium">
                          {tool}
                        </code>
                      </span>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Module 5: Why TrainingLoad.ai Hub vs Local Garmin Scripts (3 crisp 1-line rows) */}
      <section id="why-hub" className={styles.section}>
        <div className={styles.shell}>
          <div className="max-w-2xl">
            <h2 className={styles.sectionTitle}>{copy.comparison.title}</h2>
            <p className={styles.sectionCopy}>{copy.comparison.description}</p>
          </div>

          <div
            className="mt-8 border-t border-b border-divider md:mt-10"
            data-testid="mcp-client-comparison"
          >
            <div className="hidden grid-cols-[minmax(0,0.72fr)_minmax(0,1.15fr)_minmax(0,1.13fr)] gap-6 border-b border-divider py-3.5 text-xs font-semibold sm:grid">
              <span className="text-muted-foreground" />
              <span className="text-brand-text">
                {common.comparisonHubColumn}
              </span>
              <span className="text-muted-foreground">
                {common.comparisonLocalColumn}
              </span>
            </div>

            <div className="divide-y divide-divider">
              {copy.comparison.rows.map((row) => (
                <div
                  key={row.dimension}
                  className="grid grid-cols-1 gap-3 py-5 text-sm sm:grid-cols-[minmax(0,0.72fr)_minmax(0,1.15fr)_minmax(0,1.13fr)] sm:items-center sm:gap-6"
                >
                  <div className="font-display font-bold text-foreground">
                    {row.dimension}
                  </div>
                  <div className="flex items-start gap-2.5 text-xs leading-relaxed text-foreground sm:text-[13.5px]">
                    <Check
                      className="mt-0.5 size-4 shrink-0 text-brand-text"
                      aria-hidden="true"
                    />
                    <span>{row.hub}</span>
                  </div>
                  <div className="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground sm:text-[13.5px]">
                    <X
                      className="mt-0.5 size-4 shrink-0 opacity-60"
                      aria-hidden="true"
                    />
                    <span>{row.local}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Module 6: 5 High-Intent Client FAQs (FAQPage JSON-LD) + Curated Internal Links */}
      <section
        id="faq"
        aria-labelledby="mcp-client-faq-heading"
        className={styles.closingSection}
      >
        <div className={styles.shell}>
          <div className="mx-auto max-w-3xl">
            <h2
              id="mcp-client-faq-heading"
              className={`${styles.sectionTitle} text-center`}
            >
              {copy.faq.title}
            </h2>

            <div className={`${styles.faqList} mt-8 md:mt-10`}>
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

          <div
            className="mt-16 md:mt-20"
            data-testid="mcp-client-related-links"
          >
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {common.relatedHeading}
            </h3>
            <div className={`${styles.relatedGrid} mt-3`}>
              {config.relatedLinks.map((link) => {
                const text = common.relatedLinks[link.id];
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

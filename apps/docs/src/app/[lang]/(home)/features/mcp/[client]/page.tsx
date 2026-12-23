import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Image from "next/image";
import {
  ArrowDown,
  ArrowRight,
  ArrowRightLeft,
  Plus,
  Check,
  ShieldCheck,
} from "lucide-react";
import { CodeBlock, Pre } from "fumadocs-ui/components/codeblock";
import type messages from "@trainingloadai/messages/docs/en.json";
import {
  formatNewUserGiftCredits,
  newUserGiftValues,
} from "@/lib/offer-content";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  isLocaleAllowedForPath,
  robotsForPublicPath,
  seoIndexedLanguagesForPath,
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
  collectClientPageSnippets,
  isMcpClientPageSlug,
  MCP_CLIENT_PAGE_CONFIGS,
  MCP_CLIENT_PAGE_SLUGS,
  mcpClientAccountHref,
} from "@/lib/mcp-client-pages";
import type { McpDiagramSourceId } from "@/lib/mcp-landing";
import { cn } from "@/lib/utils";
import { JsonLd } from "@/components/JsonLd";
import { TopographicContourBackdrop } from "@/components/endurance-hub/EnduranceHubPrimitives";
import { McpCoachingPreview } from "@/components/mcp/McpCoachingPreview";
import {
  CalendarPreview,
  FuelPreview,
  RecoveryPreview,
  WeekPreview,
  ZonesPreview,
} from "@/components/mcp/McpTrainingVisuals";
import {
  McpClientBrandGlyph,
  McpClientIconStrip,
  McpSourceBrandIcon,
} from "@/components/mcp/McpBrandIcons";
import { McpCopyAction } from "@/components/mcp/McpCopyAction";
import { highlightMcpSnippetList } from "@/components/mcp/highlight-mcp-snippets";
import { McpClientFlowDiagram } from "@/components/mcp/McpClientFlowDiagram";
import styles from "@/components/mcp/mcp-client-page.module.css";

type PageMessages = typeof messages.mcpClientPages;
type CommonCopy = PageMessages["common"] & {
  closing: PageMessages["common"]["closing"] & {
    aiCoachLink?: string;
    trainingLoadLink?: string;
  };
};
type BaseClientPageCopy = PageMessages["clients"][keyof PageMessages["clients"]];
type ClientPageCopy = BaseClientPageCopy & {
  hero: BaseClientPageCopy["hero"] & {
    lead?: string;
    scenes?: PageMessages["common"]["demo"]["scenes"];
  };
  pasteTarget?: string;
  previewClient?: string;
  previewSourceSublabel?: string;
  confirmLabel?: string;
  weekPushLabel?: string;
  weekPushTargets?: string;
  calendarPlan?: { pushLabel: string; body: string };
  setupStepTitles?: readonly [string, string, string];
  setupSteps?: readonly [string, string, string];
  setupPermissionRows?: {
    read: string;
    readBadge: string;
    write: string;
    writeBadge: string;
  };
  manualSummary?: string;
  relatedPageNote?: string;
  relatedPageLinkLabel?: string;
  closingTitle?: string;
};

function SourceBridge({ source }: { source: McpDiagramSourceId }) {
  const Direction =
    source === "garmin" ||
    source === "intervals" ||
    source === "coros" ||
    source === "wahoo"
      ? ArrowRightLeft
      : ArrowRight;
  return (
    <div className={styles.sourceBridge}>
      <McpSourceBrandIcon
        id={source}
        className={cn(
          "size-9 rounded-[10px]",
          source !== "appleHealth" && "[&>svg]:size-6",
          source === "intervals" && "bg-[#dd0447]/10 dark:bg-[#dd0447]/16",
        )}
      />
      <div className={styles.connector}>
        <Direction size={16} aria-hidden="true" />
      </div>
      <Image
        src="/LOGO.png"
        width={36}
        height={36}
        alt=""
        className="rounded-[10px]"
      />
    </div>
  );
}

function siteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
}

export function generateStaticParams() {
  return MCP_CLIENT_PAGE_SLUGS.flatMap((client) =>
    seoIndexedLanguagesForPath(MCP_CLIENT_PAGE_CONFIGS[client].routePath).map(
      (lang) => ({
        lang,
        client,
      }),
    ),
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; client: string }>;
}): Promise<Metadata> {
  const { lang, client } = await params;
  if (!isMcpClientPageSlug(client)) {
    notFound();
  }

  const config = MCP_CLIENT_PAGE_CONFIGS[client];
  if (!isLocaleAllowedForPath(lang, config.routePath)) {
    notFound();
  }

  const t = await getTranslations({
    locale: lang,
    namespace: "mcpClientPages",
  });
  const copy = t.raw(`clients.${client}`) as ClientPageCopy;
  const baseUrl = siteUrl();
  const pageUrl = absoluteLocalizedUrl(baseUrl, lang, config.routePath);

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
      locale: openGraphLocale(lang),
      siteName: "TrainingLoad.ai",
      url: pageUrl,
    },
    twitter: {
      card: "summary_large_image",
      title: copy.metadata.title,
      description: copy.metadata.description,
    },
    robots: robotsForPublicPath(lang, config.routePath),
  };
}

export default async function McpClientLandingPage({
  params,
}: {
  params: Promise<{ lang: string; client: string }>;
}) {
  const { lang, client } = await params;
  if (!isMcpClientPageSlug(client)) {
    notFound();
  }

  const config = MCP_CLIENT_PAGE_CONFIGS[client];
  if (!isLocaleAllowedForPath(lang, config.routePath)) {
    notFound();
  }

  setRequestLocale(lang);

  const [t, highlightedSnippets] = await Promise.all([
    getTranslations({ locale: lang, namespace: "mcpClientPages" }),
    highlightMcpSnippetList(collectClientPageSnippets(config)),
  ]);

  const common = t.raw("common") as CommonCopy;
  const copy = t.raw(`clients.${client}`) as ClientPageCopy;

  const baseUrl = siteUrl();
  const pageUrl = absoluteLocalizedUrl(baseUrl, lang, config.routePath);
  const homeHref = withLocalePath(lang, "/");
  const mcpHref = withLocalePath(lang, "/features/mcp");
  const docsGuideHref = withLocalePath(lang, config.docsGuideHref);
  const relatedPageHref =
    config.relatedPageHref &&
    isLocaleAllowedForPath(lang, config.relatedPageHref)
      ? withLocalePath(lang, config.relatedPageHref)
      : undefined;
  const screenshotLocale = lang === "zh" ? "zh" : "en";
  const { charts, setup } = common;
  const visualByKey = {
    week: (
      <WeekPreview
        key="week"
        copy={charts}
        pushLabel={copy.weekPushLabel}
        pushTargets={copy.weekPushTargets}
      />
    ),
    fuel: <FuelPreview key="long" copy={charts} />,
    recovery: <RecoveryPreview key="recovery" copy={charts} />,
  };
  const previewVisuals = (
    config.visualOrder ?? (["week", "fuel", "recovery"] as const)
  ).map((key) => visualByKey[key]);
  const decisions = [
    <CalendarPreview
      key="plan"
      copy={charts}
      pushLabel={copy.calendarPlan?.pushLabel}
    />,
    <FuelPreview key="race" copy={charts} race />,
    <RecoveryPreview key="recovery" copy={charts} />,
    <ZonesPreview key="zones" copy={charts} />,
  ];

  const gift = newUserGiftValues(process.env);
  const name = { client: copy.shortName };
  const pasteName = { client: copy.pasteTarget ?? copy.shortName };
  const previewClientLabel = copy.previewClient ?? copy.shortName;
  const copyFeedback = {
    copiedLabel: common.copied,
    failedLabel: common.copyFailed,
  };
  const startFree = (
    <a className={styles.primaryButton} href={mcpClientAccountHref(lang)}>
      {common.primaryCta}
    </a>
  );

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
      name: copy.metadata.applicationName,
      description: copy.metadata.description,
      applicationCategory: "HealthApplication",
      featureList: copy.metadata.featureList,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        {
          name: common.breadcrumbHome,
          item: absoluteLocalizedUrl(baseUrl, lang, "/"),
        },
        {
          name: common.breadcrumbMcp,
          item: absoluteLocalizedUrl(baseUrl, lang, "/features/mcp"),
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
    <div className={styles.page} data-mcp-client={client} lang={lang}>
      <JsonLd data={jsonLd} id={`features-mcp-${client}-jsonld`} />

      <header className={styles.hero}>
        <TopographicContourBackdrop />
        <div className={styles.shell}>
          <nav aria-label={common.breadcrumbAria} className={styles.breadcrumb}>
            <Link href={homeHref}>{common.breadcrumbHome}</Link>
            <span aria-hidden="true">/</span>
            <Link href={mcpHref}>{common.breadcrumbMcp}</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{copy.breadcrumbLabel}</span>
          </nav>
          <h1>{copy.hero.h1}</h1>
          <p className={styles.lead}>{copy.hero.lead ?? common.lead}</p>
          <div className={styles.actions}>
            {startFree}
            <McpCopyAction
              value={setup.prompt}
              copyLabel={common.copySetup}
              copiedLabel={t("common.pasteInto", pasteName)}
              failedLabel={common.copyFailed}
              feedbackMs={2500}
              className={styles.secondaryButton}
              testId="mcp-copy-hero-prompt"
            />
            <a href="#setup" className={styles.jump}>
              {common.setupLink} <ArrowDown size={14} aria-hidden="true" />
            </a>
          </div>
        </div>
      </header>
      <div className={styles.shell}>
        <McpCoachingPreview
          client={previewClientLabel}
          icon={config.iconId}
          sourceIconId={config.sourceIconId}
          sourceLabel={config.sourceIconId ? copy.shortName : undefined}
          sourceSublabel={copy.previewSourceSublabel ?? common.breadcrumbMcp}
          confirmLabel={copy.confirmLabel}
          copy={common.demo}
          scenes={copy.hero.scenes}
          replies={copy.hero.replies}
          visuals={previewVisuals}
        />
        <section id="setup">
          <h2>{t("common.setup.title", name)}</h2>
          <p className={styles.lead}>{setup.lead}</p>
          <ol className={styles.steps} role="list">
            <li>
              <div className={styles.mini} aria-hidden="true">
                {config.sourceIconId ? (
                  <SourceBridge source={config.sourceIconId} />
                ) : (
                  <>
                    <div className="flex gap-2">
                      {(
                        [
                          "garmin",
                          "coros",
                          "strava",
                          "intervals",
                          "appleHealth",
                        ] as const
                      ).map((id) => (
                        <McpSourceBrandIcon key={id} id={id} />
                      ))}
                    </div>
                    <svg
                      width="180"
                      height="32"
                      viewBox="0 0 180 32"
                      fill="none"
                      stroke="var(--chart-fitness)"
                      opacity=".65"
                    >
                      {[22, 56, 90, 124, 158].map((x) => (
                        <path key={x} d={`M${x} 2 C${x} 20,90 12,90 31`} />
                      ))}
                    </svg>
                    <Image
                      src="/LOGO.png"
                      width={32}
                      height={32}
                      alt=""
                      className="rounded-lg"
                    />
                  </>
                )}
              </div>
              <h3>{copy.setupStepTitles?.[0] ?? setup.watchTitle}</h3>
              <p>{copy.setupSteps?.[0] ?? setup.signIn}</p>
            </li>
            <li>
              <div className={styles.mini}>
                <div className="mb-3 flex items-center gap-4 text-sm font-medium">
                  <code translate="no">{setup.promptFile}</code>
                  <ArrowRight
                    size={16}
                    aria-hidden="true"
                    className="text-muted-foreground"
                  />
                  {config.sourceIconId ? (
                    <McpClientIconStrip />
                  ) : (
                    <McpClientBrandGlyph
                      id={config.iconId}
                      className="size-6"
                    />
                  )}
                </div>
                <McpCopyAction
                  value={setup.prompt}
                  copyLabel={setup.copy}
                  {...copyFeedback}
                  className={styles.confirm}
                  testId="mcp-copy-setup-prompt"
                />
              </div>
              <h3>{copy.setupStepTitles?.[1] ?? setup.promptTitleStep}</h3>
              <p>
                {copy.setupSteps?.[1] ??
                  t("common.setup.paste", {
                    client: copy.setupClient,
                    endpoint: config.endpointUrl,
                  })}
              </p>
            </li>
            <li>
              <div className={styles.mini}>
                <div>
                  {copy.setupPermissionRows?.read ?? setup.read}
                  <span>
                    <Check size={15} aria-hidden="true" />
                    {copy.setupPermissionRows?.readBadge ?? setup.readOnly}
                  </span>
                </div>
                <div>
                  {copy.setupPermissionRows?.write ?? setup.write}
                  <span>
                    <ShieldCheck size={15} aria-hidden="true" />
                    {copy.setupPermissionRows?.writeBadge ?? setup.confirm}
                  </span>
                </div>
              </div>
              <h3>{copy.setupStepTitles?.[2] ?? setup.approveTitle}</h3>
              <p>{copy.setupSteps?.[2] ?? setup.approve}</p>
            </li>
          </ol>
          <div className={styles.strip}>
            <p>
              {setup.address} <code translate="no">{config.endpointUrl}</code> ·{" "}
              {t("common.setup.server", { id: config.serverId })}
            </p>
            <details className={styles.manual}>
              <summary>{copy.manualSummary ?? common.setup.manual}</summary>
              {config.manualSnippets.map((snippet) => (
                <CodeBlock
                  key={snippet.id}
                  title={snippet.fileLabel}
                  className="border-0 shadow-none"
                  viewportProps={{
                    role: "region",
                    tabIndex: 0,
                    "aria-label": snippet.fileLabel,
                  }}
                >
                  {highlightedSnippets[snippet.id]}
                </CodeBlock>
              ))}
              <p>
                {copy.manualSignIn}{" "}
                <Link href={docsGuideHref} className={styles.textLink}>
                  {common.setup.guide}
                </Link>
              </p>
              {relatedPageHref &&
                copy.relatedPageNote &&
                copy.relatedPageLinkLabel && (
                  <p>
                    {copy.relatedPageNote}{" "}
                    <Link
                      href={relatedPageHref}
                      className={styles.textLink}
                    >
                      {copy.relatedPageLinkLabel}
                    </Link>
                  </p>
                )}
              <CodeBlock
                title={common.setup.promptTitle}
                className="border-0 shadow-none"
              >
                <Pre className="w-full whitespace-pre-wrap px-4">
                  <code>{common.setup.prompt}</code>
                </Pre>
              </CodeBlock>
            </details>
          </div>
        </section>
        <section id="capabilities">
          <h2>{common.coaching.title}</h2>
          <p className={styles.lead}>{common.coaching.lead}</p>
          <div className={styles.decisions}>
            {common.coaching.items.map(({ title, body }, index) => (
              <article key={title}>
                <div className={styles.telemetry}>{decisions[index]}</div>
                <h3>{title}</h3>
                {index === 0 && copy.calendarPlan ? (
                  <p className={styles.pairedWatchPlan}>
                    {copy.calendarPlan.body}
                  </p>
                ) : (
                  <p>{body}</p>
                )}
              </article>
            ))}
          </div>
        </section>
        <section id="data-ownership">
          <h2>{common.data.title}</h2>
          <p className={styles.lead}>{common.data.description}</p>
          <McpClientFlowDiagram
            lang={lang}
            currentClientSlug={client}
            copy={common.data}
          />
          <div className={styles.pillars}>
            {common.data.pillars.map(({ title, body }) => (
              <div key={title}>
                <h3>{title}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </section>
        <section
          id="faq"
          aria-labelledby="mcp-client-faq-heading"
          className={styles.narrow}
        >
          <h2 id="mcp-client-faq-heading">{copy.faq.title}</h2>
          <div className={styles.faq}>
            {copy.faq.items.map(({ question, answer }) => (
              <details key={question}>
                <summary>
                  {question}
                  <Plus className="size-4 shrink-0" aria-hidden="true" />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <footer className={styles.closing}>
          <h2>{copy.closingTitle ?? t("common.closing.title", name)}</h2>
          <p className={styles.lead}>
            {t("common.closing.description", {
              days: gift.accessDays,
              credits: formatNewUserGiftCredits(gift.bonusCredits, lang),
            })}
          </p>
          <div className={styles.actions}>
            {startFree}
            <Link href={mcpHref} className={styles.secondaryButton}>
              {common.closing.overview}
            </Link>
          </div>
          {lang === "ja" &&
            common.closing.aiCoachLink &&
            common.closing.trainingLoadLink && (
              <p className="mt-4 flex flex-wrap items-center justify-center gap-4 text-sm text-muted-foreground">
                <Link
                  href={withLocalePath(lang, "/ai-coach")}
                  className={styles.textLink}
                >
                  {common.closing.aiCoachLink}
                </Link>
                <span aria-hidden="true">·</span>
                <Link
                  href={withLocalePath(lang, "/training-load")}
                  className={styles.textLink}
                >
                  {common.closing.trainingLoadLink}
                </Link>
              </p>
            )}
          <Image
            src={`/docs/daily/${screenshotLocale}/getting-started-home.webp`}
            alt={common.closing.alt}
            width={1280}
            height={960}
            unoptimized
            className="dark:hidden"
          />
          <Image
            src={`/docs/daily/${screenshotLocale}/getting-started-home-dark.webp`}
            alt={common.closing.alt}
            width={1280}
            height={960}
            unoptimized
            className="hidden dark:block"
          />
        </footer>
      </div>
    </div>
  );
}

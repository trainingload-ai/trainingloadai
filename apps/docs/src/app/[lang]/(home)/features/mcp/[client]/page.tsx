import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, Plus } from "lucide-react";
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
  type McpClientPageSlug,
} from "@/lib/mcp-client-pages";
import { JsonLd } from "@/components/JsonLd";
import { McpClientBrandGlyph } from "@/components/mcp/McpBrandIcons";
import { McpCopyAction } from "@/components/mcp/McpCopyAction";
import { highlightMcpSnippetList } from "@/components/mcp/highlight-mcp-snippets";
import { McpClientFlowDiagram } from "@/components/mcp/McpClientFlowDiagram";
import styles from "@/components/mcp/mcp-client-page.module.css";

type PageMessages = typeof messages.mcpClientPages;
type ClientPageCopy = PageMessages["clients"][McpClientPageSlug];

function siteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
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

  const t = await getTranslations({
    locale: "en",
    namespace: "mcpClientPages",
  });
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

  const [t, highlightedSnippets] = await Promise.all([
    getTranslations({ locale: "en", namespace: "mcpClientPages" }),
    highlightMcpSnippetList(collectClientPageSnippets(config)),
  ]);

  const common = t.raw("common") as PageMessages["common"];
  const copy = t.raw(`clients.${client}`) as ClientPageCopy;

  const baseUrl = siteUrl();
  const pageUrl = absoluteLocalizedUrl(baseUrl, "en", config.routePath);
  const appHref = mcpClientAccountHref(client);

  const gift = newUserGiftValues(process.env);
  const name = { client: copy.shortName };
  const copyFeedback = {
    copiedLabel: common.copied,
    failedLabel: common.copyFailed,
  };
  const startFree = (
    <a className={styles.primaryButton} href={appHref}>
      {common.primaryCta}
      <ArrowRight className="size-4" aria-hidden="true" />
    </a>
  );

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

      <div className={styles.shell}>
        <nav aria-label={common.breadcrumbAria} className={styles.breadcrumb}>
          <Link href="/">{common.breadcrumbHome}</Link>
          <span aria-hidden="true">/</span>
          <Link href="/features/mcp">{common.breadcrumbMcp}</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{copy.breadcrumbLabel}</span>
        </nav>

        <header className={styles.hero}>
          <div>
            <div className={styles.identity}>
              <span className="grid size-11 place-items-center rounded-xl bg-card">
                <McpClientBrandGlyph id={config.iconId} className="size-6" />
              </span>
              {copy.shortName} · {copy.hero.maker}
            </div>
            <h1>{copy.hero.h1}</h1>
            <p className={styles.lead}>{copy.hero.lead}</p>
            <p className={styles.note}>{common.note}</p>
            <div className={styles.actions}>
              {startFree}
              <a href="#setup" className={styles.textLink}>
                {common.setupLink}
              </a>
            </div>
            <p className={styles.dotNote}>{common.connection}</p>
          </div>

          <figure className={styles.conversation}>
            <figcaption>
              <McpClientBrandGlyph id={config.iconId} className="size-5" />
              {copy.shortName}
              <span className={styles.eyebrow}>{common.example}</span>
            </figcaption>
            <p className={styles.question}>{copy.hero.question}</p>
            <div className={styles.reply}>
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-background">
                <McpClientBrandGlyph id={config.iconId} />
              </span>
              <p>{copy.hero.answer}</p>
            </div>
            <p className={styles.dotNote}>{common.status}</p>
          </figure>
        </header>

        <section id="setup" className={styles.narrow}>
          <p className={styles.eyebrow}>{common.setup.eyebrow}</p>
          <h2>{t("common.setup.title", name)}</h2>
          <ol className={styles.steps} role="list">
            <li>{common.setup.signIn}</li>
            <li>
              <div className={styles.paste}>
                <p>{t("common.setup.paste", { client: copy.setupClient })}</p>
                <McpCopyAction
                  value={common.setup.prompt}
                  copyLabel={common.setup.copy}
                  {...copyFeedback}
                  testId="mcp-copy-setup-prompt"
                />
              </div>
            </li>
            <li>{common.setup.approve}</li>
          </ol>
          <p className={styles.footnote}>
            {common.setup.address}{" "}
            <code translate="no">{config.endpointUrl}</code>
            {" · "}
            {t("common.setup.server", { id: config.serverId })}
            {" · "}
            {common.setup.privacy}
          </p>
          <details className={styles.manual}>
            <summary>{common.setup.manual}</summary>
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
              <Link href={config.docsGuideHref} className={styles.textLink}>
                {common.setup.guide}
              </Link>
            </p>
            <CodeBlock
              title={common.setup.promptTitle}
              className="border-0 shadow-none"
            >
              <Pre className="w-full whitespace-pre-wrap px-4">
                <code>{common.setup.prompt}</code>
              </Pre>
            </CodeBlock>
          </details>
        </section>

        <section id="capabilities">
          <p className={styles.eyebrow}>{common.coaching.eyebrow}</p>
          <h2>{t("common.coaching.title", name)}</h2>
          <div className={styles.coaching}>
            {common.coaching.items.map(({ title, body }) => (
              <div key={title}>
                <h3>{title}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="data-ownership">
          <p className={styles.eyebrow}>{common.data.eyebrow}</p>
          <h2>{common.data.title}</h2>
          <p className={styles.lead}>{common.data.description}</p>
          <McpClientFlowDiagram
            currentClientId={config.iconId}
            ariaLabel={common.data.diagram}
            title={common.data.centerTitle}
          />
        </section>

        <section id="prompts" className="max-w-[880px]">
          <p className={styles.eyebrow}>{common.prompts.eyebrow}</p>
          <h2>{t("common.prompts.title", name)}</h2>
          <ul className={styles.prompts} role="list">
            {common.prompts.items.map(({ title, prompt }) => (
              <li key={title}>
                <h3>{title}</h3>
                <p>“{prompt}”</p>
                <McpCopyAction
                  value={prompt}
                  copyLabel={common.copy}
                  ariaLabel={`${common.copy} — ${title}`}
                  variant="ghost"
                  {...copyFeedback}
                />
              </li>
            ))}
          </ul>
        </section>

        <section
          id="faq"
          aria-labelledby="mcp-client-faq-heading"
          className={styles.narrow}
        >
          <p className={styles.eyebrow}>{common.questions}</p>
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
          <h2>{t("common.closing.title", name)}</h2>
          <p>
            {t("common.closing.description", {
              days: gift.accessDays,
              credits: formatNewUserGiftCredits(gift.bonusCredits, "en"),
            })}
          </p>
          <div className={styles.actions}>
            {startFree}
            {MCP_CLIENT_PAGE_SLUGS.filter((slug) => slug !== client).map(
              (slug) => (
                <Link key={slug} href={MCP_CLIENT_PAGE_CONFIGS[slug].routePath}>
                  {t(`clients.${slug}.shortName`)}
                </Link>
              ),
            )}
            <Link href="/features/mcp">{common.closing.overview}</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}

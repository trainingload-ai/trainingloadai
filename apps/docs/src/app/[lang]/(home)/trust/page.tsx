import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Code2,
  HardDrive,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { TopographicPageHero } from "@/components/TopographicPageHero";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webPageSchema,
} from "@/lib/seo-schema";
import styles from "./trust.module.css";

const TRUST_PATH = "/trust";
const TRUST_OG_IMAGE = "/og/trust.png";
const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const PAGE_URL = `${SITE_URL}${TRUST_PATH}`;

const COMMITMENT_ICONS: Record<string, typeof ShieldCheck> = {
  "zero-ai-training": ShieldCheck,
  "open-source-auditable": Code2,
  "local-first-self-host": HardDrive,
  "own-the-exit": LogOut,
};

type CommitmentItem = {
  id: string;
  title: string;
  body: string;
};

type OAuthRow = {
  id: string;
  control: string;
  implementation: string;
  scopeDetail: string;
};

type PlatformRow = {
  id: string;
  platform: string;
  syncCapability: string;
  boundary: string;
};

type DeploymentRow = {
  id: string;
  mode: string;
  storage: string;
  aiAndMcp: string;
  bestFor: string;
};

type ResourceItem = {
  id: string;
  href: string;
  label: string;
  description: string;
  external?: boolean;
};

type FaqItem = {
  question: string;
  answer: string;
};

export function generateStaticParams() {
  return [{ lang: "en" }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (lang !== "en") notFound();

  const t = await getTranslations({
    locale: "en",
    namespace: "trustPage.metadata",
  });
  const keywordsRaw = t.raw("keywords");
  const keywords = Array.isArray(keywordsRaw)
    ? keywordsRaw.filter((item): item is string => typeof item === "string")
    : undefined;

  const title = t("title");
  const description = t("description");
  const ogTitle = t("openGraph.title");
  const ogDescription = t("openGraph.description");
  const ogImageAlt = t("openGraph.imageAlt");
  const ogImageUrl = `${SITE_URL}${TRUST_OG_IMAGE}`;

  return {
    title,
    description,
    keywords,
    authors: [{ name: "TrainingLoad.ai Team" }],
    creator: "TrainingLoad.ai",
    publisher: "TrainingLoad.ai",
    robots: robotsForPublicPath(lang, TRUST_PATH),
    alternates: {
      canonical: PAGE_URL,
      languages: absoluteAlternatesForPath(SITE_URL, TRUST_PATH),
    },
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      type: "website",
      siteName: "TrainingLoad.ai",
      locale: openGraphLocale("en"),
      url: PAGE_URL,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: ogImageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description: ogDescription,
      images: [ogImageUrl],
    },
  };
}

export default async function TrustPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();
  setRequestLocale(lang);

  const [tJsonLd, tPage, tIntro] = await Promise.all([
    getTranslations({ locale: "en", namespace: "trustPage.jsonLd" }),
    getTranslations({ locale: "en", namespace: "trustPage.page" }),
    getTranslations({ locale: "en", namespace: "toolIntro" }),
  ]);

  const commitments =
    (tPage.raw("commitments.items") as CommitmentItem[]) ?? [];
  const oauthRows = (tPage.raw("oauth.rows") as OAuthRow[]) ?? [];
  const platformRows = (tPage.raw("platforms.rows") as PlatformRow[]) ?? [];
  const deploymentRows =
    (tPage.raw("deployment.rows") as DeploymentRow[]) ?? [];
  const resourceItems =
    (tPage.raw("resources.items") as ResourceItem[]) ?? [];
  const faqItems = (tPage.raw("faq.items") as FaqItem[]) ?? [];

  const h1 = tPage("h1");
  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(PAGE_URL, "webpage"),
      url: PAGE_URL,
      name: tJsonLd("name"),
      description: tJsonLd("description"),
      lang: "en",
      primaryImageUrl: `${SITE_URL}${TRUST_OG_IMAGE}`,
    }),
    breadcrumbSchema({
      id: schemaId(PAGE_URL, "breadcrumb"),
      items: [
        { name: tJsonLd("breadcrumb.home"), item: `${SITE_URL}/` },
        { name: tJsonLd("breadcrumb.current"), item: PAGE_URL },
      ],
    }),
    faqPageSchema({
      id: schemaId(PAGE_URL, "faq"),
      mainEntity: normalizeSchemaFaqItems(faqItems),
    }),
  ]);

  return (
    <div className={styles.page} lang="en">
      <JsonLd id="trust-structured-data" data={jsonLd} />

      <TopographicPageHero
        breadcrumb={
          <nav
            aria-label={tPage("breadcrumbAria")}
            className={styles.breadcrumb}
          >
            <ol>
              <li>
                <Link href="/">{tJsonLd("breadcrumb.home")}</Link>
              </li>
              <li>
                <Link href={TRUST_PATH} aria-current="page">
                  {tJsonLd("breadcrumb.current")}
                </Link>
              </li>
            </ol>
          </nav>
        }
        title={h1}
        subtitle={tPage("subtitle")}
        expandLabel={tIntro("expand")}
        collapseLabel={tIntro("collapse")}
      />

      <section
        id="commitments"
        aria-labelledby="trust-commitments"
        className={`${styles.bandBase} ${styles.bandFirst}`}
      >
        <div className={styles.shell}>
          <div className={styles.section}>
            <h2 id="trust-commitments" className={styles.sectionTitle}>
              {tPage("commitments.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("commitments.lead")}</p>

            <div className={styles.commitmentGrid}>
              {commitments.map((item) => {
                const Icon = COMMITMENT_ICONS[item.id] ?? ShieldCheck;
                return (
                  <article key={item.id} className={styles.surfaceCard}>
                    <div className={styles.cardHeader}>
                      <span className={styles.cardIcon} aria-hidden="true">
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <h3 className={styles.cardTitle}>{item.title}</h3>
                    </div>
                    <p className={styles.cardBody}>{item.body}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section
        id="oauth-mcp"
        aria-labelledby="trust-oauth"
        className={styles.bandSurface}
      >
        <div className={styles.shell}>
          <div className={styles.section}>
            <h2 id="trust-oauth" className={styles.sectionTitle}>
              {tPage("oauth.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("oauth.lead")}</p>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby="trust-oauth-table-caption"
              className={styles.tableWrapper}
            >
              <table className={styles.table}>
                <caption
                  id="trust-oauth-table-caption"
                  className={styles.srCaption}
                >
                  {tPage("oauth.tableCaption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("oauth.columns.control")}</th>
                    <th scope="col">{tPage("oauth.columns.implementation")}</th>
                    <th scope="col">{tPage("oauth.columns.scopeDetail")}</th>
                  </tr>
                </thead>
                <tbody>
                  {oauthRows.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.control}</th>
                      <td data-label={tPage("oauth.columns.implementation")}>
                        {row.implementation}
                      </td>
                      <td
                        data-label={tPage("oauth.columns.scopeDetail")}
                        className={styles.codeCell}
                      >
                        {row.scopeDetail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <section
        id="platform-boundaries"
        aria-labelledby="trust-platforms"
        className={styles.bandBase}
      >
        <div className={styles.shell}>
          <div className={styles.section}>
            <h2 id="trust-platforms" className={styles.sectionTitle}>
              {tPage("platforms.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("platforms.lead")}</p>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby="trust-platforms-table-caption"
              className={styles.tableWrapper}
            >
              <table className={styles.table}>
                <caption
                  id="trust-platforms-table-caption"
                  className={styles.srCaption}
                >
                  {tPage("platforms.tableCaption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("platforms.columns.platform")}</th>
                    <th scope="col">
                      {tPage("platforms.columns.syncCapability")}
                    </th>
                    <th scope="col">{tPage("platforms.columns.boundary")}</th>
                  </tr>
                </thead>
                <tbody>
                  {platformRows.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.platform}</th>
                      <td data-label={tPage("platforms.columns.syncCapability")}>
                        {row.syncCapability}
                      </td>
                      <td data-label={tPage("platforms.columns.boundary")}>
                        {row.boundary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <section
        id="deployment-spectrum"
        aria-labelledby="trust-deployment"
        className={styles.bandSurface}
      >
        <div className={styles.shell}>
          <div className={styles.section}>
            <h2 id="trust-deployment" className={styles.sectionTitle}>
              {tPage("deployment.title")}
            </h2>
            <p className={styles.sectionLead}>{tPage("deployment.lead")}</p>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby="trust-deployment-table-caption"
              className={styles.tableWrapper}
            >
              <table className={styles.table}>
                <caption
                  id="trust-deployment-table-caption"
                  className={styles.srCaption}
                >
                  {tPage("deployment.tableCaption")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{tPage("deployment.columns.mode")}</th>
                    <th scope="col">{tPage("deployment.columns.storage")}</th>
                    <th scope="col">{tPage("deployment.columns.aiAndMcp")}</th>
                    <th scope="col">{tPage("deployment.columns.bestFor")}</th>
                  </tr>
                </thead>
                <tbody>
                  {deploymentRows.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.mode}</th>
                      <td data-label={tPage("deployment.columns.storage")}>
                        {row.storage}
                      </td>
                      <td data-label={tPage("deployment.columns.aiAndMcp")}>
                        {row.aiAndMcp}
                      </td>
                      <td data-label={tPage("deployment.columns.bestFor")}>
                        {row.bestFor}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <div className={styles.bandBase}>
        <div className={styles.shell}>
          <div className={styles.stack}>
            <section
              id="resources"
              aria-labelledby="trust-resources"
              className={styles.section}
            >
              <h2 id="trust-resources" className={styles.sectionTitle}>
                {tPage("resources.title")}
              </h2>
              <p className={styles.sectionLead}>{tPage("resources.lead")}</p>

              <div className={styles.resourceGrid}>
                {resourceItems.map((item) =>
                  item.external ? (
                    <a
                      key={item.id}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.resourceCard}
                    >
                      <span className={styles.resourceHeader}>
                        <span>{item.label}</span>
                        <ArrowUpRight
                          className="size-4 shrink-0"
                          aria-hidden="true"
                        />
                      </span>
                      <p className={styles.resourceDesc}>{item.description}</p>
                    </a>
                  ) : (
                    <Link
                      key={item.id}
                      href={item.href}
                      className={styles.resourceCard}
                    >
                      <span className={styles.resourceHeader}>
                        <span>{item.label}</span>
                        <ArrowRight
                          className="size-4 shrink-0"
                          aria-hidden="true"
                        />
                      </span>
                      <p className={styles.resourceDesc}>{item.description}</p>
                    </Link>
                  ),
                )}
              </div>
            </section>

            <section
              id="faq"
              aria-labelledby="trust-faq"
              className={styles.section}
            >
              <h2 id="trust-faq" className={styles.sectionTitle}>
                {tPage("faq.title")}
              </h2>
              <div className={styles.faqGrid}>
                {faqItems.map((item) => (
                  <details key={item.question} className={styles.faqItem}>
                    <summary className={styles.faqSummary}>
                      <span>{item.question}</span>
                      <span aria-hidden="true" className={styles.faqToggleIcon}>
                        +
                      </span>
                    </summary>
                    <p className={styles.faqAnswer}>{item.answer}</p>
                  </details>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>

      <section className={styles.ctaBand} aria-labelledby="trust-cta">
        <div className={styles.ctaInner}>
          <div className={styles.ctaCopy}>
            <h2 id="trust-cta" className={styles.ctaTitle}>
              {tPage("cta.title")}
            </h2>
            <p className={styles.ctaBody}>{tPage("cta.body")}</p>
          </div>
          <div className={styles.ctaActions}>
            <Link href="/features/mcp" className={styles.ctaPrimary}>
              <span>{tPage("cta.primaryButton")}</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <p className={styles.ctaNote}>{tPage("cta.note")}</p>
          </div>
        </div>
      </section>
    </div>
  );
}

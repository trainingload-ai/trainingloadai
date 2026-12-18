import { HrvGuideLink } from "@/components/HrvGuideLink";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Download, TriangleAlert } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ScrollableRegion } from "@/components/ScrollableRegion";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import { i18n } from "@/lib/i18n";
import {
  absoluteAlternatesForPath,
  localePrefix,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  DEFAULT_RPE_VALUE,
  RPE_BORG_BANDS,
  getBandIdForRpe,
} from "@/lib/rpe-scale";
import {
  getRpeScaleContent,
  RPE_SCALE_PATH,
} from "@/lib/rpe-scale-content";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  schemaLanguage,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import { RpeScaleClient } from "./client";
import { RpeTableHighlight } from "./highlight";
import styles from "./rpe-scale.module.css";

const PUBLISHED_AT = "2026-08-20";
const MODIFIED_AT = "2026-12-10";
const CHART_IMAGE_PATH = "/images/charts/rpe-scale-1-10-vs-borg-6-20-chart.png";

const sources = [
  {
    name: "Foster et al. (2001) — A New Approach to Monitoring Exercise Training (Session RPE)",
    url: "https://pubmed.ncbi.nlm.nih.gov/11153730/",
  },
  {
    name: "CDC — Measuring Physical Activity Intensity",
    url: "https://www.cdc.gov/physicalactivity/basics/measuring/index.html",
  },
  {
    name: "Chen, Fan & Moe — Criterion-related validity of the Borg RPE scale",
    url: "https://pubmed.ncbi.nlm.nih.gov/12430990/",
  },
  {
    name: "Borg RPE and CR10 history and practical applications",
    url: "https://pubmed.ncbi.nlm.nih.gov/36361320/",
  },
  {
    name: "25 Years of Session Rating of Perceived Exertion",
    url: "https://pubmed.ncbi.nlm.nih.gov/33508782/",
  },
] as const;

function getSiteUrl() {
  return (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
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
  const copy = await getRpeScaleContent(lang);
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${localePrefix(lang)}${RPE_SCALE_PATH}`;
  const chartImageUrl = `${siteUrl}${CHART_IMAGE_PATH}`;

  return {
    title: copy.metadataTitle,
    description: copy.metadataDescription,
    keywords: copy.keywords,
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, RPE_SCALE_PATH),
    },
    robots: robotsForPublicPath(lang, RPE_SCALE_PATH),
    openGraph: {
      type: "article",
      title: copy.metadataTitle,
      description: copy.metadataDescription,
      url: pageUrl,
      publishedTime: PUBLISHED_AT,
      modifiedTime: MODIFIED_AT,
      images: [
        {
          url: chartImageUrl,
          width: 1200,
          height: 900,
          alt: copy.chartImageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: copy.metadataTitle,
      description: copy.metadataDescription,
      images: [chartImageUrl],
    },
  };
}

export default async function RpeScalePage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  const copy = await getRpeScaleContent(lang);
  const tZones = await getTranslations({
    locale: lang,
    namespace: "rpeScale.calculator.zones",
  });
  const tIntro = await getTranslations({
    locale: lang,
    namespace: "toolIntro",
  });
  const prefix = localePrefix(lang);
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${prefix}${RPE_SCALE_PATH}`;
  const chartImageUrl = `${siteUrl}${CHART_IMAGE_PATH}`;
  const defaultBandId = getBandIdForRpe(DEFAULT_RPE_VALUE);

  const faq = copy.faq.map(([question, answer]) => ({ question, answer }));
  const appId = schemaId(pageUrl, "app");

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: copy.title,
      description: copy.metadataDescription,
      lang,
      mainEntityId: appId,
      primaryImageUrl: chartImageUrl,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: copy.jsonLd.appName,
      description: copy.jsonLd.appDescription,
      applicationCategory: copy.jsonLd.applicationCategory,
      featureList: copy.jsonLd.featureList,
    }),
    {
      "@type": "Article",
      "@id": schemaId(pageUrl, "article"),
      headline: copy.title,
      description: copy.metadataDescription,
      url: pageUrl,
      inLanguage: schemaLanguage(lang),
      datePublished: PUBLISHED_AT,
      dateModified: MODIFIED_AT,
      image: chartImageUrl,
      mainEntityOfPage: {
        "@type": "WebPage",
        "@id": schemaId(pageUrl, "webpage"),
      },
      author: {
        "@type": "Organization",
        name: "Trainingload.ai",
        url: siteUrl,
      },
      publisher: {
        "@type": "Organization",
        name: "Trainingload.ai",
        url: siteUrl,
        logo: {
          "@type": "ImageObject",
          url: `${siteUrl}/LOGO.png`,
        },
      },
      about: [
        { "@type": "Thing", name: "Rate of Perceived Exertion" },
        { "@type": "Thing", name: "Borg RPE scale 6-20" },
        { "@type": "Thing", name: "Session RPE training load" },
        { "@type": "Thing", name: "Talk test" },
      ],
      citation: sources.map((source) => source.url),
    },
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(faq),
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: copy.homeLabel, item: `${siteUrl}${prefix}/` },
        {
          name: copy.jsonLd.toolsBreadcrumb,
          item: `${siteUrl}${prefix}/tools`,
        },
        { name: copy.shortTitle, item: pageUrl },
      ],
    }),
  ]);

  const verifiedToolLinks = [
    {
      href: "/heart-rate-zones-calculator",
      ...copy.toolLinks.heartRateZones,
    },
    {
      href: "/zone-2-heart-rate-calculator",
      ...copy.toolLinks.zone2,
    },
    {
      href: "/tss-calculator",
      ...copy.toolLinks.tss,
    },
    {
      href: "/training-load-calculator",
      ...copy.toolLinks.trainingLoad,
    },
    {
      href: "/5k-training-plan",
      ...copy.toolLinks.plan5k,
    },
  ] as const;

  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />

      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.hero}>
            <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
              <Link href={`${prefix}/`}>{copy.homeLabel}</Link>
              <span aria-hidden="true">/</span>
              <Link href={`${prefix}/tools`}>
                {copy.jsonLd.toolsBreadcrumb}
              </Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{copy.shortTitle}</span>
            </nav>

            <p className={styles.eyebrow}>{copy.eyebrow}</p>
            <h1 className={styles.heroTitle}>{copy.title}</h1>
            <ToolIntroToggle
              align="center"
              className={styles.heroSubtitle}
              expandLabel={tIntro("expand")}
              collapseLabel={tIntro("collapse")}
            >
              {copy.subtitle}
            </ToolIntroToggle>

            <div className={styles.meaningBox} data-testid="rpe-meaning-box">
              <p className={styles.meaningBoxText}>
                <strong className={styles.meaningBoxLabel}>
                  {copy.meaningBoxLabel}:
                </strong>{" "}
                {copy.meaningBoxBody}
              </p>
            </div>
          </header>

          <RpeScaleClient />

          <div className={styles.contentGrid}>
            <div className={styles.tocSticky}>
              <nav aria-label={copy.toc} className={styles.tocNav}>
                <p className={styles.tocTitle}>{copy.toc}</p>
                <ol className={styles.tocList}>
                  {copy.tocItems.map(([id, label]) => (
                    <li key={id}>
                      <a href={`#${id}`} className={styles.tocLink}>
                        {label}
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>
            </div>

            <article className={styles.article}>
              <section id="borg-comparison" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>
                    {copy.borgSectionTitle}
                  </h2>
                  <p className={styles.sectionLead}>{copy.borgSectionIntro}</p>
                </div>

                <ScrollableRegion
                  label={copy.borgSectionTitle}
                  className={styles.tableWrap}
                >
                  <table className={styles.table}>
                    <caption className="sr-only">
                      {copy.borgSectionTitle}
                    </caption>
                    <thead>
                      <tr>
                        {copy.borgHeaders.map((header) => (
                          <th key={header} scope="col">
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {RPE_BORG_BANDS.map((band) => {
                        const bandCopy = copy.borgBands[band.id];
                        const isDefault = band.id === defaultBandId;
                        return (
                          <tr
                            key={band.id}
                            data-rpe-band={band.id}
                            data-active={isDefault ? "true" : "false"}
                            aria-current={isDefault ? "true" : undefined}
                          >
                            <th scope="row">
                              <span>RPE {band.rpeRange}</span>
                              <span className={styles.activeTag}>
                                {copy.borgActiveTag}
                              </span>
                            </th>
                            <td className={styles.monoCell}>
                              {band.borgRange}
                            </td>
                            <td className={styles.monoCell}>
                              {band.approxHrRange} bpm
                            </td>
                            <td>
                              <span className={styles.cellPrimary}>
                                {tZones(band.zoneKey)}
                              </span>
                              <span className={styles.cellSub}>
                                {band.hrPctRange} Max HR
                              </span>
                            </td>
                            <td>
                              <span className={styles.cellPrimary}>
                                {bandCopy.effort}
                              </span>
                              <span className={styles.cellSub}>
                                {bandCopy.session}
                              </span>
                            </td>
                            <td>{bandCopy.talkTest}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </ScrollableRegion>

                <div className={styles.formulaCallout}>
                  <p className={styles.formulaCalloutTitle}>
                    {copy.borgRuleTitle}
                  </p>
                  <code className={styles.equationCode}>
                    {copy.borgRuleFormula}
                  </code>
                  <p className={styles.formulaCalloutBody}>
                    {copy.borgRuleBody}
                  </p>
                </div>
              </section>

              <section id="printable-chart" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>
                    {copy.chartSectionTitle}
                  </h2>
                  <p className={styles.sectionLead}>{copy.chartSectionIntro}</p>
                </div>

                <figure className={styles.chartFigure}>
                  <Image
                    src={CHART_IMAGE_PATH}
                    alt={copy.chartImageAlt}
                    width={1200}
                    height={900}
                    sizes="(max-width: 1024px) 100vw, 920px"
                    className={styles.chartImage}
                  />
                  <figcaption className={styles.chartFooter}>
                    <span className={styles.chartCaption}>
                      {copy.chartCaption}
                    </span>
                    <a
                      href={CHART_IMAGE_PATH}
                      download="rpe-scale-1-10-vs-borg-6-20-chart.png"
                      className={styles.downloadLink}
                    >
                      <Download aria-hidden="true" className="size-4" />
                      {copy.chartDownloadLabel}
                    </a>
                  </figcaption>
                </figure>
              </section>

              <section id="what-is-rpe" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>
                    {copy.definitionTitle}
                  </h2>
                </div>
                <div className={styles.proseStack}>
                  {copy.definitionParagraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </div>
              </section>

              <section id="rpe-scale" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>{copy.scaleTitle}</h2>
                  <p className={styles.sectionLead}>{copy.scaleIntro}</p>
                </div>

                <ScrollableRegion
                  label={copy.scaleTitle}
                  className={styles.tableWrap}
                >
                  <table className={styles.table}>
                    <caption className="sr-only">{copy.scaleTitle}</caption>
                    <thead>
                      <tr>
                        {copy.scaleHeaders.map((header) => (
                          <th key={header} scope="col">
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {copy.scaleRows.map((row) => (
                        <tr
                          key={row.id}
                          id={row.id}
                          className="scroll-mt-40"
                        >
                          <th scope="row">{row.range}</th>
                          <td>
                            <span className={styles.cellPrimary}>
                              {row.label}
                            </span>
                          </td>
                          <td>{row.feel}</td>
                          <td>{row.talkTest}</td>
                          <td>{row.training}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollableRegion>

                <div className={styles.cautionCallout}>
                  <TriangleAlert
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0"
                  />
                  <p>{copy.scaleCaution}</p>
                </div>
              </section>

              <section id="5k-plans" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>{copy.plansTitle}</h2>
                  <p className={styles.sectionLead}>{copy.plansIntro}</p>
                </div>

                <div className={styles.tonalList}>
                  {copy.plans.map((plan) => (
                    <Link
                      key={plan.href}
                      href={`${prefix}${plan.href}`}
                      className={styles.tonalLinkRow}
                    >
                      <div>
                        <h3 className={styles.tonalCardTitle}>{plan.title}</h3>
                        <p className={styles.cellSub}>{plan.range}</p>
                      </div>
                      <p className={styles.tonalCardBody}>{plan.description}</p>
                      <ArrowRight
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    </Link>
                  ))}
                </div>
              </section>

              <section id="rpe-vs-pace-heart-rate" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>{copy.compareTitle}</h2>
                  <p className={styles.sectionLead}>{copy.compareIntro}</p>
                </div>

                <div className={styles.cardGridThree}>
                  {copy.comparisons.map((item) => (
                    <div key={item.title} className={styles.tonalCard}>
                      <h3 className={styles.tonalCardTitle}>{item.title}</h3>
                      <p className="text-sm leading-7 text-foreground">
                        {item.strength}
                      </p>
                      <p className={styles.tonalCardBody}>{item.limitation}</p>
                    </div>
                  ))}
                </div>

                <p className={styles.conclusionNote}>
                  {copy.compareConclusion}
                </p>
              </section>

              <section id="ai-coach" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>{copy.coachTitle}</h2>
                </div>
                <div className={styles.proseStack}>
                  {copy.coachParagraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </div>
                <ol className={styles.cardGridThree}>
                  {copy.coachSteps.map((step, index) => (
                    <li key={step.title} className={styles.tonalCard}>
                      <span className={styles.stepIndex}>
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <h3 className={styles.tonalCardTitle}>{step.title}</h3>
                      <p className={styles.tonalCardBody}>{step.description}</p>
                    </li>
                  ))}
                </ol>
              </section>

              <section id="rpe-meanings" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>{copy.meaningsTitle}</h2>
                  <p className={styles.sectionLead}>{copy.meaningsIntro}</p>
                </div>

                <div className={styles.tonalList}>
                  {copy.meanings.map((item) => {
                    const inner = (
                      <>
                        <div>
                          <h3 className={styles.tonalCardTitle}>
                            {item.title}
                          </h3>
                          <p className={styles.tonalCardBody}>
                            {item.description}
                          </p>
                        </div>
                        {item.href ? (
                          <ArrowRight
                            aria-hidden="true"
                            className="mt-1 size-4 shrink-0 text-muted-foreground"
                          />
                        ) : null}
                      </>
                    );
                    return item.href ? (
                      <Link
                        key={item.title}
                        href={`${prefix}${item.href}`}
                        className={styles.tonalRowItem}
                      >
                        {inner}
                      </Link>
                    ) : (
                      <div key={item.title} className={styles.tonalRowItem}>
                        {inner}
                      </div>
                    );
                  })}
                </div>
              </section>

              <div className={styles.cardGridTwo}>
                <section className={styles.tonalCard}>
                  <h2 className={styles.tonalCardTitle}>
                    {copy.calibrateTitle}
                  </h2>
                  <p className={styles.tonalCardBody}>{copy.calibrateIntro}</p>
                  <ol className="mt-2 flex flex-col gap-3">
                    {copy.calibrateSteps.map((step, index) => (
                      <li
                        key={step}
                        className="flex gap-3 text-sm leading-7 text-muted-foreground"
                      >
                        <span className="font-semibold tabular-nums text-foreground">
                          {index + 1}.
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </section>

                <section className={styles.tonalCard}>
                  <h2 className={styles.tonalCardTitle}>
                    {copy.mistakesTitle}
                  </h2>
                  <ul className="ml-4 mt-1 flex list-disc flex-col gap-3 text-sm leading-7 text-muted-foreground">
                    {copy.mistakes.map((mistake) => (
                      <li key={mistake}>{mistake}</li>
                    ))}
                  </ul>
                </section>
              </div>

              <section id="faq" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>{copy.faqTitle}</h2>
                </div>
                <div className={styles.faqGrid}>
                  {faq.map((item, index) => (
                    <ToolFaqItem
                      key={item.question}
                      open={index < 4}
                      question={item.question}
                    >
                      <p>{item.answer}</p>
                    </ToolFaqItem>
                  ))}
                </div>
              </section>

              <section id="related-tools" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>
                    {copy.toolsSectionTitle}
                  </h2>
                  <p className={styles.sectionLead}>{copy.toolsSectionIntro}</p>
                </div>

                <div className={styles.cardGridTwo}>
                  {verifiedToolLinks.map((tool) => (
                    <TrackedLink
                      key={tool.href}
                      href={`${prefix}${tool.href}`}
                      eventName="related_tool_clicked"
                      eventProperties={{
                        href: `${prefix}${tool.href}`,
                        location: "rpe_scale_tools",
                      }}
                      className={styles.relatedCard}
                    >
                      <div>
                        <h3 className={styles.relatedCardTitle}>
                          {tool.title}
                        </h3>
                        <p className={styles.relatedCardBody}>
                          {tool.description}
                        </p>
                      </div>
                      <ArrowRight
                        aria-hidden="true"
                        className="mt-1 size-4 shrink-0 text-muted-foreground"
                      />
                    </TrackedLink>
                  ))}
                </div>
              </section>

              <section id="sources" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>{copy.sourcesTitle}</h2>
                  <p className={styles.sectionLead}>{copy.sourceNote}</p>
                </div>
                <ul className="flex flex-col gap-2.5 text-sm leading-6">
                  {sources.map((source) => (
                    <li key={source.url}>
                      <a
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                      >
                        {source.name}
                      </a>
                    </li>
                  ))}
                </ul>
                <p className={styles.cautionCallout}>{copy.safety}</p>
              </section>

              <section id="related" className={styles.section}>
                <div className={styles.sectionHeading}>
                  <h2 className={styles.sectionTitle}>{copy.relatedTitle}</h2>
                </div>
                <div className={styles.cardGridTwo}>
                  {copy.related.map(([title, href, description]) => (
                    <Link
                      key={href}
                      href={`${prefix}${href}`}
                      className={styles.relatedCard}
                    >
                      <div>
                        <h3 className={styles.relatedCardTitle}>{title}</h3>
                        <p className={styles.relatedCardBody}>{description}</p>
                      </div>
                      <ArrowRight
                        aria-hidden="true"
                        className="mt-1 size-4 shrink-0 text-muted-foreground"
                      />
                    </Link>
                  ))}
                </div>
                <HrvGuideLink lang={lang} className="mt-5 inline-block font-medium underline underline-offset-4" />
              </section>
            </article>
          </div>
        </div>
      </div>

      <RpeTableHighlight />
    </div>
  );
}

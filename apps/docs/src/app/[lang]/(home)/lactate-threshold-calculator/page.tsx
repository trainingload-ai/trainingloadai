import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ScrollableRegion } from "@/components/ScrollableRegion";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { i18n } from "@/lib/i18n";
import { ToolFaqList, ToolFaqItem } from "@/components/ToolPageLayout";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { optimizeSeoText } from "@/lib/seo-metadata";
import { getLactateCopy } from "@/lib/lactate-curve-copy";
import {
  absoluteAlternatesForPath,
  localePrefix,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { formatClock, formatPaceClock, KM_PER_MILE } from "@/lib/running-pace";
import {
  buildThresholdPaceChart,
  type StandardRacePreset,
} from "@/lib/lactate-threshold";
import { TrackedLink } from "@/components/TrackedLink";
import {
  breadcrumbSchema,
  faqPageSchema,
  howToSchema,
  normalizeFaqItems,
  normalizeFeatureList,
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import { LactateThresholdCalculatorClient } from "./client";
import { LactateAppPromo, LactateFooterCta } from "./promo";
import styles from "./lactate-threshold-calculator.module.css";

const THRESHOLD_PACE_CHART = buildThresholdPaceChart();

type ExplainedCard = {
  title: string;
  meaning: string;
  when: string;
  mapping: string;
};

type ProtocolRow = {
  protocol: string;
  bestFor: string;
  risk: string;
  notes: string;
};

type ThresholdPairCard = {
  title: string;
  body: string;
};

function readExplainedCards(raw: unknown): ExplainedCard[] {
  if (!raw || typeof raw !== "object") return [];
  return Object.values(raw as Record<string, ExplainedCard>).filter(
    (card) =>
      Boolean(card) &&
      typeof card.title === "string" &&
      typeof card.meaning === "string" &&
      typeof card.when === "string" &&
      typeof card.mapping === "string",
  );
}

function readProtocolRows(raw: unknown): ProtocolRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (row): row is ProtocolRow =>
      Boolean(row) &&
      typeof row === "object" &&
      typeof (row as ProtocolRow).protocol === "string" &&
      typeof (row as ProtocolRow).bestFor === "string" &&
      typeof (row as ProtocolRow).risk === "string" &&
      typeof (row as ProtocolRow).notes === "string",
  );
}

function formatPacePer(secPerKm: number, unit: "km" | "mi") {
  const seconds = unit === "mi" ? secPerKm * KM_PER_MILE : secPerKm;
  return formatPaceClock(seconds);
}

function Section({
  id,
  title,
  description,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={styles.section}>
      <div className={styles.sectionHeading}>
        <h2 className={styles.sectionTitle}>{title}</h2>
        {description ? (
          <p className={styles.sectionBody}>{description}</p>
        ) : null}
      </div>
      {children}
    </section>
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
  const prefix = localePrefix(lang);
  const rawSiteUrl =
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  const siteUrl = rawSiteUrl.replace(/\/+$/, "");
  const pageUrl = `${siteUrl}${prefix}/lactate-threshold-calculator`;
  const ogImageUrl = `${siteUrl}/og/lactate-threshold-calculator.png`;
  const t = await getTranslations({
    locale: lang,
    namespace: "lactateThresholdCalculator.metadata",
  });
  const keywordsRaw = t.raw("keywords");
  const keywords = Array.isArray(keywordsRaw) ? keywordsRaw : undefined;
  const seo = optimizeSeoText({
    locale: lang,
    context: "calculator",
    title: t("title"),
    description: t("description"),
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, "/lactate-threshold-calculator"),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(
        siteUrl,
        "/lactate-threshold-calculator",
      ),
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
      images: [ogImageUrl],
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      url: pageUrl,
      images: [{ url: ogImageUrl }],
    },
  };
}

export default async function LactateThresholdCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  const rawSiteUrl =
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  const siteUrl = rawSiteUrl.replace(/\/+$/, "");
  const prefix = localePrefix(lang);
  const tPage = await getTranslations({
    locale: lang,
    namespace: "lactateThresholdCalculator.page",
  });
  const tCommon = await getTranslations({
    locale: lang,
    namespace: "commonLinks",
  });
  const tIntro = await getTranslations({
    locale: lang,
    namespace: "toolIntro",
  });
  const t = await getTranslations({
    locale: lang,
    namespace: "lactateThresholdCalculator.jsonLd",
  });

  const pageFaq = normalizeFaqItems(tPage.raw("faq"));
  const definitionFaq = pageFaq[0];
  const remainingFaq = pageFaq.slice(1);
  const ui = tPage.raw("ui") as {
    badge: string;
    docs: string;
    jump: Record<string, string>;
    related: string;
  };

  const pageUrl = `${siteUrl}${prefix}/lactate-threshold-calculator`;
  const appId = schemaId(pageUrl, "app");
  const howToSteps = [
    {
      name: tPage("howTo.steps.metric.title"),
      text: tPage("howTo.steps.metric.body"),
    },
    {
      name: tPage("howTo.steps.test.title"),
      text: tPage("howTo.steps.test.body"),
    },
    {
      name: tPage("howTo.steps.update.title"),
      text: tPage("howTo.steps.update.body"),
    },
  ];
  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: t("name"),
      description: t("description"),
      lang,
      mainEntityId: appId,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: t("name"),
      applicationCategory: t("applicationCategory"),
      description: t("description"),
      featureList: normalizeFeatureList(t.raw("featureList")),
    }),
    howToSchema({
      id: schemaId(pageUrl, "howto"),
      name: tPage("howTo.title"),
      description: tPage("subtitle"),
      steps: howToSteps,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: t("breadcrumb.home"), item: `${siteUrl}${prefix}/` },
        { name: t("breadcrumb.tools"), item: `${siteUrl}${prefix}/tools` },
        { name: tPage("title"), item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(pageFaq),
    }),
  ]);

  const explainedCards = readExplainedCards(
    tPage.raw("sections.explained.cards"),
  );
  const pairRaw = tPage.raw("sections.explained.pair") as {
    lt1?: ThresholdPairCard;
    lt2?: ThresholdPairCard;
  };
  const pairCards = [pairRaw?.lt1, pairRaw?.lt2].filter(
    (card): card is ThresholdPairCard =>
      Boolean(card) &&
      typeof card?.title === "string" &&
      typeof card?.body === "string",
  );
  const protocolRows = readProtocolRows(tPage.raw("sections.protocols.rows"));
  const chartDistances = tPage.raw("sections.chart.distances") as Record<
    StandardRacePreset,
    string
  >;

  const relatedLinks = [
    [`${prefix}/lactate-curve-calculator`, (await getLactateCopy(lang)).title],
    [
      `${prefix}/heart-rate-zones-calculator`,
      tCommon("heartRateZonesCalculatorAction"),
    ],
    [`${prefix}/power-zones-calculator`, tCommon("powerZonesCalculatorAction")],
    [`${prefix}/ftp-calculator`, tCommon("ftpCalculatorAction")],
    [
      `${prefix}/critical-power-calculator`,
      tCommon("criticalPowerCalculatorAction"),
    ],
    [`${prefix}/vdot-calculator`, tCommon("vdotCalculatorAction")],
    [
      `${prefix}/zone-2-heart-rate-calculator`,
      tCommon("zone2HeartRateCalculatorAction"),
    ],
    [
      `${prefix}/docs/metrics/physiology/lactate-threshold`,
      tPage("relatedLinks.physiology"),
    ],
    [`${prefix}/docs/metrics/pace/zones`, tPage("relatedLinks.paceZones")],
  ] as const;

  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <header className={styles.heroBanner}>
        <div aria-hidden="true" className={styles.heroAtmosphere}>
          <div className={styles.heroGlow} />
          <svg
            viewBox="0 0 1440 420"
            preserveAspectRatio="xMidYMid slice"
            className={styles.heroContours}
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

        <div className={styles.heroInner}>
          <nav aria-label="Breadcrumb" className={styles.heroBreadcrumb}>
            <ol>
              <li>
                <Link href={prefix || "/"}>{t("breadcrumb.home")}</Link>
              </li>
              <li>
                <Link href={`${prefix}/tools`}>{t("breadcrumb.tools")}</Link>
              </li>
              <li>
                <a
                  href={`${prefix}/lactate-threshold-calculator`}
                  aria-current="page"
                  className={styles.heroBreadcrumbCurrent}
                >
                  {t("name")}
                </a>
              </li>
            </ol>
          </nav>

          <div className={styles.heroBadge} data-hero-badge="true">
            <span aria-hidden="true" className={styles.heroBadgeDot} />
            {ui.badge}
          </div>

          <h1 className={styles.heroTitle}>{tPage("title")}</h1>

          <div className={styles.heroSubtitleWrap}>
            <ToolIntroToggle
              align="center"
              className={styles.heroSubtitle}
              expandLabel={tIntro("expand")}
              collapseLabel={tIntro("collapse")}
            >
              {tPage("subtitle")}
            </ToolIntroToggle>
          </div>
        </div>
      </header>
      <div className={`${styles.shell} ${styles.toolShell}`}>
        <div className={styles.stack}>
          <LactateThresholdCalculatorClient />

          <nav aria-label="On this page" className={styles.jumpList}>
            {(
              [
                ["#calculator", ui.jump.calculator],
                ["#result", ui.jump.result],
                [
                  "#what-is-lactate-threshold",
                  definitionFaq?.question ?? ui.jump.explained,
                ],
                ["#explained", ui.jump.explained],
                ["#pace-chart", ui.jump.chart],
                ["#protocols", ui.jump.protocols],
                ["#workouts", ui.jump.workouts],
                ["#faq", ui.jump.faq],
              ] as const
            ).map(([href, label]) => (
              <a key={href} href={href} className={styles.jumpItem}>
                {label}
              </a>
            ))}
          </nav>

          {definitionFaq ? (
            <Section
              id="what-is-lactate-threshold"
              title={definitionFaq.question}
            >
              {definitionFaq.answer.split(/\n\n+/).map((paragraph) => (
                <p key={paragraph} className={styles.sectionBody}>
                  {paragraph}
                </p>
              ))}
            </Section>
          ) : null}

          <Section
            id="explained"
            title={tPage("sections.explained.title")}
            description={tPage("sections.explained.description")}
          >
            <div className={styles.pairGrid}>
              {pairCards.map((card) => (
                <div key={card.title} className={styles.infoCard}>
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                </div>
              ))}
            </div>
            <p className={styles.note}>
              {tPage("sections.explained.leadDescription")}
            </p>
            <div className={styles.infoGrid}>
              {explainedCards.map((card) => (
                <div key={card.title} className={styles.infoCard}>
                  <h3>{card.title}</h3>
                  {(
                    [
                      ["meaning", card.meaning],
                      ["when", card.when],
                      ["mapping", card.mapping],
                    ] as const
                  ).map(([labelKey, body]) => (
                    <p key={labelKey}>
                      <span className={styles.infoLabel}>
                        {tPage(`sections.explained.labels.${labelKey}`)}.{" "}
                      </span>
                      {body}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          </Section>

          <Section
            id="pace-chart"
            title={tPage("sections.chart.title")}
            description={tPage("sections.chart.description")}
          >
            <ScrollableRegion
              label={tPage("sections.chart.caption")}
              className={styles.tableWrap}
            >
              <table className={styles.table}>
                <caption className="sr-only">
                  {tPage("sections.chart.caption")}
                </caption>
                <thead>
                  <tr>
                    {(
                      [
                        "race",
                        "finish",
                        "lt2Km",
                        "lt2Mi",
                        "split400",
                        "split1600",
                      ] as const
                    ).map((header) => (
                      <th key={header} scope="col">
                        {tPage(`sections.chart.headers.${header}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {THRESHOLD_PACE_CHART.map((row) => (
                    <tr key={`${row.preset}-${row.timeSeconds}`}>
                      <th scope="row">{chartDistances[row.preset]}</th>
                      <td className={styles.mono}>
                        {formatClock(row.timeSeconds)}
                      </td>
                      <td className={styles.mono}>
                        {formatPacePer(row.secPerKm, "km")}
                      </td>
                      <td className={`${styles.mono} ${styles.mutedCell}`}>
                        {formatPacePer(row.secPerKm, "mi")}
                      </td>
                      <td className={`${styles.mono} ${styles.mutedCell}`}>
                        {formatPaceClock(row.split400Seconds)}
                      </td>
                      <td className={`${styles.mono} ${styles.mutedCell}`}>
                        {formatPaceClock(row.split1600Seconds)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableRegion>
            <p className={styles.note}>{tPage("sections.chart.note")}</p>
          </Section>

          <Section
            id="protocols"
            title={tPage("sections.protocols.title")}
            description={tPage("sections.protocols.description")}
          >
            <ScrollableRegion
              label={tPage("sections.protocols.caption")}
              className={styles.tableWrap}
            >
              <table className={styles.table}>
                <caption className="sr-only">
                  {tPage("sections.protocols.caption")}
                </caption>
                <thead>
                  <tr>
                    {(["protocol", "bestFor", "risk", "notes"] as const).map(
                      (header) => (
                        <th key={header} scope="col">
                          {tPage(`sections.protocols.headers.${header}`)}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {protocolRows.map((row) => (
                    <tr key={row.protocol}>
                      <th scope="row">{row.protocol}</th>
                      <td className={styles.mutedCell}>{row.bestFor}</td>
                      <td className={styles.mutedCell}>{row.risk}</td>
                      <td className={styles.mutedCell}>{row.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableRegion>
            <div className={styles.sourceLinks}>
              <span>{tPage("sections.protocols.sources")}:</span>
              <a
                href="https://joefrieltraining.com/determining-your-lthr/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Joe Friel · LTHR
              </a>
              <a
                href="https://pubmed.ncbi.nlm.nih.gov/19453206/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Faude et al. (2009)
              </a>
              <a href={`${prefix}/docs/metrics/physiology/lactate-threshold`}>
                {tPage("relatedLinks.physiology")}
              </a>
            </div>
          </Section>

          <Section id="answer" title={tPage("sections.answer.title")}>
            <p className={styles.sectionBody}>
              {tPage("sections.answer.description")}
            </p>
            <div className={styles.detailList}>
              <details className={styles.detail}>
                <summary>{tPage("sections.answer.moreLabel")}</summary>
                <div className={styles.detailBody}>
                  <p>{tPage("sections.answer.more")}</p>
                </div>
              </details>
            </div>
          </Section>
        </div>
      </div>

      <LactateAppPromo lang={lang} />

      <div className={styles.shell}>
        <div className={styles.stack}>
          <section id="faq" className={styles.section}>
            <div className={styles.sectionHeading}>
              <h2 className={styles.sectionTitle}>{tPage("faqTitle")}</h2>
            </div>
            <ToolFaqList>
              {remainingFaq.map((item, index) => (
                <ToolFaqItem
                  key={item.question}
                  open={index < 4}
                  question={item.question}
                >
                  {item.answer.split(/\n\n+/).map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </ToolFaqItem>
              ))}
            </ToolFaqList>
          </section>

          <Section id="related" title={ui.related}>
            <div className={styles.relatedGrid}>
              {relatedLinks.map(([href, label]) => (
                <TrackedLink
                  key={href}
                  href={href}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    href,
                    label,
                    location: "tool_related_links",
                  }}
                  className={styles.relatedLink}
                >
                  <span>{label}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </TrackedLink>
              ))}
            </div>
            <TrackedLink
              href={`${prefix}/tools`}
              className={styles.relatedMore}
              eventName="related_tool_clicked"
              eventProperties={{
                location: "lactate_threshold_calculator_related",
              }}
            >
              {tCommon("allToolsAction")} <span aria-hidden>→</span>
            </TrackedLink>
          </Section>
          <LactateFooterCta lang={lang} />
        </div>
      </div>
    </div>
  );
}

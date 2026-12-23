import { paceBandLink } from "@/lib/pace-band-link";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import {
  FifteenKDetails,
  FifteenKPrintChart,
} from "@/components/calculators/FifteenKDetails";
import {
  TenMileDetails,
  TenMilePrintChart,
} from "@/components/calculators/TenMileDetails";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  isEnglishOnlyIndexedPath,
  isLocaleAllowedForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  PACE_CHART_CONFIGS,
  PACE_CHART_SLUGS,
  buildRaceChartRows,
  isPaceChartSlug,
} from "@/lib/pace-charts";
import { RACE_DISTANCES_KM, formatClock } from "@/lib/running-pace";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webPageSchema,
  webApplicationSchema,
} from "@/lib/seo-schema";
import { JaPaceChartHero } from "../ja-hero";
import {
  JaMarathonPaceChartClient,
  RacePaceChartClient,
  type JaMarathonOverviewRow,
  type JaMarathonOverviewTableCopy,
} from "./client";
import styles from "../pace-charts.module.css";

type JaMarathonDirectCard = {
  slug: string;
  href: string;
  title: string;
  pace: string;
  checkpoint: string;
  action: string;
};

type JaMarathonFaq = {
  question: string;
  answer: string;
  links?: Array<{ label: string; href: string }>;
};

type JaRelatedLink = {
  href: string;
  label: string;
};

export function generateStaticParams() {
  return PACE_CHART_SLUGS.map((distance) => ({ distance }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; distance: string }>;
}): Promise<Metadata> {
  const { lang, distance } = await params;
  if (!isPaceChartSlug(distance)) return {};
  const routePath = `/pace-charts/${distance}`;
  if (!isLocaleAllowedForPath(lang, routePath)) return {};

  const cfg = PACE_CHART_CONFIGS[distance];
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");

  if (lang === "ja" && distance === "marathon") {
    const t = await getTranslations({
      locale: "ja",
      namespace: "marathonPaceChart",
    });
    const title = t("metadata.title");
    const description = t("metadata.description");
    const keywordsRaw = t.raw("metadata.keywords");
    const keywords = Array.isArray(keywordsRaw)
      ? (keywordsRaw as string[])
      : undefined;
    const pageUrl = absoluteLocalizedUrl(siteUrl, "ja", routePath);
    const ogImageUrl = `${siteUrl}${cfg.pngQuick}`;

    return {
      title,
      description,
      keywords,
      robots: robotsForPublicPath("ja", routePath),
      alternates: {
        canonical: pageUrl,
        languages: absoluteAlternatesForPath(siteUrl, routePath),
      },
      openGraph: {
        title,
        description,
        type: "website",
        locale: openGraphLocale("ja"),
        url: pageUrl,
        images: [{ url: ogImageUrl }],
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: [ogImageUrl],
      },
    };
  }

  const pageUrl = `${siteUrl}${routePath}`;
  const ogImageUrl = `${siteUrl}${
    distance === "15k"
      ? "/og/15k-pace-chart.png"
      : distance === "10-miles"
        ? "/og/10-mile-pace-chart.png"
        : cfg.pngQuick
  }`;
  const seo = optimizeSeoText({
    locale: "en",
    context: "calculator",
    title: cfg.metadata.title,
    description: cfg.metadata.description,
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords: cfg.metadata.keywords,
    robots: robotsForPublicPath(lang, routePath),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, routePath),
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      url: pageUrl,
      images: [{ url: ogImageUrl }],
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
      images: [ogImageUrl],
    },
  };
}

export default async function RacePaceChartPage({
  params,
}: {
  params: Promise<{ lang: string; distance: string }>;
}) {
  const { lang, distance } = await params;
  if (!isPaceChartSlug(distance)) notFound();
  const routePath = `/pace-charts/${distance}`;
  if (!isLocaleAllowedForPath(lang, routePath)) notFound();

  const cfg = PACE_CHART_CONFIGS[distance];
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");

  if (lang === "ja" && distance === "marathon") {
    const [t, tIntro] = await Promise.all([
      getTranslations({
        locale: "ja",
        namespace: "marathonPaceChart",
      }),
      getTranslations({
        locale: "ja",
        namespace: "toolIntro",
      }),
    ]);
    const pageUrl = absoluteLocalizedUrl(siteUrl, "ja", routePath);
    const directCards = t.raw("directCards") as JaMarathonDirectCard[];
    const faqs = t.raw("faqs") as JaMarathonFaq[];
    const relatedLinks = t.raw("relatedLinks") as JaRelatedLink[];
    const tableCopy = t.raw("table") as JaMarathonOverviewTableCopy & {
      badges: Record<string, string>;
    };
    const jaRows: JaMarathonOverviewRow[] = buildRaceChartRows("marathon")
      .filter((row) => row.timeSec >= 150 * 60 && row.timeSec <= 330 * 60)
      .map((row) => {
        const badge = tableCopy.badges[String(row.timeSec)];
        return {
          id: row.id,
          timeSec: row.timeSec,
          finishTime: row.finishTime,
          secPerKm: row.secPerKm,
          pacePerKm: row.pacePerKm,
          pacePerMile: row.pacePerMile,
          split5k: formatClock(row.secPerKm * 5),
          split10k: formatClock(row.secPerKm * 10),
          splitHalf: formatClock(row.secPerKm * RACE_DISTANCES_KM.half),
          split30k: formatClock(row.secPerKm * 30),
          split40k: formatClock(row.secPerKm * 40),
          badge,
          isHighlight: Boolean(badge),
        };
      });

    const jsonLd = schemaGraph([
      webPageSchema({
        id: schemaId(pageUrl, "webpage"),
        url: pageUrl,
        name: t("h1"),
        description: t("metadata.description"),
        lang: "ja",
        primaryImageUrl: `${siteUrl}${cfg.pngQuick}`,
      }),
      breadcrumbSchema({
        id: schemaId(pageUrl, "breadcrumb"),
        items: [
          { name: t("breadcrumb.home"), item: `${siteUrl}/ja` },
          { name: t("breadcrumb.tools"), item: `${siteUrl}/ja/tools` },
          { name: t("breadcrumb.current"), item: pageUrl },
        ],
      }),
      webApplicationSchema({
        id: schemaId(pageUrl, "calculator"),
        url: pageUrl,
        name: t("schema.appName"),
        description: t("metadata.description"),
        applicationCategory: "SportsApplication",
        featureList: [
          t("schema.featureOverview"),
          t("schema.featureTargets"),
          t("schema.featurePaceBand"),
        ],
      }),
      faqPageSchema({
        id: schemaId(pageUrl, "faq"),
        mainEntity: normalizeSchemaFaqItems(faqs),
      }),
    ]);

    return (
      <div className={styles.page}>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
        <JaPaceChartHero
          breadcrumbAriaLabel={t("breadcrumb.ariaLabel")}
          breadcrumbs={[
            { label: t("breadcrumb.home"), href: "/ja" },
            { label: t("breadcrumb.tools"), href: "/ja/tools" },
            { label: t("breadcrumb.current") },
          ]}
          title={t("h1")}
          subtitle={t("subtitle")}
          expandLabel={tIntro("expand")}
          collapseLabel={tIntro("collapse")}
        />

        <div className={styles.jaShell}>
          <div className={styles.stack}>
            <section
              aria-labelledby="ja-marathon-direct-heading"
              className={styles.section}
            >
              <h2
                id="ja-marathon-direct-heading"
                className={styles.sectionTitle}
              >
                {t("directSectionTitle")}
              </h2>
              <div className={styles.jaDirectGrid}>
                {directCards.map((card) => (
                  <Link
                    key={card.slug}
                    href={card.href}
                    className={styles.jaDirectCard}
                  >
                    <h3 className={styles.jaDirectCardTitle}>{card.title}</h3>
                    <p className={styles.jaDirectCardPace}>{card.pace}</p>
                    <p className={styles.jaDirectCardMeta}>{card.checkpoint}</p>
                    <span className={styles.jaDirectCardAction}>
                      {card.action} <span aria-hidden="true">→</span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>

            <JaMarathonPaceChartClient
              distanceKm={cfg.distanceKm}
              rows={jaRows}
              copy={tableCopy}
            />

            <section id="faq" className={styles.section}>
              <h2 className={styles.sectionTitle}>{t("faqTitle")}</h2>
              <div className={styles.faqTwoCol}>
                {faqs.map((item) => (
                  <ToolFaqItem
                    key={item.question}
                    question={
                      <span className={styles.faqQuestionHeading}>
                        {item.question}
                      </span>
                    }
                  >
                    <p>{item.answer}</p>
                    {item.links?.map((link) => (
                      <p key={link.href} className={styles.faqInlineCta}>
                        <TrackedLink
                          href={link.href}
                          eventName="related_tool_clicked"
                          eventProperties={{
                            href: link.href,
                            label: link.label,
                            location: "pace_chart_ja_faq",
                          }}
                        >
                          {link.label} →
                        </TrackedLink>
                      </p>
                    ))}
                  </ToolFaqItem>
                ))}
              </div>
            </section>

            <section id="related" className={styles.section}>
              <h2 className={styles.sectionTitle}>{t("relatedTitle")}</h2>
              <div className={styles.relatedGrid}>
                {relatedLinks.map((item) => (
                  <TrackedLink
                    key={item.href}
                    href={item.href}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href: item.href,
                      label: item.label,
                      location: "pace_chart_ja_related",
                    }}
                    className={styles.relatedCard}
                  >
                    <span>{item.label}</span>
                    <span aria-hidden="true">→</span>
                  </TrackedLink>
                ))}
              </div>
            </section>
          </div>
        </div>
        <CalculatorPromo
          lang="ja"
          toolId="running_pace_calculator"
          namespace="runningPaceCalculator.page.promo"
          variant="plan"
        />
      </div>
    );
  }

  const isExtendedChart = distance === "15k" || distance === "10-miles";
  const rows = buildRaceChartRows(cfg.slug);
  const prefix = "";
  const pageUrl = `${siteUrl}${routePath}`;

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: cfg.h1,
      description: cfg.metadata.description,
      lang,
      primaryImageUrl: `${siteUrl}${cfg.pngQuick}`,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: "Home", item: `${siteUrl}${prefix}/` },
        { name: "Pace Charts", item: `${siteUrl}${prefix}/pace-charts` },
        { name: cfg.h1, item: pageUrl },
      ],
    }),
    ...(isExtendedChart
      ? [
          webApplicationSchema({
            id: schemaId(pageUrl, "calculator"),
            url: pageUrl,
            name:
              distance === "10-miles"
                ? "10-mile pace and split calculator"
                : "15K pace and split calculator",
            description: cfg.metadata.description,
            applicationCategory: "SportsApplication",
            featureList: [
              `Convert ${cfg.shortTitle} goal time to mile and kilometer pace`,
              "Build even or negative splits",
              "Download a chart or printable pace band",
            ],
          }),
        ]
      : []),
    ...(distance !== "15k"
      ? [
          faqPageSchema({
            id: schemaId(pageUrl, "faq"),
            mainEntity: normalizeSchemaFaqItems(
              cfg.faqs.map((item) => ({
                question: item.question,
                answer: item.bullets?.length
                  ? `${item.answer} ${item.bullets.join(" ")}`
                  : item.answer,
              })),
            ),
          }),
        ]
      : []),
  ]);

  const tRunningStandards =
    (distance === "5k" ||
      distance === "10k" ||
      distance === "half-marathon" ||
      distance === "marathon") &&
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "runningStandards.common",
        })
      : null;

  const tRunningCalorie =
    distance === "marathon" && lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "runningCalorieCalculator.page",
        })
      : null;

  const tMarathonTargetLinks =
    (distance === "marathon" || distance === "half-marathon") && lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "marathonTargetPace.ui.relatedSection.links",
        })
      : null;

  const band =
    distance === "marathon" || distance === "half-marathon"
      ? paceBandLink(lang)
      : null;
  const relatedLinks: Array<readonly [string, string]> = [
    ...(band ? ([[band.href, band.label]] as const) : []),
    ...(tMarathonTargetLinks && distance === "marathon"
      ? ([
          [
            "/pace-charts/marathon/3-15",
            tMarathonTargetLinks("marathon315ParentCard"),
          ],
          [
            "/pace-charts/marathon/4-30",
            tMarathonTargetLinks("marathon430ParentCard"),
          ],
        ] as const)
      : []),
    ...(tMarathonTargetLinks && distance === "half-marathon"
      ? ([
          [
            "/pace-charts/half-marathon/1-30",
            tMarathonTargetLinks("halfMarathon130ParentCard"),
          ],
          [
            "/pace-charts/half-marathon/1-40",
            tMarathonTargetLinks("halfMarathon140ParentCard"),
          ],
        ] as const)
      : []),
    ...(tRunningStandards && distance === "5k"
      ? ([
          ["/running-times/5k", tRunningStandards("reciprocalFiveKLabel")],
        ] as const)
      : []),
    ...(tRunningCalorie && distance === "marathon"
      ? ([
          [
            "/running-calorie-calculator",
            tRunningCalorie("reciprocalLinkLabel"),
          ],
        ] as const)
      : []),
    ...(tRunningStandards && distance === "marathon"
      ? ([
          [
            "/running-times/marathon",
            tRunningStandards("reciprocalMarathonLabel"),
          ],
        ] as const)
      : []),
    ["/race-pace-conversion-chart", "Race Pace Conversion Chart"],
    ["/running-pace-calculator", "Running Pace Calculator"],
    ["/pace-charts", "All Running Pace Charts"],
    ...cfg.siblingSlugs.map(
      (s) => [`/pace-charts/${s}`, PACE_CHART_CONFIGS[s].h1] as const,
    ),
    ["/treadmill-pace-calculator", "Treadmill Pace Chart & Calculator"],
    [cfg.relatedPlanHref, cfg.relatedPlanLabelEn],
    ...(tRunningStandards && distance === "10k"
      ? ([
          ["/running-times/10k", tRunningStandards("reciprocal10kLabel")],
        ] as const)
      : []),
    ...(tRunningStandards && distance === "half-marathon"
      ? ([
          [
            "/running-times/half-marathon",
            tRunningStandards("reciprocalHalfMarathonLabel"),
          ],
        ] as const)
      : []),
    ["/vdot-calculator", "VDOT Training Pace Calculator"],
    ...(isExtendedChart
      ? [["/race-time-predictor", "Race Time Predictor"] as const]
      : []),
  ];

  return (
    <div
      className={`${styles.page} ${isExtendedChart ? styles.fifteenKPage : ""}`}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
              <a href={`${prefix}/`}>Home</a>
              <span aria-hidden>/</span>
              <a href={`${prefix}/pace-charts`}>Pace Charts</a>
              <span aria-hidden>/</span>
              <span>{cfg.h1}</span>
            </nav>
            <h1 className={styles.heroTitle}>{cfg.h1}</h1>
            <p className={styles.heroSubtitle}>{cfg.subtitle}</p>
          </header>

          <RacePaceChartClient
            lang={lang}
            slug={cfg.slug}
            raceTitle={cfg.shortTitle}
            distanceKm={cfg.distanceKm}
            splitHeaders={cfg.splitCheckpointsKm.map((cp) => cp.label)}
            rows={rows}
            pngQuick={cfg.pngQuick}
            pngMiles={cfg.pngMiles}
            pngKm={cfg.pngKm}
            defaultCustomHours={cfg.defaultCustomHours}
            defaultCustomMinutes={cfg.defaultCustomMinutes}
          />

          {distance === "15k" ? <FifteenKDetails /> : null}
          {distance === "10-miles" ? <TenMileDetails /> : null}

          <section id="faq" className={styles.section}>
            <h2 className={styles.sectionTitle}>{cfg.h1} FAQ</h2>
            <div className={styles.faqTwoCol}>
              {cfg.faqs.map((item) => (
                <ToolFaqItem
                  key={item.question}
                  question={
                    <h3 className={styles.faqQuestionHeading}>
                      {item.question}
                    </h3>
                  }
                >
                  <p>{item.answer}</p>
                  {item.bullets ? (
                    <ul className={styles.faqBulletList}>
                      {item.bullets.map((bullet) => (
                        <li key={bullet}>{bullet}</li>
                      ))}
                    </ul>
                  ) : null}
                  {item.link &&
                  (!isEnglishOnlyIndexedPath(item.link.href) ||
                    lang === "en") ? (
                    <p className={styles.faqInlineCta}>
                      <TrackedLink
                        href={`${prefix}${item.link.href}`}
                        eventName="related_tool_clicked"
                        eventProperties={{
                          href: `${prefix}${item.link.href}`,
                          label: item.link.label,
                          location: "pace_chart_faq",
                        }}
                      >
                        {item.link.label} →
                      </TrackedLink>
                    </p>
                  ) : null}
                </ToolFaqItem>
              ))}
            </div>
          </section>

          <section id="related" className={styles.section}>
            <h2 className={styles.sectionTitle}>Related Pace Tools & Plans</h2>
            <div className={styles.relatedGrid}>
              {relatedLinks.map(([href, label]) => (
                <TrackedLink
                  key={href}
                  href={`${prefix}${href}`}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    href: `${prefix}${href}`,
                    label,
                    location: "pace_chart_related",
                  }}
                  className={styles.relatedCard}
                >
                  <span>{label}</span>
                  <span aria-hidden>→</span>
                </TrackedLink>
              ))}
            </div>
          </section>
        </div>
      </div>
      <CalculatorPromo
        lang="en"
        toolId="running_pace_calculator"
        namespace="runningPaceCalculator.page.promo"
        variant="plan"
      />
      {distance === "15k" ? <FifteenKPrintChart /> : null}
      {distance === "10-miles" ? <TenMilePrintChart /> : null}
    </div>
  );
}

import { paceBandLink } from "@/lib/pace-band-link";
import type { Metadata } from "next";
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
  isEnglishOnlyIndexedPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  PACE_CHART_CONFIGS,
  PACE_CHART_SLUGS,
  buildRaceChartRows,
  isPaceChartSlug,
} from "@/lib/pace-charts";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  schemaGraph,
  schemaId,
  webPageSchema,
  webApplicationSchema,
} from "@/lib/seo-schema";
import { RacePaceChartClient } from "./client";
import styles from "../pace-charts.module.css";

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
  if ((distance === "15k" || distance === "10-miles") && lang !== "en")
    notFound();
  const cfg = PACE_CHART_CONFIGS[distance];
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const routePath = `/pace-charts/${cfg.slug}`;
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
  if ((distance === "15k" || distance === "10-miles") && lang !== "en")
    notFound();
  const isExtendedChart = distance === "15k" || distance === "10-miles";
  const cfg = PACE_CHART_CONFIGS[distance];
  const rows = buildRaceChartRows(cfg.slug);
  const prefix = "";
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const routePath = `/pace-charts/${cfg.slug}`;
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
            mainEntity: cfg.faqs.map((item) => ({
              question: item.question,
              answer: item.bullets?.length
                ? `${item.answer} ${item.bullets.join(" ")}`
                : item.answer,
            })),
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

  const band =
    distance === "marathon" || distance === "half-marathon"
      ? paceBandLink(lang)
      : null;
  const relatedLinks: Array<readonly [string, string]> = [
    ...(band ? ([[band.href, band.label]] as const) : []),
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

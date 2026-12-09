import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  MARATHON_TARGET_CONFIGS,
  MARATHON_TARGET_SLUGS,
  isMarathonTargetSlug,
  type MarathonTargetSlug,
} from "@/lib/marathon-target-paces";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import {
  MarathonTargetClient,
  type MarathonTargetClientUi,
} from "./client";
import styles from "../../pace-charts.module.css";

type TargetBenchmarkCopy = {
  distance: string;
  targetRange: string;
  note: string;
};

type TargetTrainingPaceCopy = {
  zone: string;
  pacePerMile: string;
  pacePerKm: string;
  purpose: string;
};

type TargetTipCopy = {
  title: string;
  body: string;
  link?: { label: string; href: string };
};

type TargetFaqCopy = {
  question: string;
  answer: string;
  link?: { label: string; href: string };
};

type TargetCopy = {
  shortLabel: string;
  breadcrumbLabel: string;
  roundingNoteTitle: string;
  roundingNoteBody: string;
  metadata: {
    title: string;
    description: string;
    keywords: string[];
  };
  h1: string;
  subtitle: string;
  benchmarks: TargetBenchmarkCopy[];
  trainingPaces: TargetTrainingPaceCopy[];
  tips: TargetTipCopy[];
  faqs: TargetFaqCopy[];
  siblingLabels: Partial<Record<MarathonTargetSlug, string>>;
};

export function generateStaticParams() {
  return MARATHON_TARGET_SLUGS.map((target) => ({
    distance: "marathon",
    target,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; distance: string; target: string }>;
}): Promise<Metadata> {
  const { lang, distance, target } = await params;
  if (distance !== "marathon" || !isMarathonTargetSlug(target) || lang !== "en")
    return {};
  const cfg = MARATHON_TARGET_CONFIGS[target];
  const t = await getTranslations({
    locale: "en",
    namespace: "marathonTargetPace",
  });
  const targetCopy = t.raw(`targets.${cfg.slug}`) as TargetCopy;
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const routePath = `/pace-charts/marathon/${cfg.slug}`;
  const pageUrl = `${siteUrl}${routePath}`;
  const ogImageUrl = `${siteUrl}${cfg.ogImage}`;
  const seo = optimizeSeoText({
    locale: "en",
    context: "calculator",
    title: targetCopy.metadata.title,
    description: targetCopy.metadata.description,
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords: targetCopy.metadata.keywords,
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

export default async function MarathonTargetPacePage({
  params,
}: {
  params: Promise<{ lang: string; distance: string; target: string }>;
}) {
  const { lang, distance, target } = await params;
  if (
    distance !== "marathon" ||
    !isMarathonTargetSlug(target) ||
    lang !== "en"
  ) {
    notFound();
  }

  const cfg = MARATHON_TARGET_CONFIGS[target];
  const t = await getTranslations({
    locale: "en",
    namespace: "marathonTargetPace",
  });
  const targetCopy = t.raw(`targets.${cfg.slug}`) as TargetCopy;
  const clientUi: MarathonTargetClientUi = {
    summary: t.raw("ui.summary") as MarathonTargetClientUi["summary"],
    splits: t.raw("ui.splits") as MarathonTargetClientUi["splits"],
    paceBand: t.raw("ui.paceBand") as MarathonTargetClientUi["paceBand"],
  };
  const vdotDisplay = `~${cfg.vdotApprox.toFixed(1)}`;
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const routePath = `/pace-charts/marathon/${cfg.slug}`;
  const pageUrl = `${siteUrl}${routePath}`;

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: targetCopy.h1,
      description: targetCopy.metadata.description,
      lang,
      primaryImageUrl: `${siteUrl}${cfg.quickChartPng}`,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: t("ui.breadcrumb.home"), item: `${siteUrl}/` },
        {
          name: t("ui.breadcrumb.paceCharts"),
          item: `${siteUrl}/pace-charts`,
        },
        {
          name: t("ui.breadcrumb.marathonPaceChart"),
          item: `${siteUrl}/pace-charts/marathon`,
        },
        { name: targetCopy.breadcrumbLabel, item: pageUrl },
      ],
    }),
    webApplicationSchema({
      id: schemaId(pageUrl, "calculator"),
      url: pageUrl,
      name: t("ui.schema.appName", { shortLabel: targetCopy.shortLabel }),
      description: targetCopy.metadata.description,
      applicationCategory: "SportsApplication",
      featureList: [
        t("ui.schema.featureExactSplits", {
          shortLabel: targetCopy.shortLabel,
        }),
        t("ui.schema.featureStrategies"),
        t("ui.schema.featurePaceBand"),
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: targetCopy.faqs.map((item) => ({
        question: item.question,
        answer: item.answer,
      })),
    }),
  ]);

  const relatedLinks: Array<readonly [string, string]> = [
    ["/pace-charts/marathon", t("ui.relatedSection.links.marathonChart")],
    ...cfg.siblingSlugs.flatMap((sibSlug): Array<readonly [string, string]> => {
      const label = targetCopy.siblingLabels[sibSlug];
      return label
        ? [[`/pace-charts/marathon/${sibSlug}`, label] as const]
        : [];
    }),
    ["/vdot-calculator", t("ui.relatedSection.links.vdotCalculator")],
    ["/race-time-predictor", t("ui.relatedSection.links.raceTimePredictor")],
    [
      "/marathon-training-plan",
      t("ui.relatedSection.links.marathonTrainingPlan"),
    ],
    [
      "/running-pace-calculator",
      t("ui.relatedSection.links.runningPaceCalculator"),
    ],
    [
      "/blog/what-to-eat-before-running",
      t("ui.relatedSection.links.preRunFueling"),
    ],
  ];

  return (
    <div className={`${styles.page} ${styles.fifteenKPage}`}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav
              aria-label={t("ui.breadcrumb.ariaLabel")}
              className={styles.breadcrumb}
            >
              <Link href="/">{t("ui.breadcrumb.home")}</Link>
              <span aria-hidden>/</span>
              <Link href="/pace-charts">{t("ui.breadcrumb.paceCharts")}</Link>
              <span aria-hidden>/</span>
              <Link href="/pace-charts/marathon">
                {t("ui.breadcrumb.marathonPaceChart")}
              </Link>
              <span aria-hidden>/</span>
              <span>{targetCopy.breadcrumbLabel}</span>
            </nav>
            <h1 className={styles.heroTitle}>{targetCopy.h1}</h1>
            <p className={styles.heroSubtitle}>{targetCopy.subtitle}</p>
          </header>

          <MarathonTargetClient
            config={cfg}
            targetCopy={{
              shortLabel: targetCopy.shortLabel,
              roundingNoteTitle: targetCopy.roundingNoteTitle,
              roundingNoteBody: targetCopy.roundingNoteBody,
            }}
            ui={clientUi}
          />

          <section id="readiness" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {t("ui.readiness.title", { shortLabel: targetCopy.shortLabel })}
            </h2>
            <p className={styles.sectionLead}>
              {t("ui.readiness.leadBeforeVdot", {
                shortLabel: targetCopy.shortLabel,
                vdot: vdotDisplay,
              })}
              <Link href="/vdot-calculator">
                {t("ui.readiness.vdotLinkLabel")}
              </Link>
              {t("ui.readiness.leadBetweenLinks")}
              <Link href="/marathon-training-plan">
                {t("ui.readiness.planLinkLabel")}
              </Link>
              {t("ui.readiness.leadAfterPlan")}
            </p>

            <div
              className={styles.tableWrap}
              role="region"
              tabIndex={0}
              aria-label={t("ui.readiness.benchmarksRegionAria", {
                shortLabel: targetCopy.shortLabel,
              })}
            >
              <table className={styles.table}>
                <caption className="sr-only">
                  {t("ui.readiness.benchmarksCaption", {
                    shortLabel: targetCopy.shortLabel,
                  })}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t("ui.readiness.colRaceDistance")}</th>
                    <th scope="col">{t("ui.readiness.colBenchmarkRange")}</th>
                    <th scope="col">{t("ui.readiness.colWhatItSignals")}</th>
                  </tr>
                </thead>
                <tbody>
                  {targetCopy.benchmarks.map((item) => (
                    <tr key={item.distance}>
                      <th scope="row">{item.distance}</th>
                      <td>{item.targetRange}</td>
                      <td>{item.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div
              className={`${styles.tableWrap} mt-4`}
              role="region"
              tabIndex={0}
              aria-label={t("ui.readiness.trainingPacesRegionAria", {
                shortLabel: targetCopy.shortLabel,
              })}
            >
              <table className={styles.table}>
                <caption className="sr-only">
                  {t("ui.readiness.trainingPacesCaption", {
                    shortLabel: targetCopy.shortLabel,
                    vdot: vdotDisplay,
                  })}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t("ui.readiness.colTrainingZone")}</th>
                    <th scope="col">{t("ui.readiness.colPaceMile")}</th>
                    <th scope="col">{t("ui.readiness.colPaceKm")}</th>
                    <th scope="col">{t("ui.readiness.colTrainingPurpose")}</th>
                  </tr>
                </thead>
                <tbody>
                  {targetCopy.trainingPaces.map((item) => (
                    <tr key={item.zone}>
                      <th scope="row">{item.zone}</th>
                      <td>{item.pacePerMile}</td>
                      <td>{item.pacePerKm}</td>
                      <td>{item.purpose}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="strategy" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {t("ui.strategySection.title", {
                shortLabel: targetCopy.shortLabel,
              })}
            </h2>
            <div className="grid gap-4 md:grid-cols-3">
              {targetCopy.tips.map((tip) => (
                <div
                  key={tip.title}
                  className="rounded-surface border border-border bg-card p-5"
                >
                  <h3 className="text-base font-semibold text-foreground">
                    {tip.title}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {tip.body}
                  </p>
                  {tip.link ? (
                    <p className="mt-3 text-sm font-medium">
                      <Link
                        href={tip.link.href}
                        className="underline decoration-border underline-offset-4 hover:decoration-foreground"
                      >
                        {tip.link.label} →
                      </Link>
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </section>

          <section id="faq" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              {t("ui.faqSection.title", { shortLabel: targetCopy.shortLabel })}
            </h2>
            <div className={styles.faqTwoCol}>
              {targetCopy.faqs.map((item) => (
                <ToolFaqItem
                  key={item.question}
                  question={
                    <h3 className={styles.faqQuestionHeading}>
                      {item.question}
                    </h3>
                  }
                >
                  <p>{item.answer}</p>
                  {item.link ? (
                    <p className={styles.faqInlineCta}>
                      <TrackedLink
                        href={item.link.href}
                        eventName="related_tool_clicked"
                        eventProperties={{
                          href: item.link.href,
                          label: item.link.label,
                          location: "marathon_target_faq",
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
            <h2 className={styles.sectionTitle}>
              {t("ui.relatedSection.title")}
            </h2>
            <div className={styles.relatedGrid}>
              {relatedLinks.map(([href, label]) => (
                <TrackedLink
                  key={href}
                  href={href}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    href,
                    label,
                    location: "marathon_target_related",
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
    </div>
  );
}
